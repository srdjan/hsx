// @light-fp adapter -- check rendered pages and fragments with Semantik
import { assertEquals } from "@std/assert";
import { renderHtml } from "@srdjan/hsx";
import { checkHtml } from "../vendor/semantik/bin/check.mjs";

Deno.test("Semantik accepts button variants on a page and in its replacement fragment", () => {
  const page = renderHtml(
    <html lang="en">
      <head>
        <title>Items</title>
      </head>
      <body>
        <main id="items">
          <button type="button" data-variant="danger">Delete</button>
        </main>
      </body>
    </html>,
    { doctype: true },
  );
  assertEquals(checkHtml(page), []);

  const fragment = renderHtml(
    <button type="button" data-variant="danger">Confirm</button>,
  );
  assertEquals(checkHtml(fragment, { page, target: "items" }), []);
});
