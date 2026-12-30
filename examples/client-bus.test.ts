// @light-fp adapter -- browser tests
/**
 * Runs the client bus and HTMX in Chrome against the server in this file.
 */
import { Buffer } from "node:buffer";
import { assert, assertEquals } from "@std/assert";
import type { Page } from "playwright";
import { expect } from "playwright/test";
import { jsx } from "hsx/jsx-runtime";
import {
  createSSEResponse,
  encodeSSEFrame,
  hsxComponent,
  HsxHttpError,
  hsxPage,
  id,
  once,
  type Renderable,
  renderHtml,
  renderSSE,
  route,
  saveBack,
  saveLost,
  serveComponents,
  SSE_CLOSE_EVENT,
  uploadProgress,
} from "@srdjan/hsx";
import { serveAssets } from "@srdjan/hsx/assets";
import {
  changes,
  ok,
  place,
  type Region,
  serveRegion,
  type ServeRegionOptions,
  watch,
} from "@srdjan/hsx/regions";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";
import { withPage } from "./test_support.ts";

// =============================================================================
// Helper
// =============================================================================

/** Opens a page with the given body, and serves the given routes. */
function withBody(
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
  return withPage((request) =>
    routes[new URL(request.url).pathname]?.() ??
      new Response(document, {
        headers: { "content-type": "text/html; charset=utf-8" },
      }), body);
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
  withBody(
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

for (
  const [injectHtmx, pinnedText] of [
    [true, "Pinned"],
    [false, "Replaced"],
  ] as const
) {
  const how = injectHtmx ? "with HTMX" : "without HTMX";
  Deno.test(`client bus: a morph panel ${how} shows each frame, its shadow roots, and its targets`, () => {
    const card = (mode: "open" | "closed", text: string, css: string) =>
      jsx("x-card", {
        id: mode,
        "data-widget": "x-card",
        children: jsx("template", {
          shadowrootmode: mode,
          children: [
            jsx("style", { children: css }),
            jsx("p", { children: text }),
          ],
        }),
      });
    const pinned = (text: string) =>
      jsx("x-pinned", {
        id: "pinned",
        "data-widget": "x-pinned",
        morphSkip: true,
        children: jsx("template", {
          shadowrootmode: "open",
          children: jsx("span", { children: text }),
        }),
      });
    const clock = jsx("x-clock", {
      id: "clock",
      "data-widget": "x-clock",
      get: "/touch",
      trigger: "pulse from:body prevent",
      children: jsx("template", { shadowrootmode: "open", children: "Clock" }),
    });
    const document = "<!DOCTYPE html>" + renderHtml(
      jsx("html", {
        children: [
          jsx("head", { children: jsx("title", { children: "Morph" }) }),
          jsx("body", {
            children: [
              jsx("p", { id: "count", children: "old" }),
              jsx("div", { sseConnect: "/frames", swap: "innerMorph" }),
            ],
          }),
        ],
      }),
      { injectHtmx },
    );
    const frames = stream(
      clock,
      [
        jsx("p", { id: "count", swapOob: "true", children: "new" }),
        clock,
        card("open", "First card", "p { color: red }"),
        card("closed", "First card", ":host { display: block; height: 20px }"),
        pinned("Pinned"),
        jsx("output", { children: "first frame" }),
      ],
      [
        card("open", "Shadow content", "p { color: green }"),
        card("closed", "New card", ":host { display: block; height: 40px }"),
        pinned("Replaced"),
        jsx("output", { children: "last frame" }),
      ],
    );
    return withPage(
      (request) =>
        new URL(request.url).pathname === "/frames"
          ? frames()
          : new Response(document, {
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
      async (page) => {
        await expect(page.locator("output")).toHaveText(["last frame"]);
        await expect(page.locator("x-card p")).toHaveText("Shadow content");
        await expect(page.locator("x-card p")).toHaveCSS(
          "color",
          "rgb(0, 128, 0)",
        );
        await expect(page.locator("#closed")).toHaveCSS("height", "40px");
        await expect(page.locator("#pinned span")).toHaveText(pinnedText);
        await expect(page.locator("#count")).toHaveText("new");
        // A removed clock must no longer cancel events on the page.
        assertEquals(
          await page.evaluate(() =>
            globalThis.document.body.dispatchEvent(
              new Event("pulse", { cancelable: true }),
            )
          ),
          true,
        );
        assertEquals(
          await page.evaluate(() => "htmx" in globalThis),
          injectHtmx,
        );
      },
    );
  });
}

Deno.test("client bus: a morph gives a new autofocus field the focus only when no element has it", () => {
  const live = openStream();
  const field = (name: string) =>
    jsx("input", { id: name, "aria-label": name, autoFocus: true });
  return withBody(
    [
      field("outside"),
      jsx("div", { sseConnect: "/fields", swap: "innerMorph" }),
    ],
    { "/fields": live.respond },
    async (page) => {
      await expect(page.getByText("connected")).toBeVisible();
      await page.getByLabel("outside").blur();
      live.state.send(renderHtml(field("first")));
      await expect(page.getByLabel("first")).toBeFocused();
      live.state.send(renderHtml([field("second"), field("first")]));
      await expect(page.getByLabel("second")).toBeVisible();
      await expect(page.getByLabel("first")).toBeFocused();
    },
  );
});

Deno.test("client bus: a field that a morph moves keeps the focus in a browser without moveBefore", () => {
  const live = openStream();
  const item = jsx("li", {
    id: "item",
    children: jsx("input", {
      id: "name",
      "aria-label": "Name",
      "data-widget": "input",
    }),
  });
  const lists = (left: Renderable, right: Renderable) =>
    renderHtml([
      jsx("ul", { id: "left", children: left }),
      jsx("ul", { id: "right", children: right }),
    ]);
  return withBody(
    jsx("div", { sseConnect: "/lists", swap: "innerMorph" }),
    { "/lists": live.respond },
    async (page) => {
      await expect(page.getByText("connected")).toBeVisible();
      await page.evaluate(() =>
        Reflect.deleteProperty(Element.prototype, "moveBefore")
      );
      live.state.send(lists(item, null));
      await page.locator("#left").getByLabel("Name").fill("Ana");
      live.state.send(lists(null, item));
      const moved = page.locator("#right").getByLabel("Name");
      await expect(moved).toHaveValue("Ana");
      await expect(moved).toBeFocused();
    },
  );
});

Deno.test("client bus: a frame draws in an SVG panel and an SVG target", () =>
  withBody(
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

Deno.test("client bus: a finished panel can switch feeds in place", () =>
  withBody(
    [
      jsx("div", { id: "feed", sseConnect: "/first" }),
      jsx("button", {
        get: "/next",
        target: "#feed",
        swap: "outerMorph",
        children: "Next report",
      }),
    ],
    {
      "/first": stream("First report"),
      "/second": stream("Second report"),
      "/next": () =>
        new Response(
          renderHtml(jsx("div", { id: "feed", sseConnect: "/second" })),
          { headers: { "content-type": "text/html" } },
        ),
    },
    async (page) => {
      const feed = page.locator("#feed");
      await expect(feed).toHaveText("First report");
      await page.getByRole("button", { name: "Next report" }).click();
      await expect(feed).toHaveText("Second report");
    },
  ));

Deno.test("client bus: a panel that leaves the page closes its connection", () => {
  const feed = openStream();
  const ticker = openStream();
  return withBody(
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
  withBody(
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

Deno.test("htmx: an error that changes nothing on the page keeps the address", () => {
  const Item = hsxComponent("/items/:id", {
    handler: (_request, { id }): string => {
      if (id === "gone") throw new HsxHttpError(404, "No such item");
      if (id === "broken") throw new Error("private");
      return id;
    },
    render: (id) => `Item ${id}`,
    reportError: () => {},
  });
  const links = ["gone", "broken", "7"].map((id) =>
    jsx("a", {
      get: Item.bind({ id }),
      target: "#item",
      pushUrl: true,
      children: id,
    })
  );
  const Page = hsxPage(() =>
    jsx("html", {
      lang: "en",
      children: [
        jsx("head", { children: jsx("title", { children: "Items" }) }),
        jsx("body", {
          children: [links, jsx("output", { id: "item", children: "None" })],
        }),
      ],
    })
  );
  return withPage(
    (request) => serveComponents([Item], request) ?? Page.render(),
    async (page) => {
      for (const id of ["gone", "broken"]) {
        const answer = page.waitForResponse(`**/items/${id}`);
        await page.getByRole("link", { name: id }).click();
        await (await answer).finished();
      }
      await page.getByRole("link", { name: "7" }).click();
      await expect(page.locator("output")).toHaveText("Item 7");
      assertEquals(new URL(page.url()).pathname, "/items/7");
      await page.goBack();
      assertEquals(new URL(page.url()).pathname, "/");
    },
    [{ path: "/items/gone", status: 404 }, {
      path: "/items/broken",
      status: 500,
    }],
  );
});

Deno.test("client bus: dismissing a message also refreshes the count", () =>
  withBody(
    [
      jsx("button", { emit: "dismiss", children: "Dismiss" }),
      jsx("div", {
        on: "dismiss",
        act: "remove",
        get: "/count",
        trigger: "dismiss from:body",
        target: "#count",
        swap: "innerHTML",
        children: "Current message",
      }),
      jsx("output", { id: "count", children: "0" }),
    ],
    {
      "/count": () =>
        new Response("1", { headers: { "content-type": "text/html" } }),
    },
    async (page) => {
      await page.getByRole("button", { name: "Dismiss" }).click();
      await expect(page.getByText("Current message")).toHaveCount(0);
      await expect(page.locator("#count")).toHaveText("1");
    },
  ));

Deno.test("client bus: hide and show need no stylesheet rule", () =>
  withBody(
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

Deno.test("client bus: open shows a modal dialog and a message, and a repeat keeps them", () =>
  withBody(
    [
      jsx("button", { type: "button", emit: "lend:ask", children: "Lend" }),
      jsx("dialog", {
        on: "lend:ask",
        act: "open",
        "aria-label": "Lend a tool",
        children: "Which tool?",
      }),
      jsx("div", {
        popover: "manual",
        role: "status",
        on: "tool:lent",
        act: "open",
        children: "The ladder is on loan.",
      }),
    ],
    {},
    async (page) => {
      const dialog = page.getByRole("dialog", { name: "Lend a tool" });
      const message = page.getByText("The ladder is on loan.");
      await expect(dialog).toBeHidden();
      await expect(message).toBeHidden();

      await page.getByRole("button", { name: "Lend" }).click();
      await expect(dialog).toBeVisible();

      for (const name of ["tool:lent", "tool:lent", "lend:ask"]) {
        await page.locator("body").dispatchEvent(name);
        await expect(message).toBeVisible();
        await expect(dialog).toBeVisible();
      }

      // The browser closes only a modal dialog with this key.
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(message).toBeVisible();
    },
  ));

Deno.test("client bus: hide and show work on display:flex elements with hsx-styles", () => {
  const document = "<!DOCTYPE html>" + renderHtml(
    jsx("html", {
      children: [
        jsx("head", {
          children: [
            jsx("title", { children: "Client bus" }),
            jsx("link", { rel: "stylesheet", href: HSX_STYLES_HREF }),
            jsx("style", { children: "#panel { display: flex; }" }),
          ],
        }),
        jsx("body", {
          children: [
            jsx("button", {
              type: "button",
              emit: "panel:close",
              children: "Close",
            }),
            jsx("button", {
              type: "button",
              emit: "panel:open",
              children: "Open",
            }),
            jsx("section", { id: "panel", children: "Panel" }),
            jsx("i", { on: "panel:close", act: "hide on #panel" }),
            jsx("i", { on: "panel:open", act: "show on #panel" }),
          ],
        }),
      ],
    }),
  );
  return withPage(
    (request) =>
      serveAssets(request, { [HSX_STYLES_PATH]: hsxStyles }) ??
        new Response(document, {
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    async (page) => {
      await expect(page.locator("#panel")).toHaveCSS("display", "flex");

      await page.getByRole("button", { name: "Close" }).click();
      await expect(page.locator("#panel")).toBeHidden();
      await expect(page.locator("#panel")).toHaveCSS("display", "none");

      await page.getByRole("button", { name: "Open" }).click();
      await expect(page.locator("#panel")).toBeVisible();
      await expect(page.locator("#panel")).toHaveCSS("display", "flex");
    },
  );
});

Deno.test("htmx: behavior link loads a new document inside a boosted container", () =>
  withBody(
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

Deno.test("client bus: native EventSource resumes with Last-Event-ID and stops on close", () => {
  const seenIds: (string | null)[] = [];
  let requests = 0;
  const document = "<!DOCTYPE html>" + renderHtml(
    jsx("html", {
      children: [
        jsx("head", { children: jsx("title", { children: "Client bus" }) }),
        jsx("body", {
          children: jsx("div", {
            id: "feed",
            sseConnect: "/resume",
            sseSwap: "message",
            sseResume: true,
            swap: "beforeend",
          }),
        }),
      ],
    }),
  );

  return withPage(
    (request) => {
      if (new URL(request.url).pathname !== "/resume") {
        return new Response(document, {
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
      requests += 1;
      if (requests === 1) {
        seenIds.push(request.headers.get("last-event-id"));
        return createSSEResponse(
          new ReadableStream({
            start(controller) {
              controller.enqueue(
                encodeSSEFrame({
                  id: "t:1",
                  retry: 50,
                  event: "message",
                  data: "<p>one</p>",
                }),
              );
              controller.close();
            },
          }),
        );
      }
      if (requests === 2) {
        seenIds.push(request.headers.get("last-event-id"));
        return createSSEResponse(
          new ReadableStream({
            start(controller) {
              controller.enqueue(
                encodeSSEFrame({
                  id: "t:2",
                  event: "message",
                  data: "<p>two</p>",
                }),
              );
              controller.enqueue(
                encodeSSEFrame({ event: SSE_CLOSE_EVENT, data: "" }),
              );
              controller.close();
            },
          }),
        );
      }
      return new Response(null, { status: 204 });
    },
    async (page) => {
      await expect(page.locator("#feed p")).toHaveText(["one", "two"]);
      assertEquals(seenIds, [null, "t:1"]);
      await page.evaluate(() => {
        globalThis.document.dispatchEvent(new Event("htmx:after:settle"));
      });
      await page.waitForTimeout(150);
      assertEquals(requests, 2);
    },
  );
});

// =============================================================================
// A placed live region recovers
// =============================================================================

/** A page with one live region that counts, a note field, and two messages. */
function liveWall() {
  const state = { count: 0, streams: 0, requests: 0 };
  const feed = changes();
  const wall: Region<number, never> = {
    target: id("wall"),
    href: route("/wall").bind(),
    source: watch(feed.on(), () => Promise.resolve(ok(state.count))),
    view: (count) => [
      jsx("output", { children: count }),
      jsx("input", { id: "note", "aria-label": "Note" }),
    ],
    failed: () => "failed",
  };
  const document = "<!DOCTYPE html>" + renderHtml(
    jsx("html", {
      children: [
        jsx("head", { children: jsx("title", { children: "Live wall" }) }),
        jsx("body", {
          children: [
            place(wall, "Loading", "morph"),
            jsx("p", { id: "link", role: "status" }),
            jsx("template", {
              on: "hsx:live-lost",
              act: "set-text lost on #link",
            }),
            jsx("template", {
              on: "hsx:live-back",
              act: "set-text back on #link",
            }),
            jsx("button", {
              type: "button",
              get: "/ping",
              target: "#pong",
              children: "Ping",
            }),
            jsx("p", { id: "pong" }),
            jsx("button", {
              type: "button",
              get: "/other",
              target: "#wall",
              swap: "outerMorph",
              children: "Other",
            }),
          ],
        }),
      ],
    }),
  );
  const html = { headers: { "content-type": "text/html; charset=utf-8" } };
  const other = { ...wall, href: route("/other-wall").bind() };
  /** Answers each path except `/wall`. */
  const page = async (request: Request): Promise<Response> => {
    const { pathname } = new URL(request.url);
    if (pathname === "/other-wall") return serveRegion(request, other);
    if (pathname === "/other") {
      return new Response(renderHtml(place(other, "Loading", "morph")), html);
    }
    if (pathname !== "/ping") return new Response(document, html);
    // Longer than the first wait of a region that tries again.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return new Response("pong", html);
  };
  /** A short stream, so the browser connects again in each test. */
  const live = (
    request: Request,
    options: ServeRegionOptions = { maxAgeMs: 200 },
  ): Promise<Response> => {
    state.requests += 1;
    if (request.headers.get("accept")?.includes("text/event-stream")) {
      state.streams += 1;
    }
    return serveRegion(request, wall, options);
  };
  const change = (): void => {
    state.count += 1;
    feed.notify();
  };
  const isWall = (request: Request): boolean =>
    new URL(request.url).pathname === "/wall";
  return { state, page, live, change, isWall };
}

Deno.test("client bus: a placed live region returns after an outage, and keeps the field", () => {
  const { state, page: other, live, change, isWall } = liveWall();
  let down = false;
  return withPage(
    (request) =>
      !isWall(request)
        ? other(request)
        : down
        ? new Response("Bad gateway", { status: 503 })
        : live(request),
    async (page) => {
      const wall = page.locator("#wall");
      const note = page.getByLabel("Note");
      await expect(wall.locator("output")).toHaveText("0");
      await note.fill("my words");

      // The stream ends on schedule. That is not a loss.
      await expect.poll(() => state.streams, { timeout: 15_000 })
        .toBeGreaterThan(2);
      change();
      await expect(wall.locator("output")).toHaveText("1");
      await expect(page.locator("#link")).toHaveText("");

      // Each stream is short, but the region does not ask without a pause.
      const asked = state.requests;
      await page.getByRole("button", { name: "Ping" }).click();
      await expect(page.locator("#pong")).toHaveText("pong");
      assert(state.requests - asked <= 2);
      await note.focus();

      down = true;
      await expect(wall).toHaveAttribute("data-hsx-live", "lost", {
        timeout: 15_000,
      });
      await expect(wall).toHaveAttribute("aria-busy", "true");
      await expect(page.locator("#link")).toHaveText("lost");
      await expect(wall.locator("output")).toHaveText("1");

      change();
      down = false;
      await expect(wall.locator("output")).toHaveText("2", { timeout: 15_000 });
      await expect(wall).toHaveAttribute("data-hsx-live", "");
      await expect(wall).not.toHaveAttribute("aria-busy");
      await expect(page.locator("#link")).toHaveText("back");
      await expect(note).toBeFocused();
      await expect(note).toHaveValue("my words");
    },
    { path: "/wall", status: 503 },
  );
});

Deno.test("client bus: a lost live region waits as the server asks, and returns with the network", () => {
  const { state, page: other, live, isWall } = liveWall();
  let down = false;
  return withPage(
    (request) => {
      if (!isWall(request)) return other(request);
      if (!down) return live(request);
      state.requests += 1;
      return new Response("Busy", {
        status: 503,
        headers: { "retry-after": "30" },
      });
    },
    async (page) => {
      const wall = page.locator("#wall");
      await expect(wall.locator("output")).toHaveText("0");
      down = true;
      await expect(wall).toHaveAttribute("data-hsx-live", "lost", {
        timeout: 15_000,
      });
      const asked = state.requests;
      await page.getByRole("button", { name: "Ping" }).click();
      await expect(page.locator("#pong")).toHaveText("pong");
      assertEquals(state.requests, asked);

      down = false;
      await page.evaluate(() => globalThis.dispatchEvent(new Event("online")));
      await expect(wall).toHaveAttribute("data-hsx-live", "");
      await expect(page.locator("#link")).toHaveText("back");
    },
    { path: "/wall", status: 503 },
  );
});

Deno.test("client bus: a new feed in a lost live region is live again", () => {
  const { page: other, live, isWall } = liveWall();
  let down = false;
  return withPage(
    (request) =>
      !isWall(request)
        ? other(request)
        : down
        ? new Response("Bad gateway", { status: 503 })
        : live(request),
    async (page) => {
      const wall = page.locator("#wall");
      await expect(wall.locator("output")).toHaveText("0");
      down = true;
      await expect(page.locator("#link")).toHaveText("lost", {
        timeout: 15_000,
      });
      await page.getByRole("button", { name: "Other" }).click();
      await expect(page.locator("#link")).toHaveText("back");
      await expect(wall).not.toHaveAttribute("aria-busy");
      await expect(wall.locator("output")).toHaveText("0");
    },
    { path: "/wall", status: 503 },
  );
});

Deno.test("client bus: a refused live region shows the answer once, and asks no more", () => {
  const { state, page: other, live, isWall } = liveWall();
  let allowed = true;
  return withPage(
    (request) => {
      if (!isWall(request)) return other(request);
      if (allowed) return live(request);
      state.requests += 1;
      return new Response('<p role="alert">Sign in again</p>', {
        status: 401,
        headers: { "content-type": "text/html" },
      });
    },
    async (page) => {
      const wall = page.locator("#wall");
      await expect(wall.locator("output")).toHaveText("0");
      allowed = false;
      await expect(wall).toHaveAttribute("data-hsx-live", "ended", {
        timeout: 15_000,
      });
      await expect(wall.getByRole("alert")).toHaveText("Sign in again");
      await expect(wall.locator("output")).toHaveCount(0);

      const asked = state.requests;
      await page.evaluate(() => globalThis.dispatchEvent(new Event("online")));
      await page.getByRole("button", { name: "Ping" }).click();
      await expect(page.locator("#pong")).toHaveText("pong");
      assertEquals(state.requests, asked);
      await expect(wall.getByRole("alert")).toHaveCount(1);
    },
    { path: "/wall", status: 401 },
  );
});

Deno.test("client bus: a live region loses its text at once when the person signs out in another window", () => {
  const { page: other, live, isWall } = liveWall();
  const session = new AbortController();
  // The guard that each handler of an application calls.
  const signedIn = (): void => {
    if (session.signal.aborted) throw new HsxHttpError(401, "Sign in first.");
  };
  const wall = {
    ...route("/wall"),
    methods: ["GET"] as const,
    handle: async (request: Request) => {
      signedIn();
      return await live(request, { until: session.signal });
    },
  };
  return withPage(
    (request) =>
      isWall(request) ? serveComponents([wall], request)! : other(request),
    async (page) => {
      const region = page.locator("#wall");
      await expect(region.locator("output")).toHaveText("0");
      session.abort();
      // EventSource waits 3 seconds after a normal end of a stream.
      await expect(region).toHaveAttribute("data-hsx-live", "ended", {
        timeout: 1500,
      });
      await expect(region.locator("output")).toHaveCount(0);
      await expect(region.getByRole("alert")).toBeVisible();
    },
    { path: "/wall", status: 401 },
  );
});

Deno.test("client bus: a full document becomes a short message in a live region", () => {
  const { page: other, live, isWall } = liveWall();
  let found = true;
  return withPage(
    (request) =>
      !isWall(request) ? other(request) : found ? live(request) : new Response(
        "<!DOCTYPE html><html><head><title>Lost</title></head>" +
          "<body><h1>Not found</h1></body></html>",
        { status: 404, headers: { "content-type": "text/html" } },
      ),
    async (page) => {
      const wall = page.locator("#wall");
      await expect(wall.locator("output")).toHaveText("0");
      found = false;
      await expect(wall).toHaveAttribute("data-hsx-live", "ended", {
        timeout: 15_000,
      });
      await expect(wall.getByRole("alert")).toBeVisible();
      await expect(wall.locator("output")).toHaveCount(0);
      await expect(wall.locator("h1")).toHaveCount(0);
    },
    { path: "/wall", status: 404 },
  );
});

// =============================================================================
// A form with a once() key goes out again
// =============================================================================

/** A page with a form. Each request takes the next answer. */
const savePage = (
  answers: readonly ((request: Request) => Response | Promise<Response>)[],
  field: Readonly<Record<string, string>> = once().field(),
) => {
  const requests: Record<string, string>[] = [];
  const page = "<!DOCTYPE html>" + renderHtml(
    jsx("html", {
      children: [
        jsx("head", {
          children: [
            jsx("title", { children: "Save" }),
            // One try takes at most this time.
            jsx("meta", {
              name: "htmx-config",
              content: '{"defaultTimeout":500}',
            }),
          ],
        }),
        jsx("body", {
          children: [
            jsx("form", {
              id: "save",
              post: "/save",
              target: "#answer",
              children: [
                jsx("input", field),
                jsx("input", { name: "amount", "aria-label": "Amount" }),
                jsx("button", { type: "submit", children: "Save" }),
              ],
            }),
            jsx("p", {
              id: "events",
              on: saveLost,
              act: "set-attr title=$detail.target; set-text lost",
            }),
            jsx("template", {
              on: saveBack,
              act: "set-text back on #events",
            }),
            jsx("p", { id: "answer" }),
          ],
        }),
      ],
    }),
  );
  const respond = async (request: Request): Promise<Response> => {
    if (new URL(request.url).pathname !== "/save") {
      return new Response(page, { headers: { "content-type": "text/html" } });
    }
    requests.push(
      Object.fromEntries(new URLSearchParams(await request.text())),
    );
    return answers[requests.length - 1](request);
  };
  return { requests, respond };
};

const saved = (): Response =>
  new Response("Saved", { headers: { "content-type": "text/html" } });
const unavailable = (retryAfter: string) => (): Response =>
  new Response("No service", {
    status: 503,
    headers: { "retry-after": retryAfter },
  });

Deno.test("client bus: a form with a once() key goes out again until an answer arrives", () => {
  const { requests, respond } = savePage([
    // No answer before the browser gives up.
    ({ signal }) =>
      new Promise<Response>((resolve) =>
        signal.addEventListener("abort", () => resolve(saved()))
      ),
    unavailable("30"),
    // The connection stops after the headers.
    () =>
      new Response(
        new ReadableStream({
          start: (body) => {
            body.enqueue(new TextEncoder().encode("Sav"));
            setTimeout(() => body.error(new Error("stop")), 50);
          },
        }),
      ),
    saved,
    saved,
  ]);
  return withPage(respond, async (page) => {
    const form = page.locator("#save");
    const events = page.locator("#events");
    const answer = page.locator("#answer");
    /** The network returns, so the browser does not wait longer. */
    const online = (count: number) =>
      expect.poll(async () => {
        await page.evaluate(() =>
          globalThis.dispatchEvent(new Event("online"))
        );
        return requests.length;
      }).toBeGreaterThanOrEqual(count);

    await page.getByLabel("Amount").fill("5");
    await page.getByRole("button").click();
    await expect(events).toHaveText("lost");
    await expect(events).toHaveAttribute("title", "save");
    await expect(form).toHaveAttribute("data-hsx-save", "lost");
    await expect(form).toHaveAttribute("aria-busy", "true");
    await online(4);
    await expect(answer).toHaveText("Saved");
    await expect(events).toHaveText("back");
    await expect(form).not.toHaveAttribute("data-hsx-save");
    await expect(form).not.toHaveAttribute("aria-busy");
    assertEquals(requests, Array(4).fill(requests[0]));
    assertEquals(requests[0].amount, "5");

    // A second equal save on purpose is a new one.
    await page.getByRole("button").click();
    await expect.poll(() => requests.length).toBe(5);
    assert(requests[4]["hsx-once"].length > 20);
    assert(requests[4]["hsx-once"] !== requests[0]["hsx-once"]);
  }, [
    { path: "/save", status: 503 },
    { path: "/save", status: "net::" },
  ]);
});

Deno.test("client bus: a change of the form stops the repeats and keeps the key", () => {
  const { requests, respond } = savePage([unavailable("30"), saved]);
  return withPage(respond, async (page) => {
    const events = page.locator("#events");
    await page.getByLabel("Amount").fill("5");
    await page.getByRole("button").click();
    await expect(events).toHaveText("lost");

    await page.getByLabel("Amount").fill("6");
    await expect(events).toHaveText("back");
    await expect(page.locator("#save")).not.toHaveAttribute("aria-busy");
    await page.getByRole("button").click();
    await expect(page.locator("#answer")).toHaveText("Saved");
    assertEquals(requests.map(({ amount }) => amount), ["5", "6"]);
    assertEquals(requests[1]["hsx-once"], requests[0]["hsx-once"]);
  }, { path: "/save", status: 503 });
});

Deno.test("client bus: a 500, or a form without a key, does not go out again", async () => {
  const fault = () => new Response("Fault", { status: 500 });
  for (
    const [first, status, field] of [
      [fault, 500, once().field()],
      [unavailable("1"), 503, { type: "hidden", name: "other", value: "1" }],
    ] as const
  ) {
    const { requests, respond } = savePage([first, saved], field);
    await withPage(respond, async (page) => {
      const answered = page.waitForResponse((r) => r.status() === status);
      await page.getByRole("button").click();
      await (await answered).finished();
      await expect(page.locator("#save")).not.toHaveClass(/htmx-request/);
      await expect(page.locator("#save")).not.toHaveAttribute("data-hsx-save");
      assertEquals(requests.length, 1);

      // The same key: the effect can have come before the fault.
      await page.getByRole("button").click();
      await expect(page.locator("#answer")).toHaveText("Saved");
      assertEquals(requests, Array(2).fill(requests[0]));
    }, { path: "/save", status });
  }
});

Deno.test("client bus: a file with a once() key is stored one time when the answer is lost", () => {
  const store = once<number>();
  const stored: string[] = [];
  let requests = 0;
  let late = (): void => {};
  const document = "<!DOCTYPE html>" + renderHtml(
    jsx("html", {
      children: [
        jsx("head", {
          children: [
            jsx("title", { children: "Upload" }),
            // One try takes at most this time.
            jsx("meta", {
              name: "htmx-config",
              content: '{"defaultTimeout":500}',
            }),
          ],
        }),
        jsx("body", {
          children: [
            jsx("form", {
              post: "/files",
              enctype: "multipart/form-data",
              target: "#answer",
              children: [
                jsx("input", store.field()),
                jsx("input", {
                  type: "file",
                  name: "file",
                  "aria-label": "File",
                }),
                jsx("button", { type: "submit", children: "Upload" }),
              ],
            }),
            jsx("output", {
              on: uploadProgress,
              act: "set-text $detail.percent",
            }),
            jsx("p", { id: "answer" }),
          ],
        }),
      ],
    }),
  );
  const respond = async (request: Request): Promise<Response> => {
    if (new URL(request.url).pathname !== "/files") {
      return new Response(document, {
        headers: { "content-type": "text/html" },
      });
    }
    const form = await request.formData();
    const file = form.get("file");
    const name = file instanceof File ? file.name : "";
    await store.run(form, name, () => stored.push(name));
    requests++;
    // The first answer comes too late: the form is here a second time.
    if (requests > 1) {
      late();
      return saved();
    }
    return new Promise<Response>((resolve) => late = () => resolve(saved()));
  };
  return withPage(respond, async (page) => {
    await page.getByLabel("File").setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.alloc(2048),
    });
    await page.getByRole("button", { name: "Upload" }).click();
    try {
      await expect(page.locator("#answer")).toHaveText("Saved");
    } finally {
      // The server stops only after each answer.
      late();
    }
    await expect(page.getByRole("status")).toHaveText("100");
    assertEquals([requests, stored], [2, ["notes.txt"]]);
  });
});

const field = (name: string, autoFocus = true) =>
  jsx("input", { id: name, "aria-label": name, autoFocus });

Deno.test("client bus: a frame with a new autofocus field leaves the focus in a field outside the panel", () => {
  const live = openStream();
  return withBody(
    [
      field("outside", false),
      jsx("div", { sseConnect: "/f", swap: "innerMorph" }),
    ],
    { "/f": live.respond },
    async (page) => {
      await expect(page.getByText("connected")).toBeVisible();
      await page.getByLabel("outside").focus();
      live.state.send(renderHtml(field("first")));
      await expect(page.getByLabel("first")).toBeVisible();
      await expect(page.getByLabel("outside")).toBeFocused();
    },
  );
});

Deno.test("client bus: a frame that keeps an autofocus field does not give it the focus again", () => {
  const live = openStream();
  return withBody(
    [field("outside"), jsx("div", { sseConnect: "/f", swap: "innerMorph" })],
    { "/f": live.respond },
    async (page) => {
      await expect(page.getByText("connected")).toBeVisible();
      // The browser gives one autofocus itself. This field takes it.
      await page.getByLabel("outside").blur();
      live.state.send(renderHtml(field("first")));
      await expect(page.getByLabel("first")).toBeFocused();
      await page.getByLabel("first").blur();
      live.state.send(
        renderHtml([field("first"), jsx("p", { children: "again" })]),
      );
      await expect(page.getByText("again")).toBeVisible();
      assertEquals(
        await page.evaluate(() => document.activeElement === document.body),
        true,
      );
    },
  );
});

Deno.test("client bus: HTMX runs a control that a frame puts beside the panel", () => {
  const live = openStream();
  return withBody(jsx("div", { sseConnect: "/f", swap: "afterend" }), {
    "/f": live.respond,
    "/more": () =>
      new Response("loaded", { headers: { "content-type": "text/html" } }),
  }, async (page) => {
    await expect(page.getByText("connected")).toBeVisible();
    live.state.send(
      renderHtml(jsx("button", { get: "/more", children: "More" })),
    );
    await page.getByRole("button", { name: "More" }).click();
    await expect(page.getByText("loaded")).toBeVisible();
  });
});

Deno.test("client bus: a morph panel shows a widget inside the light DOM of another widget", () => {
  const live = openStream();
  const card = (name: string, children: Renderable) =>
    `<x-card id="${name}" data-widget="x-card"><template shadowrootmode="open"><p>${name}</p><slot></slot></template>${children}</x-card>`;
  return withBody(jsx("div", { sseConnect: "/f", swap: "innerMorph" }), {
    "/f": live.respond,
  }, async (page) => {
    await expect(page.getByText("connected")).toBeVisible();
    live.state.send(card("outer", card("inner", "<i>end</i>")));
    await expect(page.locator("#inner p")).toHaveText("inner");
    await expect(page.locator("#outer")).toHaveCount(1);
    await expect(page.locator("#outer > #inner > i")).toBeVisible();
  });
});
