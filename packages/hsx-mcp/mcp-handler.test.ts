/**
 * Tests for the MCP HTTP layer: full Request -> Response, no network.
 */

import { assertEquals, assertStringIncludes, assertThrows } from "@std/assert";
import { hsxComponent } from "@srdjan/hsx";
import { type AgentToolInvoker, toRequest } from "@srdjan/hsx-agent/registry";
import { jsx } from "hsx/jsx-runtime";
import { createMcpHandler } from "./mcp-handler.ts";
import packageManifest from "./deno.json" with { type: "json" };
import type { McpHandlerOptions } from "./types.ts";

function makeAddTodo(store: string[]) {
  return hsxComponent("/todos", {
    methods: ["POST"],
    describe: "Add a todo item.",
    input: {
      schema: {
        type: "object",
        properties: { text: { type: "string" } },
        required: ["text"],
      },
    },
    async handler(req) {
      const form = await req.formData();
      store.push(String(form.get("text")));
      return { todos: [...store] };
    },
    render: ({ todos }: { todos: string[] }) =>
      jsx("ul", {
        id: "todo-list",
        children: todos.map((t) => jsx("li", { children: t })),
      }),
  });
}

function post(
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request("http://localhost:8000/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function rpc(id: number, method: string, params?: Record<string, unknown>) {
  return { jsonrpc: "2.0", id, method, ...(params ? { params } : {}) };
}

const invokeTool: AgentToolInvoker = ({ args, component, sourceRequest }) =>
  component.handle(toRequest(component, args, sourceRequest));

function createTestMcpHandler(
  options: Omit<McpHandlerOptions, "invokeTool"> & {
    readonly invokeTool?: AgentToolInvoker;
  },
) {
  return createMcpHandler({ invokeTool, ...options });
}

Deno.test("handle returns null for non-mcp paths", () => {
  const mcp = createTestMcpHandler({ components: [] });
  assertEquals(
    mcp.handle(new Request("http://localhost:8000/other")),
    null,
  );
});

Deno.test("authorize failures stay private and cannot be blocked by reporters", async () => {
  const failure = new Error("private authorization backend detail");
  const reported: unknown[] = [];
  const mcp = createTestMcpHandler({
    components: [],
    authorize: () => Promise.reject(failure),
    reportError: (cause) => {
      reported.push(cause);
      return new Promise<void>(() => {});
    },
  });

  const response = await mcp.handle(post(rpc(1, "ping")))!;
  const body = await response.text();

  assertEquals(response.status, 500);
  assertEquals(JSON.parse(body), {
    jsonrpc: "2.0",
    id: null,
    error: { code: -32603, message: "Internal error" },
  });
  assertEquals(body.includes(failure.message), false);
  assertEquals(reported, [failure]);
});

Deno.test("createMcpHandler rejects an invalid schema at construction", () => {
  const Invalid = hsxComponent("/invalid", {
    methods: ["POST"],
    describe: "Invalid tool.",
    input: { schema: { type: "not-a-json-schema-type" } },
    handler: () => ({}),
    render: () => "ok",
  });

  assertThrows(
    () => createTestMcpHandler({ components: [Invalid] }),
    TypeError,
    "Invalid schema for agent tool post_invalid",
  );
});

Deno.test("createMcpHandler rejects a non-object tool schema", () => {
  const Invalid = hsxComponent("/invalid-root", {
    methods: ["POST"],
    describe: "Invalid tool root.",
    input: { schema: { type: "string" } },
    handler: () => ({}),
    render: () => "ok",
  });

  assertThrows(
    () => createTestMcpHandler({ components: [Invalid] }),
    TypeError,
    "Agent tool post_invalid-root schema must have an object root",
  );
});

Deno.test("createMcpHandler rejects an async validation schema", () => {
  const Invalid = hsxComponent("/invalid-async", {
    methods: ["POST"],
    describe: "Invalid async tool schema.",
    input: {
      schema: {
        $async: true,
        type: "object",
        properties: { count: { type: "number" } },
        required: ["count"],
      },
    },
    handler: () => ({}),
    render: () => "ok",
  });

  assertThrows(
    () => createTestMcpHandler({ components: [Invalid] }),
    TypeError,
    "Agent tool post_invalid-async schema must validate synchronously",
  );
});

Deno.test("POST initialize answers 200 with a JSON envelope", async () => {
  const mcp = createTestMcpHandler({ components: [makeAddTodo([])] });
  const res = await mcp.handle(post(rpc(0, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "test", version: "0" },
  })))!;

  assertEquals(res.status, 200);
  assertStringIncludes(
    res.headers.get("content-type") ?? "",
    "application/json",
  );
  const envelope = await res.json();
  assertEquals(envelope.jsonrpc, "2.0");
  assertEquals(envelope.id, 0);
  assertEquals(envelope.result.protocolVersion, "2025-06-18");
  assertEquals(envelope.result.serverInfo.version, packageManifest.version);
});

