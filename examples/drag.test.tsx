// @light-fp adapter -- browser tests
/**
 * Uses a drag handle in Chrome on a page without HTMX and without the client
 * bus. `examples.test.ts` tests a drag with HTMX in the example `week-planner`.
 */
import { assertEquals } from "@std/assert";
import { renderHtml } from "@srdjan/hsx";
import { expect } from "playwright/test";
import { withPage } from "./test_support.ts";

const html = (body: string): Response =>
  new Response(body, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "default-src 'self'",
    },
  });

Deno.test("a drag sends a browser form with the values of each target, under a strict content policy", () =>
  withPage(
    async (request) =>
      request.method === "POST"
        ? html(
          `<!DOCTYPE html><title>Sent</title><p>${await request.text()}</p>`,
        )
        : html(renderHtml(
          <html lang="en">
            <head>
              <title>Cards</title>
            </head>
            <body>
              <form method="post" action="/move">
                <input type="hidden" name="version" value="1" />
                <button type="submit" name="how" value="move" drag>Card</button>
              </form>
              <section drop={{ column: "done", row: "0" }}>
                <h1>Done</h1>
                <p drop={{ row: "2" }}>Second row</p>
              </section>
            </body>
          </html>,
          { doctype: true },
        )),
    async (page) => {
      const from = await page.getByRole("button").boundingBox();
      const to = await page.getByText("Second row").boundingBox();
      assertEquals(await page.evaluate(() => "htmx" in globalThis), false);
      await page.mouse.move(from!.x + 5, from!.y + 5);
      await page.mouse.down();
      await page.mouse.move(to!.x + 10, to!.y + 10, { steps: 3 });
      await page.mouse.up();
      await expect(page).toHaveTitle("Sent");
      assertEquals(
        Object.fromEntries(new URLSearchParams(await page.innerText("p"))),
        { version: "1", how: "move", column: "done", row: "2" },
      );
    },
  ));
