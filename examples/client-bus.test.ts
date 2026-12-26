// @light-fp adapter -- browser tests
/**
 * Runs the client bus and HTMX in Chrome against the server in this file.
 */
import { assertEquals } from "@std/assert";
import { chromium, type Page } from "playwright";
import { expect } from "playwright/test";
import { jsx } from "hsx/jsx-runtime";
import { type Renderable, renderHtml, renderSSE } from "@srdjan/hsx";

// =============================================================================
// Helper
// =============================================================================

const SCRIPTS: Readonly<Record<string, URL>> = {
  "/static/htmx.js": new URL("../vendor/htmx/htmx.js", import.meta.url),
  "/static/hsx-bus.js": new URL(
    "../packages/hsx/runtime/hsx-bus.js",
    import.meta.url,
  ),
};

/**
 * Serves a page with the given body, the browser scripts, and the given routes.
 * The page must cause no page error, console error, or error status.
 */
async function withPage(
  content: Renderable,
  routes: Readonly<Record<string, () => Response>>,
  body: (page: Page) => Promise<void>,
): Promise<void> {
  const document = "<!DOCTYPE html>" + renderHtml(
    jsx("html", {
      children: [
        jsx("head", { children: jsx("title", { children: "Client bus" }) }),
        jsx("body", { children: content }),
      ],
    }),
  );
  const server = Deno.serve(
    { hostname: "127.0.0.1", port: 0, onListen: () => {} },
    async (request) => {
      const { pathname } = new URL(request.url);
      const route = routes[pathname];
      if (route) return route();
      const script = SCRIPTS[pathname];
      if (script) {
        return new Response(await Deno.readTextFile(script), {
          headers: { "content-type": "text/javascript; charset=utf-8" },
        });
      }
      if (pathname === "/favicon.ico") {
        return new Response(null, { status: 204 });
      }
      return new Response(document, {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    },
  );
  try {
    const browser = await chromium.launch({ channel: "chrome" });
    try {
      const page = await browser.newPage();
      const problems: string[] = [];
      page.on("pageerror", (error) => problems.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error") problems.push(message.text());
      });
      page.on("response", (response) => {
        if (response.status() >= 400) {
          problems.push(`${response.status()} ${response.url()}`);
        }
      });
      await page.goto(`http://127.0.0.1:${server.addr.port}/`);
      await body(page);
      assertEquals(problems, []);
    } finally {
      await browser.close();
    }
  } finally {
    await server.shutdown();
  }
}

/** One frame for each value, then the close frame. */
const stream = (...frames: readonly Renderable[]) => (): Response =>
  renderSSE((async function* () {
    yield* frames;
  })());

// =============================================================================
// Tests
// =============================================================================

Deno.test("client bus: a frame keeps shadow roots, finds its targets, and runs no script", () =>
  withPage(
    [
      jsx("p", { id: "1-count", children: "old" }),
      jsx("div", { id: "widgets", sseConnect: "/widgets" }),
    ],
    {
      "/widgets": stream(
        jsx("x-card", {
          children: jsx("template", {
            shadowrootmode: "open",
            children: [
              jsx("style", { children: "p { color: rgb(0, 128, 0); }" }),
              jsx("p", { children: "Shadow content" }),
            ],
          }),
        }),
        jsx("p", { id: "1-count", swapOob: "true", children: "new" }),
        [
          jsx("script", { children: "window.frameScriptRan = true;" }),
          jsx("output", { children: "last frame" }),
        ],
      ),
    },
    async (page) => {
      await expect(page.locator("output")).toHaveText("last frame");

      const widgetText = page.locator("x-card p");
      await expect(widgetText).toHaveText("Shadow content");
      await expect(widgetText).toHaveCSS("color", "rgb(0, 128, 0)");
      await expect(page.locator('[id="1-count"]')).toHaveText("new");
      assertEquals(
        await page.evaluate(() => "frameScriptRan" in globalThis),
        false,
      );
    },
  ));
