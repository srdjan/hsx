import { assert, assertEquals } from "@std/assert";
import { formFields, once } from "./components.ts";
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

const invoice = formFields({
  customer: { required: true },
  lines: {
    rows: { quantity: { required: true }, unit: { choices: ["g", "kg"] } },
    max: 2,
  },
});

function checkColumns(): void {
  // @ts-expect-error The key belongs to the row.
  formFields({ lines: { rows: { key: {} }, max: 1 } });
  // @ts-expect-error The column option is required.
  formFields({ lines: { rows: { text: { require: true } }, max: 1 } });
  // @ts-expect-error Only declared columns have attributes.
  void invoice.attrs.lines("a").quanity;
  // @ts-expect-error Only declared columns can have checks.
  invoice.review(new FormData(), { check: { lines: { quanity: () => "" } } });
  const sent = invoice.parse(new FormData());
  if (sent.ok) {
    const line: { key: string; quantity: string; unit?: "g" | "kg" } =
      sent.value.lines[0];
    // @ts-expect-error Only declared columns have values.
    void sent.value.lines[0].quanity;
    // @ts-expect-error Rows cannot be put in a link.
    invoice.link(route("/").bind(), { customer: "Ana", lines: [line] });
  }
}
void checkColumns;

Deno.test("formFields reads keyed rows in submission order", () => {
  const sent = invoice.review(
    new URLSearchParams("customer=Ana&lines.9.quantity=4&lines.2.quantity=1"),
  );
  assert(sent.ok);
  assertEquals(sent.value.customer, "Ana");
  assertEquals({ ...sent.value.lines[0] }, { key: "9", quantity: "4" });
  assertEquals({ ...sent.value.lines[1] }, { key: "2", quantity: "1" });
});

Deno.test("row controls use the stable key and accept the once field", () => {
  assertEquals(invoice.attrs.lines("A_2-").quantity, {
    name: "lines.A_2-.quantity",
    required: true,
  });
  const form = new FormData();
  const key = once().field();
  form.set(key.name, key.value);
  form.set("customer", "Ana");
  form.set("lines.A_2-.quantity", "3");
  form.set("lines.A_2-.unit", "kg");
  const sent = invoice.parse(form);
  assert(sent.ok);
  assertEquals({ ...sent.value.lines[0] }, {
    key: "A_2-",
    quantity: "3",
    unit: "kg",
  });
  assertEquals(
    invoice.link(route("/").bind(), { customer: "Ana" }).query,
    "customer=Ana",
  );
});

Deno.test("row feedback keeps text and focuses the first invalid control", () => {
  const form = new URLSearchParams(
    "lines.z.unit=kg&lines.a.quantity=&lines.z.quantity=+x+&customer=Ana",
  );
  const sent = invoice.review(form, {
    keep: ["lines"],
    check: {
      lines: { quantity: (v) => v === " x " ? "Use digits" : undefined },
    },
  });
  assert(!sent.ok);
  const [first, second] = sent.error.fields.lines;
  assertEquals(sent.error.fields.customer.value, undefined);
  assertEquals(first.key, "z");
  assertEquals(first.fields.unit.value, "kg");
  assertEquals(first.fields.quantity.value, " x ");
  assertEquals(first.fields.quantity.issue, {
    tag: "invalid",
    message: "Use digits",
  });
  assertEquals(first.fields.quantity.attrs(id("z-error")), {
    "aria-invalid": "true",
    "aria-describedby": "z-error",
    autoFocus: true,
  });
  assertEquals(second.key, "a");
  assertEquals(second.fields.quantity.issue, { tag: "empty" });
  assertEquals(
    second.fields.quantity.attrs(id("a-error")).autoFocus,
    undefined,
  );
  form.delete("customer");
  const missing = invoice.review(form);
  assert(!missing.ok);
  assertEquals(
    missing.error.fields.customer.attrs(id("customer")).autoFocus,
    true,
  );
  assertEquals(
    missing.error.fields.lines[1].fields.quantity.attrs(id("q")).autoFocus,
    undefined,
  );
  // Without `keep`, no text comes back to the page.
  assertEquals(missing.error.fields.lines[0].fields.unit.value, undefined);

  const extra = invoice.review(
    new URLSearchParams("customer=Ana&lines.a.quantity=1&lines.a.other=x"),
  );
  assertEquals(!extra.ok && extra.error.unexpected, true);
});

