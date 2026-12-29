// @light-fp adapter -- browser runtime
// @ts-nocheck: This authored browser runtime is validated through browser tests.
/**
 * What a native page gives and an HTMX swap does not: the newest click wins, the
 * browser reports a lost connection, a screen reader hears the title of a new
 * page, a button that a request disabled gets the focus back, and a change makes
 * a prefetched page old. `assets.ts` appends this file to HTMX, so it starts one
 * time.
 */
(() => {
  // This element is outside <body>, so a new page does not remove it. In a
  // closed shadow root, the title is not a second match for a browser test.
  const live = document.createElement("div");
  const say = live.attachShadow({ mode: "closed" });
  live.ariaLive = "assertive";
  live.style.cssText =
    "position:fixed;top:0;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap";
  document.documentElement.append(live);

  const on = (type, run) =>
    document.addEventListener(
      "htmx:" + type,
      ({ detail: { ctx } }) => run(ctx),
    );

  // Each boosted link has its own queue in HTMX, so a slow page would replace
  // the page of a later click or of the Back button. A change is never dropped.
  let page;
  on("before:request", (ctx) => {
    if (ctx.target !== document.body) return;
    if (page) {
      // HTMX swaps only an answer that is "issuing". The request of the Back
      // button has no abort().
      page.status = "replaced";
      page.request.abort?.();
    }
    page = ctx.request.method === "GET" ? ctx : undefined;
  });

  // A page that did not arrive. The browser asks for it again, and without a
  // connection it shows its own error page, as for a native link.
  on("error", (ctx) => {
    if (ctx && ctx === page) location.assign(ctx.request.action);
  });

  // After a change, a page that `prefetch` loaded before is old. Chromium drops
  // it with its rules, but not when the same rules come back at once.
  on("after:request", ({ request }) => {
    if (request.method === "GET") return;
    for (
      const old of document.querySelectorAll("script[type=speculationrules]")
    ) {
      const rules = document.createElement("script");
      rules.type = old.type;
      rules.textContent = old.textContent;
      old.remove();
      queueMicrotask(() => document.body.append(rules));
    }
  });

  // HTMX sets `document.title` after this event. A screen reader reads an
  // element that takes the focus, and it must not hear the title also.
  on("after:swap", (ctx) => {
    if (
      ctx.target === document.body &&
      !document.activeElement?.matches("[autofocus]")
    ) say.textContent = ctx.title || document.title;
  });

  // `hx-disable` moves the focus from a disabled element to <body>. The last
  // element that a person used gets it back, also with two requests.
  let last;
  on("config:request", () => {
    if (document.activeElement !== document.body) last = document.activeElement;
  });
  // HTMX enables the element after this event. A removed element and a
  // disabled element do not take the focus.
  on("finally:request", ({ disabledElements }) =>
    queueMicrotask(() => {
      if (
        document.activeElement === document.body &&
        disabledElements?.includes(last)
      ) last.focus({ preventScroll: true });
    }));
})();
