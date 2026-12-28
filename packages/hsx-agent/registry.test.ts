import { assert, assertEquals, assertThrows } from "@std/assert";
import { formFields, hsxComponent } from "@srdjan/hsx";
import { createAgentRegistry } from "./registry.ts";
import { toRequest } from "./request-build.ts";

function componentWithSchema(
  name: string,
  schema: Record<string, unknown>,
) {
  return hsxComponent(`/${name}`, {
    methods: ["POST"],
    agentName: name,
    describe: `Run ${name}.`,
    input: { schema },
    handler: () => ({}),
    render: () => "ok",
  });
}

Deno.test("agent registry discovers tools and validates their arguments", () => {
  const registry = createAgentRegistry([
    componentWithSchema("add_todo", {
      type: "object",
      properties: { text: { type: "string" } },
      required: ["text"],
      additionalProperties: false,
    }),
  ]);

  assertEquals(registry.tools.map((tool) => tool.name), ["add_todo"]);
  assertEquals(registry.resolve("add_todo", { text: "milk" }).tag, "ready");
  assertEquals(
    registry.resolve("add_todo", { text: 42 }).tag,
    "invalid_arguments",
  );
  assertEquals(
    registry.resolve("add_todo", { text: "milk", extra: true }).tag,
    "invalid_arguments",
  );
  for (const args of [null, [], "not an object"]) {
    assertEquals(registry.resolve("add_todo", args).tag, "invalid_arguments");
  }
});

Deno.test("the registry refuses a row that the form refuses too", () => {
  const { resolve } = createAgentRegistry([
    componentWithSchema(
      "add_invoice",
      formFields({ lines: { rows: { text: {}, unit: {} }, max: 2 } }).schema,
    ),
  ]);
  const tagOf = (...lines: unknown[]) => resolve("add_invoice", { lines }).tag;
  assertEquals(tagOf({ text: "Ink" }, { text: "Pen", unit: "box" }), "ready");
  assertEquals(tagOf(), "ready");
  // A row without a column has no form field, so it would disappear.
  for (const row of [{}, "Ink", { text: 2 }, { txt: "Ink" }]) {
    assertEquals(tagOf(row), "invalid_arguments");
  }
  assertEquals(
    tagOf({ text: "1" }, { text: "2" }, { text: "3" }),
    "invalid_arguments",
  );
});

Deno.test("the registry and the submitted form share the same field rules", async () => {
  const fields = formFields({
    title: { required: true, description: "The issue title." },
    state: { choices: ["open", "closed"] },
  });
  const issue = hsxComponent("/issues", {
    methods: ["POST"],
    agentName: "add_issue",
    describe: "Add an issue.",
    input: fields,
    handler: () => ({}),
    render: () => "ok",
  });
  const registry = createAgentRegistry([issue]);
  assertEquals(registry.tools[0].parameters.properties, {
    title: { type: "string", description: "The issue title.", minLength: 1 },
    state: { type: "string", enum: ["open", "closed"] },
  });

  const invalid = [
    {},
    { title: "" },
    { title: 42 },
    { title: "Fix", extra: true },
    { title: "Fix", state: "pending" },
  ];
  for (const args of invalid) {
    assertEquals(registry.resolve("add_issue", args).tag, "invalid_arguments");
  }
  assertEquals(registry.resolve("add_issue", { title: "Fix" }).tag, "ready");

  const tool = registry.resolve("add_issue", { title: "A + B", state: "open" });
  assert(tool.tag === "ready");
  const source = new Request("https://app.example.test/agent");
  const req = toRequest(tool.component, tool.args, source);
  assertEquals(fields.parse(await req.formData()), {
    ok: true,
    value: { title: "A + B", state: "open" },
  });
});

Deno.test("agent registry ignores components that do not advertise an agent tool", () => {
  const httpOnly = {
    agentName: "invalid tool name",
    handler: () => ({}),
    render: () => "plain",
  };
  const registry = createAgentRegistry([
    hsxComponent("/plain", httpOnly),
    hsxComponent("/description-only", { ...httpOnly, describe: "HTTP only." }),
    hsxComponent("/input-only", { ...httpOnly, input: { schema: {} } }),
    componentWithSchema("real_tool", { type: "object" }),
  ]);

  assertEquals(registry.tools.map((tool) => tool.name), ["real_tool"]);
  assertEquals(registry.resolve("get_plain", {}), {
    tag: "unknown_tool",
    name: "get_plain",
  });
});

Deno.test("agent registry does not coerce, default, or remove arguments", () => {
  const args: Record<string, unknown> = { count: "2", extra: true };
  const registry = createAgentRegistry([
    componentWithSchema("count", {
      type: "object",
      properties: {
        count: { type: "number" },
        label: { type: "string", default: "items" },
      },
      required: ["count"],
      additionalProperties: false,
    }),
  ]);

  assertEquals(registry.resolve("count", args).tag, "invalid_arguments");
  assertEquals(args, { count: "2", extra: true });
});

Deno.test("agent registry ignores inherited properties during validation", () => {
  const registry = createAgentRegistry([
    componentWithSchema("own_values", {
      type: "object",
      properties: { text: { type: "string" } },
      required: ["text"],
    }),
  ]);
  const inherited = Object.create({ text: "prototype value" });

  assertEquals(registry.resolve("own_values", inherited), {
    tag: "invalid_arguments",
    name: "own_values",
  });
});

Deno.test("agent registry rejects duplicate names at construction", () => {
  assertThrows(
    () =>
      createAgentRegistry([
        componentWithSchema("duplicate", { type: "object" }),
        componentWithSchema("duplicate", { type: "object" }),
      ]),
    Error,
    "Duplicate agent tool name: duplicate",
  );
});

Deno.test("agent registry rejects invalid or unsupported schemas at construction", () => {
  assertThrows(
    () =>
      createAgentRegistry([componentWithSchema("invalid", { type: "wat" })]),
    Error,
    "Invalid schema for agent tool invalid",
  );
  assertThrows(
    () =>
      createAgentRegistry([
        componentWithSchema("unsupported", {
          type: "object",
          unsupportedKeyword: true,
        }),
      ]),
    Error,
    "Invalid schema for agent tool unsupported",
  );
});

Deno.test("agent registry accepts format and example as annotations", () => {
  const registry = createAgentRegistry([
    componentWithSchema("invite", {
      type: "object",
      properties: {
        email: { type: "string", format: "email", example: "ada@example.com" },
      },
    }),
  ]);

  assertEquals(registry.resolve("invite", { email: "ada" }).tag, "ready");
  assertEquals(
    registry.resolve("invite", { email: 1 }).tag,
    "invalid_arguments",
  );
});
