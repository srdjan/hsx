import { assert, assertEquals } from "@std/assert";
import { formFields } from "./components.ts";
import { renderHtml } from "./mod.ts";

const task = formFields({
  text: { required: true, description: "The task to add." },
  state: { choices: ["open", "closed"] },
  note: {},
});

function checkFieldOptions(): void {
  // @ts-expect-error A typo must not silently make the field optional.
  formFields({ text: { description: "The task to add.", require: true } });
}
void checkFieldOptions;

Deno.test("formFields renders native attributes without tool metadata", () => {
  assertEquals(
    renderHtml(<input {...task.attrs.text} />),
    '<input name="text" required>',
  );
  assertEquals(
    renderHtml(<select {...task.attrs.state} />),
    '<select name="state"></select>',
  );
});

Deno.test("formFields preserves submitted text and omits absent fields", () => {
  const body = new FormData();
  body.set("text", "  Plan  ");
  body.set("note", "");
  const result = task.parse(body);
  assert(result.ok);
  assertEquals({ ...result.value }, { text: "  Plan  ", note: "" });
});

Deno.test("formFields reads optional names without inherited values", () => {
  const fields = formFields({ constructor: {}, toString: {} });
  const absent = fields.parse(new URLSearchParams());
  assert(absent.ok);
  assertEquals(Object.keys(absent.value), []);
  assertEquals(absent.value.constructor, undefined);
  assertEquals(absent.value.toString, undefined);
  const given = fields.parse(new URLSearchParams("constructor=A&toString=B"));
  assert(given.ok);
  assertEquals(given.value.constructor, "A");
  assertEquals(given.value.toString, "B");
});

Deno.test("formFields infers required text and optional literal choices", () => {
  const result = task.parse(new URLSearchParams("text=Fix&state=closed"));
  assert(result.ok);
  const values: { text: string; state?: "open" | "closed"; note?: string } =
    result.value;
  assertEquals({ ...values }, { text: "Fix", state: "closed" });
});

Deno.test("formFields identifies the invalid field and reason", () => {
  const cases = [
    ["", { tag: "missing", field: "text" }],
    ["text=", { tag: "empty", field: "text" }],
    ["text=a&text=b", { tag: "duplicate", field: "text" }],
    ["text=a&state=other", { tag: "choice", field: "state" }],
    ["text=a&extra=b", { tag: "unknown", field: "extra" }],
  ] as const;
  for (const [query, error] of cases) {
    assertEquals(task.parse(new URLSearchParams(query)), { ok: false, error });
  }
});

Deno.test("formFields rejects a file instead of converting it to text", () => {
  const body = new FormData();
  body.append("text", new File(["Plan"], "task.txt"));
  assertEquals(task.parse(body), {
    ok: false,
    error: { tag: "file", field: "text" },
  });
});
