import { assertEquals, assertMatch } from "@std/assert";

import { assetHref } from "@srdjan/hsx/assets";
import { HSX_STYLES_HREF, HSX_STYLES_PATH, hsxStyles } from "./mod.ts";

// `deno task test:styles:no-read` runs this file without read permission.

Deno.test("the stylesheet has a default path", () => {
  assertEquals(HSX_STYLES_PATH, "/static/hsx.css");
});

Deno.test("the stylesheet address names the current kit", async () => {
  assertEquals(HSX_STYLES_HREF, await assetHref(HSX_STYLES_PATH, hsxStyles));
});

for (
  const token of ["--primary", "--text-muted", "--border", "--color-error"]
) {
  Deno.test(`the stylesheet sets ${token} for the other HSX packages`, () => {
    assertMatch(hsxStyles, new RegExp(`[\\s{;]${token}:`));
  });
}
