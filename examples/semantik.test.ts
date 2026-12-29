// @light-fp adapter -- check the pages of all examples with Semantik
import { assert, assertEquals } from "@std/assert";
import { HSX_STYLES_HREF } from "@srdjan/hsx-styles";
import { checkHtml } from "../vendor/semantik/bin/check.mjs";
import { groups } from "./gallery/examples.ts";

const START = "http://localhost/";
const MAX_PAGES = 12;
const matches = (html: string, pattern: RegExp): string[] =>
  [...html.matchAll(pattern)].map((match) => match[1]);

for (
  const [name, { handler }] of Object.values(groups).flatMap(Object.entries)
) {
  if (!handler) continue;
  Deno.test(`Semantik accepts the pages of ${name}`, async () => {
    const addresses = new Set([START]);
    let checked = 0;
    // The loop also visits each address that it adds.
    for (const address of addresses) {
      const response = await handler(
        new Request(address, {
          headers: { accept: "text/html", "sec-fetch-mode": "navigate" },
        }),
      );
      const html = await response.text();
      const redirect = response.headers.get("location");
      const links = matches(html, /<a\b[^>]*?\shref="([^"#]+)"/g);
      for (const href of redirect === null ? links : [redirect]) {
        const url = new URL(href.replaceAll("&amp;", "&"), address);
        if (url.href.startsWith(START) && addresses.size < MAX_PAGES) {
          addresses.add(url.href);
        }
      }
      // The kit has no rules for a page without its stylesheet.
      if (!html.includes(HSX_STYLES_HREF)) continue;
      // The page can style names of its own.
      const css = matches(html, /<style[^>]*>([^]*?)<\/style>/g);
      assertEquals(checkHtml(html, { css }), [], address);
      checked++;
    }
    assert(checked > 0, "No page has the kit stylesheet.");
  });
}
