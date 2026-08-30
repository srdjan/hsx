import { assertEquals, assertExists } from "@std/assert";
import { DOMParser } from "@b-fuze/deno-dom";

Deno.test("host snippet replaces widgets and applies authenticated resize messages", async () => {
  const doc = new DOMParser().parseFromString(
    `<html><body>` +
      `<div id="widget" data-hsx-uri="https://app.example/embed/status"></div>` +
      `<div data-hsx-uri=""></div>` +
      `</body></html>`,
    "text/html",
  );
  const createElement = doc.createElement.bind(doc);
  doc.createElement = ((name: string) => {
    const element = createElement(name);
    if (name.toLowerCase() === "iframe") {
      const style = { cssText: "", height: "" };
      Object.defineProperties(element, {
        src: {
          get: () => element.getAttribute("src") ?? "",
          set: (value: string) => element.setAttribute("src", value),
        },
        title: {
          get: () => element.getAttribute("title") ?? "",
          set: (value: string) => element.setAttribute("title", value),
        },
        style: { value: style },
      });
    }
    return element;
  }) as typeof doc.createElement;
  const originalDocument = globalThis.document;
  const originalAddEventListener = globalThis.addEventListener;
  let messageHandler: ((event: MessageEvent) => void) | undefined;

  try {
    Object.assign(globalThis, {
      document: doc,
      addEventListener(
        type: string,
        listener: EventListenerOrEventListenerObject,
      ) {
        if (type === "message" && typeof listener === "function") {
          messageHandler = listener as (event: MessageEvent) => void;
        }
      },
    });

    await import(`./snippet.ts?case=${crypto.randomUUID()}`);

    const iframe = doc.querySelector("iframe");
    assertExists(iframe);
    assertEquals(
      iframe.getAttribute("src"),
      "https://app.example/embed/status",
    );
    assertEquals(iframe.getAttribute("loading"), "lazy");
    assertEquals(
      iframe.getAttribute("sandbox"),
      "allow-scripts allow-same-origin",
    );
    assertEquals(iframe.getAttribute("title"), "HSX Widget");
    assertExists(messageHandler);

    const source = {};
    Object.defineProperty(iframe, "contentWindow", { value: source });
    messageHandler({ data: null, source } as MessageEvent);
    messageHandler(
      { data: { type: "other", height: 200 }, source } as MessageEvent,
    );
    messageHandler(
      { data: { type: "hsx-resize", height: 0 }, source } as MessageEvent,
    );
    messageHandler({
      data: { type: "hsx-resize", height: 240 },
      source: {},
    } as MessageEvent);
    messageHandler({
      data: { type: "hsx-resize", height: 240 },
      source,
    } as MessageEvent);
    assertEquals(
      (iframe as unknown as HTMLIFrameElement).style.height,
      "240px",
    );
  } finally {
    Object.assign(globalThis, {
      document: originalDocument,
      addEventListener: originalAddEventListener,
    });
  }
});
