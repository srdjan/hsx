/**
 * Unit tests for the agent descriptor on HSX Components.
 *
 * A component becomes agent-callable only when it declares both `describe`
 * and `input`. Agent adapters compile the derived descriptor into their
 * shared tool registry.
 *
 * Run with: deno test --allow-read packages/hsx/hsx-component-agent.test.ts
 */

import { assertEquals, assertExists, assertThrows } from "@std/assert";
import { hsxComponent, serveComponents } from "./hsx-component.ts";
import { jsx } from "./jsx-runtime.ts";

const objectSchema = {
  type: "object",
  properties: { text: { type: "string" } },
  required: ["text"],
} as const;

Deno.test("agent descriptor is present when describe and input are both set", () => {
  const AddTodo = hsxComponent("/todos", {
    methods: ["POST"],
    describe: "Add a new todo item.",
    input: { schema: objectSchema },
    handler: () => ({}),
    render: () => jsx("ul", {}),
  });

  assertExists(AddTodo.agent);
  assertEquals(AddTodo.agent.name, "post_todos");
  assertEquals(AddTodo.agent.description, "Add a new todo item.");
  assertEquals(AddTodo.agent.method, "POST");
  assertEquals(AddTodo.agent.schema, objectSchema);
});

Deno.test("agent descriptor is absent for a plain component (backward compat)", () => {
  const Plain = hsxComponent("/todos", {
    methods: ["POST"],
    handler: () => ({}),
    render: () => jsx("ul", {}),
  });

  assertEquals(Plain.agent, undefined);
});

Deno.test("agent descriptor requires both describe and input, not just one", () => {
  const onlyDescribe = hsxComponent("/todos", {
    methods: ["POST"],
    describe: "Add a todo",
    handler: () => ({}),
    render: () => jsx("ul", {}),
  });
  const onlyInput = hsxComponent("/todos", {
    methods: ["POST"],
    input: { schema: objectSchema },
    handler: () => ({}),
    render: () => jsx("ul", {}),
  });

  assertEquals(onlyDescribe.agent, undefined);
  assertEquals(onlyInput.agent, undefined);
});

Deno.test("agent name slugs path params and defaults the method to GET", () => {
  const GetUser = hsxComponent("/users/:id", {
    describe: "Fetch a user by id.",
    input: { schema: { type: "object" } },
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  assertEquals(GetUser.agent?.name, "get_users_id");
  assertEquals(GetUser.agent?.method, "GET");
});

Deno.test("agent method picks the first non-GET method when several are allowed", () => {
  const TodoList = hsxComponent("/todos", {
    methods: ["GET", "POST"],
    describe: "Manage todos.",
    input: { schema: objectSchema },
    handler: () => ({}),
    render: () => jsx("ul", {}),
  });

  assertEquals(TodoList.agent?.method, "POST");
});

Deno.test("agentName overrides the derived tool name", () => {
  const AddTodo = hsxComponent("/todos", {
    methods: ["POST"],
    agentName: "add_todo",
    describe: "Add a todo.",
    input: { schema: objectSchema },
    handler: () => ({}),
    render: () => jsx("ul", {}),
  });

  assertEquals(AddTodo.agent?.name, "add_todo");
});

Deno.test("invalid agent names reject descriptor access while HTTP routes still work", async () => {
  for (
    const [path, agentName] of [
      ...["", "bad name", "bad.name", "bad\nname", "x".repeat(65)].map(
        (name) => ["/todos", name] as const,
      ),
      [`/${"segment".repeat(10)}`, undefined] as const,
    ]
  ) {
    const component = hsxComponent(path, {
      agentName,
      describe: "Manage todos.",
      input: { schema: objectSchema },
      handler: () => ({}),
      render: () => "ok",
    });
    const response = await serveComponents(
      [component],
      new Request(`http://localhost${path}`),
    );
    assertExists(response);
    assertEquals(response.status, 200);
    assertEquals(await response.text(), "ok");
    assertThrows(() => component.agent, TypeError, "Invalid agent name");
  }
});

// QUERY is a read, so it must not be picked as the mutation an agent invokes.
Deno.test("agent method skips QUERY in favour of the real mutation", () => {
  const Search = hsxComponent("/search", {
    methods: ["QUERY", "POST"],
    describe: "Search or save.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  });
  assertEquals(Search.agent?.method, "POST");
});

Deno.test("agent method falls back to the first read when all are reads", () => {
  const Search = hsxComponent("/search", {
    methods: ["GET", "QUERY"],
    describe: "Search only.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  });
  assertEquals(Search.agent?.method, "GET");
});
