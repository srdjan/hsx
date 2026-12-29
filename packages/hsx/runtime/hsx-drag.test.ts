// @light-fp adapter -- tests a browser script with doubles of the browser
/**
 * Runs `hsx-drag.js` against a document from deno-dom. HTMX runs the scripts of
 * a swapped body again, and Chrome gives no direct way to count the listeners
 * of a document. `examples/drag.test.tsx` and the tests of `week-planner` in
 * `examples/examples.test.ts` use a drag in Chrome.
 */
import { assertEquals } from "@std/assert";
import { DOMParser } from "@b-fuze/deno-dom";

Deno.test("the drag script, loaded two times, sends the form of a drop one time", async () => {
  const page = new DOMParser().parseFromString(
    '<form><button data-hsx-drag value="move"></button></form>' +
      '<p data-hsx-drop=\'{"day":"fri"}\'></p>',
    "text/html",
  );
  const [form, handle, target] = page.querySelectorAll("form, button, p");
  const submits: unknown[] = [];
  // deno-dom has no layout, no style, and no form API.
  Object.assign(page, {
    adoptedStyleSheets: [],
    elementsFromPoint: () => [target],
  });
  Object.assign(page.documentElement!, {
    style: { setProperty() {}, removeProperty() {} },
  });
  Object.assign(handle, {
    form,
    value: "move",
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    setPointerCapture() {},
  });
  Object.assign(form, {
    requestSubmit: (submitter: unknown) => submits.push(submitter),
  });
  Object.assign(globalThis, {
    document: page,
    CSSStyleSheet: class {
      replaceSync() {}
    },
    MutationObserver: class {
      observe() {}
    },
    FormData: class {
      [Symbol.iterator] = () => [].values();
    },
  });
  // deno-dom does not send an event of an element to the document.
  const send = (type: string, clientX: number): boolean =>
    page.dispatchEvent(
      Object.defineProperties(new Event(type), {
        target: { value: handle },
        clientX: { value: clientX },
        clientY: { value: 0 },
      }),
    );

  await import("./hsx-drag.js");
  await import("./hsx-drag.js?again");
  send("pointerdown", 0);
  send("pointermove", 40);
  assertEquals(form.getAttribute("data-hsx-dragging"), "move");
  assertEquals(target.hasAttribute("data-hsx-over"), true);
  send("pointerup", 40);

  assertEquals(submits, [handle]);
  assertEquals(form.hasAttribute("data-hsx-dragging"), false);
  // The script holds the click that follows a drop until the next task.
  await new Promise((resolve) => setTimeout(resolve));
});
