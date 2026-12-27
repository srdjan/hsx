import { assert, assertEquals, assertStringIncludes } from "@std/assert";

import * as styles from "./mod.ts";

Deno.test("hsxStyles bundles the vendored Auras core and HSX brand layer", () => {
  assertStringIncludes(
    styles.hsxStyles,
    "@layer reset, tokens, brands, defaults, layouts, components, utilities, print;",
  );
  assertStringIncludes(styles.hsxStyles, ':where([data-layout~="container"])');
  assertStringIncludes(styles.hsxStyles, "@layer brands");
  assertStringIncludes(styles.hsxStyles, "--hue-primary: 266;");
  assertStringIncludes(styles.hsxStyles, "--font-display:");
  assertStringIncludes(styles.hsxStyles, "--text-5xl:");
});

Deno.test("mod exports the default path and removes the legacy dark export", () => {
  assertEquals(styles.HSX_STYLES_PATH, "/static/hsx.css");
  assertEquals("hsxStylesDark" in styles, false);
  assert(styles.hsxStyles.length > 1000);
});

Deno.test("brands layer restores all light-overridden tokens in both dark-mode blocks", () => {
  const brandStart = styles.hsxStyles.indexOf("@layer brands");
  assert(brandStart >= 0);
  const brandLayer = styles.hsxStyles.slice(brandStart);
  const darkAttr = brandLayer.match(/\[data-theme~="dark"\]\s*\{([^}]+)\}/);
  const darkMedia = brandLayer.match(
    /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme\]\)\s*\{([^}]+)\}/,
  );
  assert(
    darkAttr !== null,
    "Missing [data-theme~=dark] block in @layer brands",
  );
  assert(
    darkMedia !== null,
    "Missing prefers-color-scheme: dark block in @layer brands",
  );

  for (
    const token of [
      "--primary-l:",
      "--bg:",
      "--surface:",
      "--surface-raised:",
      "--border-strong:",
      "--text:",
      "--text-muted:",
    ]
  ) {
    assertStringIncludes(darkAttr[1], token);
    assertStringIncludes(darkMedia[1], token);
  }
});
