import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { id, renderHtml } from "@srdjan/hsx";
import { type FormProblem, formRequests } from "@srdjan/hsx-lens/testing";
import { jsx } from "hsx/jsx-runtime";

const url = new URL("https://app.test/orders/1");
const send = id("send");
const button = jsx("button", { id: "send", children: "Save" });

Deno.test("a form uses its first enabled submitter unless a button is selected", () => {
  const html = renderHtml(
    <main>
      <form get="/vote">
        <button type="button" name="vote" value="skip" />
        <button type="submit" disabled name="vote" value="closed" />
        <button type="submit" id="vote.1" name="vote" value="yes" />
        <button type="submit" name="vote" value="no" />
      </form>
    </main>,
  );
  const first = formRequests(url, html, "main > form");
  assert(first.ok);
  assertEquals(first.value.htmx.url, "https://app.test/vote?vote=yes");
  assertEquals(first.value.native.url, "https://app.test/vote?vote=yes");
  const chosen = formRequests(url, html, "button[value=no]");
  assert(chosen.ok);
  assertEquals(chosen.value.htmx.url, "https://app.test/vote?vote=no");
  assertEquals(chosen.value.native.url, "https://app.test/vote?vote=no");
  const literal = formRequests(url, html, id("vote.1"));
  assert(literal.ok);
  assertEquals(literal.value.native.url, "https://app.test/vote?vote=yes");
});

Deno.test("an image submitter needs coordinates and cannot be skipped", () => {
  const html = renderHtml(
    <form get="/pick">
      <input type="image" name="pic" />
      <button type="submit" name="pick" value="next" />
    </form>,
  );
  problem(formRequests(url, html, "form"), "unsupported", "type");
  problem(formRequests(url, html, "input"), "unsupported", "type");
});

Deno.test("a form without a submit button sends the filled fields", () => {
  const html = renderHtml(
    <form get="/find">
      <input id="term" name="q" />
    </form>,
  );
  const pair = formRequests(url, html, "form", { term: "blue" });
  assert(pair.ok);
  assertEquals(pair.value.htmx.url, "https://app.test/find?q=blue");
  assertEquals(pair.value.native.url, "https://app.test/find?q=blue");
});

Deno.test("a selector must be valid and match exactly one element", () => {
  const html = renderHtml(
    <form post="/remove">
      <button type="submit" class="delete" id="same" />
      <button type="submit" class="delete" id="same" />
      <button type="submit" class="delete" />
    </form>,
  );
  assertEquals(formRequests(url, html, "button.edit"), {
    ok: false,
    error: { tag: "submitter", detail: "0 elements match button.edit" },
  });
  assertEquals(formRequests(url, html, "button.delete"), {
    ok: false,
    error: { tag: "submitter", detail: "3 elements match button.delete" },
  });
  assertEquals(formRequests(url, html, id("same")), {
    ok: false,
    error: { tag: "submitter", detail: "2 elements match #same" },
  });
  problem(formRequests(url, html, "button["), "submitter", "button[");
});

Deno.test("POST uses the successful controls of the selected form", async () => {
  const html = renderHtml(
    <>
      <form id="order" post="/save" method="post" action="/old">
        <input name="token" type="hidden" value="a&b" />
        <input id="title" name="item" maxlength={1} />
        <input id="ref" name="ref" required value="original" />
        <input id="title" name="item" readOnly value="B" />
        <input name="out" form="other" />
        <input name="off" disabled />
        <fieldset disabled>
          <input name="group" />
        </fieldset>
        <input id="gift" name="gift" type="checkbox" />
        <input id="mail" name="mail" type="checkbox" checked />
        <input name="size" type="radio" value="S" checked />
        <input name="size" id="big" type="radio" value="L" />
        <select name="color" id="color">
          <option>Red</option>
          <option value="b">Blue</option>
        </select>
        <select name="code" multiple>
          <option selected>A</option>
          <option>B</option>
          <option selected>C</option>
        </select>
        <select name="none" />
        <button type="submit" name="skip">Skip</button>
        <button type="submit" id="send" name="op" value="save">Save</button>
        <textarea name="note" id="note" />
      </form>
      <input name="extra" form="order" value="1" />
    </>,
  );
  const pair = formRequests(url, html, send, {
    title: "café +",
    ref: "",
    gift: true,
    mail: false,
    big: true,
    color: "b",
    note: "x\ny",
  });
  assert(pair.ok);
  const { htmx, native } = pair.value;
  assertEquals(htmx.url, "https://app.test/save");
  assertEquals(native.url, "https://app.test/old");
  assertEquals(htmx.method, "POST");
  assertEquals(native.method, "POST");
  assertEquals(
    await htmx.text(),
    "token=a%26b&item=caf%C3%A9+%2B&ref=&item=B&gift=on&size=L&color=b&code=A&code=C&note=x%0Ay&extra=1&op=save",
  );
  assertEquals(
    await native.text(),
    "token=a%26b&item=caf%C3%A9+%2B&ref=&item=B&gift=on&size=L&color=b&code=A&code=C&op=save&note=x%0D%0Ay&extra=1",
  );
});

Deno.test("GET merges the HTMX query and replaces the native query", () => {
  const label = " \u00a0Tea\u00a0 ";
  const html = renderHtml(
    <form get="/find?lang=en&q=old">
      <select name="q">
        <option>{label}</option>
        <option>second</option>
      </select>
      <input type="submit" id="send" name="op" value="find" />
    </form>,
  );
  const pair = formRequests(url, html, send);
  assert(pair.ok);
  assertEquals(
    pair.value.htmx.url,
    "https://app.test/find?lang=en&q=%C2%A0Tea%C2%A0&op=find",
  );
  assertEquals(
    pair.value.native.url,
    "https://app.test/find?q=%C2%A0Tea%C2%A0&op=find",
  );
});

