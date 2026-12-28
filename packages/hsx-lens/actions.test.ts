import { assertEquals } from "@std/assert";
import { formFields, route } from "@srdjan/hsx";
import { compareHsxActions } from "@srdjan/hsx-lens";

const expect = {
  method: "POST" as const,
  route: route("/items/:id").bind({ id: "12" }),
  status: 200,
  effects: { title: "Final" },
};
const url = "https://example.test/items/12";
const post = (body?: BodyInit) => new Request(url, { method: "POST", body });

Deno.test("two 200 responses can hide an ID consumed by the tool route", async () => {
  const form = post(new URLSearchParams("id=12&title=Final"));
  const tool = post(new URLSearchParams("title=Final"));
  assertEquals(
    await compareHsxActions({
      expect,
      form: { request: form, status: 200, effects: { title: "Final" } },
      tool: { request: tool, status: 200, effects: { title: "Draft" } },
    }),
    {
      matches: false,
      issues: [{ tag: "effect", side: "tool", effect: "title" }],
      fields: [
        {
          source: "body",
          field: "id",
          difference: "form_only",
          pathParameter: true,
        },
      ],
    },
  );
  assertEquals(await form.text(), "id=12&title=Final");
  assertEquals(await tool.text(), "title=Final");
});

Deno.test("matching no-ops fail against the expected change on both sides", async () => {
  assertEquals(
    await compareHsxActions({
      expect,
      form: { request: post(), status: 200, effects: { title: "Draft" } },
      tool: { request: post(), status: 200, effects: { title: "Draft" } },
    }),
    {
      matches: false,
      issues: [
        { tag: "effect", side: "form", effect: "title" },
        { tag: "effect", side: "tool", effect: "title" },
      ],
      fields: [],
    },
  );
});

Deno.test("an inherited title does not prove the tool saved it", async () => {
  const expected: Record<string, string> = { title: "Final" };
  const inherited: Record<string, string> = {};
  Object.setPrototypeOf(inherited, { title: "Final" });
  const result = await compareHsxActions({
    expect: { ...expect, effects: expected },
    form: { request: post(), status: 200, effects: { title: "Final" } },
    tool: { request: post(), status: 200, effects: inherited },
  });
  assertEquals(result, {
    matches: false,
    issues: [{ tag: "effect", side: "tool", effect: "title" }],
    fields: [],
  });
});

Deno.test("input differences explain equivalent effects without exposing values", async () => {
  const data = new FormData();
  data.append("tag", "one");
  data.append("title", "Final");
  data.append("tag", "two");
  const form = new Request("https://app.test/items/%31%32?via=private", {
    method: "POST",
    body: data,
  });
  const tool = post(
    new URLSearchParams("title=Final&tag=two&tag=one&note=secret"),
  );
  assertEquals(
    await compareHsxActions({
      expect,
      form: { request: form, status: 200, effects: { title: "Final" } },
      tool: { request: tool, status: 200, effects: { title: "Final" } },
    }),
    {
      matches: true,
      issues: [],
      fields: [
        {
          source: "query",
          field: "via",
          difference: "form_only",
          pathParameter: false,
        },
        {
          source: "body",
          field: "tag",
          difference: "different",
          pathParameter: false,
        },
        {
          source: "body",
          field: "note",
          difference: "tool_only",
          pathParameter: false,
        },
      ],
    },
  );
});

Deno.test("a generated query link matches the GET request without its fragment", async () => {
  const fields = formFields({ q: { required: true } });
  const link = fields.link(route("/list?old=1#view").bind(), { q: "yes" });
  const sample = {
    request: new Request("https://example.test/list?q=yes"),
    status: 200,
    effects: { count: 1 },
  };
  const result = await compareHsxActions({
    expect: { method: "GET", route: link, status: 200, effects: { count: 1 } },
    form: sample,
    tool: sample,
  });
  assertEquals(result, { matches: true, issues: [], fields: [] });
});

Deno.test("matching titles cannot conceal the wrong item, method or status", async () => {
  const other = new Request("https://example.test/items/13", {
    method: "POST",
  });
  assertEquals(
    await compareHsxActions({
      expect,
      form: {
        request: new Request(url),
        status: 403,
        effects: { title: "Final" },
      },
      tool: { request: other, status: 200, effects: { title: "Final" } },
    }),
    {
      matches: false,
      issues: [
        { tag: "method", side: "form" },
        { tag: "status", side: "form" },
        { tag: "route", side: "tool" },
      ],
      fields: [],
    },
  );
});

Deno.test("consumed and file bodies cannot establish a match", async () => {
  const form = post(new URLSearchParams("title=Final"));
  await form.text();
  const data = new FormData();
  data.set("photo", new File(["private"], "photo.txt"));
  assertEquals(
    await compareHsxActions({
      expect,
      form: { request: form, status: 200, effects: { title: "Final" } },
      tool: { request: post(data), status: 200, effects: { title: "Final" } },
    }),
    {
      matches: false,
      issues: [
        { tag: "unreadable_body", side: "form" },
        { tag: "unreadable_body", side: "tool" },
      ],
      fields: [],
    },
  );
});

Deno.test("an empty expectation cannot prove a change", async () => {
  assertEquals(
    await compareHsxActions({
      expect: { ...expect, effects: {} },
      form: { request: post(), status: 200, effects: {} },
      tool: { request: post(), status: 200, effects: {} },
    }),
    { matches: false, issues: [{ tag: "no_effects" }], fields: [] },
  );
});
