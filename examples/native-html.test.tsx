// @light-fp adapter -- browser tests
/**
 * Checks what Chrome does with the HTML that HSX writes.
 */
import { assertEquals } from "@std/assert";
import { expect } from "playwright/test";
import { render } from "@srdjan/hsx";
import { jsx } from "hsx/jsx-runtime";
import { withPage } from "./test_support.ts";

const PAYLOAD = '<img src="/pwned" onerror="document.title = \'pwned\'">';

Deno.test("text in an SVG or MathML style or script cannot add an element", () =>
  withPage(
    () =>
      render(
        <body>
          <svg>
            <style>{PAYLOAD}</style>
            <script type="text/plain">{PAYLOAD}</script>
          </svg>
          <svg>
            <style>{"svg > rect { fill: rgb(1, 2, 3) }"}</style>
            <rect width="9" height="9" />
            <foreignObject>
              <style>{"p > b { color: rgb(4, 5, 6) }"}</style>
              <p>
                <b>bold</b>
              </p>
            </foreignObject>
          </svg>
          {jsx("math", { children: <style>{PAYLOAD}</style> })}
        </body>,
        { doctype: true },
      ),
    async (page) => {
      assertEquals(await page.locator("img").count(), 0);
      await expect(page.locator("rect")).toHaveCSS("fill", "rgb(1, 2, 3)");
      await expect(page.locator("b")).toHaveCSS("color", "rgb(4, 5, 6)");
    },
  ));
