// @light-fp adapter -- browser tests
/**
 * Checks what Chrome does with the HTML that HSX writes.
 */
import { assertEquals } from "@std/assert";
import { expect } from "playwright/test";
import { hsxComponent, render } from "@srdjan/hsx";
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

Deno.test("a form on another site cannot change the application", async () => {
  let saves = 0;
  const Save = hsxComponent("/save", {
    methods: ["POST"],
    handler: () => ({ saves: ++saves }),
    render: ({ saves }) => <p>saved {saves}</p>,
  });
  await withPage(
    (request) => {
      const url = new URL(request.url);
      if (url.pathname === "/save") return Save.handle(request);
      // Chrome treats 127.0.0.1 and localhost as two sites.
      const other = `http://localhost:${url.port}/save`;
      return render(
        <body>
          <form action={other} method="post">
            <button type="submit">Other site</button>
          </form>
          <form post={Save.bind()}>
            <button type="submit">Same site</button>
          </form>
        </body>,
        { doctype: true, injectHtmx: false },
      );
    },
    async (page) => {
      const home = page.url();
      await page.getByText("Other site").click();
      await page.waitForURL("**/save");
      assertEquals(saves, 0);
      await page.goto(home);
      await page.getByText("Same site").click();
      await expect(page.getByText("saved 1")).toBeVisible();
    },
    { path: "/save", status: 403 },
  );
});
