// @light-fp adapter -- check rendered pages and fragments with Semantik
import { assertEquals, assertStringIncludes, assertThrows } from "@std/assert";
import {
  hsxComponent,
  hsxPage,
  id,
  type Renderable,
  renderHtml,
  route,
} from "@srdjan/hsx";
import { defer, ok, type Result, serveRegion } from "@srdjan/hsx/regions";
import { createHsxManifest } from "@srdjan/hsx-lens";
import { createDesignGuidelines } from "@srdjan/hsx-widgets";
import { jsx } from "hsx/jsx-runtime";
import { handler as tabs } from "../examples/tabs-modal/server.tsx";
import { handler as votes } from "../examples/votes/server.tsx";
import { hosts, values } from "../packages/hsx/semantik-attrs.ts";
import { checkHtml } from "../vendor/semantik/bin/check.mjs";

const control = (
  <button type="button" variant="danger" size="sm">
    Delete
  </button>
);
const button =
  '<button type="button" data-variant="danger" data-size="sm">Delete</button>';

Deno.test("Semantik accepts shortcuts on a page and in its replacement fragment", () => {
  const page = renderHtml(
    <html lang="en">
      <head>
        <title>Items</title>
      </head>
      <body>
        <main id="items">
          <dl stats>
            <dt>Items</dt>
            <dd>
              <span tone="info">2</span>
            </dd>
          </dl>
          <a href="/items" variant="secondary">Items</a>
          {control}
        </main>
      </body>
    </html>,
    { doctype: true },
  );
  assertEquals(checkHtml(page), []);
  assertStringIncludes(
    page,
    '<dl class="stats"><dt>Items</dt><dd><span data-tone="info">2</span></dd></dl>',
  );
  assertStringIncludes(
    page,
    '<a href="/items" data-variant="secondary">Items</a>',
  );

  const fragment = renderHtml(
    <button type="button" variant="danger" size="lg">Confirm</button>,
  );
  assertEquals(checkHtml(fragment, { page, target: "items" }), []);
  assertEquals(
    fragment,
    '<button type="button" data-variant="danger" data-size="lg">Confirm</button>',
  );
});

Deno.test("Semantik knows each value that a shortcut accepts", () => {
  const required: Readonly<Record<string, object>> = {
    a: { href: "/" },
    data: { value: "7" },
    dl: {
      children: (
        <div>
          <dt>Tea</dt>
          <dd>7</dd>
        </div>
      ),
    },
    meter: { value: 0.4 },
  };
  for (const [tag, aliases] of Object.entries(hosts)) {
    for (const alias of aliases) {
      for (const value of values[alias]) {
        const element = jsx(tag, {
          children: "7",
          ...required[tag],
          [alias]: value,
        });
        const html = renderHtml(
          tag === "td"
            ? (
              <table>
                <tr>
                  <th scope="row">Tea</th>
                  {element}
                </tr>
              </table>
            )
            : element,
        );
        assertEquals(checkHtml(html), [], html);
      }
    }
  }
});

Deno.test("Semantik accepts the markup that the guidelines give a model", () => {
  const { components } = createDesignGuidelines();
  assertStringIncludes(components, "<dd><data ");
  assertEquals(checkHtml(components), []);
});

Deno.test("Semantik accepts the tabs page and its replacement", async () => {
  const page = await tabs(new Request("http://localhost/"));
  const details = await tabs(new Request("http://localhost/tabs/details"));
  const html = await page.text();
  assertEquals(checkHtml(html), []);
  assertEquals(
    checkHtml(await details.text(), { page: html, target: "tabs" }),
    [],
  );
});

Deno.test("Semantik accepts the votes page and its live results", async () => {
  const page = await votes(new Request("http://localhost/"));
  const results = await votes(
    new Request("http://localhost/questions/drink/results"),
  );
  const html = await page.text();
  assertEquals(checkHtml(html), []);
  assertEquals(
    checkHtml(await results.text(), { page: html, target: "results" }),
    [],
  );
});

Deno.test("Semantik renders the same control on pages, in responses and in streams", async () => {
  const Page = hsxPage(
    ({ children }: { children: Renderable }) => (
      <html lang="en">
        <head>
          <title>Items</title>
        </head>
        <body>
          <main>{children}</main>
        </body>
      </html>
    ),
    { validateOnce: true },
  );
  const first = await Page.render({ children: control }).text();
  const next = await Page.render({ children: control }).text();
  const embedded = renderHtml(<Page.Component>{control}</Page.Component>);
  const Item = hsxComponent("/items", {
    handler: () => ({}),
    render: () => control,
  });
  const response = await Item.handle(new Request("http://localhost/items"));
  const live = await serveRegion(
    new Request("http://localhost/items", {
      headers: { accept: "text/event-stream" },
    }),
    {
      target: id("items"),
      href: Item.bind(),
      source: async function* () {
        yield ok(null);
      },
      view: () => control,
      failed: () => null,
    },
  );
  const gate = Promise.withResolvers<Result<null, never>>();
  const streamed = await Page.stream({
    children: defer(() => gate.promise, {
      fallback: "Loading",
      view: () => control,
      failed: () => null,
    }),
  });
  gate.resolve(ok(null));

  assertEquals(first.includes("<script"), false);
  assertStringIncludes(first, button);
  assertStringIncludes(next, button);
  assertStringIncludes(embedded, button);
  assertStringIncludes(await live.text(), button);
  assertStringIncludes(await streamed.text(), button);
  assertEquals(await response.text(), button);
  assertThrows(
    () => Page.render({ children: jsx("button", { size: "xl" }) }),
    TypeError,
    '<button> invalid size "xl"',
  );
});

Deno.test("Semantik keeps source props visible and only a real request appears in Lens", () => {
  const request = (
    <button
      type="button"
      variant="danger"
      size="sm"
      get={route("/items").bind()}
    >
      Delete
    </button>
  );
  const manifest = createHsxManifest({
    appName: "Items",
    pages: [
      { name: "Static", path: "/", render: () => control },
      { name: "Interactive", path: "/edit", render: () => request },
    ],
  });
  assertEquals(
    manifest.interactions.map((
      { pagePath, method, url },
    ) => [pagePath, method, url]),
    [
      ["/edit", "GET", "/items"],
    ],
  );
  const page = renderHtml(
    <html>
      <body>{request}</body>
    </html>,
  );
  assertStringIncludes(page, 'data-variant="danger"');
  assertStringIncludes(page, 'hx-get="/items"');
  assertEquals(page.match(/<script src="\/static\/htmx\.js[?"]/g)?.length, 1);
  const seen: unknown[] = [];
  const html = renderHtml(control, {
    onElement: (_, props) => seen.push(props),
  });
  assertEquals(seen, [{
    type: "button",
    variant: "danger",
    size: "sm",
    children: "Delete",
  }]);
  assertEquals(html, button);
});
