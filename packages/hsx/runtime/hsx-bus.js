// @light-fp adapter -- browser runtime
// @ts-nocheck: This authored browser runtime is validated through integration tests.
/**
 * HSX client event bus - HSX's one small, optional authored client runtime.
 *
 * Compiled from element attributes (emit/on/act/... -> data-hsx-*):
 *   emit      publish a DOM CustomEvent on <body> so HTMX `trigger="evt from:body"`
 *             reacts on the server for free; detail comes from emitDetail (JSON).
 *   on + act  run fixed declarative verbs in the browser, no round-trip.
 *   sseConnect + sseSwap
 *             open an EventSource and swap each frame in. HTMX 4 dropped SSE
 *             from core, so this runtime owns it. With swap="innerMorph", a
 *             frame changes the present nodes with the morph of HTMX.
 *   once()    a form with this key goes out again until an answer arrives.
 *   sizeLimit an input refuses files above the limit, before a request.
 *   upload    a request with a file reports its progress, and can stop.
 *
 * Verbs: toggle-class|add-class|remove-class <cls>, set-attr n=v, remove-attr n,
 * set-text <text>, show, hide, open, remove, clone-template #id into <sel> [as append|prepend].
 * The only dynamism is a shallow `$detail.<key>` token - intentionally not a language.
 * A cloned node carrying data-hsx-ttl="<ms>" is auto-removed after that delay.
 *
 * Safe: never eval; detail is JSON.parse'd in try/catch; set-text uses textContent;
 * clone-template clones a server-rendered <template>, never HTML from strings.
 */