Deno.test("supported MCP protocol headers pass through the public HTTP boundary", async () => {
  const mcp = createTestMcpHandler({ components: [] });

  for (const version of ["2025-11-25", "2025-06-18", "2025-03-26"]) {
    const res = await mcp.handle(
      post(rpc(1, "ping"), { "mcp-protocol-version": version }),
    )!;
    assertEquals(res.status, 200);
  }
});

Deno.test("missing MCP protocol header defaults to 2025-03-26", async () => {
  const mcp = createTestMcpHandler({ components: [] });
  const res = await mcp.handle(post(rpc(1, "ping")))!;

  assertEquals(res.status, 200);
});

Deno.test("invalid or unsupported MCP protocol headers reject before effects", async () => {
  const store: string[] = [];
  let invocations = 0;
  const mcp = createTestMcpHandler({
    components: [makeAddTodo(store)],
    invokeTool: (invocation) => {
      invocations++;
      return invokeTool(invocation);
    },
  });

  for (const version of ["not-a-version", "2026-07-28"]) {
    const res = await mcp.handle(
      post(
        rpc(1, "tools/call", {
          name: "post_todos",
          arguments: { text: version },
        }),
        { "mcp-protocol-version": version },
      ),
    )!;
    assertEquals(res.status, 400);
    const envelope = await res.json();
    assertEquals(envelope.error, {
      code: -32600,
      message: "Unsupported MCP protocol version",
      data: {
        requested: version,
        supported: ["2025-11-25", "2025-06-18", "2025-03-26"],
      },
    });
  }
  assertEquals(invocations, 0);
  assertEquals(store, []);
});

Deno.test("notifications get 202 with an empty body", async () => {
  const mcp = createTestMcpHandler({ components: [] });
  const res = await mcp.handle(
    post({ jsonrpc: "2.0", method: "notifications/initialized" }),
  )!;
  assertEquals(res.status, 202);
  assertEquals(await res.text(), "");
});

Deno.test("GET and DELETE get 405 with Allow: POST", async () => {
  const mcp = createTestMcpHandler({ components: [] });
  for (const method of ["GET", "DELETE"]) {
    const res = await mcp.handle(
      new Request("http://localhost:8000/mcp", { method }),
    )!;
    assertEquals(res.status, 405);
    assertEquals(res.headers.get("allow"), "POST");
  }
});

Deno.test("malformed JSON gets 400 with a parse error envelope", async () => {
  const mcp = createTestMcpHandler({ components: [] });
  const res = await mcp.handle(post("{nope"))!;
  assertEquals(res.status, 400);
  const envelope = await res.json();
  assertEquals(envelope.error.code, -32700);
  assertEquals(envelope.id, null);
});

Deno.test("batch arrays are rejected with -32600", async () => {
  const mcp = createTestMcpHandler({ components: [] });
  const res = await mcp.handle(post([rpc(1, "ping")]))!;
  assertEquals(res.status, 400);
  const envelope = await res.json();
  assertEquals(envelope.error.code, -32600);
});

