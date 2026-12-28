/**
 * Tests for toRequest: turning AI tool-call arguments into a real Request
 * that drives the component's own handle().
 */

import { assertEquals, assertThrows } from "@std/assert";
import { hsxComponent } from "@srdjan/hsx";
import { formFields } from "@srdjan/hsx/components";
import { toRequest } from "./request-build.ts";

const sourceRequest = () =>
  new Request("https://app.example.test/agent/stream", {
    headers: {
      authorization: "Bearer secret",
      cookie: "session=secret",
    },
  });

Deno.test("toRequest form-encodes body fields for POST and builds the URL", async () => {
  const AddTodo = hsxComponent("/todos", {
    methods: ["POST"],
    describe: "Add a todo.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  });

  const req = toRequest(AddTodo, { text: "milk" }, sourceRequest());

  assertEquals(req.method, "POST");
  assertEquals(new URL(req.url).pathname, "/todos");
  const form = await req.formData();
  assertEquals(form.get("text"), "milk");
});

Deno.test("toRequest places path params in the URL and other fields in the body", async () => {
  const ToggleTodo = hsxComponent("/todos/:id/toggle", {
    methods: ["POST"],
    describe: "Toggle a todo.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  });

  const req = toRequest(
    ToggleTodo,
    { id: "42", done: true },
    sourceRequest(),
  );

  assertEquals(new URL(req.url).pathname, "/todos/42/toggle");
  const form = await req.formData();
  assertEquals(form.get("done"), "true");
  assertEquals(form.get("id"), null); // id was consumed by the path
});

Deno.test("toRequest uses the route grammar for non-identifier parameter names", async () => {
  const UpdateUser = hsxComponent("/users/:user-id/:123", {
    methods: ["POST"],
    describe: "Update a user.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  });

  const req = toRequest(
    UpdateUser,
    { "user-id": "ada", "123": 7, enabled: true },
    sourceRequest(),
  );

  assertEquals(new URL(req.url).pathname, "/users/ada/7");
  const form = await req.formData();
  assertEquals(form.get("enabled"), "true");
  assertEquals(form.get("user-id"), null);
  assertEquals(form.get("123"), null);
});

Deno.test("toRequest appends fields as query params for GET (no body)", () => {
  const Search = hsxComponent("/search", {
    methods: ["GET"],
    describe: "Search the catalog.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  });

  const req = toRequest(Search, { q: "hello world" }, sourceRequest());

  assertEquals(req.method, "GET");
  const url = new URL(req.url);
  assertEquals(url.pathname, "/search");
  assertEquals(url.searchParams.get("q"), "hello world");
  assertEquals(req.body, null);
});

Deno.test("toRequest uses the source origin without forwarding credentials", () => {
  const Inspect = hsxComponent("/inspect", {
    methods: ["POST"],
    describe: "Inspect a request.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  });

  const req = toRequest(Inspect, {}, sourceRequest());

  assertEquals(new URL(req.url).origin, "https://app.example.test");
  assertEquals(req.headers.get("authorization"), null);
  assertEquals(req.headers.get("cookie"), null);
});

// HTMX sends DELETE with query params, not a body (`usesQueryParams =
// /GET|DELETE/`). The agent must match, or a DELETE handler that reads
// url.searchParams sees nothing when the agent calls it.
Deno.test("toRequest appends fields as query params for DELETE (no body)", () => {
  const RemoveTodo = hsxComponent("/todos/:id", {
    methods: ["DELETE"],
    describe: "Remove a todo.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  });

  const req = toRequest(
    RemoveTodo,
    { id: "42", reason: "done with it" },
    sourceRequest(),
  );

  assertEquals(req.method, "DELETE");
  const url = new URL(req.url);
  assertEquals(url.pathname, "/todos/42");
  assertEquals(url.searchParams.get("reason"), "done with it");
  assertEquals(url.searchParams.get("id"), null); // consumed by the path
  assertEquals(req.body, null);
});

// QUERY is a read, but HTMX excludes it from the query-param verbs, so it
// carries a body like a mutation does.
Deno.test("toRequest form-encodes body fields for QUERY", async () => {
  const Search = hsxComponent("/search", {
    methods: ["QUERY"],
    describe: "Search with a structured filter.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  });

  const req = toRequest(Search, { filter: "tag:urgent" }, sourceRequest());

  assertEquals(req.method, "QUERY");
  const form = await req.formData();
  assertEquals(form.get("filter"), "tag:urgent");
});

Deno.test("toRequest JSON-encodes structured body fields", async () => {
  const SaveFilter = hsxComponent("/filters", {
    methods: ["POST"],
    describe: "Save a structured filter.",
    input: {
      schema: {
        properties: { rules: { type: "array", items: { type: "object" } } },
      },
    },
    handler: () => ({}),
    render: () => "ok",
  });

  const req = toRequest(
    SaveFilter,
    { filter: { tags: ["urgent", "today"] }, rules: [{ text: "Paper" }] },
    sourceRequest(),
  );

  const form = await req.formData();
  assertEquals(form.get("filter"), '{"tags":["urgent","today"]}');
  assertEquals(form.get("rules"), '{"text":"Paper"}');
});

Deno.test("toRequest sends an array as one field per item, as a form does", async () => {
  const options = {
    describe: "Tag todos.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  };
  const args = { tags: ["urgent", 2], none: [] };

  const post = toRequest(
    hsxComponent("/tags", { ...options, methods: ["POST"] }),
    args,
    sourceRequest(),
  );
  const form = await post.formData();
  assertEquals(form.getAll("tags"), ["urgent", "2"]);
  assertEquals(form.has("none"), false);

  const get = toRequest(
    hsxComponent("/tags", { ...options, methods: ["GET"] }),
    args,
    sourceRequest(),
  );
  assertEquals(new URL(get.url).search, "?tags=urgent&tags=2");
});

Deno.test("toRequest expands only declared rows into indexed form fields", async () => {
  const Invoice = hsxComponent("/invoices", {
    methods: ["POST"],
    describe: "Create an invoice.",
    input: formFields({
      customer: { required: true },
      lines: { rows: { text: {}, quantity: {} }, max: 2 },
    }),
    handler: () => ({}),
    render: () => "ok",
  });
  const req = toRequest(Invoice, {
    customer: "A & B",
    lines: [{ text: "Ink", quantity: "2" }, { text: "Pen", quantity: "1" }],
  }, sourceRequest());
  assertEquals([...(await req.formData())], [
    ["customer", "A & B"],
    ["lines.0.text", "Ink"],
    ["lines.0.quantity", "2"],
    ["lines.1.text", "Pen"],
    ["lines.1.quantity", "1"],
  ]);
});

Deno.test("toRequest rejects non-scalar path parameters", () => {
  const ShowTodo = hsxComponent("/todos/:id", {
    methods: ["GET"],
    describe: "Show a todo.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  });

  assertThrows(
    () => toRequest(ShowTodo, { id: true }, sourceRequest()),
    TypeError,
    'Path parameter "id" must be a string or number',
  );
});

Deno.test("toRequest forwards explicit options.signal across GET, DELETE, QUERY, and POST without inheriting sourceRequest.signal", () => {
  const methods = ["GET", "DELETE", "QUERY", "POST"] as const;
  for (const method of methods) {
    const component = hsxComponent("/signal-test", {
      methods: [method],
      describe: "Signal forwarding check.",
      input: { schema: {} },
      handler: () => ({}),
      render: () => "ok",
    });

    // 1. Pre-aborted explicit signal
    const preController = new AbortController();
    const preReason = new DOMException("already aborted", "AbortError");
    preController.abort(preReason);
    const preReq = toRequest(
      component,
      { note: "hi" },
      sourceRequest(),
      { signal: preController.signal },
    );
    assertEquals(preReq.signal.aborted, true);
    assertEquals(
      (preReq.signal.reason as DOMException).name,
      "AbortError",
    );
    assertEquals(
      (preReq.signal.reason as DOMException).message,
      "already aborted",
    );

    // 2. Post-aborted explicit signal
    const postController = new AbortController();
    const postReq = toRequest(
      component,
      { note: "hi" },
      sourceRequest(),
      { signal: postController.signal },
    );
    assertEquals(postReq.signal.aborted, false);
    const postReason = new DOMException("later abort", "TimeoutError");
    postController.abort(postReason);
    assertEquals(postReq.signal.aborted, true);
    assertEquals(
      (postReq.signal.reason as DOMException).name,
      "TimeoutError",
    );
    assertEquals(
      (postReq.signal.reason as DOMException).message,
      "later abort",
    );

    // 3. Omitting options.signal never inherits sourceRequest.signal
    const sourceController = new AbortController();
    const abortedSource = new Request("https://app.example.test/genui/stream", {
      signal: sourceController.signal,
    });
    const isolatedReq = toRequest(component, { note: "hi" }, abortedSource);
    sourceController.abort(new DOMException("client left", "AbortError"));
    assertEquals(abortedSource.signal.aborted, true);
    assertEquals(isolatedReq.signal.aborted, false);
  }
});

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

Deno.test("toRequest preserves params and fields across 500 seeded cases", async () => {
  const rng = mulberry32(0x5eed_c18c);
  const pick = <T>(items: readonly T[]): T =>
    items[Math.floor(rng() * items.length)];

  const methods = ["GET", "DELETE", "QUERY", "POST"] as const;
  const queryMethods = new Set<string>(["GET", "DELETE"]);
  const paramAlphabet = [
    "a",
    "b",
    "0",
    "/",
    "?",
    "#",
    "&",
    "%",
    " ",
    "+",
    "=",
    "é",
    "日本語",
    "🚀",
    "a/b?c#d&e%f",
    "../x",
    "100% done",
  ];
  const fieldValues = [
    "",
    "plain",
    "a+b=c&d#e?f/g%h",
    "hello world",
    "café ☕",
    "漢字",
    "emoji 🎯",
    "line1\nline2",
    "100%",
  ];

  const makeToken = (alphabet: readonly string[], maxLen: number): string => {
    const count = 1 + Math.floor(rng() * maxLen);
    let out = "";
    for (let i = 0; i < count; i++) out += pick(alphabet);
    return out;
  };

  for (let i = 0; i < 500; i++) {
    const method = pick(methods);
    const id = makeToken(paramAlphabet, 3);
    const slug = makeToken(paramAlphabet, 2);

    const args: Record<string, unknown> = { id, slug };
    const expectedEntries: Array<[string, string]> = [];

    const fieldCount = Math.floor(rng() * 4);
    for (let f = 0; f < fieldCount; f++) {
      const key = `f${f}`;
      const shape = Math.floor(rng() * 5);
      if (shape === 0) {
        const val = pick(fieldValues);
        args[key] = val;
        expectedEntries.push([key, val]);
      } else if (shape === 1) {
        const val = Math.floor(rng() * 10_000) - 5_000;
        args[key] = val;
        expectedEntries.push([key, String(val)]);
      } else if (shape === 2) {
        const val = rng() < 0.5;
        args[key] = val;
        expectedEntries.push([key, String(val)]);
      } else if (shape === 3) {
        const len = Math.floor(rng() * 4);
        const list: Array<string | number | boolean> = [];
        for (let k = 0; k < len; k++) {
          const item = k % 3 === 0
            ? pick(fieldValues)
            : k % 3 === 1
            ? Math.floor(rng() * 100)
            : rng() < 0.5;
          list.push(item);
          expectedEntries.push([key, String(item)]);
        }
        args[key] = list;
      } else {
        const obj = { nested: pick(fieldValues), n: Math.floor(rng() * 50) };
        args[key] = obj;
        expectedEntries.push([key, JSON.stringify(obj)]);
      }
    }

    let observed:
      | {
        params: Record<string, string>;
        entries: Array<[string, string]>;
        hadBody: boolean;
      }
      | undefined;

    const component = hsxComponent("/items/:id/seg/:slug", {
      methods: [method],
      describe: "Round-trip property probe.",
      input: { schema: {} },
      async handler(req, params) {
        if (queryMethods.has(method)) {
          const url = new URL(req.url);
          observed = {
            params: { ...params },
            entries: [...url.searchParams.entries()],
            hadBody: req.body !== null,
          };
        } else {
          const form = await req.formData();
          const entries: Array<[string, string]> = [];
          for (const [k, v] of form.entries()) {
            entries.push([k, String(v)]);
          }
          observed = {
            params: { ...params },
            entries,
            hadBody: req.body !== null,
          };
        }
        return {};
      },
      render: () => "ok",
    });

    const req = toRequest(component, args, sourceRequest());
    const res = await component.handle(req);
    assertEquals(
      res.status,
      200,
      `case ${i} (${method}): id=${id} slug=${slug}`,
    );
    assertEquals(
      observed?.params,
      { id, slug },
      `case ${i} (${method}): params mismatch`,
    );
    assertEquals(
      observed?.entries,
      expectedEntries,
      `case ${i} (${method}): fields mismatch`,
    );
    assertEquals(
      observed?.hadBody,
      !queryMethods.has(method),
      `case ${i} (${method}): body presence mismatch`,
    );
  }
});
