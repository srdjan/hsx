import { assert, assertEquals } from "@std/assert";
import { formFields } from "./components.ts";
import { id, renderHtml, route } from "./mod.ts";

const task = formFields({
  text: { required: true, description: "The task to add." },
  state: { choices: ["open", "closed"] },
  note: {},
});

function checkFieldOptions(
  filters: { text: string } | { text: string; staet: "open" },
  optional: { text: string } | { text: string; constructor: number },
): void {
  // @ts-expect-error A typo must not silently make the field optional.
  formFields({ text: { description: "The task to add.", require: true } });

  const list = route("/tasks").bind();
  // @ts-expect-error The query requires text.
  task.link(list, { state: "open" });
  // @ts-expect-error The state must be a declared choice.
  task.link(list, { text: "Plan", state: "pending" });
  const typo = { text: "Plan", staet: "open" };
  // @ts-expect-error Even a variable must use only declared names.
  task.link(list, typo);
  // @ts-expect-error A misspelled field in one branch must not disappear.
  task.link(list, filters);
  const fields = formFields({ text: { required: true }, constructor: {} });
  // @ts-expect-error A supplied optional field must still be text.
  fields.link(list, optional);
  // @ts-expect-error A raw URL has no bound route identity.
  task.link("/tasks", { text: "Plan" });
}
void checkFieldOptions;

Deno.test("field links encode the declared query once for both anchor URLs", () => {
  const base = route("/teams/:team/tasks").bind({ team: "A/B" });
  const link = task.link(base, { note: "", state: "open", text: "é +&" });
  const template: "/teams/:team/tasks" = link.template;
  assertEquals(template, "/teams/:team/tasks");
  assertEquals(link.query, "text=%C3%A9+%2B%26&state=open&note=");
  assertEquals(
    renderHtml(<a get={link}>Tasks</a>),
    '<a hx-get="/teams/A%2FB/tasks?text=%C3%A9+%2B%26&amp;state=open&amp;note=" href="/teams/A%2FB/tasks?text=%C3%A9+%2B%26&amp;state=open&amp;note=">Tasks</a>',
  );
  assertEquals(base.path, "/teams/A%2FB/tasks");
});

Deno.test("field links replace the query and leave the fragment intact", () => {
  const fields = formFields({ q: {}, constructor: {} });
  const base = route("/list?old=1#view?x#tab").bind();
  assertEquals(
    fields.link(base, { q: "today" }).path,
    "/list?q=today#view?x#tab",
  );
  const cleared = fields.link(base, { q: undefined });
  assertEquals(cleared.path, "/list#view?x#tab");
  assertEquals(cleared.query, "");
  assertEquals(
    fields.link(route("/list#view?x").bind(), {}).path,
    "/list#view?x",
  );
  assertEquals(
    fields.link(route("#results").bind(), { q: "C++" }).path,
    "?q=C%2B%2B#results",
  );
});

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

Deno.test("review links each error and focuses the first declared invalid field", () => {
  const data = new URLSearchParams("state=closed&text=&note=private");
  const result = task.review(data, {
    keep: ["state"],
    check: {
      state: (state) => `Cannot use ${state satisfies "open" | "closed"}`,
    },
  });
  assert(!result.ok);
  assertEquals(result.error.unexpected, false);
  const { text, state, note } = result.error.fields;
  assertEquals(text.issue, { tag: "empty" });
  assertEquals(text.attrs(id("task-text-error")), {
    "aria-invalid": "true",
    "aria-describedby": "task-text-error",
    autoFocus: true,
  });
  assertEquals(state.issue, { tag: "invalid", message: "Cannot use closed" });
  assertEquals(state.value, "closed");
  assertEquals(state.attrs(id("task-state-error")), {
    "aria-invalid": "true",
    "aria-describedby": "task-state-error",
  });
  assertEquals(note.value, undefined);
  assertEquals(note.attrs(id("task-note-error")), {});
});

Deno.test("review discards ambiguous inputs and parse still reports the first error", () => {
  const body = new FormData();
  body.append("extra", "private");
  body.append("text", "A");
  body.append("text", "B");
  body.append("state", "other");
  body.append("state", "open");
  body.append("state", "closed");
  body.append("note", new File(["Plan"], "task.txt"));
  assertEquals(task.parse(body), {
    ok: false,
    error: { tag: "unknown", field: "extra" },
  });
  const result = task.review(body, { keep: ["text", "state", "note"] });
  assert(!result.ok);
  assertEquals(result.error.unexpected, true);
  assertEquals(Object.keys(result.error.fields), ["text", "state", "note"]);
  const { text, state, note } = result.error.fields;
  assertEquals(text.issue, { tag: "duplicate" });
  assertEquals(state.issue, { tag: "choice" });
  assertEquals(note.issue, { tag: "file" });
  assertEquals(text.value, undefined);
  assertEquals(state.value, undefined);
  assertEquals(note.value, undefined);
});

Deno.test("review keeps no values by default and preserves selected text exactly", () => {
  const data = new URLSearchParams("text=+Plan+&state=bad&note=");
  const hidden = task.review(data);
  assert(!hidden.ok);
  assertEquals(hidden.error.fields.text.value, undefined);
  const shown = task.review(data, { keep: ["text", "note"] });
  assert(!shown.ok);
  assertEquals(shown.error.fields.text.value, " Plan ");
  assertEquals(shown.error.fields.note.value, "");
});

Deno.test("review treats prototype names as fields, never as inherited checks", () => {
  const fields = formFields({
    ["__proto__"]: { required: true },
    constructor: {},
    toString: {},
  });
  const result = fields.review(new URLSearchParams("toString=A"), {
    keep: ["toString"],
    check: { ["__proto__"]: (value) => value.trim() },
  });
  assert(!result.ok);
  assertEquals(result.error.fields.__proto__.issue, { tag: "missing" });
  assertEquals(result.error.fields.constructor.issue, undefined);
  assertEquals(result.error.fields.toString.issue, undefined);
  assertEquals(result.error.fields.toString.value, "A");
});

Deno.test("review returns all typed values on success regardless of retention", () => {
  const result = task.review(new URLSearchParams("text=Plan&state=open"));
  assert(result.ok);
  const values: { text: string; state?: "open" | "closed" } = result.value;
  assertEquals({ ...values }, { text: "Plan", state: "open" });
});
