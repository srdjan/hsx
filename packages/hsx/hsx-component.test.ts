/**
 * Unit tests for HSX Component functionality.
 * Focus on URL building, parameter validation, and error handling.
 *
 * Run with: deno test --allow-read packages/hsx/hsx-component.test.ts
 */

import { assertEquals, assertThrows } from "@std/assert";
import { formFields } from "./components.ts";
import {
  hsxComponent,
  HsxHttpError,
  serveComponents,
} from "./hsx-component.ts";
import { route } from "./hsx-types.ts";
import { jsx } from "./jsx-runtime.ts";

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
