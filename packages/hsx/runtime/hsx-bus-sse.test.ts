/**
 * Tests for the SSE half of the client bus runtime.
 *
 * `runtime/hsx-bus.js` is browser JavaScript, so these run it against a DOM
 * from deno-dom plus a fake EventSource. deno-dom is a test-only dependency:
 * nothing under packages/ imports it, so the published packages keep their zero
 * runtime dependencies.
 *
 * The behaviour worth pinning is the part a rendered-HTML assertion cannot
 * reach: out-of-band elements must leave the panel and land on the wider page,
 * and a finished or failed turn must never reopen, because reopening re-runs
 * the whole agent turn on the server.
 *
 * Run with: deno test --allow-all packages/hsx/runtime/hsx-bus-sse.test.ts
 */

import { assertEquals, assertStringIncludes } from "@std/assert";
import { DOMParser } from "@b-fuze/deno-dom";

// =============================================================================
// DOM and EventSource doubles
// =============================================================================

// deno-dom implements innerHTML and <template>, but not these three. Each is a
// few lines on top of what it does have.
// deno-lint-ignore no-explicit-any
function polyfill(doc: any): void {
  const proto = Object.getPrototypeOf(doc.createElement("div"));
  if (proto.insertAdjacentHTML) return;

  // deno-lint-ignore no-explicit-any
  const parse = (html: string): any[] => {
    const tpl = doc.createElement("template");
    tpl.innerHTML = html;
    return [...tpl.content.childNodes];
  };

  proto.insertAdjacentHTML = function (pos: string, html: string): void {
    // deno-lint-ignore no-explicit-any
    const self = this as any;
    const nodes = parse(html);
    if (pos === "beforeend") { for (const n of nodes) self.appendChild(n); }
    else if (pos === "afterbegin") {
      for (const n of nodes.reverse()) self.insertBefore(n, self.firstChild);
    } else if (pos === "beforebegin") {
      for (const n of nodes) self.parentNode.insertBefore(n, self);
    } else if (pos === "afterend") {
      for (const n of nodes.reverse()) {
        self.parentNode.insertBefore(n, self.nextSibling);
      }
    }
  };

  // deno-lint-ignore no-explicit-any
  proto.insertAdjacentElement = function (pos: string, node: any): void {
    // deno-lint-ignore no-explicit-any
    const self = this as any;
    if (pos === "beforeend") self.appendChild(node);
    else if (pos === "afterbegin") self.insertBefore(node, self.firstChild);
    else if (pos === "beforebegin") self.parentNode.insertBefore(node, self);
    else if (pos === "afterend") {
      self.parentNode.insertBefore(node, self.nextSibling);
    }
  };

  // deno-lint-ignore no-explicit-any
  proto.replaceChildren = function (...nodes: any[]): void {
    // deno-lint-ignore no-explicit-any
    const self = this as any;
    self.innerHTML = "";
    for (const n of nodes) self.appendChild(n);
  };
}

type Listener = (ev: { data: string; type: string }) => void;

/** Every EventSource the runtime opened, in order. */
const opened: FakeEventSource[] = [];

class FakeEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;

  readyState = FakeEventSource.OPEN;
  closed = false;
  readonly #listeners = new Map<string, Listener[]>();

  constructor(readonly url: string) {
    opened.push(this);
  }

  addEventListener(type: string, fn: Listener): void {
    const list = this.#listeners.get(type) ?? [];
    list.push(fn);
    this.#listeners.set(type, list);
  }

  close(): void {
    this.closed = true;
    this.readyState = FakeEventSource.CLOSED;
  }

  /** Deliver a frame the way the browser would. */
  emit(type: string, data = ""): void {
    for (const fn of this.#listeners.get(type) ?? []) fn({ data, type });
  }
}

/**
 * Load a fresh copy of the runtime against a fresh document. The runtime is an
 * IIFE that reads globals at load, so each case needs its own module instance -
 * hence the cache-busting query.
 */
// deno-lint-ignore no-explicit-any
async function boot(bodyHtml: string): Promise<any> {
  const doc = new DOMParser().parseFromString(
    `<html><head></head><body>${bodyHtml}</body></html>`,
    "text/html",
  );
  polyfill(doc);

  const g = globalThis as Record<string, unknown>;
  g.document = doc;
  g.location = { href: "http://localhost/", origin: "http://localhost" };
  g.EventSource = FakeEventSource;
  opened.length = 0;

  await import(`./hsx-bus.js?case=${crypto.randomUUID()}`);
  return doc;
}

