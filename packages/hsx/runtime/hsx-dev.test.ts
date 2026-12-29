// @light-fp adapter -- tests a browser script with doubles of the browser
/**
 * Runs `hsx-dev.js` against a document from deno-dom. Chrome cannot hide a page
 * in `examples/dev.test.ts`, so the hidden page has its test here. The table of
 * swaps has the cases that need no browser.
 */
import { assertEquals, assertStringIncludes } from "@std/assert";
import { DOMParser } from "@b-fuze/deno-dom";

type Listener = (event: { readonly data: string }) => void;

const openStream = () => {
  const listeners = new Map<string, Listener>();
  let closed = false;
  return {
    isClosed: () => closed,
    send: (type: string, data: string) => listeners.get(type)?.({ data }),
    addEventListener: (type: string, listener: Listener) =>
      void listeners.set(type, listener),
    close: () => {
      closed = true;
    },
  };
};

/** A document that `hsx-dev.js` can use, and the streams that it opens. */
const openPage = (body: string) => {
  const page = new DOMParser().parseFromString(
    `<html><head></head><body>${body}</body></html>`,
    "text/html",
  );
  // deno-dom has no layout, so it has no style and no popover.
  Object.assign(Object.getPrototypeOf(page.createElement("aside")), {
    style: {},
    showPopover() {},
  });
  Object.assign(page, { currentScript: { dataset: { run: "one" } } });
  const streams: ReturnType<typeof openStream>[] = [];
  Object.assign(globalThis, {
    document: page,
    location: { href: "http://localhost/" },
    EventSource: function () {
      const stream = openStream();
      streams.push(stream);
      return stream;
    },
  });
  return { page, streams };
};

Deno.test("dev: a hidden page closes its stream, and a visible page shows the state of the server", async () => {
  const { page, streams } = openPage("<h1>Desk</h1>");
  const closed = () => streams.map((stream) => stream.isClosed());
  const answer = Promise.withResolvers<Response>();
  const { fetch } = globalThis;
  Object.assign(globalThis, { fetch: () => answer.promise });
  const setHidden = (hidden: boolean): void => {
    Object.defineProperty(page, "hidden", {
      value: hidden,
      configurable: true,
    });
    page.dispatchEvent(new Event("visibilitychange"));
  };
  try {
    await import("./hsx-dev.js");
    assertEquals(closed(), [false]);
    streams[0].send("run", "one");

    setHidden(true);
    assertEquals(closed(), [true]);
    setHidden(false);
    assertEquals(closed(), [true, false]);

    streams[1].send("fault", "TypeError: Seat 4 is missing");
    const panel = () => page.querySelector("aside")?.textContent ?? "";
    assertStringIncludes(panel(), "Seat 4 is missing");

    // The server started again while the page was hidden, and the page fails.
    streams[1].send("run", "two");
    assertEquals(panel(), "");
    answer.resolve(new Response("", { status: 503, statusText: "Busy" }));
    await new Promise((done) => setTimeout(done));
    assertStringIncludes(panel(), "503 Busy");
    assertStringIncludes(page.body.textContent, "Desk");
  } finally {
    Object.assign(globalThis, { fetch });
  }
});

Deno.test("dev: the panel says why a swap did not change the page", async () => {
  const { page } = openPage(
    '<form id="coupon"></form><button hx-status:422="swap:none"></button>' +
      '<p id="total"></p>',
  );
  await import("./hsx-dev.js?swaps");
  const none = [{ swapSpec: { style: "none" } }];
  const part = [...none, { swapSpec: { style: "outerHTML" } }];
  const ignored = (tag: string) =>
    "POST /coupon answered 422, and the page ignored it. " +
    `Permit the swap with statusSwap on ${tag}.`;
  const missing = (id: string) =>
    `The answer of POST /coupon changes #${id}, but the page has no such element.`;

  for (
    const [source, status, text, tasks, message] of [
      ["form", 422, "<p>Expired</p>", none, ignored('<form id="coupon">')],
      ["p", 422, "<p>Expired</p>", none, ignored('<p id="total">')],
      ["form", 422, " ", none, ""],
      ["form", 422, '<p id="total" hx-swap-oob="true">1</p>', part, ""],
      ["button", 422, "<p>Expired</p>", none, ""],
      ["form", 500, "Internal Server Error", none, ""],
      ["form", 200, '<p id="totl" hx-swap-oob="true">1</p>', none, "totl"],
      ["form", 200, '<p hx-swap-oob="beforeend:#rows">1</p>', none, "rows"],
      ["form", 200, '<p hx-swap-oob="beforeend:.row">1</p>', none, ""],
    ] as const
  ) {
    const ctx = {
      request: { method: "POST", action: "/coupon" },
      response: { status },
      sourceElement: page.querySelector(source),
      text,
    };
    for (const type of ["htmx:before:swap", "htmx:after:swap"]) {
      page.dispatchEvent(new CustomEvent(type, { detail: { ctx, tasks } }));
    }
    const wanted = /^\w+$/.test(message) ? missing(message) : message;
    assertEquals(page.querySelector("pre")?.textContent ?? "", wanted);
    page.querySelector("aside")?.remove();
  }

  page.body.innerHTML += '<p id="total"></p>';
  page.dispatchEvent(new CustomEvent("htmx:after:swap"));
  assertEquals(
    page.querySelector("pre")?.textContent,
    'Two elements have the ID "total".',
  );
});
