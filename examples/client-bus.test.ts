// @light-fp adapter -- browser tests
/**
 * Runs the client bus and HTMX in Chrome against the server in this file.
 */
import { assertEquals } from "@std/assert";
import { chromium, type Page } from "playwright";
import { expect } from "playwright/test";
import { jsx } from "hsx/jsx-runtime";
import {
  createSSEResponse,
  encodeSSEFrame,
  type Renderable,
  renderHtml,
  renderSSE,
} from "@srdjan/hsx";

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

/** A stream that stays open until the browser closes the connection. */
function openStream() {
  const state = { closed: false, send: (_html: string) => {} };
  const respond = (): Response =>
    createSSEResponse(
      new ReadableStream({
        start(controller) {
          state.send = (data) =>
            controller.enqueue(encodeSSEFrame({ event: "message", data }));
          state.send("<p>connected</p>");
        },
        cancel() {
          state.closed = true;
        },
      }),
    );
  return { state, respond };
}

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

Deno.test("client bus: a frame draws in an SVG panel and an SVG target", () =>
  withPage(
    [
      jsx("svg", { id: "chart", sseConnect: "/points" }),
      jsx("svg", { children: jsx("g", { id: "legend" }) }),
    ],
    {
      "/points": stream([
        jsx("circle", { id: "point", cx: 50, cy: 50, r: 10 }),
        jsx("g", {
          swapOob: "beforeend:#legend",
          children: jsx("rect", { id: "key", width: 10, height: 10 }),
        }),
      ]),
    },
    async (page) => {
      await expect(page.locator("#chart #point")).toBeVisible();
      await expect(page.locator("#legend #key")).toBeVisible();
    },
  ));

Deno.test("client bus: a panel that leaves the page closes its connection", () => {
  const feed = openStream();
  const ticker = openStream();
  return withPage(
    [
      jsx("section", {
        id: "live",
        children: jsx("div", { id: "feed", sseConnect: "/feed" }),
      }),
      jsx("div", {
        id: "ticker",
        sseConnect: "/ticker",
        on: "dismiss",
        act: "remove",
      }),
      jsx("aside", { id: "dock" }),
      jsx("button", {
        type: "button",
        delete: "/live",
        target: "#live",
        swap: "delete",
        children: "Close feed",
      }),
      jsx("button", {
        type: "button",
        emit: "dismiss",
        children: "Close ticker",
      }),
    ],
    {
      "/feed": feed.respond,
      "/ticker": ticker.respond,
      "/live": () => new Response(""),
    },
    async (page) => {
      await expect(page.locator("#feed")).toHaveText("connected");
      await expect(page.locator("#ticker")).toHaveText("connected");

      // A move keeps the connection: the next frame still arrives.
      await page.evaluate(() =>
        document.querySelector("#dock")?.append(
          document.querySelector("#live") ?? "",
        )
      );
      feed.state.send("<p>moved</p>");
      await expect(page.locator("#dock #feed")).toContainText("moved");

      await page.getByRole("button", { name: "Close feed" }).click();
      await expect.poll(() => feed.state.closed).toBe(true);
      assertEquals(ticker.state.closed, false);

      await page.getByRole("button", { name: "Close ticker" }).click();
      await expect.poll(() => ticker.state.closed).toBe(true);
    },
  );
});

Deno.test("htmx: a boosted link with pushUrl false keeps the address", () =>
  withPage(
    [
      jsx("a", {
        id: "quiet",
        href: "/quiet",
        behavior: "boost",
        pushUrl: false,
        children: "Quiet",
      }),
    ],
    {
      "/quiet": () =>
        new Response(
          renderHtml(
            jsx("a", {
              id: "loud",
              href: "/loud",
              behavior: "boost",
              children: "Loud",
            }),
          ),
          { headers: { "content-type": "text/html; charset=utf-8" } },
        ),
      "/loud": () =>
        new Response("<output>Loud page</output>", {
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    },
    async (page) => {
      await page.locator("#quiet").click();
      await expect(page.locator("#loud")).toBeVisible();
      assertEquals(new URL(page.url()).pathname, "/");

      await page.locator("#loud").click();
      await expect(page.locator("output")).toHaveText("Loud page");
      assertEquals(new URL(page.url()).pathname, "/loud");
    },
  ));

Deno.test("client bus: hide and show need no stylesheet rule", () =>
  withPage(
    [
      jsx("button", { type: "button", emit: "panel:close", children: "Close" }),
      jsx("button", { type: "button", emit: "panel:open", children: "Open" }),
      jsx("section", { id: "panel", children: "Panel" }),
      jsx("i", { on: "panel:close", act: "hide on #panel" }),
      jsx("i", { on: "panel:open", act: "show on #panel" }),
    ],
    {},
    async (page) => {
      await page.getByRole("button", { name: "Close" }).click();
      await expect(page.locator("#panel")).toBeHidden();

      await page.getByRole("button", { name: "Open" }).click();
      await expect(page.locator("#panel")).toBeVisible();
    },
  ));

Deno.test("htmx: behavior link loads a new document inside a boosted container", () =>
  withPage(
    jsx("nav", {
      boostInherited: true,
      children: [
        jsx("a", { href: "/next", target: "#main", children: "Boosted" }),
        jsx("a", { href: "/next", behavior: "link", children: "Plain" }),
        jsx("main", { id: "main" }),
      ],
    }),
    {
      "/next": () =>
        new Response("<output>Next page</output>", {
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    },
    async (page) => {
      const marked = () => page.evaluate(() => "marked" in globalThis);
      await page.evaluate(() => Object.assign(globalThis, { marked: true }));

      await page.getByRole("link", { name: "Boosted" }).click();
      await expect(page.locator("#main output")).toHaveText("Next page");
      assertEquals(await marked(), true);

      await page.getByRole("link", { name: "Plain" }).click();
      await expect(page.locator("body > output")).toHaveText("Next page");
      assertEquals(await marked(), false);
    },
  ));