// =============================================================================
// Out-of-band swaps
// =============================================================================

// HTMX runs its OOB pipeline only on responses it fetched itself, so the bus
// has to apply them. Without this the agent's canonical list never updates and
// its markup lands in the chat panel as a second element with a duplicate id.
Deno.test("an out-of-band element updates the page, not the panel", async () => {
  const doc = await boot(
    `<ul id="todo-list"><li>original</li></ul>` +
      `<div id="panel" data-hsx-sse-connect="/stream" hx-swap="beforeend"></div>`,
  );

  opened[0].emit(
    "message",
    `<p>added milk</p>` +
      `<ul id="todo-list" hx-swap-oob="true"><li>original</li><li>milk</li></ul>`,
  );

  assertEquals(doc.querySelectorAll("ul#todo-list").length, 1);
  assertEquals(doc.querySelectorAll("#panel ul#todo-list").length, 0);
  assertStringIncludes(doc.getElementById("todo-list").innerHTML, "milk");
  assertEquals(doc.getElementById("panel").innerHTML, "<p>added milk</p>");
});

Deno.test("a frame of only out-of-band content leaves the panel empty", async () => {
  const doc = await boot(
    `<div id="slot">old</div>` +
      `<div id="panel" data-hsx-sse-connect="/stream" hx-swap="beforeend"></div>`,
  );

  opened[0].emit("message", `<div id="slot" hx-swap-oob="true">new</div>`);

  assertEquals(doc.getElementById("slot").innerHTML, "new");
  assertEquals(doc.getElementById("panel").innerHTML, "");
});

// =============================================================================
// Replay protection
// =============================================================================

// Every HSX SSE stream is a one-shot turn: a reconnect re-runs it from the
// start, repeating any mutation it performed.
Deno.test("the close frame ends the stream and no rescan reopens it", async () => {
  const doc = await boot(
    `<div id="panel" data-hsx-sse-connect="/stream" hx-swap="beforeend"></div>`,
  );

  opened[0].emit("message", "<p>chunk</p>");
  opened[0].emit("hsx-sse-close");
  assertEquals(opened[0].closed, true);

  doc.dispatchEvent(new CustomEvent("htmx:after:settle"));
  assertEquals(opened.length, 1);
});

Deno.test("an error ends the stream instead of letting it retry", async () => {
  const doc = await boot(
    `<div id="panel" data-hsx-sse-connect="/stream" hx-swap="beforeend"></div>`,
  );

  // A network drop leaves readyState CONNECTING. Retrying from there is what
  // replays the turn, so the bus must close rather than defer to EventSource.
  opened[0].readyState = FakeEventSource.CONNECTING;
  opened[0].emit("error");

  assertEquals(opened[0].closed, true);
  doc.dispatchEvent(new CustomEvent("htmx:after:settle"));
  assertEquals(opened.length, 1);
});

// =============================================================================
// Connection rules
// =============================================================================

Deno.test("a cross-origin stream is refused", async () => {
  await boot(
    `<div id="panel" data-hsx-sse-connect="https://evil.example/stream"></div>`,
  );
  assertEquals(opened.length, 0);
});

Deno.test("the swap position comes from hx-swap and defaults to beforeend", async () => {
  const doc = await boot(
    `<div id="a" data-hsx-sse-connect="/a" hx-swap="innerHTML">old</div>` +
      `<div id="b" data-hsx-sse-connect="/b">old</div>`,
  );

  opened[0].emit("message", "<p>1</p>");
  opened[1].emit("message", "<p>2</p>");

  assertEquals(doc.getElementById("a").innerHTML, "<p>1</p>");
  assertEquals(doc.getElementById("b").innerHTML, "old<p>2</p>");
});

Deno.test("a custom event name is honoured", async () => {
  const doc = await boot(
    `<div id="panel" data-hsx-sse-connect="/s" data-hsx-sse-swap="chunk"></div>`,
  );

  opened[0].emit("message", "<p>ignored</p>");
  assertEquals(doc.getElementById("panel").innerHTML, "");

  opened[0].emit("chunk", "<p>taken</p>");
  assertEquals(doc.getElementById("panel").innerHTML, "<p>taken</p>");
});
