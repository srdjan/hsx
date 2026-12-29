import { assertEquals, assertStringIncludes } from "@std/assert";
import { hsxPage } from "./hsx-page.ts";
import { renderHtml } from "./render.ts";
import { DRAG_HREF } from "./script-hrefs.ts";

function assertDragTypes(): void {
  void <button type="submit" drag>Move</button>;
  void <li drop={{ day: "2027-03-26" }} />;
  // @ts-expect-error A drag sends a form, so the handle is a submit button.
  void <button type="button" drag>Move</button>;
  // @ts-expect-error Only a button can be a handle.
  void <div drag>Move</div>;
  // @ts-expect-error A form value is text.
  void <li drop={{ row: 3 }} />;
}
void assertDragTypes;

const page = (handle: boolean, target: boolean) =>
  hsxPage(() => (
    <html lang="en">
      <head>
        <title>Week</title>
      </head>
      <body>
        <form method="post" action="/move">
          <button type="submit" drag={handle}>Design review</button>
        </form>
        <div
          drop={target ? { day: "2027-03-26", note: 'a "b" <c>' } : undefined}
        >
          Friday
        </div>
      </body>
    </html>
  )).render().text();

Deno.test("a page with a drag handle gets the handle, the target values, and the drag script", async () => {
  const html = await page(true, true);
  assertStringIncludes(
    html,
    '<button type="submit" data-hsx-drag>Design review</button>',
  );
  assertStringIncludes(
    html,
    '<div data-hsx-drop="{&quot;day&quot;:&quot;2027-03-26&quot;,&quot;note&quot;:&quot;a \\&quot;b\\&quot; &lt;c&gt;&quot;}">',
  );
  assertStringIncludes(html, `<script src="${DRAG_HREF}"></script></body>`);
  // The drag sends the form of the browser, so it does not need HTMX.
  assertEquals(html.includes("htmx.js"), false, html);
});

Deno.test("a page with targets gets the drag script before its first handle arrives", async () => {
  assertStringIncludes(await page(false, true), `<script src="${DRAG_HREF}">`);
});

Deno.test("a page without a handle and without a target does not get the drag script", async () => {
  const html = await page(false, false);
  assertEquals(html.includes("hsx-drag"), false, html);
  assertStringIncludes(html, '<button type="submit">Design review</button>');
});

Deno.test("a fragment with a drag handle has no script tag", () => {
  assertEquals(
    renderHtml(<button type="submit" drag>Move</button>),
    '<button type="submit" data-hsx-drag>Move</button>',
  );
});
