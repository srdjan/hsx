/**
 * Unit tests for HSX Component functionality.
 * Focus on URL building, parameter validation, and error handling.
 *
 * Run with: deno test --allow-read packages/hsx/hsx-component.test.ts
 */

import {
  assert,
  assertEquals,
  assertNotEquals,
  assertRejects,
  assertThrows,
} from "@std/assert";
import { formFields } from "./components.ts";
import {
  hsxComponent,
  HsxHttpError,
  serveComponents,
} from "./hsx-component.ts";
import { route } from "./hsx-types.ts";
import { jsx } from "./jsx-runtime.ts";
import { render } from "./render.ts";

// =============================================================================
// URL Parameter Validation Tests
// =============================================================================

Deno.test("bind() throws error for missing required parameters", () => {
  const component = hsxComponent("/users/:id", {
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  assertThrows(
    () => component.bind({} as { id: string }),
    Error,
    "missing: id",
  );
});

Deno.test("bind() throws error listing all missing parameters", () => {
  const component = hsxComponent("/users/:userId/posts/:postId", {
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  assertThrows(
    () => component.bind({} as { userId: string; postId: string }),
    Error,
    "userId, postId",
  );
});

Deno.test("bind() URL-encodes parameter values", () => {
  const component = hsxComponent("/search/:query", {
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  const url = component.bind({ query: "hello world" }).path;
  assertEquals(url, "/search/hello%20world");
});

Deno.test("bind() URL-encodes special characters", () => {
  const component = hsxComponent("/files/:name", {
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  const url = component.bind({ name: "file/with/slashes" }).path;
  assertEquals(url, "/files/file%2Fwith%2Fslashes");
});

Deno.test("bind() prevents path traversal attacks", () => {
  const component = hsxComponent("/files/:id", {
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  const url = component.bind({ id: "../../../etc/passwd" }).path;
  // The ../ should be URL-encoded, preventing path traversal
  assertEquals(url, "/files/..%2F..%2F..%2Fetc%2Fpasswd");
});

Deno.test("bind() works with valid parameters", () => {
  const component = hsxComponent("/users/:id/posts/:postId", {
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  const url = component.bind({ id: "123", postId: "456" }).path;
  assertEquals(url, "/users/123/posts/456");
});

Deno.test("bind() converts numeric parameters to strings", () => {
  const component = hsxComponent("/items/:id", {
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  const url = component.bind({ id: 42 }).path;
  assertEquals(url, "/items/42");
});

// =============================================================================
// Path Matching Tests
// =============================================================================

Deno.test("match() returns null for non-matching paths", () => {
  const component = hsxComponent("/users/:id", {
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  assertEquals(component.match("/posts/123"), null);
});

Deno.test("match() extracts single parameter", () => {
  const component = hsxComponent("/users/:id", {
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  assertEquals(component.match("/users/123"), { id: "123" });
});

Deno.test("match() extracts multiple parameters", () => {
  const component = hsxComponent("/users/:userId/posts/:postId", {
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  assertEquals(component.match("/users/42/posts/99"), {
    userId: "42",
    postId: "99",
  });
});

Deno.test("match() handles static paths", () => {
  const component = hsxComponent("/about", {
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  assertEquals(component.match("/about"), {});
  assertEquals(component.match("/other"), null);
});

// =============================================================================
// Error Handling Tests
// =============================================================================

Deno.test("handle() returns 500 for handler errors", async () => {
  const component = hsxComponent("/error", {
    handler: () => {
      throw new Error("Handler error");
    },
    render: () => jsx("div", {}),
  });

  const req = new Request("http://localhost/error");
  const res = await component.handle(req);

  assertEquals(res.status, 500);
  assertEquals(await res.text(), "Internal Server Error");
});

/** Runs the action and returns the first argument of each console.error call. */
async function loggedErrors(
  action: () => Promise<unknown>,
): Promise<unknown[]> {
  const logged: unknown[] = [];
  const original = console.error;
  console.error = (cause: unknown) => void logged.push(cause);
  try {
    await action();
  } finally {
    console.error = original;
  }
  return logged;
}

Deno.test("handle() logs an unexpected failure when no reporter is set", async () => {
  const failure = new Error("database is down");
  const component = hsxComponent("/unreported", {
    handler: () => {
      throw failure;
    },
    render: () => jsx("div", {}),
  });

  const logged = await loggedErrors(async () => {
    const res = await component.handle(
      new Request("http://localhost/unreported"),
    );
    assertEquals(res.status, 500);
    assertEquals(await res.text(), "Internal Server Error");
  });

  assertEquals(logged, [failure]);
});

Deno.test("handle() does not log an intended HTTP error", async () => {
  const component = hsxComponent("/missing", {
    handler: () => {
      throw new HsxHttpError(404, "Todo not found");
    },
    render: () => jsx("div", {}),
  });

  const logged = await loggedErrors(async () => {
    const res = await component.handle(new Request("http://localhost/missing"));
    assertEquals(res.status, 404);
    await res.text();
  });

  assertEquals(logged, []);
});

Deno.test("handle() reports raw failures only to an injected reporter", async () => {
  const failure = new Error("private handler detail");
  const reported: unknown[] = [];
  const component = hsxComponent("/reported-error", {
    handler: () => {
      throw failure;
    },
    render: () => jsx("div", {}),
    reportError: (cause) => {
      reported.push(cause);
      return new Promise<void>(() => {});
    },
  });

  const res = await component.handle(
    new Request("http://localhost/reported-error?secret=value"),
  );

  assertEquals(res.status, 500);
  assertEquals(await res.text(), "Internal Server Error");
  assertEquals(reported, [failure]);
});

Deno.test("the reporter gets the private cause of an intended failure", async () => {
  const cause = new Error("private database detail");
  const reported: unknown[] = [];
  const component = hsxComponent("/refused", {
    handler: () => {
      throw new HsxHttpError(503, "Try again later.", { cause });
    },
    render: () => jsx("div", {}),
    reportError: (error) => {
      reported.push(error);
    },
  });

  const res = await component.handle(new Request("http://localhost/refused"));

  assertEquals(await res.text(), "Try again later.");
  assertEquals(reported, [cause]);
});

Deno.test("component methods are an immutable construction snapshot", async () => {
  const configuredMethods: Array<"GET" | "POST" | "DELETE"> = ["GET"];
  const component = hsxComponent("/stable-methods", {
    methods: configuredMethods,
    handler: () => ({}),
    render: () => jsx("p", { children: "ok" }),
  });
  configuredMethods.push("DELETE");

  const response = await component.handle(
    new Request("http://localhost/stable-methods", { method: "DELETE" }),
  );

  assertEquals(component.methods, ["GET"]);
  assertEquals(response.status, 405);
  assertEquals(response.headers.get("allow"), "GET");
});

Deno.test("handle() returns 500 for render errors", async () => {
  const component = hsxComponent("/render-error", {
    handler: () => ({ value: "test" }),
    render: () => {
      throw new Error("Render error");
    },
  });

  const req = new Request("http://localhost/render-error");
  const res = await component.handle(req);

  assertEquals(res.status, 500);
});

Deno.test("handle() returns 500 for async handler errors", async () => {
  const component = hsxComponent("/async-error", {
    handler: async () => {
      await Promise.resolve();
      throw new Error("Async handler error");
    },
    render: () => jsx("div", {}),
  });

  const req = new Request("http://localhost/async-error");
  const res = await component.handle(req);

  assertEquals(res.status, 500);
});

Deno.test("handle() returns typed HTTP errors from handlers", async () => {
  const component = hsxComponent("/bad-input", {
    handler: () => {
      throw new HsxHttpError(400, "Invalid input", {
        body: "Bad Request",
        headers: { "x-error-kind": "validation" },
      });
    },
    render: () => jsx("div", {}),
  });

  const req = new Request("http://localhost/bad-input");
  const res = await component.handle(req);

  assertEquals(res.status, 400);
  assertEquals(res.headers.get("content-type"), "text/plain; charset=utf-8");
  assertEquals(res.headers.get("x-error-kind"), "validation");
  assertEquals(await res.text(), "Bad Request");
});

Deno.test("native GET uses the page response and varies both representations", async () => {
  const article = hsxComponent("/articles/:id", {
    handler: (_req, { id }) => ({ id }),
    status: 206,
    headers: { Vary: "Accept-Language", "HX-Trigger": "read" },
    render: ({ id }) => id,
    native: ({ id }) =>
      new Response(`Article ${id}`, {
        status: 203,
        headers: { Vary: "Cookie", "Cache-Control": "private" },
      }),
  });
  const get = (headers: HeadersInit) =>
    article.handle(new Request("http://localhost/articles/7", { headers }));
  const vary = (r: Response) =>
    r.headers.get("vary")?.toLowerCase().split(/,\s*/).sort();
  const page = await get({ "Sec-Fetch-Mode": "navigate" });
  assertEquals(page.status, 203);
  assertEquals(await page.text(), "Article 7");
  assertEquals(page.headers.get("cache-control"), "private");
  assertEquals(page.headers.get("hx-trigger"), null);
  assertEquals(vary(page), [
    "accept",
    "accept-language",
    "cookie",
    "hx-request",
    "hx-request-type",
    "sec-fetch-mode",
  ]);

  const fragment = await get({ Accept: "text/html", "Sec-Fetch-Mode": "cors" });
  assertEquals(fragment.status, 206);
  assertEquals(await fragment.text(), "7");
  assertEquals(fragment.headers.get("hx-trigger"), "read");
  assertEquals(vary(fragment), [
    "accept",
    "accept-language",
    "hx-request",
    "hx-request-type",
    "sec-fetch-mode",
  ]);
});

Deno.test("native falls back to explicit HTML requests outside HTMX", async () => {
  const view = hsxComponent("/view", {
    handler: () => ({}),
    render: () => "fragment",
    native: () => new Response("page"),
  });
  const read = async (headers: HeadersInit) =>
    await (await view.handle(new Request("http://localhost/view", { headers })))
      .text();
  assertEquals(
    await read({ Accept: "text/plain, Text/HTML; charset=utf-8" }),
    "page",
  );
  assertEquals(await read({ Accept: "text/html+xml, */*" }), "fragment");
  assertEquals(await read({ Accept: "text/html;q=0" }), "fragment");
  assertEquals(
    await read({
      Accept: "text/html",
      "HX-Request": "true",
      "HX-Request-Type": "partial",
    }),
    "fragment",
  );
});

Deno.test("native answers HTMX when HTMX replaces the whole body", async () => {
  const view = hsxComponent("/view", {
    handler: () => ({}),
    render: () => "fragment",
    native: () => new Response("page"),
  });
  const response = await view.handle(
    new Request("http://localhost/view", {
      headers: {
        "Sec-Fetch-Mode": "cors",
        "HX-Request": "true",
        "HX-Request-Type": "full",
      },
    }),
  );
  assertEquals(await response.text(), "page");
});

Deno.test("native POST redirects to the bound query after the origin check", async () => {
  const fields = formFields({ q: {} });
  const search = hsxComponent("/search", {
    methods: ["POST"],
    handler: (req) => req.text(),
    headers: { Vary: "*" },
    render: (q) => q,
    native: (q) => fields.link(route("/results").bind(), { q }),
  });
  const submit = (origin: string) =>
    search.handle(
      new Request("http://localhost/search", {
        method: "POST",
        headers: { origin, "Sec-Fetch-Mode": "navigate" },
        body: "A & B",
      }),
    );
  assertEquals((await submit("https://other.example")).status, 403);
  const response = await submit("http://localhost");
  assertEquals(response.status, 303);
  assertEquals(response.headers.get("location"), "/results?q=A+%26+B");
  assertEquals(response.headers.get("vary"), "*");
});

Deno.test("native refuses a route that points to another host", async () => {
  const causes: unknown[] = [];
  const view = hsxComponent("/view", {
    handler: () => ({}),
    render: () => "fragment",
    reportError: (cause) => {
      causes.push(cause);
    },
    native: () => route("//other.example/").bind(),
  });
  const response = await view.handle(
    new Request("http://localhost/view", {
      headers: { "Sec-Fetch-Mode": "navigate" },
    }),
  );
  assertEquals(response.status, 500);
  assertEquals(response.headers.get("location"), null);
  assertEquals(causes.length, 1);
});

Deno.test("the status callback and view use the same handler result", async () => {
  const component = hsxComponent("/article/:revision", {
    handler: (_req, { revision }) =>
      Promise.resolve({ saved: revision === "2" }),
    status: (props) => props.saved ? 200 : 409,
    render: ({ saved }) => jsx("p", { children: saved ? "Saved" : "Conflict" }),
  });

  const saved = await component.handle(
    new Request("http://localhost/article/2"),
  );
  assertEquals(saved.status, 200);
  assertEquals(await saved.text(), "<p>Saved</p>");

  const stale = await component.handle(
    new Request("http://localhost/article/1"),
  );
  assertEquals(stale.status, 409);
  assertEquals(await stale.text(), "<p>Conflict</p>");
});

Deno.test("a status callback before a parameterless handler infers null-body codes", async () => {
  for (const code of [204, 205, 304]) {
    const component = hsxComponent("/result", {
      status: (props) => props.code,
      handler: () => ({ code }),
      render: () => "Discard this text",
    });
    const response = await component.handle(
      new Request("http://localhost/result"),
    );
    assertEquals(response.status, code);
    assertEquals(response.body, null);
  }
});

Deno.test("an error in the status callback gives a generic 500", async () => {
  const failure = new Error("Private status error");
  const reported: unknown[] = [];
  const component = hsxComponent("/failure", {
    handler: () => ({}),
    status: () => {
      throw failure;
    },
    render: () => "Saved",
    reportError: (cause) => {
      reported.push(cause);
    },
  });

  const response = await component.handle(
    new Request("http://localhost/failure"),
  );
  assertEquals(response.status, 500);
  assertEquals(await response.text(), "Internal Server Error");
  assertEquals(reported, [failure]);
});

Deno.test("a 204 sends a browser form back to its page, and leaves other requests alone", async () => {
  const order = hsxComponent("/orders/:code", {
    methods: ["GET", "POST"],
    handler: (_req, { code }) => Number(code),
    status: (code) => code,
    headers: { "Set-Cookie": "step=2" },
    render: () => null,
  });
  const page = "https://shop.test/cart?step=2";
  const form = { "Sec-Fetch-Mode": "navigate", Referer: page };
  const send = (headers: Record<string, string>, code = 204, method = "POST") =>
    order.handle(
      new Request(`http://shop.test/orders/${code}`, { method, headers }),
    );

  const back = await send(form);
  assertEquals(back.status, 303);
  assertEquals(back.headers.get("location"), page);
  assertEquals(back.headers.get("set-cookie"), "step=2");

  const others: readonly Record<string, string>[] = [
    { "HX-Request": "true", "HX-Request-Type": "full", Referer: page },
    { "Sec-Fetch-Mode": "cors", Referer: page },
    { ...form, Referer: "https://other.test/cart" },
    { ...form, Referer: "" },
  ];
  for (const headers of others) {
    assertEquals((await send(headers)).status, 204);
  }
  assertEquals((await send(form, 204, "GET")).status, 204);
  assertEquals((await send(form, 422)).status, 422);
});

Deno.test("a component with status 204 answers 204 with no body", async () => {
  const component = hsxComponent("/done", {
    status: 204,
    handler: () => ({}),
    render: () => jsx("p", { children: "done" }),
  });

  const response = await component.handle(new Request("http://localhost/done"));

  assertEquals(response.status, 204);
  assertEquals(response.body, null);
});

Deno.test("an HsxHttpError with status 304 answers 304 with no body", async () => {
  const component = hsxComponent("/cached", {
    handler: () => {
      throw new HsxHttpError(304, "Not Modified");
    },
    render: () => jsx("p", {}),
  });

  const response = await component.handle(
    new Request("http://localhost/cached"),
  );

  assertEquals(response.status, 304);
  assertEquals(response.body, null);
});

Deno.test("handle() returns 404 for non-matching paths", async () => {
  const component = hsxComponent("/users/:id", {
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  const req = new Request("http://localhost/posts/123");
  const res = await component.handle(req);

  assertEquals(res.status, 404);
});

// =============================================================================
// Successful Handling Tests
// =============================================================================

Deno.test("handle() returns rendered HTML for matching paths", async () => {
  const component = hsxComponent("/greeting/:name", {
    handler: (_req, params) => ({ name: params.name }),
    render: ({ name }) => jsx("div", { children: `Hello, ${name}!` }),
  });

  const req = new Request("http://localhost/greeting/World");
  const res = await component.handle(req);

  assertEquals(res.status, 200);
  assertEquals(res.headers.get("content-type"), "text/html; charset=utf-8");
  assertEquals(await res.text(), "<div>Hello, World!</div>");
});

Deno.test("handle() preserves every HeadersInit form", async () => {
  const cases: readonly HeadersInit[] = [
    { "x-source": "record" },
    [["x-source", "tuples"]],
    new Headers({ "x-source": "headers" }),
  ];

  for (const headers of cases) {
    const component = hsxComponent("/headers", {
      headers,
      handler: () => ({}),
      render: () => "ok",
    });
    const response = await component.handle(
      new Request("http://localhost/headers"),
    );
    assertEquals(response.headers.has("x-source"), true);
    assertEquals(
      response.headers.get("content-type"),
      "text/html; charset=utf-8",
    );
  }
});

Deno.test("handle() works with async handlers", async () => {
  const component = hsxComponent("/async/:id", {
    handler: async (_req, params) => {
      await Promise.resolve();
      return { id: params.id };
    },
    render: ({ id }) => jsx("span", { children: `ID: ${id}` }),
  });

  const req = new Request("http://localhost/async/42");
  const res = await component.handle(req);

  assertEquals(res.status, 200);
  assertEquals(await res.text(), "<span>ID: 42</span>");
});

// =============================================================================
// HTTP Method Tests
// =============================================================================

Deno.test("component has correct default methods", () => {
  const component = hsxComponent("/test", {
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  assertEquals(component.methods, ["GET"]);
});

Deno.test("component has correct custom methods", () => {
  const component = hsxComponent("/test", {
    methods: ["GET", "POST", "DELETE"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  assertEquals(component.methods, ["GET", "POST", "DELETE"]);
});

Deno.test("methods array is frozen (immutable)", () => {
  const component = hsxComponent("/test", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  assertThrows(() => {
    (component.methods as string[]).push("POST");
  });
});

// =============================================================================
// Component Property Tests
// =============================================================================

Deno.test("component exposes path property", () => {
  const component = hsxComponent("/users/:id", {
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  assertEquals(component.path, "/users/:id");
});

Deno.test("component exposes Component render function", () => {
  const renderFn = ({ msg }: { msg: string }) => jsx("div", { children: msg });
  const component = hsxComponent("/test", {
    handler: () => ({ msg: "test" }),
    render: renderFn,
  });

  assertEquals(component.Component, renderFn);
});

// =============================================================================
// HTTP Method Enforcement Tests (Phase 1C)
// =============================================================================

Deno.test("handle() returns 405 for disallowed methods", async () => {
  const component = hsxComponent("/items", {
    methods: ["GET"],
    handler: () => ({ items: [] }),
    render: () => jsx("div", {}),
  });

  const req = new Request("http://localhost/items", { method: "POST" });
  const res = await component.handle(req);

  assertEquals(res.status, 405);
  assertEquals(await res.text(), "Method Not Allowed");
});

Deno.test("handle() answers HEAD like GET, without a body", async () => {
  const component = hsxComponent("/items/:id", {
    methods: ["GET"],
    status: 203,
    headers: { "x-items": "1" },
    handler: (req, { id }) => {
      if (id === "0") throw new HsxHttpError(404, "No such item");
      return { method: req.method };
    },
    render: ({ method }) => jsx("p", { children: method }),
  });
  const call = (id: string, method: string) =>
    component.handle(new Request(`http://localhost/items/${id}`, { method }));

  const get = await call("1", "GET");
  const head = await call("1", "HEAD");
  assertEquals(head.status, 203);
  assertEquals([...head.headers], [...get.headers]);
  assertEquals(head.body, null);
  assertEquals(await get.text(), "<p>GET</p>");
  assertEquals((await call("0", "HEAD")).status, 404);
});

Deno.test("handle() rejects HEAD for a component without GET", async () => {
  const component = hsxComponent("/items", {
    methods: ["POST"],
    handler: () => ({}),
    render: () => jsx("p", {}),
  });
  const res = await component.handle(
    new Request("http://localhost/items", { method: "HEAD" }),
  );
  assertEquals(res.status, 405);
});

Deno.test("handle() includes Allow header with permitted methods", async () => {
  const component = hsxComponent("/items", {
    methods: ["GET", "POST"],
    handler: () => ({ items: [] }),
    render: () => jsx("div", {}),
  });

  const req = new Request("http://localhost/items", { method: "DELETE" });
  const res = await component.handle(req);

  assertEquals(res.status, 405);
  assertEquals(res.headers.get("allow"), "GET, POST");
});

Deno.test("handle() allows matching method", async () => {
  const component = hsxComponent("/items", {
    methods: ["GET", "POST"],
    handler: () => ({ items: [] }),
    render: () => jsx("div", { children: "ok" }),
  });

  const req = new Request("http://localhost/items", { method: "POST" });
  const res = await component.handle(req);

  assertEquals(res.status, 200);
});

// =============================================================================
// Duplicate Path Parameter Tests (Phase 1E)
// =============================================================================

Deno.test("throws for duplicate path parameters", () => {
  assertThrows(
    () =>
      hsxComponent("/users/:id/related/:id", {
        handler: () => ({}),
        render: () => jsx("div", {}),
      }),
    Error,
    'Duplicate path parameter ":id"',
  );
});

Deno.test("allows different parameter names", () => {
  const component = hsxComponent("/users/:userId/posts/:postId", {
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  assertEquals(component.path, "/users/:userId/posts/:postId");
});

// =============================================================================
// Integration Test: Full Request/Response Cycle (Phase 2F)
// =============================================================================

Deno.test("handle() processes POST with FormData end-to-end", async () => {
  const component = hsxComponent("/todos", {
    methods: ["POST"],
    handler: async (req) => {
      const form = await req.formData();
      const text = String(form.get("text") ?? "");
      return { text };
    },
    render: ({ text }) => jsx("li", { children: text }),
  });

  const formData = new FormData();
  formData.set("text", "Buy groceries");

  const req = new Request("http://localhost/todos", {
    method: "POST",
    body: formData,
  });
  const res = await component.handle(req);

  assertEquals(res.status, 200);
  assertEquals(res.headers.get("content-type"), "text/html; charset=utf-8");
  assertEquals(await res.text(), "<li>Buy groceries</li>");
});

// JSON can spell the shape of an element. Only the JSX runtime may create one.
Deno.test("request JSON shaped like an element never becomes markup", async () => {
  const Note = hsxComponent("/note", {
    methods: ["POST"],
    handler: (req): Promise<{ text: string }> => req.json(),
    render: ({ text }) => jsx("p", { children: text }),
  });
  const script = { type: "script", props: { children: "alert(1)" } };

  for (
    const text of [script, [script], { tag: "page-renderable", tree: script }]
  ) {
    const response = await Note.handle(
      new Request("http://localhost/note", {
        method: "POST",
        body: JSON.stringify({ text }),
      }),
    );
    assertEquals((await response.text()).includes("<script"), false);
  }
});

// =============================================================================
// Dispatch Tests
// =============================================================================

const listTodos = hsxComponent("/todos", {
  handler: () => ({}),
  render: () => jsx("p", { children: "list" }),
});
const addTodo = hsxComponent("/todos", {
  methods: ["POST"],
  handler: () => ({}),
  render: () => jsx("p", { children: "added" }),
});
const showTodo = hsxComponent("/todos/:id", {
  handler: (_req, params) => params,
  render: ({ id }) => jsx("p", { children: `todo ${id}` }),
});
const todoComponents = [listTodos, addTodo, showTodo];

const dispatch = (method: string, path: string) =>
  serveComponents(
    todoComponents,
    new Request(`http://localhost${path}`, { method }),
  );

Deno.test("serveComponents() selects by path and method", async () => {
  const text = async (method: string, path: string) =>
    await (await dispatch(method, path))?.text();

  assertEquals(await text("GET", "/todos"), "<p>list</p>");
  assertEquals(await text("POST", "/todos"), "<p>added</p>");
  assertEquals(await text("GET", "/todos/7"), "<p>todo 7</p>");
});

Deno.test("a route beside the components can answer at once, also with an error page", async () => {
  const gone = {
    methods: ["GET"],
    match: (path: string) => path === "/old" ? {} : null,
    handle: () =>
      new Response("Gone", {
        status: 410,
        headers: { "content-type": "text/plain" },
      }),
  } as const;
  const page = await serveComponents(
    [...todoComponents, gone],
    new Request("http://localhost/old", {
      headers: { "Sec-Fetch-Mode": "navigate" },
    }),
    { errorPage: ({ message }) => render(jsx("h1", { children: message })) },
  );
  assertEquals([page?.status, await page?.text()], [410, "<h1>Gone</h1>"]);
});

Deno.test("a route beside the components can refuse a person with an HsxHttpError", async () => {
  const signIn = route("/sign-in").bind();
  const live = {
    methods: ["GET"],
    match: (path: string) => path === "/live" ? {} : null,
    handle: (): Response => {
      throw new HsxHttpError(401, "Sign in first.", { leave: signIn });
    },
  } as const;
  const get = (headers: HeadersInit) =>
    serveComponents([live], new Request("http://localhost/live", { headers }));

  const stream = await get({ accept: "text/event-stream" });
  assertEquals([stream?.status, await stream?.text()], [401, "Sign in first."]);
  const visit = await get({ "sec-fetch-mode": "navigate" });
  assertEquals([visit?.status, visit?.headers.get("location")], [
    303,
    "/sign-in",
  ]);

  // A defect stays a defect of the server.
  const broken = {
    ...live,
    handle: (): Response => {
      throw new Error("defect");
    },
  };
  await assertRejects(
    async () =>
      await serveComponents([broken], new Request("http://localhost/live")),
    Error,
    "defect",
  );
});

Deno.test("serveComponents() returns null when no path matches", () => {
  assertEquals(dispatch("GET", "/users"), null);
});

Deno.test("serveComponents() answers HEAD for a component that handles GET", async () => {
  const res = await dispatch("HEAD", "/todos");

  assertEquals(res?.status, 200);
  assertEquals(await res?.text(), "");
});

Deno.test("serveComponents() names each method of the path in a 405", async () => {
  const res = await dispatch("DELETE", "/todos");

  assertEquals(res?.status, 405);
  assertEquals(res?.headers.get("allow"), "GET, POST");
});

// =============================================================================
// Cross-origin Requests
// =============================================================================

Deno.test("handle() refuses a change from another origin", async () => {
  const partner = "https://partner.example";
  const evil = "https://evil.example";
  const status = async (
    method: "GET" | "POST" | "DELETE",
    headers: Record<string, string>,
  ): Promise<number> => {
    const component = hsxComponent("/items", {
      methods: ["GET", "POST", "DELETE"],
      allowedOrigins: [partner],
      handler: () => ({}),
      render: () => "done",
    });
    const response = await component.handle(
      new Request("http://app.example/items", { method, headers }),
    );
    await response.text();
    return response.status;
  };

  for (const method of ["POST", "DELETE"] as const) {
    const refused: Record<string, string>[] = [
      { origin: evil, "sec-fetch-site": "cross-site" },
      { origin: "http://other.app.example", "sec-fetch-site": "same-site" },
      { "sec-fetch-site": "cross-site" },
      { origin: evil },
      { origin: "null" },
    ];
    for (const headers of refused) {
      assertEquals(await status(method, headers), 403, JSON.stringify(headers));
    }
    const accepted: Record<string, string>[] = [
      // Not a browser.
      {},
      { origin: "http://app.example" },
      // A TLS proxy changes the scheme that the application sees.
      { origin: "https://app.example", "sec-fetch-site": "same-origin" },
      // A referrer policy can hide the origin of a page of the same site.
      { origin: "null", "sec-fetch-site": "same-origin" },
      { origin: partner, "sec-fetch-site": "cross-site" },
    ];
    for (const headers of accepted) {
      assertEquals(await status(method, headers), 200, JSON.stringify(headers));
    }
  }
  assertEquals(
    await status("GET", { origin: evil, "sec-fetch-site": "cross-site" }),
    200,
  );
});

// =============================================================================
// Conditional Requests (etag)
// =============================================================================

Deno.test("etag answers 304 on matching GET and HEAD without rendering", async () => {
  let rev = 1;
  let renderAllowed = true;
  const panel = hsxComponent("/panel", {
    headers: { Vary: "Accept-Language" },
    handler: () => ({ rev }),
    etag: (props) => props.rev,
    render: ({ rev }) => {
      if (!renderAllowed) throw new Error("render ran on 304");
      return jsx("p", { children: `rev ${rev}` });
    },
  });
  const call = (method: string, ifNoneMatch?: string) =>
    panel.handle(
      new Request("http://localhost/panel", {
        method,
        headers: ifNoneMatch === undefined
          ? {}
          : { "If-None-Match": ifNoneMatch },
      }),
    );

  const first = await call("GET");
  assertEquals(first.status, 200);
  assertEquals(await first.text(), "<p>rev 1</p>");
  const tag = first.headers.get("etag");
  assert(tag !== null);
  assertEquals(first.headers.get("cache-control"), "private, no-cache");
  assertEquals(first.headers.get("vary"), "Accept-Language");

  const strong = tag.replace(/^W\//, "");
  renderAllowed = false;
  for (
    const header of [
      tag,
      strong,
      `"other,1", ${tag}, W/"last"`,
    ]
  ) {
    for (const method of ["GET", "HEAD"]) {
      const hit = await call(method, header);
      assertEquals(hit.status, 304, `${method} ${header}`);
      assertEquals(hit.body, null);
      assertEquals(hit.headers.get("etag"), tag);
      assertEquals(hit.headers.get("cache-control"), "private, no-cache");
      assertEquals(hit.headers.get("vary"), "Accept-Language");
    }
  }

  renderAllowed = true;
  for (
    const miss of [
      " , \t ",
      'W/"other" , ',
      "invalid",
      'W/"unclosed',
      `${tag}extra`,
    ]
  ) {
    const res = await call("GET", miss);
    assertEquals(res.status, 200, miss);
    assertEquals(await res.text(), "<p>rev 1</p>");
  }

  rev = 2;
  const changed = await call("GET", tag);
  assertEquals(changed.status, 200);
  assertEquals(await changed.text(), "<p>rev 2</p>");
  assertNotEquals(changed.headers.get("etag"), tag);
});

Deno.test("etag applies only to 200 GET and HEAD responses with a defined value", async () => {
  const item = hsxComponent("/items/:state", {
    methods: ["GET", "POST"],
    handler: (_req, { state }) => state,
    status: (state) => state === "missing" ? 404 : 200,
    etag: (state) => state === "untagged" ? undefined : "v1",
    render: (state) => state,
  });
  const send = (method: string, state: string, tag = "") =>
    item.handle(
      new Request(`http://localhost/items/${state}`, {
        method,
        headers: { "If-None-Match": tag },
      }),
    );
  const tag = (await send("GET", "ready")).headers.get("etag") ?? "";
  assertEquals((await send("GET", "ready", tag)).status, 304);

  for (
    const [method, state, status] of [
      ["GET", "untagged", 200],
      ["GET", "missing", 404],
      ["POST", "ready", 200],
    ] as const
  ) {
    const response = await send(method, state, tag);
    assertEquals(response.status, status);
    assertEquals(await response.text(), state);
    assertEquals(response.headers.get("etag"), null);
    assertEquals(response.headers.get("cache-control"), null);
  }
});

Deno.test("etag separates fragment and native page tags and skips native redirects", async () => {
  let allowView = true;
  const view = hsxComponent("/matrix/:mode", {
    headers: {
      "Cache-Control": "private, max-age=0, must-revalidate",
      Vary: "Cookie",
    },
    handler: (_req, { mode }) => ({ redirect: mode === "go" }),
    etag: () => "rev-7",
    render: () => {
      if (!allowView) throw new Error("render ran on 304");
      return "fragment";
    },
    native: ({ redirect }) => {
      if (!allowView) throw new Error("native ran on 304");
      return redirect ? route("/target").bind() : new Response("page");
    },
  });
  const varyOf = (res: Response) =>
    res.headers.get("vary")?.toLowerCase().split(/,\s*/).sort();
  const ask = (path: string, navigate: boolean, ifNoneMatch?: string) => {
    const headers = new Headers({
      "Sec-Fetch-Mode": navigate ? "navigate" : "cors",
    });
    if (!navigate) headers.set("HX-Request", "true");
    if (ifNoneMatch !== undefined) headers.set("If-None-Match", ifNoneMatch);
    return view.handle(new Request(`http://localhost${path}`, { headers }));
  };

  const fragment = await ask("/matrix/show", false);
  assertEquals(fragment.status, 200);
  assertEquals(await fragment.text(), "fragment");
  const fragmentTag = fragment.headers.get("etag");
  assert(fragmentTag !== null);
  assertEquals(
    fragment.headers.get("cache-control"),
    "private, max-age=0, must-revalidate",
  );

  // Chrome sends the cached fragment tag when opening the URL directly.
  const page = await ask("/matrix/show", true, fragmentTag);
  assertEquals(page.status, 200);
  assertEquals(await page.text(), "page");
  const pageTag = page.headers.get("etag");
  assert(pageTag !== null);
  assertNotEquals(pageTag, fragmentTag);
  assertEquals(page.headers.get("cache-control"), "private, no-cache");

  // Each representation only matches its own tag.
  assertEquals((await ask("/matrix/show", false, pageTag)).status, 200);
  allowView = false;
  const page304 = await ask("/matrix/show", true, pageTag);
  assertEquals(page304.status, 304);
  assertEquals(page304.body, null);
  assertEquals(page304.headers.get("etag"), pageTag);
  assertEquals(page304.headers.get("cache-control"), "private, no-cache");
  assertEquals(varyOf(page304), varyOf(page));

  const frag304 = await ask("/matrix/show", false, fragmentTag);
  assertEquals(frag304.status, 304);
  assertEquals(
    frag304.headers.get("cache-control"),
    "private, max-age=0, must-revalidate",
  );
  assertEquals(varyOf(frag304), varyOf(fragment));

  allowView = true;
  const redirected = await ask("/matrix/go", true);
  assertEquals(redirected.status, 303);
  assertEquals(redirected.headers.get("etag"), null);
});

Deno.test("etag of an earlier process never matches", async () => {
  const boot = async (process: string) => {
    const { hsxComponent } = await import(`./hsx-component.ts?${process}`);
    return hsxComponent("/boot", {
      handler: () => 7,
      etag: (revision: number) => revision,
      render: (revision: number) => String(revision),
    });
  };
  const before = await (await boot("before")).handle(
    new Request("http://localhost/boot"),
  );
  const tag = before.headers.get("etag");
  assert(tag);
  const after = await (await boot("after")).handle(
    new Request("http://localhost/boot", { headers: { "If-None-Match": tag } }),
  );
  assertEquals(after.status, 200);
});

Deno.test("etag keeps valid distinct headers for arbitrary characters and long values", async () => {
  const values: ReadonlyArray<string | number> = [
    "",
    7,
    "7",
    'quote " and \\ slash',
    "comma, space, and\ttab",
    "line\r\nbreak\0nul",
    "emoji 🚀 café",
    "\ud800",
    "\ud801",
    "\ufffd",
    "x".repeat(100_000),
  ];
  let current: string | number = "";
  const raw = hsxComponent("/raw", {
    handler: () => current,
    etag: (v) => v,
    render: () => "ok",
  });

  const seen = new Set<string>();
  for (const value of values) {
    current = value;
    const res = await raw.handle(new Request("http://localhost/raw"));
    assertEquals(res.status, 200);
    const tag = res.headers.get("etag");
    assert(tag !== null);
    assert(/^(?:W\/)?"[\x21\x23-\x7e]+"$/.test(tag), tag);
    assert(tag.length < 128, tag);
    assert(!seen.has(tag), `duplicate tag ${tag}`);
    seen.add(tag);

    const hit = await raw.handle(
      new Request("http://localhost/raw", {
        headers: { "If-None-Match": tag },
      }),
    );
    assertEquals(hit.status, 304);
  }
});
