// @light-fp adapter -- browser runtime
// @ts-nocheck: This authored browser runtime is validated through browser tests.
/**
 * The page side of `@srdjan/hsx/dev`. It holds a stream to the server. When the
 * server has started again, it gets the page again and morphs the present one.
 * It also says why an answer did not change the page as the developer expects.
 */
(() => {
  "use strict";
  // HTMX runs each script of a swapped body again.
  const RUNNING = Symbol.for("hsx.dev.running");
  if (document[RUNNING]) return;
  document[RUNNING] = true;

  const STYLES = 'style, link[rel="stylesheet"]';
  // A start takes about 0.3 seconds. After 20 fast tries, the server is down.
  const FAST_TRIES = 20;
  let { run } = document.currentScript.dataset;
  let tries = 0;
  let stream, timer, panel;

  /** The panel is outside <body>, so no morph removes it. */
  const show = (text) => {
    hide();
    panel = document.createElement("aside");
    panel.popover = "manual";
    panel.role = "alert";
    panel.style.cssText =
      "inset:auto 1rem 1rem auto;max-width:min(40rem,calc(100vw - 2rem));" +
      "box-sizing:border-box;padding:.75rem;border:2px solid #f87171;" +
      "border-radius:.5rem;background:#1c1917;color:#fef2f2;text-align:end;" +
      "font:14px/1.5 system-ui";
    const message = document.createElement("pre");
    message.textContent = text;
    message.style.cssText =
      "all:initial;display:block;margin-bottom:.5rem;color:inherit;" +
      "font:12px/1.5 ui-monospace,monospace;white-space:pre-wrap;" +
      "overflow-wrap:anywhere";
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "Close";
    close.onclick = hide;
    panel.append(message, close);
    document.documentElement.append(panel);
    panel.showPopover();
  };
  const hide = () => {
    panel?.remove();
    panel = undefined;
  };

  /** Loads each new style before it removes the old ones. */
  const changeStyles = async (next) => {
    const old = [...document.head.querySelectorAll(STYLES)];
    const added = [...next.head.querySelectorAll(STYLES)].map((style) =>
      document.importNode(style, true)
    );
    const loaded = added.filter((style) => style.localName === "link").map(
      (link) => new Promise((done) => link.onload = link.onerror = done),
    );
    document.head.append(...added);
    await Promise.all(loaded);
    old.forEach((style) => style.remove());
  };

  const reload = async () => {
    hide();
    const answer = await fetch(location.href, {
      headers: { "accept": "text/html", "HX-Request-Type": "full" },
      cache: "no-store",
    }).catch(() => undefined);
    // Another edit stopped the server, and the next start calls this again.
    if (!answer) return;
    const text = await answer.text();
    if (!answer.ok) {
      if (!panel) show(`${answer.status} ${answer.statusText}`);
      return;
    }
    if (!globalThis.htmx) return location.reload();
    await changeStyles(new DOMParser().parseFromString(text, "text/html"));
    const { morphIgnore } = htmx.config;
    // The server does not know that a person opened a dialog or <details>.
    htmx.config.morphIgnore = [...morphIgnore, "open"];
    try {
      await htmx.swap({
        text,
        sourceElement: document.body,
        target: document.body,
        swap: "innerMorph",
      });
    } finally {
      htmx.config.morphIgnore = morphIgnore;
    }
  };

  const connect = () => {
    stream = new EventSource("/__hsx/dev");
    stream.addEventListener("run", ({ data }) => {
      tries = 0;
      if (data === run) return;
      run = data;
      reload();
    });
    stream.addEventListener("fault", ({ data }) => show(data));
    stream.addEventListener("error", () => {
      stream.close();
      tries++;
      if (tries === FAST_TRIES) show("The server does not run.");
      timer = setTimeout(connect, tries < FAST_TRIES ? 50 : 1000);
    });
  };

  // A browser opens at most six connections to one host.
  document.addEventListener("visibilitychange", () => {
    stream.close();
    clearTimeout(timer);
    if (!document.hidden) connect();
  });

  const stepOf = ({ method, action }) =>
    `${method} ${new URL(action, location.href).pathname}`;
  const tagOf = ({ localName, id }) =>
    `<${localName}${id ? ` id="${id}"` : ""}>`;

  /** A 4xx answer that changed nothing, and no rule wants that. */
  const isIgnored = ({ request, response, text, sourceElement }, tasks) =>
    request && response.status >= 400 && response.status < 500 &&
    text.trim() !== "" &&
    tasks.every(({ swapSpec }) => swapSpec.style === "none") &&
    !sourceElement.getAttributeNames().some((name) =>
      name.startsWith("hx-status:4")
    );

  /** The ID of an out-of-band element without a target in the page. */
  const missingTarget = (html) => {
    const template = document.createElement("template");
    template.innerHTML = html;
    return [...template.content.querySelectorAll("[hx-swap-oob]")]
      .map((el) => {
        const [, selector] = /^\w+:(.+)/.exec(el.getAttribute("hx-swap-oob")) ??
          [];
        return selector === undefined
          ? el.id
          : /^#([\w-]+)$/.exec(selector)?.[1];
      })
      .find((id) => id && !document.getElementById(id));
  };
  const duplicateId = () => {
    const seen = new Set();
    return [...document.querySelectorAll("[id]")].map(({ id }) => id)
      .find((id) => id && (seen.has(id) || !seen.add(id)));
  };

  // The element with the focus before each swap that must not remove it.
  const focused = new WeakMap();
  const nameOf = (el) => {
    const text = el.textContent.trim().slice(0, 20);
    return tagOf(el) + (text ? ` "${text}"` : "");
  };

  document.addEventListener("htmx:before:swap", ({ detail }) => {
    const { ctx, tasks } = detail;
    const active = document.activeElement;
    // A new page starts without a focus, and a person asks for a delete.
    const isWanted = ctx.target === document.body ||
      tasks.some(({ target, swapSpec }) =>
        swapSpec.style === "delete" && target.contains?.(active)
      );
    if (!isWanted) focused.set(ctx, active);
    if (isIgnored(ctx, tasks)) {
      show(
        `${
          stepOf(ctx.request)
        } answered ${ctx.response.status}, and the page ` +
          "ignored it. Permit the swap with statusSwap on " +
          `${tagOf(ctx.sourceElement)}.`,
      );
    }
    const id = ctx.request && missingTarget(ctx.text);
    if (id) {
      show(
        `The answer of ${
          stepOf(ctx.request)
        } changes #${id}, but the page has ` +
          "no such element.",
      );
    }
  });
  document.addEventListener("htmx:after:swap", ({ detail }) => {
    const id = duplicateId();
    if (id) show(`Two elements have the ID "${id}".`);
    const lost = focused.get(detail?.ctx);
    if (
      lost && !document.contains(lost) &&
      document.activeElement === document.body
    ) {
      const { request } = detail.ctx;
      show(
        `${request ? stepOf(request) : "A swap"} removed ${nameOf(lost)}, ` +
          "and it had the focus. No element has the focus now. Give the " +
          "element an id that the answer keeps, use a morph swap, or put " +
          "autoFocus on an element of the answer.",
      );
    }
  });
  connect();
})();
