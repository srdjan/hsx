// @light-fp adapter -- tests a browser script with doubles of the browser
/**
 * Runs `htmx-focus.js` against a document from deno-dom, for an order of events
 * that Chrome does not give on request. `examples/examples.test.ts` tests the
 * title and the focus in Chrome.
 */
import { assertEquals } from "@std/assert";
import { DOMParser } from "@b-fuze/deno-dom";

Deno.test("with two requests, only the button that the person used last gets the focus back", async () => {
  const page = new DOMParser().parseFromString(
    '<button id="first"></button><button id="second"></button>',
    "text/html",
  );
  Object.assign(Object.getPrototypeOf(page.body), {
    style: {},
    attachShadow: () => page.createElement("div"),
  });
  Object.assign(globalThis, { document: page });
  const [first, second] = page.querySelectorAll("button");
  const focused: string[] = [];
  const setActive = (element: unknown): void => {
    Object.defineProperty(page, "activeElement", {
      value: element,
      configurable: true,
    });
  };
  for (const button of [first, second]) {
    Object.assign(button, {
      focus: () => {
        focused.push(button.id);
        setActive(button);
      },
    });
  }
  const send = (type: string, ctx: object): boolean =>
    page.dispatchEvent(new CustomEvent(`htmx:${type}`, { detail: { ctx } }));
  await import("./htmx-focus.js");

  for (const button of [first, second]) {
    setActive(button);
    send("config:request", {});
  }
  // HTMX disabled the two buttons, so no element has the focus.
  setActive(page.body);
  for (const button of [first, second]) {
    send("finally:request", { disabledElements: [button] });
    await Promise.resolve();
  }
  assertEquals(focused, ["second"]);
});
