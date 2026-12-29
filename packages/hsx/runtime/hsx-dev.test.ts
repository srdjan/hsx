// @light-fp adapter -- tests a browser script with doubles of the browser
/**
 * Runs `hsx-dev.js` against a document from deno-dom. Chrome cannot hide a page
 * in `examples/dev.test.ts`, so the hidden page has its test here.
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

Deno.test("dev: a hidden page closes its stream, and a visible page shows the state of the server", async () => {
  const page = new DOMParser().parseFromString(
    "<html><head></head><body><h1>Desk</h1></body></html>",
    "text/html",
  );
  // deno-dom has no layout, so it has no style and no popover.
  Object.assign(Object.getPrototypeOf(page.createElement("aside")), {
    style: {},
    showPopover() {},
  });
  Object.assign(page, { currentScript: { dataset: { run: "one" } } });
  const streams: ReturnType<typeof openStream>[] = [];
  const closed = () => streams.map((stream) => stream.isClosed());
  const answer = Promise.withResolvers<Response>();
  const { fetch } = globalThis;
  Object.assign(globalThis, {
    document: page,
    location: { href: "http://localhost/" },
    EventSource: function () {
      const stream = openStream();
      streams.push(stream);
      return stream;
    },
    fetch: () => answer.promise,
  });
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