Deno.test("authorize: false blocks before any component runs", async () => {
  const store: string[] = [];
  const mcp = createTestMcpHandler({
    components: [makeAddTodo(store)],
    authorize: () => false,
  });
  const res = await mcp.handle(post(rpc(1, "tools/call", {
    name: "post_todos",
    arguments: { text: "milk" },
  })))!;

  assertEquals(res.status, 401);
  assertEquals(res.headers.get("www-authenticate"), "Bearer");
  assertEquals(store, []);
});

Deno.test("bearerToken accepts the matching header and rejects others", async () => {
  const mcp = createTestMcpHandler({
    components: [],
    bearerToken: "s3cret",
  });

  const ok = await mcp.handle(
    post(rpc(1, "ping"), { authorization: "Bearer s3cret" }),
  )!;
  assertEquals(ok.status, 200);

  const rejected: Record<string, string>[] = [
    {},
    { authorization: "Bearer wrong" },
    { authorization: "Bearer s3cre" },
    { authorization: "Bearer s3cret2" },
    { authorization: "Basic s3cret" },
  ];
  for (const headers of rejected) {
    const res = await mcp.handle(post(rpc(1, "ping"), headers))!;
    assertEquals(res.status, 401);
  }
});

Deno.test("an explicitly missing bearer token fails closed", () => {
  assertThrows(
    () =>
      createTestMcpHandler({
        components: [],
        bearerToken: undefined,
      }),
    Error,
    "bearerToken must be a non-empty string",
  );
});

Deno.test("authorize and bearerToken together throw at creation", () => {
  assertThrows(
    () =>
      createTestMcpHandler({
        components: [],
        authorize: () => true,
        bearerToken: "x",
      }),
    Error,
    "not both",
  );
});

Deno.test("cross-origin browser requests are rejected, allow-listed pass", async () => {
  const mcp = createTestMcpHandler({
    components: [],
    allowedOrigins: ["http://trusted.example"],
  });

  const evil = await mcp.handle(
    post(rpc(1, "ping"), { origin: "http://evil.example" }),
  )!;
  assertEquals(evil.status, 403);

  const sameHost = await mcp.handle(
    post(rpc(1, "ping"), { origin: "http://localhost:8000" }),
  )!;
  assertEquals(sameHost.status, 200);

  const wrongScheme = await mcp.handle(
    post(rpc(1, "ping"), { origin: "https://localhost:8000" }),
  )!;
  assertEquals(wrongScheme.status, 403);

  const trusted = await mcp.handle(
    post(rpc(1, "ping"), { origin: "http://trusted.example" }),
  )!;
  assertEquals(trusted.status, 200);
});