Deno.test("row errors identify the key and column and enforce max", () => {
  const cases = [
    ["lines..quantity=2", { field: "lines..quantity", tag: "unknown" }],
    ["lines.a!.quantity=2", { field: "lines.a!.quantity", tag: "unknown" }],
    [
      "lines.12345678901234567890123456789012345678901234567890123456789012345.quantity=2",
      {
        field:
          "lines.12345678901234567890123456789012345678901234567890123456789012345.quantity",
        tag: "unknown",
      },
    ],
    ["lines.a.other=1", { field: "lines.a.other", tag: "unknown" }],
    ["lines.a.unit=g", { field: "lines.a.quantity", tag: "missing" }],
    ["lines.a.unit=m", { field: "lines.a.unit", tag: "choice" }],
    ["lines.a.quantity=1&lines.a.quantity=2", {
      field: "lines.a.quantity",
      tag: "duplicate",
    }],
    ["lines.a.quantity=1&lines.b.quantity=2&lines.c.quantity=3", {
      field: "lines.c.quantity",
      tag: "unknown",
    }],
  ] as const;
  for (const [query, error] of cases) {
    const form = new URLSearchParams(query);
    form.set("customer", "Ana");
    assertEquals(invoice.parse(form), { ok: false, error });
    assertEquals(invoice.review(form).ok, false);
  }
});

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

Deno.test("an optional choice without a selection is absent", () => {
  // A select with <option value="">All</option> sends an empty value.
  const result = task.parse(new URLSearchParams("text=Fix&state="));
  assert(result.ok);
  assertEquals({ ...result.value }, { text: "Fix" });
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

const stay = formFields({
  to: { required: true },
  from: { required: true },
  nights: { rows: { last: {}, first: {} }, max: 3 },
});
const isDay = (value: string) =>
  /^\d{4}-\d\d-\d\d$/.test(value) ? undefined : "Enter a day.";
const order = (last: string, first?: string) =>
  isDay(last) ??
    (first !== undefined && last < first ? "Too early." : undefined);

function checkOtherValues(): void {
  stay.review(new FormData(), {
    check: {
      // @ts-expect-error Another field can be missing or invalid.
      to: (_to, { from }) => from.trim(),
      // @ts-expect-error A check of a row gets the values of that row only.
      nights: { last: (_last, { from }) => from },
    },
  });
}
void checkOtherValues;

Deno.test("review: a check compares its value with the other valid values, in each order of the fields", () => {
  const review = (query: string) => {
    const sent = stay.review(new URLSearchParams(query), {
      check: {
        to: (to, { from }) => order(to, from),
        from: isDay,
        nights: {
          last: (last, { first }) => order(last, first),
          first: isDay,
        },
      },
    });
    return sent.ok ? undefined : {
      to: sent.error.fields.to.issue,
      from: sent.error.fields.from.issue,
      nights: sent.error.fields.nights.map((row) => row.fields.last.issue),
    };
  };
  const early = { tag: "invalid", message: "Too early." } as const;

  assertEquals(review("from=2027-01-05&to=2027-01-07"), undefined);
  // The field `to` comes before `from` in the declaration and in the request.
  assertEquals(review("to=2027-01-04&from=2027-01-05"), {
    to: early,
    from: undefined,
    nights: [],
  });
  assertEquals(review("from=2027-01-05&to=2027-01-04")?.to, early);
  // A value that breaks a field rule is not compared.
  assertEquals(
    review("to=2027-01-04&from=2027-01-05&from=2027-01-06"),
    { to: undefined, from: { tag: "duplicate" }, nights: [] },
  );
  assertEquals(review("to=2027-01-04&from="), {
    to: undefined,
    from: { tag: "empty" },
    nights: [],
  });
  // Each row has its own values, and does not get the fields of the form.
  assertEquals(
    review(
      "from=2027-01-05&to=2027-01-07&nights.a.last=2027-01-01&nights.a.first=2027-01-02" +
        "&nights.b.first=2027-01-01&nights.b.last=2027-01-02&nights.c.last=2027-01-01",
    ),
    { to: undefined, from: undefined, nights: [early, undefined, undefined] },
  );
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
