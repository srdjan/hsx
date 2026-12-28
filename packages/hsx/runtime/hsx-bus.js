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
 *
 * Verbs: toggle-class|add-class|remove-class <cls>, set-attr n=v, remove-attr n,
 * set-text <text>, show, hide, remove, clone-template #id into <sel> [as append|prepend].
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

  // HTMX can issue trigger="load" requests before the bus starts. Give
  // the request and the later connection the same feed identity.
  const CONNECT = "data-hsx-sse-connect";
  const feeds = new WeakMap();
  const refreshes = new WeakMap();
  const feedFor = (el, url) => {
    if (!feeds.has(el)) feeds.set(el, { el, url });
    return feeds.get(el);
  };
  document.addEventListener("htmx:before:request", ({ detail }) => {
    const el = detail?.ctx?.target;
    const url = el?.getAttribute?.(CONNECT);
    if (url) refreshes.set(detail.ctx, feedFor(el, url));
  });

  const run = () => {
    const meta = document.querySelector('meta[name="hsx-bus-config"]');
    const cfg = { root: "body", debug: false };
    try {
      const p = JSON.parse(meta?.getAttribute("content") || "{}");
      if (typeof p.root === "string") cfg.root = p.root;
      if (typeof p.debug === "boolean") cfg.debug = p.debug;
    } catch { /* keep defaults */ }

    const root = document.querySelector(cfg.root) || document.body;
    const seen = new Set(); // event names with a registered listener
    const isField = (el) => /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName);
    const log = (...a) => cfg.debug && console.debug("[hsx-bus]", ...a);

    // ---- Publish --------------------------------------------------------

    const triggerFor = (el) =>
      el.tagName === "FORM" ? "submit" : isField(el) ? "change" : "click";

    const ownsRequest = (el) =>
      ["hx-get", "hx-post", "hx-put", "hx-patch", "hx-delete", "action"]
        .some((a) => el.hasAttribute(a));

    const publish = (el, ev) => {
      const name = el.getAttribute("data-hsx-emit");
      if (!name) return;
      let detail = {};
      try {
        const p = JSON.parse(el.getAttribute("data-hsx-detail") || "{}");
        if (p && typeof p === "object") detail = p;
      } catch { /* {} */ }
      // Form controls publish their current value unless the payload set one.
      if (detail.value === undefined && isField(el)) detail.value = el.value;
      // An emit-only form would navigate; stop it. When HTMX owns the form,
      // let HTMX run its request and just emit alongside.
      if (el.tagName === "FORM" && !ownsRequest(el)) ev.preventDefault();
      log("emit", name, detail);
      root.dispatchEvent(new CustomEvent(name, { detail, bubbles: true }));
    };

    const onTrigger = (ev) => {
      const el = ev.target?.closest?.("[data-hsx-emit]");
      const want = el &&
        (el.getAttribute("data-hsx-trigger") || triggerFor(el));
      if (want === ev.type) publish(el, ev);
    };

    const publishTypes = new Set(["click", "submit", "change"]);
    publishTypes.forEach((t) => root.addEventListener(t, onTrigger));
    const addCustomTriggers = () => {
      for (const el of document.querySelectorAll("[data-hsx-trigger]")) {
        const t = el.getAttribute("data-hsx-trigger");
        if (t && !publishTypes.has(t)) {
          publishTypes.add(t);
          root.addEventListener(t, onTrigger);
        }
      }
    };

    // ---- Subscribe ------------------------------------------------------

    const resolve = (tok, detail) => {
      if (!tok.startsWith("$detail")) return tok;
      if (tok === "$detail") return String(detail);
      const v = detail?.[tok.slice(8)]; // "$detail." is 8 chars
      return v == null ? "" : String(v);
    };

    const cloneTemplate = (tokens, detail) => {
      const tpl = document.getElementById((tokens[1] || "").replace(/^#/, ""));
      if (!tpl || !("content" in tpl)) return;
      const sel = tokens[tokens.indexOf("into") + 1];
      const prepend = tokens.includes("as") &&
        tokens[tokens.indexOf("as") + 1] === "prepend";
      for (const dest of document.querySelectorAll(sel)) {
        const frag = tpl.content.cloneNode(true);
        for (const slot of frag.querySelectorAll("[data-hsx-slot]")) {
          const v = detail?.[slot.getAttribute("data-hsx-slot")];
          slot.textContent = v == null ? "" : String(v);
        }
        const inserted = [...frag.children];
        prepend && dest.prepend ? dest.prepend(frag) : dest.appendChild(frag);
        for (const node of inserted) {
          const ttl = parseInt(node.getAttribute?.("data-hsx-ttl"), 10);
          if (ttl > 0) setTimeout(() => node.remove(), ttl);
        }
      }
    };

    const runAct = (act, self, detail) => {
      let tokens = act.trim().split(/\s+/);
      const verb = tokens[0];
      if (!verb) return;
      if (verb === "clone-template") return cloneTemplate(tokens, detail);

      // Optional trailing "on <selector>" targets other elements (default: self).
      let sel = null;
      if (tokens.length >= 2 && tokens[tokens.length - 2] === "on") {
        sel = tokens[tokens.length - 1];
        tokens = tokens.slice(0, -2);
      }
      const args = tokens.slice(1);
      for (const el of sel ? document.querySelectorAll(sel) : [self]) {
        if (!el) continue;
        switch (verb) {
          case "toggle-class":
            args[0] && el.classList.toggle(args[0]);
            break;
          case "add-class":
            args[0] && el.classList.add(args[0]);
            break;
          case "remove-class":
            args[0] && el.classList.remove(args[0]);
            break;
          case "set-attr": {
            const i = (args[0] || "").indexOf("=");
            if (i > 0) {
              el.setAttribute(
                args[0].slice(0, i),
                resolve(args[0].slice(i + 1), detail),
              );
            }
            break;
          }
          case "remove-attr":
            args[0] && el.removeAttribute(args[0]);
            break;
          case "set-text":
            el.textContent = resolve(args.join(" "), detail);
            break;
          case "show":
            el.classList.remove("hsx-hidden");
            el.removeAttribute("hidden");
            break;
          case "hide":
            el.classList.add("hsx-hidden");
            el.setAttribute("hidden", "");
            break;
          case "remove":
            el.remove();
            break;
          default:
            log("unknown verb", verb);
        }
      }
    };

    const onBusEvent = (ev) => {
      const name = globalThis.CSS?.escape
        ? CSS.escape(ev.type)
        : ev.type.replace(/["\\]/g, "\\$&");
      const subs = document.querySelectorAll(`[data-hsx-on~="${name}"]`);
      log("recv", ev.type, subs.length);
      for (const sub of subs) {
        const act = sub.getAttribute("data-hsx-act");
        if (act) {
          act.split(";").forEach((a) =>
            a.trim() && runAct(a, sub, ev.detail || {})
          );
        }
      }
    };

    const register = () => {
      for (const el of document.querySelectorAll("[data-hsx-on]")) {
        for (const name of el.getAttribute("data-hsx-on").split(/\s+/)) {
          if (name && !seen.has(name)) {
            seen.add(name);
            root.addEventListener(name, onBusEvent);
          }
        }
      }
    };

    // ---- SSE ------------------------------------------------------------
    // HTMX 4 dropped SSE from core, so the bus owns the EventSource. An element
    // carrying data-hsx-sse-connect opens one connection, listens for the event
    // named by data-hsx-sse-swap (default "message"), and inserts each frame at
    // the position named by its own hx-swap (default beforeend).
    //
    // The server's final "hsx-sse-close" frame closes the connection. Without
    // it EventSource reconnects on every server close and replays the stream.
    //
    // Frames hold HTML from the app's own origin and are inserted the way HTMX
    // inserts a swap response, so the trust model is identical: never point
    // sseConnect at an origin you do not control.

    const SSE_CLOSE = "hsx-sse-close";
    const sources = new Map(); // element -> EventSource

    const POSITIONS = {
      innerHTML: "innerHTML",
      innerMorph: "innerMorph",
      outerHTML: "outerHTML",
      outerMorph: "outerHTML",
      outerSync: "outerHTML",
      textContent: "textContent",
      beforebegin: "beforebegin",
      before: "beforebegin",
      afterbegin: "afterbegin",
      prepend: "afterbegin",
      beforeend: "beforeend",
      append: "beforeend",
      afterend: "afterend",
      after: "afterend",
      delete: "delete",
      none: "none",
    };

    // hx-swap carries modifiers after a space ("beforeend swap:100ms").
    const positionOf = (el) =>
      POSITIONS[(el.getAttribute("hx-swap") || "").trim().split(/\s+/)[0]] ||
      "beforeend";

    // The DOM method that puts nodes at each position.
    const PLACE = new Map([
      ["innerHTML", "replaceChildren"],
      // Without the morph of HTMX, a morph position replaces the children.
      ["innerMorph", "replaceChildren"],
      ["outerHTML", "replaceWith"],
      ["beforebegin", "before"],
      ["afterbegin", "prepend"],
      ["beforeend", "append"],
      ["afterend", "after"],
    ]);

    // setHTMLUnsafe also attaches declarative shadow roots, which innerHTML
    // drops. A frame is parsed once, and its nodes are then moved: a second
    // parse of serialized nodes would lose those shadow roots.
    const parse = (html) => {
      const tpl = document.createElement("template");
      if (tpl.setHTMLUnsafe) tpl.setHTMLUnsafe(html);
      else tpl.innerHTML = html;
      return tpl.content;
    };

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
    let htmxMorph = null;
    const morphOf = () => {
      globalThis.htmx?.registerExtension?.("hsx-bus", {
        init: (api) => htmxMorph = api.morph,
        // An ancestor can change while a retained panel is already newer.
        htmx_before_morph_node: (el, { newNode }) =>
          !el.hasAttribute(CONNECT) ||
          compare(el, "outerMorph", newNode) !== "stale",
      });
      return typeof htmxMorph === "function" ? htmxMorph : null;
    };

    const place = (el, pos, nodes) => {
      // outerHTML, beforebegin, and afterend put the new nodes in the parent,
      // so processing el would miss them.
      const inParent = pos === "outerHTML" || pos === "beforebegin" ||
        pos === "afterend";
      const host = (inParent ? el.parentNode : el) ?? el;
      const fresh = inNamespaceOf(host, nodes);
      const morph = pos === "innerMorph" && morphOf();
      if (morph) {
        // The morph changes the present nodes to match the frame. Thus the
        // focus, the selection, and the text that a person typed stay.
        const frame = document.createDocumentFragment();
        frame.append(...fresh);
        // HTMX compares only light DOM. Move each shadow host intact after
        // the morph. A closed widget exposes its tag but not its shadowRoot.
        const hosts = [];
        for (const node of frame.querySelectorAll("*")) {
          if (
            !node.shadowRoot &&
            (!node.localName.includes("-") ||
              node.localName !== node.getAttribute("data-widget"))
          ) continue;
          if (!frame.contains(node)) continue;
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
          if (!el.contains(marker)) continue;
          const old = marker.parentNode;
          // Force HTMX to release listeners without initializing them again.
          old.setAttribute("hx-ignore", "");
          globalThis.htmx.process(old, true);
          old.replaceWith(node);
        }
        if (document.activeElement === document.body) {
          const next = el.querySelector("[autofocus]");
          // Without moveBefore, a node that moves loses the focus.
          if (el.contains(active)) active.focus();
          // A browser ignores autofocus after the load of the page.
          else if (next !== before) next?.focus();
        }
      } else el[PLACE.get(pos)](...fresh);
      globalThis.htmx?.process?.(host);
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
        node.removeAttribute("hx-swap-oob");
        node.remove();
        const [style, selector] = spec.split(/:(.*)/);
        const position = style === "true"
          ? "outerHTML"
          : POSITIONS[style] || style;
        const targets = oobTargets(node, selector);
        targets.forEach((dest, i) => {
          // The last target takes the node itself, which keeps its shadow roots.
          const copy = i === targets.length - 1 ? node : node.cloneNode(true);
          if (position === "textContent") dest.textContent = copy.textContent;
          else if (position === "delete") dest.remove();
          else if (position === "outerHTML") place(dest, position, [copy]);
          else if (PLACE.has(position)) {
            // HTMX strips the response wrapper for every non-outer OOB swap.
            const from = copy.tagName === "TEMPLATE" ? copy.content : copy;
            place(dest, position, [...from.childNodes]);
          }
        });
      }
    };

    const revision = (parent) => {
      const marker = parent.firstChild;
      if (marker?.nodeType !== 8) return;
      const match = /^hsx-revision:(0|[1-9]\d*)$/.exec(marker.data);
      const value = Number(match?.[1]);
      if (Number.isSafeInteger(value)) return value;
    };

    // An early refresh can remove the slot for the page's first snapshot.
    // Route that snapshot only to the same mounted panel.
    const pending = new Map();
    document.addEventListener("hsx:displaced", ({ detail: part }) => {
      if (!(part instanceof HTMLTemplateElement)) return;
      const name = part.getAttribute("for");
      const el = pending.get(name);
      if (!el) return;
      pending.delete(name);
      const pos = positionOf(el);
      if (el.isConnected && compare(el, pos, part.content) === "current") {
        place(el, pos, [...part.content.childNodes]);
      }
    });
    globalThis.addEventListener("DOMContentLoaded", () => pending.clear(), {
      once: true,
    });

    // Remember only a revision that reached the DOM. A failed view can
    // replace its marker, and another listener can cancel an HTTP swap.
    const revisions = new WeakMap();
    const compare = (el, pos, frame) => {
      if (pos === "outerMorph") {
        const url = frame?.getAttribute(CONNECT);
        if (!url || !el.id || frame.id !== el.id) return;
        if (url !== el.getAttribute(CONNECT)) {
          return revision(frame) === undefined ? undefined : "current";
        }
      } else if (pos !== "innerHTML" && pos !== "innerMorph") return;
      const shown = revision(el);
      if (shown !== undefined) revisions.set(el, shown);
      const next = revision(frame);
      if (next === undefined) return;
      if (document.readyState === "loading" && shown === undefined) {
        const n = el.firstChild;
        const text = n?.nodeType === 7
          ? "?" + n.target + " " + n.data
          : n?.nodeType === 8 && n.data;
        const slot = /^\?start name="(h\d+)"$/.exec(text);
        if (slot) pending.set(slot[1], el);
      }
      return next < (revisions.get(el) ?? 0) ? "stale" : "current";
    };

    document.addEventListener("htmx:before:swap", (event) => {
      // Install the node hook even if the first frame did not use a morph.
      if (!htmxMorph) morphOf();
      const tasks = event.detail?.tasks;
      const task = tasks?.find((t) => t.type === "main");
      if (!task?.target) return;
      const prior = refreshes.get(event.detail.ctx);
      if (
        prior?.el === task.target && prior !== feeds.get(task.target) &&
        (task.swapSpec.style === "innerHTML" ||
          task.swapSpec.style === "innerMorph")
      ) {
        tasks.splice(tasks.indexOf(task), 1);
        return;
      }
      if (!task.target.hasAttribute?.(CONNECT)) return;
      const { style } = task.swapSpec;
      const frame = style === "outerMorph"
        ? task.fragment.firstElementChild
        : task.fragment;
      const order = compare(task.target, style, frame);
      if (order === "stale") tasks.splice(tasks.indexOf(task), 1);
      // A delayed insertion could overwrite a newer frame after this check.
      if (order === "current") {
        task.swapSpec = { ...task.swapSpec, swap: 0, transition: false };
      }
    });

    const isBlank = (node) => node.nodeType === 3 && !node.textContent.trim();

    const insert = (el, pos, html) => {
      const frame = parse(html);
      if (compare(el, pos, frame) === "stale") return;
      takeOob(frame);
      const nodes = [...frame.childNodes];
      if (pos === "none" || nodes.every(isBlank)) return;
      if (pos === "delete") return el.remove();
      if (pos === "textContent") {
        el.textContent = frame.textContent;
        return;
      }
      place(el, pos, nodes);
    };

    // ---- Recovery of a live region ---------------------------------------
    // place() marks a live region with data-hsx-live. Its route also answers
    // HTML, so a plain request tells why the stream stopped. A stream without
    // the mark can repeat an effect, and never gets a second request.

    const LIVE = "data-hsx-live";
    const MAX_WAIT_S = 30;
    const STREAM_ALERT =
      '<p role="alert">Stream unavailable. Refresh to recover.</p>';
    const waiting = new Set(); // feeds between a failed stream and the next one
    // A swap can reset the attribute, so the events do not depend on it.
    const lost = new WeakSet();

    const setLive = (feed, state) => {
      const { el } = feed;
      const isLost = state === "lost";
      el.setAttribute(LIVE, state);
      if (isLost) el.setAttribute("aria-busy", "true");
      else el.removeAttribute("aria-busy");
      if (isLost === lost.has(el)) return;
      if (isLost) lost.add(el);
      else lost.delete(el);
      if (state === "ended") return;
      const name = isLost ? "lost" : "back";
      log("live", name, feed.url);
      root.dispatchEvent(
        new CustomEvent("hsx:live-" + name, {
          detail: { target: el.id },
          bubbles: true,
        }),
      );
    };

    const isCurrent = (feed) =>
      feeds.get(feed.el) === feed && document.contains(feed.el) &&
      feed.el.getAttribute(CONNECT) === feed.url;

    // Keep the last state, and ask again later. A Retry-After in seconds
    // replaces the doubling wait. The random part spreads the clients.
    const lose = (feed, retryAfter) => {
      setLive(feed, "lost");
      const seconds = retryAfter > 0 ? retryAfter : 2 ** feed.tries++;
      feed.timer = setTimeout(
        () => ask(feed),
        Math.min(seconds, MAX_WAIT_S) * 1000 * (1 + Math.random() / 4),
      );
    };

    const ask = async (feed) => {
      clearTimeout(feed.timer);
      if (feed.asking || document.hidden) return;
      feed.asking = true;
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
      feed.asking = false;
      if (!isCurrent(feed)) return waiting.delete(feed);
      const status = answer?.status;
      if (!answer || status === 408 || status === 429 || status >= 500) {
        return lose(feed, Number(answer?.headers.get("retry-after")));
      }
      // A full document does not belong in a region.
      const part = /^\s*<(!doctype|html)/i.test(html) ? "" : html;
      const show = (view) => insert(feed.el, positionOf(feed.el), view);
      waiting.delete(feed);
      if (status === 200) {
        if (part) show(part);
        feed.answered = true;
        return connectSSE([feed.el]);
      }
      // The access can be at its end, so the last state must not stay.
      feed.finished = true;
      show(part || STREAM_ALERT);
      setLive(feed, "ended");
    };

    globalThis.addEventListener("online", () => waiting.forEach(ask));

    // A hidden page is not a viewer: a tab in the background, or a page in the
    // back/forward cache, where an open stream also uses one of the six
    // connections of the browser. The first event of each new stream has the
    // present state, so nothing is lost.
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        waiting.forEach(ask);
        return connectSSE();
      }
      for (const [el, src] of sources) {
        if (!el.hasAttribute(LIVE)) continue;
        src.close();
        sources.delete(el);
      }
    });

    // A panel can leave the page by any route, and an HTMX delete swap fires no
    // settle event. The observer runs after the change is complete, so a panel
    // that only moved is in the document again and keeps its connection.
    const closeDetached = () => {
      for (const [el, src] of sources) {
        if (!document.contains(el)) {
          src.close();
          sources.delete(el);
        }
      }
      for (const feed of waiting) {
        if (isCurrent(feed)) continue;
        clearTimeout(feed.timer);
        waiting.delete(feed);
      }
    };

    const connectSSE = (
      panels = document.querySelectorAll(`[${CONNECT}]`),
      keepMarker,
    ) => {
      for (const el of panels) {
        const url = el.getAttribute(CONNECT);
        const previous = feeds.get(el);
        if (previous && previous.url !== url) {
          sources.get(el)?.close();
          sources.delete(el);
          feeds.delete(el);
          el.removeAttribute("data-hsx-sse-error");
          revisions.delete(el);
          for (const [slot, panel] of pending) {
            if (panel === el) pending.delete(slot);
          }
          if (!keepMarker && revision(el) !== undefined) el.firstChild.remove();
        }
        if (!url || sources.has(el) || feeds.get(el)?.finished) continue;
        if (waiting.has(feeds.get(el))) continue;
        if (document.hidden && el.hasAttribute(LIVE)) continue;
        if (el.hasAttribute("data-hsx-sse-error")) continue;

        // Same-origin only, matching the fetch mode HTMX pins for its own
        // requests. A frame is inserted as HTML, so an off-origin stream would
        // be script injection with extra steps.
        let abs;
        try {
          abs = new URL(url, location.href);
        } catch {
          log("sse bad url", url);
          continue;
        }
        if (abs.origin !== location.origin) {
          log("sse blocked cross-origin", url);
          continue;
        }

        const name = el.getAttribute("data-hsx-sse-swap") || "message";
        const src = new EventSource(url);
        const feed = feedFor(el, url);
        sources.set(el, src);
        const active = () =>
          sources.get(el) === src && el.getAttribute(CONNECT) === url;
        log("sse open", url, name, positionOf(el));

        // finish() ends the turn for good; drop() frees the slot but lets a
        // later rescan retry. The difference matters: a finished turn must
        // never reopen, but a connection that never delivered anything should
        // not brick the panel forever.
        const finish = () => {
          src.close();
          sources.delete(el);
          feed.finished = true;
        };
        const drop = () => {
          src.close();
          sources.delete(el);
        };
        src.addEventListener(name, (ev) => {
          if (!active()) return;
          insert(el, positionOf(el), ev.data);
          // A frame can carry bus attributes of its own; the settle rescan
          // does not run for an SSE insert, so register them here.
          addCustomTriggers();
          register();
          if (!document.contains(el)) finish();
        });
        src.addEventListener(SSE_CLOSE, () => {
          if (!active()) return;
          log("sse close", url);
          finish();
        });
        let open = false;
        src.addEventListener("open", () => {
          if (!active() || !el.hasAttribute(LIVE)) return;
          open = true;
          feed.tries = 0;
          feed.answered = false;
          setLive(feed, "");
        });
        src.addEventListener("error", () => {
          if (!active()) return;
          if (el.hasAttribute(LIVE)) {
            // The first stop of an open stream can be its planned end.
            // EventSource connects again after some seconds. That wait also
            // prevents a storm of requests if a proxy cuts each stream.
            // A second stop is a loss.
            if (open && src.readyState === EventSource.CONNECTING) {
              open = false;
              return;
            }
            drop();
            waiting.add(feed);
            feed.tries ??= 0;
            // An answer of 200 with no stream after it is also a loss.
            return feed.answered ? lose(feed) : ask(feed);
          }
          if (
            el.hasAttribute("data-hsx-sse-resume") &&
            src.readyState === EventSource.CONNECTING
          ) {
            // Native EventSource retries and forwards Last-Event-ID. Durable
            // GenUI turns replay from that cursor without repeating effects.
            log("sse retry", url);
            return;
          }
          if (el.hasAttribute("data-hsx-sse-resume")) {
            log("sse resume failed", url);
            el.setAttribute("data-hsx-sse-error", "");
            const alertHtml = STREAM_ALERT;
            const pos = positionOf(el);
            if (pos === "none" || pos === "textContent") {
              el.append(...parse(alertHtml).childNodes);
            } else {
              insert(el, pos, alertHtml);
            }
            finish();
            return;
          }
          // Generic HSX SSE streams are one-shot and non-resumable: the server
          // replays it from the start on a new GET. EventSource reconnects by
          // itself on a network drop, which would re-run the whole turn and
          // repeat any mutation it performed. So end the connection on any
          // error rather than letting it retry.
          log("sse error", url);
          el.setAttribute("data-hsx-sse-error", "");
          drop();
        });
      }
    };

    const reconcile = (records, morph) => {
      if (!records.length) return;
      closeDetached();
      for (const { type, target } of records) {
        if (type !== "attributes" || !target.isConnected) continue;
        // A morph can reuse an identical marker. Outside a morph only
        // a marker inserted with the new URL belongs to the new feed.
        const keepMarker = morph?.contains(target) ||
          records.some((r) =>
            r.target === target && [...r.addedNodes].includes(target.firstChild)
          );
        connectSSE([target], keepMarker);
      }
    };
    const observer = new MutationObserver((records) => reconcile(records));
    document.addEventListener("htmx:before:settle", ({ detail }) => {
      const task = detail?.task;
      const style = task?.swapSpec?.style;
      if (style === "innerMorph" || style === "outerMorph") {
        reconcile(observer.takeRecords(), task.target);
      }
    });
    const scan = () => {
      reconcile(observer.takeRecords());
      addCustomTriggers();
      register();
      connectSSE();
    };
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
    log("ready", cfg.root);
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
