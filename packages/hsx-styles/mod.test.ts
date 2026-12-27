import { assertEquals, assertMatch } from "@std/assert";

import { HSX_STYLES_PATH, hsxStyles } from "./mod.ts";

// `deno task test:styles:no-read` runs this file without read permission.

Deno.test("the stylesheet has a default path", () => {
  assertEquals(HSX_STYLES_PATH, "/static/hsx.css");
});

for (
  const token of ["--primary", "--text-muted", "--border", "--color-error"]
) {
  Deno.test(`the stylesheet sets ${token} for the other HSX packages`, () => {
    assertMatch(hsxStyles, new RegExp(`[\\s{;]${token}:`));
  });
}
