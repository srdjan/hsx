// @light-fp adapter -- compare form requests with Chrome at the HTTP boundary
import { assert, assertEquals } from "@std/assert";
import { id, renderHtml, unsafeHtml } from "@srdjan/hsx";
import { formRequests } from "@srdjan/hsx-lens/testing";
import { jsx } from "hsx/jsx-runtime";
import type { Page } from "playwright";
import { withChrome, withPage } from "./test_support.ts";

const edits = {
  note: "one\r\ntwo\nthree",
  large: true,
  gift: false,
  color: "blue",
};
const search = { term: "tea & coffee" };

const cases = [
  {
    selector: "form#order",
    form: jsx("form", {
      id: "order",
      post: "/save?lang=fr",
      vals: { edition: 2, currency: "CAD" },
      headers: { "X-Mode": "proof" },
      children: unsafeHtml(`
        <textarea name="note">café\n東京 &amp; +</textarea>
        <input name="edition" value="old">
        <input name="item" value="first">
        <button disabled name="op" value="skip">Skip</button>
        <button id="save" name="op" value="save">Save</button>
        <button name="op" value="cancel">Cancel</button>
        <input name="item" value="second">
        <input name="edition" value="duplicate">
        <input name="gift" type="checkbox" checked>
        <select name="empty"></select>`),
    }),
    submit: (page: Page) => page.locator("#save").click(),
  },
  {
    selector: id("find"),
    form: jsx("form", {
      get: "/find?lang=en&q=old",
      children: unsafeHtml(`
        <input name="q" value="茶 + coffee">
        <input id="find" type="submit" name="op" value="Find">`),
    }),
  },
  {
    selector: "button[name=preview]",
    form: jsx("form", {
      get: "/default",
      children: [
        jsx("input", { name: "n", value: "2" }),
        jsx("button", {
          name: "preview",
          value: "yes",
          post: "/draft",
          formaction: "/preview",
          formmethod: "get",
          children: "Preview",
        }),
        jsx("input", { name: "after", value: "3" }),
      ],
    }),
  },
  {
    selector: "button[name=lookup]",
    form: jsx("form", {
      post: "/default",
      children: [
        jsx("input", { name: "ignored", value: "only native" }),
        jsx("button", {
          name: "lookup",
          value: "yes",
          get: "/lookup",
          children: "Look up",
        }),
      ],
    }),
  },
  {
    selector: "#defaults",
    form: jsx("form", {
      post: "/defaults",
      children: unsafeHtml(`
        <input name="text" value="first\nsecond">
        <input name="count" type="number" value="-1.2e2">
        <input name="invalid" type="number" value="12x">
        <input name="email" type="email" value=" a@example.org ">
        <input name="list" type="email" multiple value=" a@example.org , b@example.org ">
        <input name="link" type="url" value=" https://example.org/ ">
        <fieldset disabled>
          <legend><input name="included" value="yes"></legend>
          <input name="excluded" value="no">
        </fieldset>
        <input name="seat" type="radio" value="A" checked>
        <input name="seat" type="radio" value="B" checked>
        <select name="city"><option disabled>Skip</option><option> New   York </option></select>
        <select name="size" size="2"><option>Small</option></select>
        <select name="codes" multiple>
          <option selected>A</option><option>B</option><option selected>C</option>
          <optgroup disabled label="Other"><option selected>D</option></optgroup>
        </select>
        <button id="defaults">Send</button>`),
    }),
  },
  {
    selector: "form#edit",
    fill: edits,
    form: jsx("form", {
      id: "edit",
      post: "/edit",
      children: unsafeHtml(`
        <textarea id="note" name="note">old</textarea>
        <input name="size" type="radio" value="small" checked>
        <input id="large" name="size" type="radio" value="large">
        <input id="gift" name="gift" type="checkbox" checked>
        <select id="color" name="color"><option>red</option><option>blue</option></select>
        <button>Update</button>`),
    }),
    submit: async (page: Page) => {
      await page.locator("#note").fill(edits.note);
      await page.locator("#large").setChecked(edits.large);
      await page.locator("#gift").setChecked(edits.gift);
      await page.locator("#color").selectOption(edits.color);
      await page.locator("#edit button").click();
    },
  },
  {
    selector: "form[role=search]",
    fill: search,
    form: jsx("form", {
      role: "search",
      get: "/search",
      children: jsx("input", { id: "term", name: "q" }),
    }),
    submit: async (page: Page) => {
      await page.locator("#term").fill(search.term);
      await page.locator("#term").press("Enter");
    },
  },
];

const capture = async (request: Request) => ({
  method: request.method,
  url: request.url,
  body: await request.text(),
  contentType: request.headers.get("Content-Type"),
  hx: request.headers.get("HX-Request"),
  type: request.headers.get("HX-Request-Type"),
  mode: request.headers.get("Sec-Fetch-Mode"),
  accept: request.headers.get("Accept"),
  origin: request.headers.get("Origin"),
  custom: request.headers.get("X-Mode"),
});

Deno.test("formRequests matches Chrome with and without JavaScript", () => {
  const html = renderHtml(
    jsx("body", {
      children: [
        ...cases.map(({ form }) => form),
        jsx("input", { name: "outside", form: "order", value: "yes" }),
      ],
    }),
    { doctype: true },
  );
  const received: Awaited<ReturnType<typeof capture>>[] = [];
  const compare = async (page: Page, mode: "htmx" | "native") => {
    for (const { selector, fill, submit } of cases) {
      const pair = formRequests(new URL(page.url()), html, selector, fill);
      assert(pair.ok, selector);
      await Promise.all([
        page.waitForResponse(
          (response) =>
            response.status() === 204 &&
            !response.url().endsWith("/favicon.ico"),
          { timeout: 5000 },
        ),
        submit ? submit(page) : page.locator(selector).click(),
      ]);
      assertEquals(
        received.splice(0),
        [await capture(pair.value[mode])],
        selector + " " + mode,
      );
    }
  };
  return withPage(async (request) => {
    if (new URL(request.url).pathname === "/") {
      return new Response(html, {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }
    received.push(await capture(request));
    return new Response(null, { status: 204 });
  }, async (page) => {
    await compare(page, "htmx");
    await withChrome(
      async (native) => {
        await native.goto(page.url());
        await compare(native, "native");
      },
      undefined,
      false,
    );
  });
});