Deno.test("the submitter overrides each destination and method independently", async () => {
  const html = renderHtml(
    <form get="/default">
      <input name="n" value="2" />
      <button
        type="submit"
        id="send"
        post="save"
        formaction="preview"
        formmethod="get"
      >
        Save
      </button>
    </form>,
  );
  const pair = formRequests(url, html, send);
  assert(pair.ok);
  assertEquals(pair.value.htmx.method, "POST");
  assertEquals(pair.value.htmx.url, "https://app.test/orders/save");
  assertEquals(await pair.value.htmx.text(), "n=2");
  assertEquals(pair.value.native.method, "GET");
  assertEquals(pair.value.native.url, "https://app.test/orders/preview?n=2");
});

Deno.test("a GET button sends only its own value through HTMX", () => {
  const html = renderHtml(
    <form post="/save">
      <input name="n" value="2" />
      <button type="submit" id="send" get="/find" name="op" value="find">
        Find
      </button>
    </form>,
  );
  const pair = formRequests(url, html, send);
  assert(pair.ok);
  assertEquals(pair.value.htmx.url, "https://app.test/find?op=find");
  assertEquals(pair.value.native.url, "https://app.test/find?n=2&op=find");
});

Deno.test("HTMX sets JSON values and headers only on the fragment request", async () => {
  const html = renderHtml(
    <form
      post="/save"
      vals={{ n: 3 }}
      headers={{
        "X-Mode": "fast",
        accept: "application/json",
        "HX-Source": "user",
      }}
    >
      <input name="n" value="2" />
      {button}
    </form>,
  );
  const pair = formRequests(url, html, send);
  assert(pair.ok);
  const { htmx, native } = pair.value;
  assertEquals(htmx.headers.get("HX-Request"), "true");
  assertEquals(htmx.headers.get("HX-Request-Type"), "partial");
  assertEquals(htmx.headers.get("X-Mode"), "fast");
  assertEquals(htmx.headers.get("Accept"), "text/html, application/json");
  assertEquals(htmx.headers.get("HX-Source"), "user");
  assertEquals(native.headers.get("X-Mode"), null);
  assertEquals(native.headers.get("Sec-Fetch-Mode"), "navigate");
  assertEquals(await htmx.text(), "n=3");
  assertEquals(await native.text(), "n=2");
});

const problem = (
  result: ReturnType<typeof formRequests>,
  tag: FormProblem["tag"],
  detail: string,
) => {
  assert(!result.ok);
  assertEquals(result.error.tag, tag);
  assertStringIncludes(result.error.detail, detail);
};

Deno.test("a missing or disabled submitter identifies the button", () => {
  const html = renderHtml(
    <form post="/save">
      <button type="submit" disabled id="send" />
    </form>,
  );
  problem(formRequests(url, html, id("missing")), "submitter", "missing");
  problem(formRequests(url, html, send), "submitter", "send");
});

Deno.test("an invalid fill identifies the control", () => {
  const html = renderHtml(
    <form post="/save">
      <input id="token" name="key" type="hidden" />
      <input id="fixed" name="price" readOnly />
      <input id="off" name="discount" disabled />
      <fieldset disabled>
        <input id="locked" name="tax" />
      </fieldset>
      <input id="name" name="customer" />
      <input id="gift" name="wrap" type="checkbox" />
      <select id="size" name="option">
        <option>L</option>
      </select>
      {button}
    </form>,
  );
  for (
    const [key, value] of [
      ["missing", ""],
      ["token", ""],
      ["fixed", ""],
      ["off", ""],
      ["locked", ""],
      ["name", true],
      ["gift", "yes"],
      ["size", "M"],
    ] as const
  ) {
    problem(formRequests(url, html, send, { [key]: value }), "control", key);
  }
});

Deno.test("unsupported requests identify the attribute", () => {
  const unsupported = (attr: string, form: Parameters<typeof renderHtml>[0]) =>
    problem(formRequests(url, renderHtml(form), send), "unsupported", attr);
  unsupported("hx-target", <form post="/" target={id("123")}>{button}</form>);
  unsupported(
    "hx-headers",
    <form post="/" headers={{ "Accept-Encoding": "gzip" }}>{button}</form>,
  );
  unsupported(
    "accept-charset",
    <form post="/" acceptCharset="ISO-8859-1">{button}</form>,
  );
  unsupported(
    "wrap",
    <form post="/">
      <textarea name="note" wrap="hard" cols={2}>abc def ghi</textarea>
      {button}
    </form>,
  );
  unsupported("hx-include", <form post="/" include="#more">{button}</form>);
  unsupported(
    "hx-vals",
    <div valsInherited={{ a: 1 }}>
      <form post="/">{button}</form>
    </div>,
  );
  unsupported(
    "type",
    <form post="/">
      <input name="file" type="file" />
      {button}
    </form>,
  );
  unsupported(
    "enctype",
    <form post="/" enctype="multipart/form-data">{button}</form>,
  );
  unsupported("hx-put", <form put="/">{button}</form>);
  unsupported("hx-patch", <form patch="/">{button}</form>);
  unsupported("hx-delete", <form delete="/">{button}</form>);
  unsupported("action", <form post="/" action="//other.test/">{button}</form>);
  unsupported("hx-post", <form post="//other.test/" action="/">{button}</form>);
  // HSX only emits JSON for vals.
  const js =
    '<form hx-post="/" hx-vals="js:values()"><button id="send"></button></form>';
  problem(formRequests(url, js, send), "unsupported", "hx-vals");
});