(() => {
  "use strict";

  // One runtime per document. HTMX re-creates every <script> in a swapped <body>,
  // so a boosted navigation or a history restore loads this file again.
  const RUNNING = Symbol.for("hsx.bus.running");
  if (document[RUNNING]) return;
  document[RUNNING] = true;

  // ---- The feed of a panel ----------------------------------------------
  // A panel is an element with sseConnect. The live regions of one address
  // share a feed, and each other panel has its own. A binding holds what the
  // bus knows about a panel at one feed: a new address gets a new binding.

  const CONNECT = "data-hsx-sse-connect";
  const LIVE = "data-hsx-live";
  const bindings = new WeakMap();
  const requests = new WeakMap();
  const keyOf = (el) => el.hasAttribute(LIVE) ? el.getAttribute(CONNECT) : el;
  const isBound = (el, { url, key }) =>
    el.getAttribute(CONNECT) === url && keyOf(el) === key;
  const bindingOf = (el) => {
    if (!bindings.has(el)) {
      bindings.set(el, { el, url: el.getAttribute(CONNECT), key: keyOf(el) });
    }
    return bindings.get(el);
  };
  // HTMX can issue trigger="load" requests before the bus starts. Give
  // the request and the later connection the same binding.
  document.addEventListener("htmx:before:request", ({ detail: { ctx } }) => {
    if (ctx.target?.hasAttribute(CONNECT)) {
      requests.set(ctx, bindingOf(ctx.target));
    }
  });

  const run = () => {
    /** The object in a JSON text, or an empty one. */
    const readObject = (text) => {
      try {
        return Object(JSON.parse(text));
      } catch {
        return {};
      }
    };
    const words = (text) => (text ?? "").trim().split(/\s+/);

    const config = readObject(
      document.querySelector('meta[name="hsx-bus-config"]')
        ?.getAttribute("content"),
    );
    const root = document.querySelector(config.root ?? "body") ??
      document.body;
    const log = (...a) => config.debug && console.debug("[hsx-bus]", ...a);

    const announce = (name, detail) => {
      log("emit", name, detail);
      root.dispatchEvent(new CustomEvent(name, { detail, bubbles: true }));
    };
    /** Tells the page that an element lost the server, or has it again. */
    const announceLost = (kind, isLost, el) =>
      announce(`hsx:${kind}-${isLost ? "lost" : "back"}`, { target: el.id });
    const setBusy = (el, isBusy) =>
      isBusy
        ? el.setAttribute("aria-busy", "true")
        : el.removeAttribute("aria-busy");
    const isOwnOrigin = (url) =>
      URL.canParse(url, location.href) &&
      new URL(url, location.href).origin === location.origin;

    // ---- Publish --------------------------------------------------------

    const isField = (el) => el.matches("input, select, textarea");
    const triggerOf = (el) =>
      el.getAttribute("data-hsx-trigger") ||
      (el.matches("form") ? "submit" : isField(el) ? "change" : "click");
    // The browser would send such a form itself. HTMX sends each other form.
    const EMIT_ONLY_FORM = "form:not([hx-get], [hx-post], [hx-put], " +
      "[hx-patch], [hx-delete], [action])";

    const onTrigger = (ev) => {
      const el = ev.target.closest("[data-hsx-emit]");
      const name = el?.getAttribute("data-hsx-emit");
      if (!name || ev.type !== triggerOf(el)) return;
      const detail = readObject(el.getAttribute("data-hsx-detail"));
      // A form control publishes its current value unless the payload has one.
      if (detail.value === undefined && isField(el)) detail.value = el.value;
      if (el.matches(EMIT_ONLY_FORM)) ev.preventDefault();
      announce(name, detail);
    };

    // ---- Subscribe ------------------------------------------------------

    const textOf = (detail, key) => String(detail[key] ?? "");
    const resolve = (text, detail) =>
      text === "$detail"
        ? String(detail)
        : text.startsWith("$detail")
        ? textOf(detail, text.slice("$detail.".length))
        : text;

    const changeClass = (method) => (el, [name]) =>
      name && el.classList[method](name);
    const setHidden = (isHidden) => (el) => {
      el.classList.toggle("hsx-hidden", isHidden);
      el.toggleAttribute("hidden", isHidden);
    };

    const VERBS = {
      "toggle-class": changeClass("toggle"),
      "add-class": changeClass("add"),
      "remove-class": changeClass("remove"),
      "set-attr": (el, [pair = ""], detail) => {
        const at = pair.indexOf("=");
        if (at < 1) return;
        el.setAttribute(pair.slice(0, at), resolve(pair.slice(at + 1), detail));
      },
      "remove-attr": (el, [name]) => el.removeAttribute(name),
      "set-text": (el, args, detail) => {
        el.textContent = resolve(args.join(" "), detail);
      },
      "show": setHidden(false),
      "hide": setHidden(true),
      // The browser refuses to make an open dialog modal.
      "open": (el) => {
        if (el.popover) el.showPopover();
        else if (!el.open) el.showModal?.();
      },
      "remove": (el) => el.remove(),
      // clone-template #id into <selector> [as append|prepend]
      "clone-template": (_self, args, detail) => {
        const [id = ""] = args;
        const after = (word) => args[args.indexOf(word) + 1];
        const template = document.getElementById(id.replace("#", ""));
        if (!template?.content) return;
        for (const dest of document.querySelectorAll(after("into"))) {
          const copy = template.content.cloneNode(true);
          for (const slot of copy.querySelectorAll("[data-hsx-slot]")) {
            slot.textContent = textOf(
              detail,
              slot.getAttribute("data-hsx-slot"),
            );
          }
          const added = [...copy.children];
          if (after("as") === "prepend") dest.prepend(copy);
          else dest.append(copy);
          for (const node of added) {
            const ttl = parseInt(node.getAttribute("data-hsx-ttl"), 10);
            if (ttl > 0) setTimeout(() => node.remove(), ttl);
          }
        }
      },
    };

    const runAct = (act, self, detail) => {
      const [verb, ...args] = words(act);
      const effect = VERBS[verb];
      if (!effect) return log("unknown verb", verb);
      // A last "on <selector>" names other targets.
      const targets = args.at(-2) === "on"
        ? document.querySelectorAll(args.splice(-2)[1])
        : [self];
      for (const el of targets) effect(el, args, detail);
    };

    const onBusEvent = ({ type, detail }) => {
      const name = type.replace(/["\\]/g, "\\$&");
      const subs = document.querySelectorAll(
        `[data-hsx-on~="${name}"][data-hsx-act]`,
      );
      log("recv", type, subs.length);
      for (const sub of subs) {
        for (const act of sub.getAttribute("data-hsx-act").split(";")) {
          runAct(act, sub, detail || {});
        }
      }
    };

    for (const type of ["click", "submit", "change"]) {
      root.addEventListener(type, onTrigger);
    }
    /** Listens for each event name in the page. The DOM ignores a repeat. */
    const register = () => {
      for (const el of document.querySelectorAll("[data-hsx-trigger]")) {
        root.addEventListener(el.getAttribute("data-hsx-trigger"), onTrigger);
      }
      for (const el of document.querySelectorAll("[data-hsx-on]")) {
        for (const name of words(el.getAttribute("data-hsx-on"))) {
          root.addEventListener(name, onBusEvent);
        }
      }
    };

    // ---- Swap of a frame --------------------------------------------------
    // Frames hold HTML from the app's own origin and are inserted the way HTMX
    // inserts a swap response, so the trust model is identical: never point
    // sseConnect at an origin you do not control.

    // The DOM method for each swap style of HTMX. "true" is the value of
    // swapOob. Without the morph of HTMX, innerMorph replaces the children.
    const METHODS = {
      innerHTML: "replaceChildren",
      innerMorph: "replaceChildren",
      textContent: "replaceChildren",
      outerHTML: "replaceWith",
      outerMorph: "replaceWith",
      outerSync: "replaceWith",
      true: "replaceWith",
      beforebegin: "before",
      before: "before",
      afterbegin: "prepend",
      prepend: "prepend",
      beforeend: "append",
      append: "append",
      afterend: "after",
      after: "after",
      delete: "remove",
      none: "",
    };
    const isInner = (style) => style === "innerHTML" || style === "innerMorph";
    // hx-swap carries modifiers after a space ("beforeend swap:100ms").
    const styleOf = (el) => {
      const [style] = words(el.getAttribute("hx-swap"));
      return style in METHODS ? style : "beforeend";
    };

    // setHTMLUnsafe also attaches declarative shadow roots, which innerHTML
    // drops. A frame is parsed once, and its nodes are then moved: a second
    // parse of serialized nodes would lose those shadow roots.
    const parse = (html) => {
      const tpl = document.createElement("template");
      if (tpl.setHTMLUnsafe) tpl.setHTMLUnsafe(html);
      else tpl.innerHTML = html;
      return tpl.content;
    };

    const isEmpty = (frame) =>
      [...frame.childNodes].every((node) =>
        node.nodeType === 3 && !node.textContent.trim()
      );

    // The frame is parsed as HTML. In an SVG host such nodes do not draw, so
    // they need a second parse with the host as the context.
    const inNamespaceOf = (host, nodes) => {
      if (host.namespaceURI === document.documentElement.namespaceURI) {
        return nodes;
      }
      const source = document.createElement("template");
      source.content.append(...nodes);
      const context = host.cloneNode(false);
      context.innerHTML = source.innerHTML;
      return [...context.childNodes];
    };

    // HTMX gives its morph function only to an extension. A page without HTMX,
    // or with a list of permitted extensions that omits this one, has none.
    let htmxMorph;
    const findMorph = () => {
      globalThis.htmx?.registerExtension("hsx-bus", {
        init: (api) => {
          htmxMorph = api.morph;
        },
        // An ancestor can change while a retained panel is already newer.
        htmx_before_morph_node: (el, { newNode }) =>
          compare(el, "outerMorph", newNode) !== "stale",
      });
      return htmxMorph;
    };

    /**
     * Changes the present nodes to match the new ones. Thus the focus, the
     * selection, and the text that a person typed stay.
     */
    const morphInto = (el, nodes, morph) => {
      const frame = document.createDocumentFragment();
      frame.append(...nodes);
      // HTMX compares only light DOM. Move each shadow host intact after
      // the morph. A closed widget exposes its tag but not its shadowRoot.
      const hosts = [];
      for (const node of frame.querySelectorAll("*")) {
        const isHost = node.shadowRoot || (node.localName.includes("-") &&
          node.localName === node.getAttribute("data-widget"));
        if (!isHost) continue;
        // Let HTMX match or skip the host under its normal morph rules.
        const placeholder = node.cloneNode(false);
        // HTML parsing replaces NUL, so no parsed comment can match this one.
        const marker = document.createComment("\0");
        placeholder.append(marker);
        node.replaceWith(placeholder);
        hosts.push([marker, node]);
      }
      const active = document.activeElement;
      const before = el.querySelector("[autofocus]");
      morph(el, frame, true);
      for (const [marker, node] of hosts) {
        // The present host, or the placeholder of a host that HTMX skipped.
        const old = marker.parentNode;
        // Force HTMX to release listeners without initializing them again.
        old.setAttribute("hx-ignore", "");
        globalThis.htmx.process(old, true);
        old.replaceWith(node);
      }
      if (document.activeElement !== document.body) return;
      const next = el.querySelector("[autofocus]");
      // Without moveBefore, a node that moves loses the focus.
      if (el.contains(active)) active.focus();
      // A browser ignores autofocus after the load of the page.
      else if (next !== before) next?.focus();
    };

    /** Puts the content of the source at the swap position of the element. */
    const swap = (el, style, source) => {
      const method = METHODS[style];
      if (!method) return;
      if (style === "textContent") {
        el.textContent = source.textContent;
        return;
      }
      // These methods change the parent, so processing el would miss the nodes.
      const isBeside = /^(replaceWith|before|after|remove)$/.test(method);
      const host = (isBeside && el.parentNode) || el;
      const nodes = inNamespaceOf(host, [...source.childNodes]);
      const morph = style === "innerMorph" && findMorph();
      if (morph) morphInto(el, nodes, morph);
      else el[method](...nodes);
      globalThis.htmx?.process(host);
    };

    /** The last element takes the source itself, which keeps its shadow roots. */
    const swapEach = (targets, source, style) =>
      targets.forEach((el, i) =>
        swap(
          el,
          style ?? styleOf(el),
          i < targets.length - 1 ? source.cloneNode(true) : source,
        )
      );

    // The elements that an out-of-band element replaces or fills.
    const oobTargets = (node, selector) => {
      if (!selector) {
        const match = node.id && document.getElementById(node.id);
        return match ? [match] : [];
      }
      try {
        return [...document.querySelectorAll(selector)];
      } catch {
        log("oob bad selector", selector);
        return [];
      }
    };

    // Out-of-band elements in a frame target the wider page, not the panel.
    // HTMX only runs its own OOB pipeline on responses it fetched, so a frame
    // the bus inserts would drop them - and the agent path renders its
    // canonical list with swapOob, so dropping them silently desynchronises
    // the page. Take them out of the frame and apply them first.
    const takeOob = (frame) => {
      for (const node of frame.querySelectorAll("[hx-swap-oob]")) {
        // "true" means replace the element with the matching id; any other
        // value is "<style>" or "<style>:<selector>", as HTMX defines it.
        const spec = node.getAttribute("hx-swap-oob") || "true";
        const [style, selector] = spec.split(/:(.*)/);
        node.removeAttribute("hx-swap-oob");
        const wrapper = document.createDocumentFragment();
        wrapper.append(node);
        // HTMX strips the response wrapper for every non-outer OOB swap.
        const source = METHODS[style] === "replaceWith"
          ? wrapper
          : node.content ?? node;
        swapEach(oobTargets(node, selector), source, style);
      }
    };

    // ---- Revisions of a panel ---------------------------------------------

    const revision = (parent) => {
      const marker = parent.firstChild;
      if (marker?.nodeType !== 8) return;
      const match = /^hsx-revision:(0|[1-9]\d*)$/.exec(marker.data);
      const value = Number(match?.[1]);
      if (Number.isSafeInteger(value)) return value;
    };

    /** Compares new content with the newest revision that the panel showed. */
    const compare = (el, style, frame) => {
      if (!frame || !el.hasAttribute(CONNECT)) return;
      const next = revision(frame);
      if (style === "outerMorph") {
        const url = frame.getAttribute(CONNECT);
        if (!url || !el.id || frame.id !== el.id) return;
        // Another address starts its own revisions.
        if (url !== el.getAttribute(CONNECT)) {
          return next === undefined ? undefined : "current";
        }
      } else if (!isInner(style)) return;
      const binding = bindingOf(el);
      // Remember only a revision that reached the DOM. A failed view can
      // replace its marker, and another listener can cancel an HTTP swap.
      binding.shown = revision(el) ?? binding.shown;
      if (next === undefined) return;
      // An early refresh can remove the slot for the page's first snapshot.
      const slot = /^(?:\?start )?name="(h\d+)"$/.exec(el.firstChild?.data);
      if (slot) binding.slot = slot[1];
      return next < (binding.shown ?? 0) ? "stale" : "current";
    };

    // Route that snapshot only to the same mounted panel.
    document.addEventListener("hsx:displaced", ({ detail: part }) => {
      const name = part.getAttribute("for");
      const el = [...document.querySelectorAll(`[${CONNECT}]`)]
        .find((panel) => bindings.get(panel)?.slot === name);
      if (!el) return;
      const style = styleOf(el);
      if (compare(el, style, part.content) === "current") {
        swap(el, style, part.content);
      }
    });

    document.addEventListener("htmx:before:swap", ({ detail }) => {
      // Install the node hook even if the first frame did not use a morph.
      findMorph();
      const { ctx, tasks } = detail;
      const task = tasks.find(({ type }) => type === "main");
      if (!task?.target) return;
      const { target, fragment, swapSpec } = task;
      const { style } = swapSpec;
      const asked = requests.get(ctx);
      const isOld = isInner(style) && asked?.el === target &&
        asked !== bindings.get(target);
      const order = isOld ? "stale" : compare(
        target,
        style,
        style === "outerMorph" ? fragment.firstElementChild : fragment,
      );
      if (order === "stale") tasks.splice(tasks.indexOf(task), 1);
      // A delayed insertion could overwrite a newer frame after this check.
      if (order === "current") {
        task.swapSpec = { ...swapSpec, swap: 0, transition: false };
      }
    });

    const insert = (el, frame) => {
      const style = styleOf(el);
      if (compare(el, style, frame) === "stale") return;
      takeOob(frame);
      if (!isEmpty(frame)) swap(el, style, frame);
    };

    // ---- A lost answer ----------------------------------------------------

    const MAX_WAIT_S = 30;
    /**
     * A Retry-After in seconds replaces the doubling wait. The random part
     * spreads the clients.
     */
    const waitMs = (tries, answer) => {
      const retryAfter = Number(answer?.headers.get("retry-after"));
      return Math.min(retryAfter > 0 ? retryAfter : 2 ** tries, MAX_WAIT_S) *
        1000 * (1 + Math.random() / 4);
    };
    /** Ends after the time, with the network, or with the event. */
    const pause = async (ms, target, type) => {
      const done = new AbortController();
      const { signal } = done;
      await new Promise((resolve) => {
        setTimeout(resolve, ms);
        globalThis.addEventListener("online", resolve, { signal });
        target.addEventListener(type, resolve, { signal });
      });
      done.abort();
    };

    // ---- Feeds ------------------------------------------------------------
    // HTMX 4 dropped SSE from core, so the bus owns the EventSource. A live
    // region shares a feed by URL and reads "#id" or "message". Each other
    // element has its own feed and reads data-hsx-sse-swap or "message".
    //
    // The server's final "hsx-sse-close" frame closes the connection. Without
    // it EventSource reconnects on every server close and replays the stream.
    //
    // A feed in the map has a stream in `src`, or it recovers. Since the last
    // open stream, `tries` counts its losses, and `answered` tells if a request
    // got the state.

    const SSE_CLOSE = "hsx-sse-close";
    const SSE_ERROR = "data-hsx-sse-error";
    const STREAM_ALERT =
      '<p role="alert">Stream unavailable. Refresh to recover.</p>';
    // Live URL or raw element -> feed.
    const feeds = new Map();
    // A swap can reset the attribute, so the events do not depend on it.
    const lost = new WeakSet();

    const setLive = (el, state) => {
      const isLost = state === "lost";
      el.setAttribute(LIVE, state);
      setBusy(el, isLost);
      const wasLost = lost.delete(el);
      if (isLost) lost.add(el);
      if (isLost !== wasLost && state !== "ended") {
        announceLost("live", isLost, el);
      }
    };

    const drop = (feed) => {
      feed.src?.close();
      feed.src = null;
    };

    const release = (feed) => {
      drop(feed);
      feeds.delete(feed.key);
    };

    /** A finished panel never opens the same feed again. */
    const finish = (feed) => {
      for (const el of feed.panels) bindingOf(el).finished = true;
      release(feed);
    };

    // A panel can leave by any route, including a delete without a settle
    // event. A panel that only moved is back by the time the observer runs.
    const prune = (feed) => {
      for (const el of feed.panels) {
        if (!document.contains(el) || !isBound(el, feed)) {
          feed.panels.delete(el);
        }
      }
      if (!feed.panels.size) release(feed);
      return feed.panels.size;
    };
    /** False after a release, also when a new feed has the same key. */
    const isCurrent = (feed) => feeds.get(feed.key) === feed && prune(feed);

    // Recovery of a live region. place() marks it with data-hsx-live. Its route
    // also answers HTML, so a plain request tells why the stream stopped. A
    // stream without the mark can repeat an effect, and never gets a second
    // request. A hidden page sends no request.

    /** Keeps the last state, and asks again later. */
    const lose = async (feed, answer) => {
      for (const el of feed.panels) setLive(el, "lost");
      await pause(waitMs(feed.tries++, answer), document, "visibilitychange");
      ask(feed);
    };

    const ask = async (feed) => {
      if (document.hidden) {
        await new Promise((resolve) =>
          document.addEventListener("visibilitychange", resolve, { once: true })
        );
      }
      if (!isCurrent(feed)) return;
      // A redirect usually leads to a full sign-in page. Do not follow it.
      const answer = await fetch(feed.url, {
        headers: { accept: "text/html" },
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(MAX_WAIT_S * 1000),
      }).catch(() => null);
      const html = /html/.test(answer?.headers.get("content-type"))
        ? await answer.text().catch(() => "")
        : "";
      if (!isCurrent(feed)) return;
      const status = answer?.status;
      if (!answer || status === 408 || status === 429 || status >= 500) {
        return lose(feed, answer);
      }
      // A full document does not belong in a region.
      const frame = parse(/^\s*<(!doctype|html)/i.test(html) ? "" : html);
      if (status === 200) restore(feed, frame);
      else end(feed, frame);
      register();
    };

    /** Shows the present state, and opens the stream again. */
    const restore = (feed, frame) => {
      // Even a single panel can be the last member of a list. Move the
      // original nodes so revision comments and shadow roots stay intact.
      const parts = [...frame.children];
      for (const el of feed.panels) {
        const part = parts.find(({ id }) => id === el.id) ??
          (feed.panels.size === 1 && frame);
        if (part) insert(el, part);
      }
      feed.answered = true;
      if (document.hidden) release(feed);
      else if (prune(feed)) openFeed(feed);
    };

    /** Shows the refusal in place of the last state. */
    const end = (feed, frame) => {
      const panels = [...feed.panels];
      // A request from before the refusal must not bring the last state back.
      panels.forEach((el) => bindings.delete(el));
      finish(feed);
      takeOob(frame);
      swapEach(panels, isEmpty(frame) ? parse(STREAM_ALERT) : frame);
      panels.forEach((el) => setLive(el, "ended"));
    };

    const openFeed = (feed) => {
      const { key, url, panels } = feed;
      drop(feed);
      const src = feed.src = new EventSource(url);
      const on = (type, receive) =>
        src.addEventListener(type, (ev) => {
          if (feed.src !== src) return;
          log("sse", type, url);
          receive(ev);
        });
      const show = (targets) => ({ data }) => {
        for (const el of targets) {
          if (!panels.has(el)) continue;
          insert(el, parse(data));
          // A frame that removes its own panel is the last one.
          if (!document.contains(el)) bindingOf(el).finished = true;
        }
        // An SSE insert has no settle event to register its bus attributes.
        register();
      };
      on(SSE_CLOSE, () => finish(feed));

      if (key !== url) {
        on(key.getAttribute("data-hsx-sse-swap") || "message", show(panels));
        on("error", () => {
          const canResume = key.hasAttribute("data-hsx-sse-resume");
          // Native retry sends Last-Event-ID for durable GenUI turns.
          if (canResume && src.readyState === EventSource.CONNECTING) return;
          // A generic stream can repeat an effect on a new GET.
          key.setAttribute(SSE_ERROR, "");
          if (canResume) {
            const style = styleOf(key);
            swap(
              key,
              style === "none" || style === "textContent" ? "append" : style,
              parse(STREAM_ALERT),
            );
          }
          finish(feed);
        });
        return;
      }

      on("message", show(panels));
      for (const el of panels) on("#" + el.id, show([el]));
      let isOpen = false;
      on("open", () => {
        isOpen = true;
        feed.tries = 0;
        feed.answered = false;
        for (const el of panels) setLive(el, "");
      });
      on("error", () => {
        // The first stop can be the planned end. Let EventSource try once
        // after its normal wait. A second stop is a loss.
        if (isOpen && src.readyState === EventSource.CONNECTING) {
          isOpen = false;
          return;
        }
        drop(feed);
        // An answer of 200 with no stream after it is also a loss.
        if (feed.answered) lose(feed);
        else ask(feed);
      });
    };

    /** Forgets the feed that a panel had before its address changed. */
    const unbind = (el, keepsMarker) => {
      bindings.delete(el);
      el.removeAttribute(SSE_ERROR);
      if (!el.hasAttribute(LIVE) && lost.delete(el)) setBusy(el, false);
      if (!keepsMarker && revision(el) !== undefined) el.firstChild.remove();
    };

    /** Gives each panel its feed. `isNew` tells if a panel has a new marker. */
    const connect = (panels, isNew) => {
      feeds.forEach(prune);
      const start = new Set();
      for (const el of panels) {
        const previous = bindings.get(el);
        if (previous && !isBound(el, previous)) unbind(el, isNew?.(el));
        const url = el.getAttribute(CONNECT);
        if (!url) continue;
        const { key, finished } = bindingOf(el);
        if (finished || el.hasAttribute(SSE_ERROR)) continue;
        // A hidden page is not a viewer of a live region.
        if (document.hidden && el.hasAttribute(LIVE)) continue;
        // Same-origin only, matching the fetch mode HTMX pins for its own
        // requests. A frame is inserted as HTML, so an off-origin stream would
        // be script injection with extra steps.
        if (!isOwnOrigin(url)) {
          log("sse blocked", url);
          continue;
        }
        const feed = feeds.get(key) ??
          { key, url, panels: new Set(), tries: 0 };
        if (feed.panels.has(el)) continue;
        // A new panel needs the first snapshot, so an open stream starts again.
        // During a recovery, the panel waits with the others.
        if (feed.src || !feed.panels.size) start.add(feed);
        else if (feed.tries) setLive(el, "lost");
        feeds.set(key, feed);
        feed.panels.add(el);
      }
      // Batch all joins from this scan.
      for (const feed of start) openFeed(feed);
    };

    const reconcile = (records, morph) => {
      const changed = records.filter((r) =>
        r.type === "attributes" && r.target.isConnected
      ).map((r) => r.target);
      // A morph can reuse an identical marker. Outside a morph only
      // a marker inserted with the new URL belongs to the new feed.
      connect(changed, (target) =>
        morph?.contains(target) ||
        records.some((r) =>
          r.target === target && [...r.addedNodes].includes(target.firstChild)
        ));
    };
    const observer = new MutationObserver((records) => reconcile(records));
    document.addEventListener("htmx:before:settle", ({ detail: { task } }) => {
      if (/Morph$/.test(task.swapSpec?.style)) {
        reconcile(observer.takeRecords(), task.target);
      }
    });
    const scan = () => {
      reconcile(observer.takeRecords());
      register();
      connect(document.querySelectorAll(`[${CONNECT}]`));
    };

    // A hidden page is not a viewer: a tab in the background, or a page in the
    // back/forward cache, where an open stream also uses one of the six
    // connections of the browser. The first event of each new stream has the
    // present state, so nothing is lost.
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) return scan();
      for (const feed of feeds.values()) {
        if (feed.key === feed.url && feed.src) release(feed);
      }
    });

    // ---- A request with a file -------------------------------------------
    // fetch gives no progress of an upload. When an element listens for the
    // progress, a request with a file thus goes out with XMLHttpRequest. Its
    // answer has the form of a fetch answer, so HTMX and the repeat of a
    // once() form work as before.

    const MAX_BYTES = "data-hsx-max-bytes";
    const PROGRESS = "hsx:upload-progress";
    // Contexts of the requests without an answer.
    const uploads = new Set();

    // The browser shows the text of the page, and HTMX sends nothing.
    document.addEventListener("change", ({ target }) => {
      if (!target.hasAttribute?.(MAX_BYTES)) return;
      const bytes = [...target.files ?? []].reduce((sum, f) => sum + f.size, 0);
      target.setCustomValidity(
        bytes > Number(target.getAttribute(MAX_BYTES))
          ? target.getAttribute("data-hsx-too-large")
          : "",
      );
      target.reportValidity();
    });

    const withProgress = (source, send) => (url, request) =>
      // XMLHttpRequest follows a redirect to each origin, and fetch does not.
      !isOwnOrigin(url)
        ? send(url, request)
        : new Promise((resolve, reject) => {
          const { method, headers, body, signal } = request;
          const fail = () => reject(new TypeError("Failed to fetch"));
          const show = (percent) =>
            announce(PROGRESS, { target: source.id, percent });
          signal.throwIfAborted();
          signal.addEventListener("abort", () => xhr.abort());
          const xhr = new XMLHttpRequest();
          xhr.open(method, url);
          xhr.responseType = "arraybuffer";
          new Headers(headers).forEach((value, name) =>
            xhr.setRequestHeader(name, value)
          );
          xhr.upload.onprogress = ({ loaded, total }) =>
            total && show(Math.floor(loaded / total * 100));
          xhr.onload = () => {
            if (!isOwnOrigin(xhr.responseURL)) return fail();
            // A status such as 204 permits no body, also not an empty one.
            const answer = new Response(
              xhr.response.byteLength ? xhr.response : null,
              {
                status: xhr.status,
                headers: xhr.getAllResponseHeaders().split("\r\n")
                  .filter(Boolean).map((line) => line.split(/: (.*)/, 2)),
              },
            );
            Object.defineProperty(answer, "url", { value: xhr.responseURL });
            resolve(answer);
          };
          // An answer that stops in the middle is an error, not a short answer.
          xhr.onerror = fail;
          xhr.onabort = () => reject(signal.reason);
          show(0);
          xhr.send(body);
        });

    document.addEventListener(
      "htmx:finally:request",
      ({ detail }) => uploads.delete(detail.ctx),
    );
    root.addEventListener(
      "hsx:upload-stop",
      () => uploads.forEach((ctx) => ctx.request.abort()),
    );

    // ---- Repeat of a form with a once() key ------------------------------
    // The server applies such a form one time, so the bus can send it again
    // until an answer arrives. The repeats stay inside the fetch of one HTMX
    // request. Thus the indicator, a disabled button, and hx-sync stay correct.

    const ONCE = "hsx-once";
    const SAVE = "data-hsx-save";
    // Not 500: it is a fault in the code, and a repeat gives it again.
    const NO_ANSWER = new Set([408, 429, 502, 503, 504]);

    const setSave = (form, isLost) => {
      if (isLost === form.hasAttribute(SAVE)) return;
      if (isLost) form.setAttribute(SAVE, "lost");
      else form.removeAttribute(SAVE);
      setBusy(form, isLost);
      announceLost("save", isLost, form);
    };

    const withRepeats = (ctx, key, send) => {
      const { form, signal, timeout } = ctx.request;
      // HTMX limits the time of the request. Here, each try has this limit.
      clearTimeout(ctx.requestTimeout);
      const limit = globalThis.htmx.parseInterval(
        timeout ?? globalThis.htmx.config.defaultTimeout,
      );
      const attempt = async (url, request) => {
        const time = limit ? [AbortSignal.timeout(limit)] : [];
        const answer = await send(url, {
          ...request,
          signal: AbortSignal.any([signal, ...time]),
        });
        // The connection can also stop after the headers.
        await answer.clone().arrayBuffer();
        return answer;
      };
      return async (url, request) => {
        const done = new AbortController();
        // A person who changes the form does not want the old one to go out.
        for (const type of ["input", "reset"]) {
          form.addEventListener(
            type,
            () => form.hasAttribute(SAVE) && ctx.request.abort(),
            { signal: done.signal },
          );
        }
        try {
          for (let tries = 0;; tries++) {
            const answer = await attempt(url, request).catch(() => null);
            signal.throwIfAborted();
            if (answer && !NO_ANSWER.has(answer.status)) {
              // After an answer, the next submission is a new one. A 500 can
              // follow the effect, so the key stays.
              const input = form.querySelector(`[name="${ONCE}"]`);
              if (answer.status < 500 && input?.value === key) {
                input.value = crypto.getRandomValues(new Uint32Array(4)).join();
              }
              return answer;
            }
            setSave(form, true);
            await pause(waitMs(tries, answer), signal, "abort");
            if (!form.isConnected) ctx.request.abort();
            signal.throwIfAborted();
          }
        } finally {
          done.abort();
          setSave(form, false);
        }
      };
    };

    document.addEventListener("htmx:before:request", ({ detail: { ctx } }) => {
      const { form, body } = ctx.request ?? {};
      if (
        body instanceof FormData &&
        [...body.values()].some((value) => value instanceof File)
      ) {
        uploads.add(ctx);
        if (document.querySelector(`[data-hsx-on~="${PROGRESS}"]`)) {
          ctx.fetch = withProgress(ctx.sourceElement, ctx.fetch);
        }
      }
      // An extension can replace the form data with a string.
      const key = body?.get?.(ONCE);
      if (form && key) ctx.fetch = withRepeats(ctx, key, ctx.fetch);
    });

    scan();
    observer.observe(document, {
      childList: true,
      subtree: true,
      attributeFilter: [CONNECT],
    });
    // HTMX may swap in subscribers, emitters, or SSE elements; re-scan.
    // Listen on document, not body, so the handler still runs for a swap whose
    // target sits outside <body> or is replaced during the swap.
    document.addEventListener("htmx:after:settle", scan);
    // A streamed page adds elements while it loads.
    document.addEventListener("hsx:part", scan);
    log("ready", root);
  };

  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    run();
  };
  // The script of a streamed page sends this event before the page ends.
  document.addEventListener("hsx:part", start);
  document.readyState === "loading"
    ? document.addEventListener("DOMContentLoaded", start)
    : start();
})();