// A rebound DNS name reaches a local server with a Host and an Origin that agree,
// so agreement alone proves nothing unless the host is a loopback name.
Deno.test("a matching browser origin needs a loopback host or authorization", async () => {
  const store: string[] = [];
  const call = (origin: string, headers: Record<string, string> = {}) =>
    new Request(`${origin}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", origin, ...headers },
      body: JSON.stringify(rpc(1, "tools/call", {
        name: "post_todos",
        arguments: { text: "milk" },
      })),
    });
  const components = [makeAddTodo(store)];
  const open = createTestMcpHandler({ components });

  const rebound = await open.handle(call("http://evil.example:8000"))!;
  assertEquals(rebound.status, 403);
  assertEquals(store, []);

  for (
    const origin of [
      "http://localhost:8000",
      "http://127.0.0.1:8000",
      "http://[::1]:8000",
    ]
  ) {
    assertEquals((await open.handle(call(origin))!).status, 200);
  }

  const site = "https://app.example";
  const listed = createTestMcpHandler({ components, allowedOrigins: [site] });
  assertEquals((await listed.handle(call(site))!).status, 200);
  const authorized = createTestMcpHandler({ components, bearerToken: "t" });
  const response = authorized.handle(
    call(site, { authorization: "Bearer t" }),
  )!;
  assertEquals((await response).status, 200);
});

Deno.test("initialize -> tools/list -> tools/call works statelessly", async () => {
  const store: string[] = [];
  const mcp = createTestMcpHandler({ components: [makeAddTodo(store)] });

  const init = await mcp.handle(post(rpc(0, "initialize", {
    protocolVersion: "2025-06-18",
  })))!;
  assertEquals(init.status, 200);
  assertEquals(init.headers.get("mcp-session-id"), null);

  const list = await mcp.handle(post(rpc(1, "tools/list")))!;
  const tools = (await list.json()).result.tools;
  assertEquals(tools.map((t: { name: string }) => t.name), ["post_todos"]);

  const call = await mcp.handle(post(rpc(2, "tools/call", {
    name: "post_todos",
    arguments: { text: "milk" },
  })))!;
  const result = (await call.json()).result;
  assertEquals(store, ["milk"]);
  assertStringIncludes(result.content[0].text, "<li>milk</li>");
});

Deno.test("tools/call through toRequest ignores native navigation headers", async () => {
  const list = hsxComponent("/items", {
    describe: "List items.",
    input: { schema: { type: "object" } },
    handler: () => ({}),
    render: () => "fragment",
    native: () => new Response("page"),
  });
  const mcp = createTestMcpHandler({ components: [list] });
  const call = await mcp.handle(post(
    rpc(1, "tools/call", { name: "get_items", arguments: {} }),
    { "Sec-Fetch-Mode": "navigate", Accept: "text/html" },
  ))!;
  assertEquals(
    (await call.json()).result.content[0].text,
    "HTTP 200\nfragment",
  );
});

Deno.test("a custom basePath mounts where asked", async () => {
  const mcp = createTestMcpHandler({
    components: [],
    basePath: "/agent/mcp/",
  });
  assertEquals(
    mcp.handle(new Request("http://localhost:8000/mcp", { method: "POST" })),
    null,
  );
  const res = await mcp.handle(
    new Request("http://localhost:8000/agent/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(rpc(1, "ping")),
    }),
  )!;
  assertEquals(res.status, 200);
});

Deno.test("invalid tool arguments return isError before invoking effects", async () => {
  const store: string[] = [];
  let invocations = 0;
  const mcp = createTestMcpHandler({
    components: [makeAddTodo(store)],
    invokeTool: (invocation) => {
      invocations++;
      return invokeTool(invocation);
    },
  });

  const res = await mcp.handle(post(rpc(1, "tools/call", {
    name: "post_todos",
    arguments: { text: 42 },
  })))!;
  const result = (await res.json()).result;

  assertEquals(res.status, 200);
  assertEquals(result.isError, true);
  assertEquals(result.content, [{
    type: "text",
    text: "Tool arguments are invalid.",
  }]);
  assertEquals(invocations, 0);
  assertEquals(store, []);
});

Deno.test("a failed tool call is logged when no reporter is set", async () => {
  const failure = new Error("database is down");
  const mcp = createTestMcpHandler({
    components: [makeAddTodo([])],
    invokeTool: () => Promise.reject(failure),
  });

  const logged: unknown[] = [];
  const original = console.error;
  console.error = (cause: unknown) => void logged.push(cause);
  try {
    const res = await mcp.handle(post(rpc(1, "tools/call", {
      name: "post_todos",
      arguments: { text: "milk" },
    })))!;
    await res.text();
  } finally {
    console.error = original;
  }

  assertEquals(logged, [failure]);
});

Deno.test("invoker denial returns generic isError and reports only the cause", async () => {
  const store: string[] = [];
  const denied = new Error("tenant may not mutate todos");
  const reported: unknown[] = [];
  const mcp = createTestMcpHandler({
    components: [makeAddTodo(store)],
    invokeTool: () => Promise.reject(denied),
    reportError: (cause) => {
      reported.push(cause);
      return Promise.reject(new Error("reporter failed"));
    },
  });

  const res = await mcp.handle(post(rpc(1, "tools/call", {
    name: "post_todos",
    arguments: { text: "milk" },
  })))!;
  const result = (await res.json()).result;

  assertEquals(result.isError, true);
  assertEquals(result.content, [{ type: "text", text: "Tool call failed." }]);
  assertEquals(store, []);
  assertEquals(reported, [denied]);
});

Deno.test("MCP passes the originating request to the tool invoker", async () => {
  let sourceRequest: Request | undefined;
  const mcp = createTestMcpHandler({
    components: [makeAddTodo([])],
    invokeTool: (invocation) => {
      sourceRequest = invocation.sourceRequest;
      return invokeTool(invocation);
    },
  });
  const request = post(
    rpc(1, "tools/call", {
      name: "post_todos",
      arguments: { text: "milk" },
    }),
    { authorization: "Bearer source-secret" },
  );

  await mcp.handle(request)!;

  assertEquals(sourceRequest, request);
});

// The body arrives as a stream with no usable Content-Length, so only the bytes
// that are read can bound it.
Deno.test("a body above maxBodyBytes gets 413 and runs no tool", async () => {
  const store: string[] = [];
  const call = (text: string) =>
    JSON.stringify(
      rpc(1, "tools/call", { name: "post_todos", arguments: { text } }),
    );
  const atLimit = call("x".repeat(20));
  const mcp = createTestMcpHandler({
    components: [makeAddTodo(store)],
    maxBodyBytes: atLimit.length,
  });
  const streamed = (body: string) =>
    new Request("http://localhost:8000/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", "content-length": "1" },
      body: new Blob([body]).stream(),
    });

  const rejected = await mcp.handle(streamed(call("x".repeat(21))))!;

  assertEquals(rejected.status, 413);
  assertEquals(await rejected.json(), {
    jsonrpc: "2.0",
    id: null,
    error: { code: -32600, message: "Request body is too large." },
  });
  assertEquals(store, []);

  const accepted = await mcp.handle(streamed(atLimit))!;
  await accepted.text();

  assertEquals(accepted.status, 200);
  assertEquals(store, ["x".repeat(20)]);
});

Deno.test("createMcpHandler rejects an invalid maxBodyBytes", () => {
  for (const maxBodyBytes of [0, -1, 1.5, Number.NaN]) {
    assertThrows(
      () => createTestMcpHandler({ components: [], maxBodyBytes }),
      TypeError,
      "maxBodyBytes",
    );
  }
});

Deno.test("tools/call of a component with a preview writes nothing and gives no approval", async () => {
  const store = ["milk", "eggs"];
  const responses: string[] = [];
  const ClearAll = hsxComponent("/todos/clear", {
    methods: ["POST"],
    describe: "Remove all todos.",
    input: { schema: { type: "object", properties: {} } },
    preview: {
      plan: () => store.length,
      view: (count) =>
        jsx("button", { type: "submit", children: `Remove ${count} todos` }),
    },
    handler: () => {
      store.splice(0, store.length);
      return {};
    },
    render: () => jsx("p", { children: "Removed" }),
  });
  const mcp = createTestMcpHandler({
    components: [ClearAll],
    // The application sees the form, and can show it to a person.
    invokeTool: async (invocation) => {
      const response = await invokeTool(invocation);
      responses.push(await response.clone().text());
      return response;
    },
  });
  const call = async (args: Record<string, unknown>) =>
    (await (await mcp.handle(post(rpc(1, "tools/call", {
      name: "post_todos_clear",
      arguments: args,
    })))!).json()).result;

  const first = await call({});
  const token = /name="hsx-approval" value="([^"]+)"/.exec(responses[0])?.[1];
  assertEquals(typeof token, "string");
  assertEquals(first.isError, undefined);
  assertStringIncludes(first.content[0].text, "HTTP 202");
  assertStringIncludes(first.content[0].text, "Remove 2 todos");
  assertStringIncludes(first.content[0].text, "A person must approve");
  assertEquals(JSON.stringify(first).includes("hsxa."), false);

  // Also a client that has the approval cannot send it as an argument.
  const second = await call({ "hsx-approval": token });
  assertEquals(second, {
    content: [{ type: "text", text: "Tool arguments are invalid." }],
    isError: true,
  });
  assertEquals(responses.length, 1);
  assertEquals(store, ["milk", "eggs"]);
});
