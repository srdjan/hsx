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

// deno-dom implements innerHTML and <template>, but not isConnected or replaceChildren.
// deno-lint-ignore no-explicit-any
function polyfill(doc: any): void {
  const proto = Object.getPrototypeOf(doc.createElement("div"));
  for (const panel of doc.querySelectorAll("[data-hsx-sse-connect]")) {
    Object.defineProperty(panel, "isConnected", {
      get: () => doc.contains(panel),
    });
  }
  if (proto.replaceChildren) return;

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

/** Reports a change of the page to the runtime, as the browser does. */
let reportChange: (records: ReadonlyArray<unknown>) => void = () => {};

/**
 * Load a fresh copy of the runtime against a fresh document. The runtime is an
 * IIFE that reads globals at load, so each case needs its own module instance -
 * hence the cache-busting query.
 */
async function boot(
  bodyHtml: string,
  readyState = "complete",
  hidden = false,
  // deno-lint-ignore no-explicit-any
): Promise<any> {
  const doc = new DOMParser().parseFromString(
    `<html><head></head><body>${bodyHtml}</body></html>`,
    "text/html",
  );
  polyfill(doc);
  Object.defineProperty(doc, "readyState", { value: readyState });
  Object.defineProperty(doc, "hidden", { value: hidden, writable: true });

  const g = globalThis as Record<string, unknown>;
  g.document = doc;
  g.HTMLTemplateElement = doc.createElement("template").constructor;
  g.location = { href: "http://localhost/", origin: "http://localhost" };
  g.EventSource = FakeEventSource;
  // deno-dom has no MutationObserver, so a test reports each change.
  g.MutationObserver = function (report: typeof reportChange) {
    reportChange = report;
    return { observe() {}, takeRecords: () => [] };
  };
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

Deno.test("non-outer OOB swaps insert wrapper children like HTMX", async () => {
  const doc = await boot(
    `<div id="slot"><i>old</i></div>` +
      `<ul id="list"><li>first</li></ul>` +
      `<div id="panel" data-hsx-sse-connect="/stream"></div>`,
  );

  opened[0].emit(
    "message",
    `<section hx-swap-oob="innerHTML:#slot"><span>new</span></section>` +
      `<div hx-swap-oob="beforeend:#list"><li>second</li></div>`,
  );

  assertEquals(doc.getElementById("slot").innerHTML, "<span>new</span>");
  assertEquals(doc.querySelectorAll("#slot section").length, 0);
  assertEquals(doc.querySelectorAll("#list > li").length, 2);
  assertEquals(doc.querySelectorAll("#list > div").length, 0);
});

Deno.test("an out-of-band element reaches an ID that starts with a digit", async () => {
  const doc = await boot(
    `<div id="1-slot">old</div><div id="panel" data-hsx-sse-connect="/s"></div>`,
  );

  opened[0].emit(
    "message",
    `<div id="1-slot" hx-swap-oob="true">new</div><p>kept</p>`,
  );

  assertEquals(doc.getElementById("1-slot").innerHTML, "new");
  assertEquals(doc.getElementById("panel").innerHTML, "<p>kept</p>");
});

Deno.test("a selector that is not valid drops only its own element", async () => {
  const doc = await boot(
    `<div id="slot">old</div><div id="panel" data-hsx-sse-connect="/s"></div>`,
  );

  opened[0].emit(
    "message",
    `<div hx-swap-oob="innerHTML:div[">bad</div>` +
      `<div id="slot" hx-swap-oob="true">new</div><p>kept</p>`,
  );

  assertEquals(doc.getElementById("slot").innerHTML, "new");
  assertEquals(doc.getElementById("panel").innerHTML, "<p>kept</p>");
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

Deno.test("a resumable stream leaves network retry to EventSource", async () => {
  const doc = await boot(
    `<div id="panel" data-hsx-sse-connect="/stream" ` +
      `data-hsx-sse-resume></div>`,
  );

  opened[0].readyState = FakeEventSource.CONNECTING;
  opened[0].emit("error");

  assertEquals(opened[0].closed, false);
  assertEquals(
    doc.getElementById("panel").hasAttribute("data-hsx-sse-error"),
    false,
  );
  doc.dispatchEvent(new CustomEvent("htmx:after:settle"));
  assertEquals(opened.length, 1);
});

Deno.test("a terminal resumable error exposes recovery and never reopens", async () => {
  const doc = await boot(
    `<div id="panel" data-hsx-sse-connect="/stream" ` +
      `data-hsx-sse-resume></div>`,
  );

  opened[0].readyState = FakeEventSource.CLOSED;
  opened[0].emit("error");

  assertEquals(opened[0].closed, true);
  assertEquals(
    doc.getElementById("panel").hasAttribute("data-hsx-sse-error"),
    true,
  );
  assertStringIncludes(
    doc.getElementById("panel").textContent,
    "Stream unavailable. Refresh to recover.",
  );
  doc.dispatchEvent(new CustomEvent("htmx:after:settle"));
  assertEquals(opened.length, 1);
});

Deno.test("sseResume terminal failure appends alert without losing content under swap=none and swap=textContent", async () => {
  const doc = await boot(
    `<div id="none-panel" data-hsx-sse-connect="/none" data-hsx-sse-resume hx-swap="none"><p>kept none</p></div>` +
      `<div id="text-panel" data-hsx-sse-connect="/text" data-hsx-sse-resume hx-swap="textContent"><span>kept text</span></div>`,
  );

  const nonePanel = doc.getElementById("none-panel");
  const textPanel = doc.getElementById("text-panel");

  opened[0].readyState = FakeEventSource.CLOSED;
  opened[0].emit("error");
  opened[1].readyState = FakeEventSource.CLOSED;
  opened[1].emit("error");

  for (
    const [panel, kept, src] of [
      [nonePanel, "kept none", opened[0]],
      [textPanel, "kept text", opened[1]],
    ] as const
  ) {
    assertEquals(src.closed, true);
    assertEquals(panel.hasAttribute("data-hsx-sse-error"), true);
    assertStringIncludes(panel.textContent, kept);
    const alert = panel.querySelector('p[role="alert"]');
    assertEquals(
      alert?.textContent,
      "Stream unavailable. Refresh to recover.",
    );
  }

  doc.dispatchEvent(new CustomEvent("htmx:after:settle"));
  assertEquals(opened.length, 2);
});

Deno.test("client bus dispatches event names containing selector characters safely", async () => {
  const docQuoted = await boot(
    `<meta name="hsx-bus-config" content='{"root":"#source"}'>` +
      `<button id="source" data-hsx-emit='item:"quoted"'></button>` +
      `<p id="quoted-out" data-hsx-on='item:"quoted"' data-hsx-act="set-text hit"></p>`,
  );
  docQuoted.getElementById("source").dispatchEvent(
    new CustomEvent("click", { bubbles: true }),
  );
  assertEquals(docQuoted.getElementById("quoted-out").textContent, "hit");

  const docBracket = await boot(
    `<meta name="hsx-bus-config" content='{"root":"#source"}'>` +
      `<button id="source" data-hsx-emit="item:[0]"></button>` +
      `<p id="bracket-out" data-hsx-on="item:[0]" data-hsx-act="set-text bracket"></p>`,
  );
  docBracket.getElementById("source").dispatchEvent(
    new CustomEvent("click", { bubbles: true }),
  );
  assertEquals(docBracket.getElementById("bracket-out").textContent, "bracket");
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

// =============================================================================
// Event publishing and declarative actions
// =============================================================================

// HTMX re-creates every script in a swapped <body>, so a boosted navigation or a
// history restore loads the runtime into the same document again.
Deno.test("loading the runtime again in one document changes nothing", async () => {
  const doc = await boot(
    `<meta name="hsx-bus-config" content='{"root":"#source"}'>` +
      `<template id="row"><li>new</li></template><ul id="list"></ul>` +
      `<button id="source" data-hsx-emit="added"></button>` +
      `<div data-hsx-on="added" ` +
      `data-hsx-act="clone-template #row into #list"></div>` +
      `<div data-hsx-sse-connect="/stream"></div>`,
  );
  await import(`./hsx-bus.js?case=${crypto.randomUUID()}`);

  doc.getElementById("source").dispatchEvent(
    new CustomEvent("click", { bubbles: true }),
  );

  assertEquals(doc.querySelectorAll("#list > li").length, 1);
  assertEquals(opened.length, 1);
});

Deno.test("field events publish parsed detail and the current value", async () => {
  const doc = await boot(
    `<meta name="hsx-bus-config" content='{"root":"#source"}'>` +
      `<input id="source" value="milk" data-hsx-emit="changed" ` +
      `data-hsx-detail='{"label":"Saved"}'>` +
      `<p id="label" data-hsx-on="changed" ` +
      `data-hsx-act="set-text $detail.label"></p>` +
      `<p id="value" data-hsx-on="changed" ` +
      `data-hsx-act="set-text $detail.value"></p>`,
  );

  doc.getElementById("source").value = "milk";
  doc.getElementById("source").dispatchEvent(
    new CustomEvent("change", { bubbles: true }),
  );

  assertEquals(doc.getElementById("label").textContent, "Saved");
  assertEquals(doc.getElementById("value").textContent, "milk");
});

Deno.test("subscribers execute each fixed action against explicit targets", async () => {
  const doc = await boot(
    `<meta name="hsx-bus-config" content='{"root":"#source"}'>` +
      `<button id="source" data-hsx-emit="changed"></button>` +
      `<div id="actions" class="old" data-remove="yes" ` +
      `data-hsx-on="changed" data-hsx-act="toggle-class active; ` +
      `add-class added; remove-class old; set-attr data-label=$detail.label; ` +
      `remove-attr data-remove; unknown ignored"></div>` +
      `<div id="show" class="hsx-hidden" hidden></div>` +
      `<div id="hide"></div><div id="remove"></div>` +
      `<div data-hsx-on="changed" data-hsx-act="show on #show; ` +
      `hide on #hide; remove on #remove"></div>`,
  );

  doc.getElementById("source").setAttribute(
    "data-hsx-detail",
    JSON.stringify({ label: "ready" }),
  );
  doc.getElementById("source").dispatchEvent(
    new CustomEvent("click", { bubbles: true }),
  );

  const actions = doc.getElementById("actions");
  assertEquals(actions.classList.contains("active"), true);
  assertEquals(actions.classList.contains("added"), true);
  assertEquals(actions.classList.contains("old"), false);
  assertEquals(actions.getAttribute("data-label"), "ready");
  assertEquals(actions.hasAttribute("data-remove"), false);
  assertEquals(doc.getElementById("show").hasAttribute("hidden"), false);
  assertEquals(
    doc.getElementById("show").classList.contains("hsx-hidden"),
    false,
  );
  assertEquals(
    doc.getElementById("hide").classList.contains("hsx-hidden"),
    true,
  );
  assertEquals(doc.getElementById("remove"), null);
});

Deno.test("custom triggers and templates register after startup", async () => {
  const doc = await boot(
    `<meta name="hsx-bus-config" content='{"root":"#source"}'>` +
      `<template id="row"><li data-hsx-slot="label"></li></template>` +
      `<ul id="list"><li>existing</li></ul>` +
      `<button id="source" data-hsx-emit="added" ` +
      `data-hsx-trigger="saved" data-hsx-detail='{"label":"new"}'></button>` +
      `<div data-hsx-on="added" ` +
      `data-hsx-act="clone-template #row into #list as prepend"></div>`,
  );

  doc.getElementById("source").dispatchEvent(
    new CustomEvent("saved", { bubbles: true }),
  );

  assertEquals(doc.querySelector("#list > li").textContent, "new");
  assertEquals(doc.querySelectorAll("#list > li").length, 2);
});

Deno.test("emit-only forms prevent navigation and tolerate invalid detail", async () => {
  const doc = await boot(
    `<meta name="hsx-bus-config" content='{"root":"#source"}'>` +
      `<form id="source" data-hsx-emit="submitted" data-hsx-detail="not-json"></form>` +
      `<p id="result" data-hsx-on="submitted" ` +
      `data-hsx-act="set-text $detail.missing"></p>`,
  );
  const event = new CustomEvent("submit", { bubbles: true, cancelable: true });

  doc.getElementById("source").dispatchEvent(event);

  assertEquals(event.defaultPrevented, true);
  assertEquals(doc.getElementById("result").textContent, "");
});

// =============================================================================
// Remaining SSE swap and lifecycle modes
// =============================================================================

Deno.test("SSE supports text, deletion, outer, and sibling swaps", async () => {
  const doc = await boot(
    `<div id="text" data-hsx-sse-connect="/text" hx-swap="textContent"></div>` +
      `<div id="delete" data-hsx-sse-connect="/delete" hx-swap="delete"></div>` +
      `<div id="outer" data-hsx-sse-connect="/outer" hx-swap="outerHTML"></div>` +
      `<div id="before" data-hsx-sse-connect="/before" hx-swap="beforebegin"></div>` +
      `<div id="after" data-hsx-sse-connect="/after" hx-swap="afterend"></div>`,
  );

  opened[0].emit("message", "<b>literal</b>");
  opened[1].emit("message", "ignored");
  opened[2].emit("message", '<section id="outer-new">new</section>');
  opened[3].emit("message", '<i id="before-new">before</i>');
  opened[4].emit("message", '<i id="after-new">after</i>');

  assertEquals(doc.getElementById("text").textContent, "literal");
  assertEquals(doc.getElementById("delete"), null);
  assertEquals(doc.getElementById("outer"), null);
  assertEquals(doc.getElementById("outer-new").textContent, "new");
  assertEquals(
    doc.getElementById("before-new").nextElementSibling.id,
    "before",
  );
  assertEquals(
    doc.getElementById("after-new").previousElementSibling.id,
    "after",
  );
});

Deno.test("OOB supports text, delete, none, and missing selectors", async () => {
  const doc = await boot(
    `<div id="text">old</div><div id="delete">old</div>` +
      `<div id="none">old</div>` +
      `<div id="panel" data-hsx-sse-connect="/stream"></div>`,
  );

  opened[0].emit(
    "message",
    `<div hx-swap-oob="textContent:#text"><b>plain</b></div>` +
      `<div hx-swap-oob="delete:#delete"></div>` +
      `<div hx-swap-oob="none:#none">ignored</div>` +
      `<div hx-swap-oob="true">orphan</div>`,
  );

  assertEquals(doc.getElementById("text").textContent, "plain");
  assertEquals(doc.getElementById("delete"), null);
  assertEquals(doc.getElementById("none").textContent, "old");
  assertEquals(doc.getElementById("panel").textContent, "");
});

Deno.test("settle discovers new streams", async () => {
  const doc = await boot(`<div id="host"></div>`);
  doc.getElementById("host").innerHTML =
    `<div id="new" data-hsx-sse-connect="/new"></div>`;

  doc.dispatchEvent(new CustomEvent("htmx:after:settle"));

  assertEquals(opened.length, 1);
  opened[0].emit("message", '<span id="inserted">ready</span>');
  assertEquals(doc.getElementById("inserted").textContent, "ready");
});

Deno.test("a late page snapshot updates only the feed that displaced its slot", async () => {
  const doc = await boot(
    '<div id="north" data-hsx-sse-connect="/north" hx-swap="innerHTML"><!--?start name="h1"--><!--?end--></div>' +
      '<div id="east" data-hsx-sse-connect="/east" hx-swap="innerHTML"><!--?start name="h2"--><!--?end--></div>',
    "loading",
  );
  doc.dispatchEvent(new Event("hsx:part"));
  opened[0].emit("message", "<!--hsx-revision:5-->North live");
  opened[1].emit("message", "<!--hsx-revision:5-->East live");
  const panel = doc.getElementById("east");
  panel.setAttribute("data-hsx-sse-connect", "/west");
  doc.dispatchEvent(new Event("hsx:part"));
  opened[2].emit("message", "<!--hsx-revision:1-->West live");

  const snapshot = (name: string, html: string) => {
    const detail = doc.createElement("template");
    detail.setAttribute("for", name);
    detail.innerHTML = html;
    doc.dispatchEvent(new CustomEvent("hsx:displaced", { detail }));
  };
  snapshot("h1", "<!--hsx-revision:9-->North snapshot");
  snapshot("h2", "<!--hsx-revision:9-->East snapshot");
  doc.dispatchEvent(new Event("DOMContentLoaded"));

  assertEquals(doc.getElementById("north").textContent, "North snapshot");
  assertEquals(panel.textContent, "West live");
});

Deno.test("an active feed follows changes to the panel swap mode", async () => {
  const doc = await boot(
    '<div id="panel" data-hsx-sse-connect="/stream" hx-swap="beforeend">Start</div>',
  );
  const panel = doc.getElementById("panel");
  opened[0].emit("message", " appended");
  assertEquals(panel.textContent, "Start appended");
  panel.setAttribute("hx-swap", "innerHTML");
  opened[0].emit("message", "Replaced");
  assertEquals(panel.textContent, "Replaced");
});

Deno.test("a replacement feed starts its own revisions and ignores old frames", async () => {
  const doc = await boot(
    '<div id="panel" data-hsx-sse-connect="/east" hx-swap="innerMorph"><!--hsx-revision:9-->East</div>' +
      '<output id="total">2</output>',
  );
  const panel = doc.getElementById("panel");
  const east = opened[0];
  east.emit("message", "<!--hsx-revision:10-->East update");
  panel.setAttribute("data-hsx-sse-connect", "/west");
  doc.dispatchEvent(new CustomEvent("htmx:after:settle"));

  east.emit("message", '<output id="total" hx-swap-oob="true">99</output>');
  east.emit("error");
  east.emit("hsx-sse-close");
  opened[1]?.emit("message", "<!--hsx-revision:1-->West");
  opened[1]?.emit("message", "<!--hsx-revision:0-->Old west");

  assertEquals(panel.textContent, "West");
  assertEquals(panel.hasAttribute("data-hsx-sse-error"), false);
  assertEquals(doc.getElementById("total").textContent, "2");
});

Deno.test("returning to a feed discards its old refresh but keeps its receipt", async () => {
  const doc = await boot(
    '<div id="panel" data-hsx-sse-connect="/east"></div><output id="receipt"></output>',
  );
  const target = doc.getElementById("panel");
  const ctx = { target };
  doc.dispatchEvent(
    new CustomEvent("htmx:before:request", { detail: { ctx } }),
  );
  target.setAttribute("data-hsx-sse-connect", "/west");
  doc.dispatchEvent(new CustomEvent("htmx:after:settle"));
  target.setAttribute("data-hsx-sse-connect", "/east");
  doc.dispatchEvent(new CustomEvent("htmx:after:settle"));

  const fragment = doc.createDocumentFragment();
  fragment.append("Old east");
  const tasks = [
    { type: "main", target, fragment, swapSpec: { style: "innerHTML" } },
    { type: "oob", target: doc.getElementById("receipt") },
  ];
  const detail = { ctx, tasks };
  doc.dispatchEvent(new CustomEvent("htmx:before:swap", { detail }));
  assertEquals(tasks.map((task) => task.target.id), ["receipt"]);
});

for (
  const { from = 'data-hsx-sse-connect="/east"', id, url, expected } of [
    { id: "panel", url: "/east", expected: [] },
    {
      id: "panel",
      url: "/west",
      expected: [{ style: "outerMorph", swap: 0, transition: false }],
    },
    {
      id: "other",
      url: "/east",
      expected: [{ style: "outerMorph", swap: 500, transition: true }],
    },
    {
      from: "",
      id: "panel",
      url: "/east",
      expected: [{ style: "outerMorph", swap: 500, transition: true }],
    },
  ]
) {
  Deno.test(`a lower revision for #${id} at ${url} respects panel identity (live=${!!from})`, async () => {
    const doc = await boot(
      `<div id="panel" ${from}><!--hsx-revision:9-->East</div>`,
    );
    const template = doc.createElement("template");
    template.innerHTML =
      `<div id="${id}" data-hsx-sse-connect="${url}"><!--hsx-revision:1-->New</div>`;
    const tasks = [{
      type: "main",
      target: doc.getElementById("panel"),
      fragment: template.content,
      swapSpec: { style: "outerMorph", swap: 500, transition: true },
    }];
    doc.dispatchEvent(
      new CustomEvent("htmx:before:swap", { detail: { tasks } }),
    );
    assertEquals(tasks.map((task) => task.swapSpec), expected);
  });
}

Deno.test("invalid and empty SSE URLs do not open a connection", async () => {
  await boot(
    `<div data-hsx-sse-connect=""></div>` +
      `<div data-hsx-sse-connect="http://["></div>` +
      `<div data-hsx-sse-connect="/failed" data-hsx-sse-error></div>`,
  );
  assertEquals(opened.length, 0);
});

// =============================================================================
// Recovery of a live region
// =============================================================================

const LIVE_REGION =
  `<div id="stock" data-hsx-live="" data-hsx-sse-connect="/stock" ` +
  `data-hsx-sse-resume="" hx-swap="innerHTML"><b>7</b></div>`;

/** Replaces the timers of the page. The test runs each wait. */
function fakeTimers() {
  const { setTimeout, clearTimeout } = globalThis;
  const waits: Array<{ readonly seconds: number; readonly run: () => void }> =
    [];
  const stopped = new Set<number>();
  Object.assign(globalThis, {
    setTimeout: (run: () => void, ms: number) => {
      const timer = waits.length + 1;
      // A stopped timer does not run, as in the browser.
      waits.push({
        seconds: ms / 1000,
        run: () => stopped.has(timer) || run(),
      });
      return timer;
    },
    clearTimeout: (timer: number) => stopped.add(timer),
  });
  return {
    waits,
    settle: () => new Promise<void>((done) => setTimeout(done, 0)),
    restore: () => Object.assign(globalThis, { setTimeout, clearTimeout }),
  };
}

/** Boots a page with one live region. The test answers its HTML requests. */
async function bootLive(
  answers: ReadonlyArray<Response | Error>,
  { extra = "", hidden = false } = {},
) {
  const doc = await boot(LIVE_REGION + extra, "complete", hidden);
  const requests: Array<{ readonly url: string; readonly accept: unknown }> =
    [];
  const events: string[] = [];
  for (const name of ["hsx:live-lost", "hsx:live-back"]) {
    doc.body.addEventListener(
      name,
      (ev: CustomEvent) => events.push(`${name} ${ev.detail.target}`),
    );
  }
  const { waits, settle, restore } = fakeTimers();
  const { fetch } = globalThis;
  const g = globalThis as Record<string, unknown>;
  g.fetch = (url: string, init: { headers: Record<string, string> }) => {
    const answer = answers[requests.length];
    requests.push({ url, accept: init.headers.accept });
    return answer instanceof Error
      ? Promise.reject(answer)
      : Promise.resolve(answer);
  };
  return {
    region: doc.getElementById("stock"),
    waits,
    requests,
    events,
    settle,
    /** Hides or shows the page, as a tab change or a navigation does. */
    setHidden: (value: boolean) => {
      Object.assign(doc, { hidden: value });
      doc.dispatchEvent(new Event("visibilitychange"));
    },
    restore: () => {
      restore();
      Object.assign(globalThis, { fetch });
    },
  };
}

const htmlAnswer = (status: number, body: string): Response =>
  new Response(body, { status, headers: { "content-type": "text/html" } });

Deno.test("a lost live region keeps its state, waits longer each time, and returns", async () => {
  const page = await bootLive([
    new TypeError("network"),
    ...[408, 429, 500, 502, 503, 504].map((status) =>
      htmlAnswer(status, "busy")
    ),
    htmlAnswer(200, "<b>9</b>"),
  ]);
  try {
    opened[0].close();
    opened[0].emit("error");
    for (const _ of Array(7)) {
      await page.settle();
      assertEquals(page.region.getAttribute("data-hsx-live"), "lost");
      assertEquals(page.region.getAttribute("aria-busy"), "true");
      assertEquals(page.region.innerHTML, "<b>7</b>");
      page.waits.at(-1)?.run();
    }
    await page.settle();

    // The wait doubles up to 30 seconds, plus a random part of 25 percent.
    for (const [index, base] of [1, 2, 4, 8, 16, 30, 30].entries()) {
      const { seconds } = page.waits[index];
      assertEquals(seconds >= base && seconds <= base * 1.25, true);
    }
    assertEquals(page.requests.length, 8);
    assertEquals(page.requests[0], { url: "/stock", accept: "text/html" });
    assertEquals(page.region.innerHTML, "<b>9</b>");

    opened[1].emit("open");
    assertEquals(page.region.getAttribute("data-hsx-live"), "");
    assertEquals(page.region.getAttribute("aria-busy"), null);
    assertEquals(page.events, ["hsx:live-lost stock", "hsx:live-back stock"]);
  } finally {
    page.restore();
  }
});

for (
  const [name, answer, shown] of [
    ["an HTML fragment", htmlAnswer(401, "<i>Sign in</i>"), "<i>Sign in</i>"],
    ["a full document", htmlAnswer(403, "<!doctype html><h1>No</h1>"), null],
    ["plain text", new Response("secret path", { status: 404 }), null],
    ["a redirect", Response.redirect("http://localhost/sign-in"), null],
  ] as const
) {
  Deno.test(`a refused live region ends, and its last state goes: ${name}`, async () => {
    const page = await bootLive([answer]);
    try {
      opened[0].close();
      opened[0].emit("error");
      await page.settle();
      assertEquals(page.region.getAttribute("data-hsx-live"), "ended");
      assertEquals(
        page.region.innerHTML,
        shown ?? '<p role="alert">Stream unavailable. Refresh to recover.</p>',
      );
      assertEquals(page.waits.length, 0);
      assertEquals(opened.length, 1);
      assertEquals(page.events, []);
    } finally {
      page.restore();
    }
  });
}

Deno.test("a live region waits when an answer of 200 brings no stream, and asks when the network returns", async () => {
  const page = await bootLive([
    htmlAnswer(200, "<b>8</b>"),
    htmlAnswer(200, "<b>9</b>"),
  ]);
  try {
    opened[0].close();
    opened[0].emit("error");
    await page.settle();
    opened[1].close();
    opened[1].emit("error");
    await page.settle();
    assertEquals(page.requests.length, 1);
    assertEquals(page.waits.length, 1);
    assertEquals(page.region.getAttribute("data-hsx-live"), "lost");

    globalThis.dispatchEvent(new Event("online"));
    await page.settle();
    assertEquals(page.requests.length, 2);
    assertEquals(page.region.innerHTML, "<b>9</b>");
    opened[2].emit("open");
    assertEquals(page.region.getAttribute("data-hsx-live"), "");
  } finally {
    page.restore();
  }
});

Deno.test("a panel that leaves the page closes its stream, and a waiting live region sends no more requests", async () => {
  const page = await bootLive([htmlAnswer(503, "busy")]);
  try {
    const doc = page.region.ownerDocument;
    const side = doc.body.appendChild(doc.createElement("div"));
    side.setAttribute("data-hsx-sse-connect", "/side");
    doc.dispatchEvent(new CustomEvent("htmx:after:settle"));
    opened[0].close();
    opened[0].emit("error");
    await page.settle();
    assertEquals(page.requests.length, 1);
    assertEquals(page.waits.length, 1);

    side.remove();
    page.region.remove();
    reportChange([{ type: "childList", target: doc.body }]);
    assertEquals(opened[1].closed, true);

    page.waits[0].run();
    globalThis.dispatchEvent(new Event("online"));
    await page.settle();
    assertEquals(page.requests.length, 1);
  } finally {
    page.restore();
  }
});

// =============================================================================
// Rest of a live region in a hidden page
// =============================================================================

Deno.test("a hidden page closes the stream of a live region, and a visible page opens a new one", async () => {
  const page = await bootLive([], {
    extra: `<div id="chat" data-hsx-sse-connect="/chat"></div>`,
  });
  try {
    const [live, raw] = opened;
    live.emit("open");
    page.setHidden(true);
    assertEquals(live.closed, true);
    // A stream without the mark of place() can have an effect. It stays.
    assertEquals(raw.closed, false);

    page.setHidden(false);
    assertEquals(opened.map(({ url }) => url), ["/stock", "/chat", "/stock"]);
    opened[2].emit("open");
    opened[2].emit("message", "<b>9</b>");
    assertEquals(page.region.innerHTML, "<b>9</b>");
    // A rest is not a loss.
    assertEquals(page.region.getAttribute("data-hsx-live"), "");
    assertEquals(page.events, []);
    assertEquals(page.requests, []);
  } finally {
    page.restore();
  }
});

Deno.test("a hidden page sends no request during an outage, and asks again when it is visible", async () => {
  const page = await bootLive([
    htmlAnswer(503, "busy"),
    htmlAnswer(200, "<b>9</b>"),
  ]);
  try {
    opened[0].close();
    opened[0].emit("error");
    await page.settle();
    assertEquals(page.region.getAttribute("data-hsx-live"), "lost");

    page.setHidden(true);
    page.waits.forEach((wait) => wait.run());
    globalThis.dispatchEvent(new Event("online"));
    await page.settle();
    assertEquals(page.requests.length, 1);
    assertEquals(opened.length, 1);

    page.setHidden(false);
    await page.settle();
    assertEquals(page.requests.length, 2);
    assertEquals(page.region.innerHTML, "<b>9</b>");
    opened[1].emit("open");
    assertEquals(page.events, ["hsx:live-lost stock", "hsx:live-back stock"]);
  } finally {
    page.restore();
  }
});

Deno.test("a failed stream after a rest starts the normal recovery", async () => {
  const page = await bootLive([htmlAnswer(503, "busy")]);
  try {
    page.setHidden(true);
    page.setHidden(false);
    opened[1].close();
    opened[1].emit("error");
    await page.settle();
    assertEquals(page.region.getAttribute("data-hsx-live"), "lost");
    assertEquals(page.region.innerHTML, "<b>7</b>");
    assertEquals(page.events, ["hsx:live-lost stock"]);
    assertEquals(page.waits.length, 1);
    assertEquals(page.waits[0].seconds >= 1, true);
  } finally {
    page.restore();
  }
});

Deno.test("a refusal after a rest ends the live region, and its last state goes", async () => {
  const page = await bootLive([htmlAnswer(401, "<i>Sign in</i>")]);
  try {
    page.setHidden(true);
    page.setHidden(false);
    opened[1].close();
    opened[1].emit("error");
    await page.settle();
    assertEquals(page.region.getAttribute("data-hsx-live"), "ended");
    assertEquals(page.region.innerHTML, "<i>Sign in</i>");

    // An ended region stays ended.
    page.setHidden(true);
    page.setHidden(false);
    await page.settle();
    assertEquals(page.requests.length, 1);
    assertEquals(opened.length, 2);
  } finally {
    page.restore();
  }
});

Deno.test("a live region in a page that starts hidden opens its stream when the page is visible", async () => {
  const page = await bootLive([], { hidden: true });
  try {
    assertEquals(opened.length, 0);
    page.region.ownerDocument.dispatchEvent(
      new CustomEvent("htmx:after:settle"),
    );
    assertEquals(opened.length, 0);

    page.setHidden(false);
    await page.settle();
    assertEquals(opened.map((source) => source.url), ["/stock"]);
    assertEquals(page.events, []);
  } finally {
    page.restore();
  }
});

const stockPanel = (id: string) =>
  `<div id="${id}" data-hsx-live="" data-hsx-sse-connect="/stock" ` +
  `data-hsx-sse-resume="" hx-swap="innerMorph">Ready</div>`;

Deno.test("eight live regions share one stream and receive only their own named updates", async () => {
  const doc = await boot(
    LIVE_REGION +
      ["tea", "milk", "rice", "salt", "bread", "oil", "eggs"].map(stockPanel)
        .join("") +
      '<output id="total">0</output>',
  );
  assertEquals(opened.map((source) => source.url), ["/stock"]);
  const stream = opened[0];
  stream.emit("#tea", "<!--hsx-revision:3-->Sold");
  stream.emit(
    "#eggs",
    '<!--hsx-revision:1-->Low<output hx-swap-oob="true" id="total">2</output>',
  );
  stream.emit(
    "#tea",
    '<!--hsx-revision:2-->Old<output hx-swap-oob="true" id="total">8</output>',
  );
  assertEquals(doc.getElementById("tea").textContent, "Sold");
  assertEquals(doc.getElementById("eggs").textContent, "Low");
  assertEquals(doc.getElementById("milk").textContent, "Ready");
  assertEquals(doc.getElementById("total").textContent, "2");
  stream.emit("hsx-sse-close");
  doc.dispatchEvent(new Event("htmx:after:settle"));
  assertEquals(stream.closed, true);
  assertEquals(opened.length, 1);
});

Deno.test("a hidden page pauses only the shared stream at the same address", async () => {
  const page = await bootLive([], {
    extra: stockPanel("tea") +
      '<div id="raw" data-hsx-sse-connect="/stock"></div>',
  });
  try {
    const doc = page.region.ownerDocument;
    const active = () => opened.filter((source) => !source.closed);
    assertEquals(active().length, 2);
    page.setHidden(true);
    assertEquals(active().length, 1);
    const [raw] = active();
    raw.emit("message", "Still open");
    assertEquals(doc.getElementById("raw").textContent, "Still open");
    page.setHidden(false);
    assertEquals(active().length, 2);
    // One region at two places: a route for one region sends "message".
    active().find((source) => source !== raw)?.emit("message", "Closed");
    assertEquals(page.region.textContent, "Closed");
    assertEquals(doc.getElementById("tea").textContent, "Closed");
    assertEquals(page.events, []);
  } finally {
    page.restore();
  }
});

Deno.test("a join restarts the stream for a snapshot, and only the last departure closes it", async () => {
  const doc = await boot(LIVE_REGION + '<section id="list"></section>');
  const original = opened[0];
  original.emit("open");
  doc.getElementById("list").innerHTML = stockPanel("tea") + stockPanel("milk");
  doc.dispatchEvent(new Event("htmx:after:settle"));
  assertEquals(original.closed, true);
  assertEquals(opened.length, 2);
  const shared = opened[1];
  shared.emit("#tea", "Fresh");
  shared.emit("#stock", "12");
  original.emit("#stock", "Old");
  const stock = doc.getElementById("stock");
  const tea = doc.getElementById("tea");
  assertEquals(tea.textContent, "Fresh");
  assertEquals(stock.textContent, "12");

  stock.setAttribute("data-hsx-sse-connect", "/store");
  reportChange([{ type: "attributes", target: stock, addedNodes: [] }]);
  assertEquals(opened[2].url, "/store");
  opened[2].emit("message", "New");
  shared.emit("#stock", "Old");
  assertEquals(stock.textContent, "New");
  doc.getElementById("milk").remove();
  reportChange([{ type: "childList", target: doc.body }]);
  assertEquals(shared.closed, false);
  shared.emit("#tea", "Sold");
  assertEquals(tea.textContent, "Sold");
  tea.remove();
  reportChange([{ type: "childList", target: doc.body }]);
  assertEquals(shared.closed, true);
  assertEquals(opened[2].closed, false);
});

Deno.test("a shared outage waits once and restores each region from its own HTML", async () => {
  const page = await bootLive([
    new Response(null, { status: 503, headers: { "Retry-After": "8" } }),
    htmlAnswer(
      200,
      '<div id="tea"><i>Low</i></div><div id="stock"><b>9</b></div>',
    ),
  ], { extra: stockPanel("tea") });
  try {
    const tea = page.region.ownerDocument.getElementById("tea");
    opened[0].emit("error");
    await page.settle();
    assertEquals(page.requests, [{ url: "/stock", accept: "text/html" }]);
    assertEquals(page.waits.length, 1);
    const { seconds } = page.waits[0];
    assertEquals(seconds >= 8 && seconds <= 10, true);
    assertEquals(tea.getAttribute("data-hsx-live"), "lost");
    assertEquals(page.region.getAttribute("data-hsx-live"), "lost");
    globalThis.dispatchEvent(new Event("online"));
    await page.settle();
    assertEquals(page.requests.length, 2);
    assertEquals(page.region.innerHTML, "<b>9</b>");
    assertEquals(tea.innerHTML, "<i>Low</i>");
    assertEquals(opened.length, 2);
    opened[1].emit("open");
    assertEquals(page.events.toSorted(), [
      "hsx:live-back stock",
      "hsx:live-back tea",
      "hsx:live-lost stock",
      "hsx:live-lost tea",
    ]);
  } finally {
    page.restore();
  }
});

Deno.test("a refusal replaces all shared states and ends each region", async () => {
  const page = await bootLive([
    htmlAnswer(
      403,
      '<i>Sign in</i><div hx-swap-oob="beforeend:#log"><p>Expired</p></div>',
    ),
  ], { extra: stockPanel("tea") + '<div id="log"></div>' });
  try {
    const doc = page.region.ownerDocument;
    const tea = doc.getElementById("tea");
    opened[0].emit("error");
    await page.settle();
    assertEquals(page.requests, [{ url: "/stock", accept: "text/html" }]);
    assertEquals(doc.getElementById("log").innerHTML, "<p>Expired</p>");
    assertEquals(tea.innerHTML, "<i>Sign in</i>");
    assertEquals(page.region.innerHTML, "<i>Sign in</i>");
    assertEquals(tea.getAttribute("data-hsx-live"), "ended");
    assertEquals(page.region.getAttribute("data-hsx-live"), "ended");
    page.setHidden(true);
    page.setHidden(false);
    assertEquals(opened.length, 1);
  } finally {
    page.restore();
  }
});

Deno.test("the last region gets only its own part of a list during recovery", async () => {
  const page = await bootLive([
    htmlAnswer(200, '<div id="tea">Low</div><div id="stock"><b>9</b></div>'),
  ], { extra: stockPanel("tea") });
  try {
    opened[0].emit("error");
    const doc = page.region.ownerDocument;
    page.region.remove();
    reportChange([{ type: "childList", target: doc.body }]);
    await page.settle();
    assertEquals(doc.getElementById("tea").innerHTML, "Low");
    assertEquals(opened.length, 2);
  } finally {
    page.restore();
  }
});

Deno.test("a retained panel leaves and rejoins a live stream at the same URL", async () => {
  const doc = await boot(LIVE_REGION + stockPanel("tea"));
  const stock = doc.getElementById("stock");
  stock.removeAttribute("data-hsx-live");
  stock.removeAttribute("data-hsx-sse-resume");
  stock.setAttribute("data-hsx-sse-swap", "units");
  doc.dispatchEvent(new Event("htmx:after:settle"));
  opened[1]?.emit("units", "6");
  opened[0].emit("#stock", "Old");
  opened[0].emit("#tea", "Low");
  assertEquals(stock.textContent, "6");
  assertEquals(doc.getElementById("tea").textContent, "Low");
  assertEquals(opened[0].closed, false);

  stock.setAttribute("data-hsx-live", "");
  stock.setAttribute("data-hsx-sse-resume", "");
  stock.removeAttribute("data-hsx-sse-swap");
  doc.dispatchEvent(new Event("htmx:after:settle"));
  const active = opened.filter((source) => !source.closed);
  assertEquals(active.length, 1);
  active[0].emit("#stock", "9");
  opened[1].emit("units", "Old");
  assertEquals(stock.textContent, "9");
});

Deno.test("changing both addresses together opens one new stream", async () => {
  const doc = await boot(LIVE_REGION + stockPanel("tea"));
  const stock = doc.getElementById("stock");
  const tea = doc.getElementById("tea");
  stock.setAttribute("data-hsx-sse-connect", "/store");
  tea.setAttribute("data-hsx-sse-connect", "/store");
  reportChange([
    { type: "attributes", target: stock, addedNodes: [] },
    { type: "attributes", target: tea, addedNodes: [] },
  ]);
  assertEquals(opened.map((source) => source.url), ["/stock", "/store"]);
  assertEquals(opened[0].closed, true);
  opened[1].emit("#tea", "Low");
  assertEquals(tea.textContent, "Low");
});

// =============================================================================
// A form with a once() key
// =============================================================================

type SaveAnswer = Response | Error | ((signal: AbortSignal) => Promise<never>);

/** Boots a page with one form, and sends it as HTMX does. */
async function bootSave(answers: ReadonlyArray<SaveAnswer>, timeout = 0) {
  const doc = await boot(
    `<form id="pay"><input name="hsx-once" value="k1"></form>`,
  );
  const form = doc.getElementById("pay");
  Object.defineProperty(form, "isConnected", { get: () => doc.contains(form) });
  const events: string[] = [];
  for (const name of ["hsx:save-lost", "hsx:save-back"]) {
    doc.body.addEventListener(
      name,
      (ev: CustomEvent) => events.push(`${name} ${ev.detail.target}`),
    );
  }
  Object.assign(globalThis, { htmx: { config: {}, parseInterval: Number } });
  const time = fakeTimers();
  const stop = new AbortController();
  const body = new FormData();
  body.set("hsx-once", "k1");
  const request = {
    form,
    body,
    timeout,
    signal: stop.signal,
    abort: () => stop.abort(),
  };
  const requests: unknown[] = [];
  const ctx = {
    request,
    fetch: async (_: string, init: { body: FormData; signal: AbortSignal }) => {
      const answer = answers[requests.length];
      requests.push(init.body.get("hsx-once"));
      if (answer instanceof Error) throw answer;
      return typeof answer === "function" ? await answer(init.signal) : answer;
    },
  };
  doc.dispatchEvent(
    new CustomEvent("htmx:before:request", { detail: { ctx } }),
  );
  return {
    ...time,
    form,
    events,
    requests,
    send: () => ctx.fetch("/pay", request),
    restore: () => {
      time.restore();
      Reflect.deleteProperty(globalThis, "htmx");
    },
  };
}

Deno.test("a form with a once() key waits longer each time, or as long as the server says", async () => {
  const page = await bootSave([
    new TypeError("network"),
    ...[408, 429, 502, 503, 504].map((status) => htmlAnswer(status, "busy")),
    new Response("busy", { status: 503, headers: { "retry-after": "7" } }),
    htmlAnswer(200, "Paid"),
  ]);
  try {
    const answer = page.send();
    for (const base of [1, 2, 4, 8, 16, 30, 7]) {
      await page.settle();
      const wait = page.waits.at(-1);
      assertEquals(wait && wait.seconds >= base, true);
      assertEquals(wait && wait.seconds <= base * 1.25, true);
      assertEquals(page.form.getAttribute("data-hsx-save"), "lost");
      wait?.run();
    }
    assertEquals(await (await answer).text(), "Paid");
    assertEquals(page.requests, Array(8).fill("k1"));
    assertEquals(page.events, ["hsx:save-lost pay", "hsx:save-back pay"]);
    assertEquals(page.form.getAttribute("data-hsx-save"), null);
  } finally {
    page.restore();
  }
});

Deno.test("a form with a once() key goes out again when one try takes too long", async () => {
  const page = await bootSave([
    (signal) =>
      new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason))
      ),
    htmlAnswer(200, "Paid"),
  ], 10);
  try {
    const answer = page.send();
    while (page.waits.length === 0) await page.settle();
    page.waits[0].run();
    assertEquals(await (await answer).text(), "Paid");
    assertEquals(page.requests.length, 2);
  } finally {
    page.restore();
  }
});

for (
  const [name, change] of [
    [
      "the person changes it",
      (form: EventTarget) => form.dispatchEvent(new Event("input")),
    ],
    [
      "the person resets it",
      (form: EventTarget) => form.dispatchEvent(new Event("reset")),
    ],
    // deno-lint-ignore no-explicit-any
    ["it leaves the page", (form: any) => form.remove()],
  ] as const
) {
  Deno.test(`a form with a once() key goes out no more when ${name}`, async () => {
    const page = await bootSave([htmlAnswer(503, "busy")]);
    try {
      const answer = page.send().then(() => "answer", (e) => e.name);
      await page.settle();
      change(page.form);
      page.waits[0].run();
      assertEquals(await answer, "AbortError");
      assertEquals(page.requests.length, 1);
      assertEquals(page.form.getAttribute("aria-busy"), null);
    } finally {
      page.restore();
    }
  });
}

// =============================================================================
// A request with a file
// =============================================================================

/** The XMLHttpRequest double. A test gives the progress and the answer. */
type FakeUpload = {
  readonly upload: { onprogress?: (ev: unknown) => void };
  readonly sent: Record<string, unknown>;
  status: number;
  response: ArrayBuffer | null;
  responseURL: string;
  onload?: () => void;
  onerror?: () => void;
  onabort?: () => void;
  readonly open: (method: string, url: string) => void;
  readonly setRequestHeader: (name: string, value: string) => void;
  readonly getAllResponseHeaders: () => string;
  readonly send: (body: unknown) => void;
  readonly abort: () => void;
  readonly answer: (
    status: number,
    headers: string,
    text: string,
    url: string,
  ) => void;
};

/** The last request that went out. */
let lastUpload: FakeUpload | undefined;

function fakeUpload(): FakeUpload {
  const sent: Record<string, unknown> = {};
  let answerHeaders = "";
  const xhr: FakeUpload = {
    upload: {},
    sent,
    status: 0,
    response: null,
    responseURL: "",
    open: (method, url) => {
      Object.assign(sent, { method, url });
    },
    setRequestHeader: (name, value) => {
      sent[name] = value;
    },
    getAllResponseHeaders: () => answerHeaders,
    send: (body) => {
      sent.body = body;
      lastUpload = xhr;
    },
    abort: () => xhr.onabort?.(),
    answer: (status, headers, text, url) => {
      answerHeaders = headers;
      xhr.status = status;
      xhr.response = new TextEncoder().encode(text).buffer as ArrayBuffer;
      xhr.responseURL = url;
      xhr.onload?.();
    },
  };
  return xhr;
}

/** Boots a page, and gives the bus a request with a file, as HTMX does. */
async function bootUpload(listener: string) {
  const doc = await boot(`<form id="up"></form>${listener}`);
  lastUpload = undefined;
  Object.assign(globalThis, { XMLHttpRequest: fakeUpload });
  const events: number[] = [];
  doc.body.addEventListener(
    "hsx:upload-progress",
    (ev: CustomEvent) =>
      ev.detail.target === "up" && events.push(ev.detail.percent),
  );
  const stop = new AbortController();
  const body = new FormData();
  body.set("files", new File(["abc"], "a.txt"));
  const request = {
    method: "POST",
    mode: "same-origin",
    headers: { "HX-Request": "true" },
    body,
    signal: stop.signal,
    abort: (reason?: unknown) => stop.abort(reason),
  };
  const fetch = () => Promise.reject(new Error("fetch"));
  const ctx = { sourceElement: doc.getElementById("up"), request, fetch };
  doc.dispatchEvent(
    new CustomEvent("htmx:before:request", { detail: { ctx } }),
  );
  return {
    doc,
    events,
    request,
    usesFetch: () => ctx.fetch === fetch,
    /** HTMX reports the end of the request. */
    finish: () =>
      doc.dispatchEvent(
        new CustomEvent("htmx:finally:request", { detail: { ctx } }),
      ),
    send: (url: string) =>
      (ctx.fetch as (url: string, init: unknown) => Promise<Response>)(
        url,
        request,
      ),
  };
}

const PROGRESS_LISTENER = `<progress data-hsx-on="hsx:upload-progress">`;

Deno.test("a request with a file reports its progress, and gives the answer of the server", async () => {
  const page = await bootUpload(PROGRESS_LISTENER);
  const answer = page.send("/files");
  const sent = lastUpload;
  assertEquals(sent?.sent, {
    method: "POST",
    url: "/files",
    "hx-request": "true",
    body: page.request.body,
  });
  sent?.upload.onprogress?.({ loaded: 1, total: 3 });
  sent?.upload.onprogress?.({ loaded: 3, total: 3 });
  assertEquals(page.events, [0, 33, 100]);

  sent?.answer(
    413,
    "content-type: text/html\r\nhx-retarget: #error\r\nx-empty: \r\n",
    "Too large",
    "http://localhost/moved",
  );
  const { status, headers, url } = await answer;
  assertEquals([status, url], [413, "http://localhost/moved"]);
  assertEquals([...headers], [
    ["content-type", "text/html"],
    ["hx-retarget", "#error"],
    ["x-empty", ""],
  ]);
  assertEquals(await (await answer).text(), "Too large");
});

Deno.test("a request with a file leaves another origin to fetch, and refuses its answer after a redirect", async () => {
  const page = await bootUpload(PROGRESS_LISTENER);
  const outside = await page.send("http://other.example/files").catch((e) => e);
  assertEquals([outside.message, lastUpload], ["fetch", undefined]);

  const moved = page.send("/files").catch((e) => e);
  lastUpload?.answer(200, "", "Stored", "http://other.example/files");
  assertEquals((await moved).name, "TypeError");
});

Deno.test("a request with a file ends as with fetch: without content, a lost connection, or a stop", async () => {
  const page = await bootUpload(PROGRESS_LISTENER);
  const empty = page.send("/files");
  lastUpload?.answer(204, "", "", "http://localhost/files");
  assertEquals((await empty).status, 204);

  const lost = page.send("/files").catch((e) => e);
  lastUpload?.onerror?.();
  assertEquals((await lost).name, "TypeError");

  const stopped = page.send("/files").catch((reason) => reason);
  page.request.abort("timeout");
  assertEquals(await stopped, "timeout");
});

Deno.test("a request with a file keeps fetch when no element shows the progress", async () => {
  assertEquals((await bootUpload("")).usesFetch(), true);
  assertEquals((await bootUpload(PROGRESS_LISTENER)).usesFetch(), false);
});

Deno.test("the stop event stops each request with a file that has no answer", async () => {
  const page = await bootUpload("");
  page.doc.body.dispatchEvent(new CustomEvent("hsx:upload-stop"));
  assertEquals(page.request.signal.aborted, true);

  const later = await bootUpload("");
  later.finish();
  later.doc.body.dispatchEvent(new CustomEvent("hsx:upload-stop"));
  assertEquals(later.request.signal.aborted, false);
});

Deno.test("an out-of-band element fills each element that its selector matches", async () => {
  const doc = await boot(
    `<p class="count">1</p><p class="count">1</p>` +
      `<div id="panel" data-hsx-sse-connect="/s"></div>`,
  );
  opened[0].emit("message", `<i hx-swap-oob="innerHTML:.count"><b>2</b></i>`);
  assertEquals(
    [...doc.querySelectorAll(".count")].map((el) => el.innerHTML),
    ["<b>2</b>", "<b>2</b>"],
  );
});

Deno.test("an out-of-band template gives its content", async () => {
  const doc = await boot(
    `<ul id="list"><li>1</li></ul><div data-hsx-sse-connect="/s"></div>`,
  );
  opened[0].emit(
    "message",
    `<template hx-swap-oob="beforeend:#list"><li>2</li></template>`,
  );
  assertEquals(
    doc.getElementById("list").innerHTML,
    "<li>1</li><li>2</li>",
  );
});

for (const swap of ["innerHTML", "none"]) {
  Deno.test(`a frame of only out-of-band content keeps the state of a panel with swap=${swap}`, async () => {
    const doc = await boot(
      `<p id="count">1</p>` +
        `<div id="panel" data-hsx-sse-connect="/s" hx-swap="${swap}">State</div>`,
    );
    opened[0].emit("message", ` <p id="count" hx-swap-oob="true">2</p> `);
    assertEquals(doc.getElementById("count").textContent, "2");
    assertEquals(doc.getElementById("panel").innerHTML, "State");
  });
}

Deno.test("a frame with an element but no text shows, and a frame of a panel without a swap does not", async () => {
  const doc = await boot(
    `<div id="photo" data-hsx-sse-connect="/a" hx-swap="innerHTML">None</div>` +
      `<div id="quiet" data-hsx-sse-connect="/b" hx-swap="none">Quiet</div>`,
  );
  opened[0].emit("message", `<img src="/1.png">`);
  opened[1].emit("message", `<b>Loud</b>`);
  assertEquals(doc.querySelectorAll("#photo > img").length, 1);
  assertEquals(doc.getElementById("quiet").innerHTML, "Quiet");
});

Deno.test("a payload keeps its own value, and a form with a request still submits", async () => {
  const root = `<meta name="hsx-bus-config" content='{"root":"#source"}'>`;
  const field = await boot(
    root +
      `<input id="source" value="typed" data-hsx-emit="changed" ` +
      `data-hsx-detail='{"value":"fixed"}'>` +
      `<p id="out" data-hsx-on="changed" data-hsx-act="set-text $detail.value"></p>`,
  );
  field.getElementById("source").dispatchEvent(new CustomEvent("change"));
  assertEquals(field.getElementById("out").textContent, "fixed");

  for (const own of [`action="/send"`, `hx-post="/send"`]) {
    const doc = await boot(
      root + `<form id="source" data-hsx-emit="sent" ${own}></form>`,
    );
    const event = new CustomEvent("submit", { cancelable: true });
    doc.getElementById("source").dispatchEvent(event);
    assertEquals(event.defaultPrevented, false);
  }
});

for (
  const [name, style, html, expected] of [
    ["another swap", "beforeend", "<!--hsx-revision:1-->Late", "Late"],
    ["no revision", "innerHTML", "Plain", "Plain"],
    [
      "a new address and no revision",
      "outerMorph",
      '<div id="panel" data-hsx-sse-connect="/west">Plain</div>',
      "Plain",
    ],
  ] as const
) {
  Deno.test(`a direct answer with ${name} keeps its timing in a live panel`, async () => {
    const doc = await boot(
      `<div id="panel" data-hsx-sse-connect="/s"><!--hsx-revision:9-->Now</div>`,
    );
    const template = doc.createElement("template");
    template.innerHTML = html;
    const swapSpec = { style, swap: 500, transition: true };
    const tasks = [{
      type: "main",
      target: doc.getElementById("panel"),
      fragment: template.content,
      swapSpec,
    }];
    doc.dispatchEvent(
      new CustomEvent("htmx:before:swap", { detail: { tasks } }),
    );
    assertEquals(tasks.map((task) => task.swapSpec), [swapSpec]);
    assertEquals(tasks[0]?.fragment.textContent, expected);
  });
}

Deno.test("a refusal after an outage ends the region without a return event", async () => {
  const page = await bootLive([
    htmlAnswer(503, "busy"),
    htmlAnswer(401, "<i>Sign in</i>"),
  ]);
  try {
    opened[0].close();
    opened[0].emit("error");
    await page.settle();
    globalThis.dispatchEvent(new Event("online"));
    await page.settle();
    assertEquals(page.region.getAttribute("data-hsx-live"), "ended");
    assertEquals(page.region.getAttribute("aria-busy"), null);
    assertEquals(page.events, ["hsx:live-lost stock"]);
  } finally {
    page.restore();
  }
});

Deno.test("each outage sends its events, and its waits start again at one second", async () => {
  const page = await bootLive([
    htmlAnswer(503, "busy"),
    htmlAnswer(503, "busy"),
    htmlAnswer(200, "<b>8</b>"),
    htmlAnswer(503, "busy"),
  ]);
  try {
    opened[0].close();
    opened[0].emit("error");
    await page.settle();
    page.waits[0].run();
    await page.settle();
    page.waits[1].run();
    await page.settle();
    opened[1].emit("open");
    opened[1].close();
    opened[1].emit("error");
    await page.settle();
    const [first, second, again] = page.waits.map(({ seconds }) => seconds);
    assertEquals([first < 2, second >= 2, again < 2], [true, true, true]);
    // The new outage starts with a request, not with a wait.
    assertEquals(page.requests.length, 4);
    assertEquals(page.events, [
      "hsx:live-lost stock",
      "hsx:live-back stock",
      "hsx:live-lost stock",
    ]);
  } finally {
    page.restore();
  }
});

Deno.test("an answer that arrives in a hidden page opens no stream until the page is visible", async () => {
  const page = await bootLive([htmlAnswer(200, "<b>8</b>")]);
  try {
    opened[0].close();
    opened[0].emit("error");
    page.setHidden(true);
    await page.settle();
    assertEquals(opened.length, 1);
    page.setHidden(false);
    await page.settle();
    assertEquals(opened.length, 2);
    assertEquals(page.requests.length, 1);
  } finally {
    page.restore();
  }
});

Deno.test("a list answer without a region keeps the state of that region", async () => {
  const page = await bootLive([
    htmlAnswer(200, `<div id="tea"><i>Low</i></div>`),
  ], { extra: stockPanel("tea") });
  try {
    opened[0].close();
    opened[0].emit("error");
    await page.settle();
    const { ownerDocument } = page.region;
    assertEquals(ownerDocument.getElementById("tea").innerHTML, "<i>Low</i>");
    assertEquals(page.region.innerHTML, "<b>7</b>");
    assertEquals(opened.length, 2);
  } finally {
    page.restore();
  }
});

Deno.test("a region that joins during an outage is lost too, and waits with the others", async () => {
  const page = await bootLive([
    htmlAnswer(503, "busy"),
    htmlAnswer(200, `<div id="stock">9</div><div id="tea">Low</div>`),
  ]);
  try {
    const doc = page.region.ownerDocument;
    opened[0].close();
    opened[0].emit("error");
    await page.settle();
    const side = doc.body.appendChild(doc.createElement("section"));
    side.innerHTML = stockPanel("tea");
    doc.dispatchEvent(new CustomEvent("htmx:after:settle"));
    assertEquals(opened.length, 1);
    const tea = doc.getElementById("tea");
    assertEquals(tea.getAttribute("data-hsx-live"), "lost");
    assertEquals(tea.getAttribute("aria-busy"), "true");
    globalThis.dispatchEvent(new Event("online"));
    await page.settle();
    assertEquals([page.region.innerHTML, tea.innerHTML], ["9", "Low"]);
    assertEquals(opened.length, 2);
    opened[1].emit("open");
    assertEquals(page.events.toSorted(), [
      "hsx:live-back stock",
      "hsx:live-back tea",
      "hsx:live-lost stock",
      "hsx:live-lost tea",
    ]);
  } finally {
    page.restore();
  }
});

Deno.test("the planned end of a live stream causes no request, and a second stop does", async () => {
  const page = await bootLive([htmlAnswer(503, "busy")]);
  try {
    opened[0].emit("open");
    opened[0].readyState = FakeEventSource.CONNECTING;
    opened[0].emit("error");
    await page.settle();
    assertEquals([page.requests.length, opened[0].closed], [0, false]);
    opened[0].emit("error");
    await page.settle();
    assertEquals([page.requests.length, opened[0].closed], [1, true]);
  } finally {
    page.restore();
  }
});

Deno.test("a lost region that is no longer live is not busy", async () => {
  const page = await bootLive([htmlAnswer(503, "busy")]);
  try {
    opened[0].close();
    opened[0].emit("error");
    await page.settle();
    page.region.removeAttribute("data-hsx-live");
    page.region.ownerDocument.dispatchEvent(
      new CustomEvent("htmx:after:settle"),
    );
    assertEquals(page.region.getAttribute("aria-busy"), null);
  } finally {
    page.restore();
  }
});

Deno.test("a stream that failed opens again at a new address", async () => {
  const doc = await boot(`<div id="panel" data-hsx-sse-connect="/a"></div>`);
  opened[0].close();
  opened[0].emit("error");
  const panel = doc.getElementById("panel");
  panel.setAttribute("data-hsx-sse-connect", "/b");
  doc.dispatchEvent(new CustomEvent("htmx:after:settle"));
  assertEquals(opened.map(({ url }) => url), ["/a", "/b"]);
  assertEquals(panel.hasAttribute("data-hsx-sse-error"), false);
});

Deno.test("a request without a file uses fetch, and the stop event leaves it alone", async () => {
  const doc = await boot(`<form id="up"></form>${PROGRESS_LISTENER}`);
  const stop = new AbortController();
  const body = new FormData();
  body.set("name", "Ana");
  const fetch = () => Promise.reject(new Error("fetch"));
  const ctx = {
    sourceElement: doc.getElementById("up"),
    request: { body, signal: stop.signal, abort: () => stop.abort() },
    fetch,
  };
  doc.dispatchEvent(
    new CustomEvent("htmx:before:request", { detail: { ctx } }),
  );
  doc.body.dispatchEvent(new CustomEvent("hsx:upload-stop"));
  assertEquals([ctx.fetch === fetch, stop.signal.aborted], [true, false]);
});

Deno.test("a form with a once() key and a timeout of 0 has no time limit", async () => {
  const page = await bootSave([
    (signal) =>
      new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason));
        page.settle().then(page.settle).then(() =>
          resolve(htmlAnswer(200, "Paid") as never)
        );
      }),
  ], 0);
  try {
    assertEquals(await (await page.send()).text(), "Paid");
    assertEquals([page.requests.length, page.events], [1, []]);
  } finally {
    page.restore();
  }
});

Deno.test("a text swap shows the text of a frame without its elements", async () => {
  const doc = await boot(
    `<p id="note">old</p>` +
      `<div id="panel" data-hsx-sse-connect="/s" hx-swap="textContent"></div>`,
  );
  opened[0].emit(
    "message",
    `<b>plain</b><i hx-swap-oob="textContent:#note"><b>bare</b></i>`,
  );
  assertEquals(doc.getElementById("panel").innerHTML, "plain");
  assertEquals(doc.getElementById("note").innerHTML, "bare");
});

Deno.test("an old refresh does not bring the last state back after a refusal", async () => {
  const page = await bootLive([htmlAnswer(401, "<i>Sign in</i>")]);
  try {
    const doc = page.region.ownerDocument;
    const ctx = { target: page.region };
    doc.dispatchEvent(
      new CustomEvent("htmx:before:request", { detail: { ctx } }),
    );
    opened[0].close();
    opened[0].emit("error");
    await page.settle();
    const fragment = doc.createDocumentFragment();
    fragment.append("Secret");
    const swapSpec = { style: "innerHTML" };
    const tasks = [{ type: "main", target: page.region, fragment, swapSpec }];
    doc.dispatchEvent(
      new CustomEvent("htmx:before:swap", { detail: { ctx, tasks } }),
    );
    assertEquals(tasks.length, 0);
  } finally {
    page.restore();
  }
});

Deno.test("a panel that its own stream removed opens no second stream", async () => {
  const doc = await boot(
    `<div id="panel" data-hsx-sse-connect="/turn" hx-swap="delete"></div>`,
  );
  const panel = doc.getElementById("panel");
  opened[0].emit("message", "done");
  reportChange([{ type: "childList", target: doc.body }]);
  assertEquals(opened[0].closed, true);
  doc.body.append(panel);
  doc.dispatchEvent(new CustomEvent("htmx:after:settle"));
  assertEquals(opened.length, 1);
});

Deno.test("a subscriber that arrives in a frame gets the next event", async () => {
  const doc = await boot(
    `<meta name="hsx-bus-config" content='{"root":"#source"}'>` +
      `<i id="source"></i><div data-hsx-sse-connect="/s"></div>`,
  );
  opened[0].emit(
    "message",
    `<p id="out" data-hsx-on="saved" data-hsx-act="set-text hit"></p>`,
  );
  doc.getElementById("source").dispatchEvent(new CustomEvent("saved"));
  assertEquals(doc.getElementById("out").textContent, "hit");
});

Deno.test("a cloned element with a time to live leaves after that time", async () => {
  const doc = await boot(
    `<meta name="hsx-bus-config" content='{"root":"#source"}'>` +
      `<template id="row"><li data-hsx-ttl="3000">new</li></template>` +
      `<ul id="list"></ul><button id="source" data-hsx-emit="added"></button>` +
      `<i data-hsx-on="added" data-hsx-act="clone-template #row into #list"></i>`,
  );
  const time = fakeTimers();
  try {
    doc.getElementById("source").dispatchEvent(new CustomEvent("click"));
    assertEquals(doc.querySelectorAll("#list > li").length, 1);
    assertEquals(time.waits.map(({ seconds }) => seconds), [3]);
    time.waits[0].run();
    assertEquals(doc.querySelectorAll("#list > li").length, 0);
  } finally {
    time.restore();
  }
});

Deno.test("a form that waits for the server is busy", async () => {
  const page = await bootSave([
    htmlAnswer(503, "busy"),
    htmlAnswer(200, "Paid"),
  ]);
  try {
    const answer = page.send();
    await page.settle();
    assertEquals(page.form.getAttribute("aria-busy"), "true");
    page.waits[0].run();
    await answer;
    assertEquals(page.form.getAttribute("aria-busy"), null);
  } finally {
    page.restore();
  }
});

Deno.test("a stream that cannot resume keeps its content after an error, without a message", async () => {
  const doc = await boot(
    `<div id="panel" data-hsx-sse-connect="/turn">Answer</div>`,
  );
  opened[0].close();
  opened[0].emit("error");
  assertEquals(doc.getElementById("panel").innerHTML, "Answer");
});

Deno.test("a request that has no answer yet gets no second request", async () => {
  const page = await bootLive([
    htmlAnswer(503, "busy"),
    htmlAnswer(503, "busy"),
  ]);
  try {
    opened[0].close();
    opened[0].emit("error");
    globalThis.dispatchEvent(new Event("online"));
    page.setHidden(false);
    assertEquals(page.requests.length, 1);
    await page.settle();
    assertEquals([page.requests.length, page.waits.length], [1, 1]);
  } finally {
    page.restore();
  }
});

Deno.test("an old answer for the whole panel still applies after a change of the feed", async () => {
  const doc = await boot(`<div id="panel" data-hsx-sse-connect="/east"></div>`);
  const target = doc.getElementById("panel");
  const ctx = { target };
  doc.dispatchEvent(
    new CustomEvent("htmx:before:request", { detail: { ctx } }),
  );
  target.setAttribute("data-hsx-sse-connect", "/west");
  doc.dispatchEvent(new CustomEvent("htmx:after:settle"));
  const template = doc.createElement("template");
  template.innerHTML =
    `<div id="panel" data-hsx-sse-connect="/north">North</div>`;
  const swapSpec = { style: "outerMorph" };
  const tasks = [
    { type: "main", target, fragment: template.content, swapSpec },
  ];
  doc.dispatchEvent(
    new CustomEvent("htmx:before:swap", { detail: { ctx, tasks } }),
  );
  assertEquals(tasks.length, 1);
});

Deno.test("a stream without place() opens in a page that starts hidden", async () => {
  await boot(`<div data-hsx-sse-connect="/turn"></div>`, "complete", true);
  assertEquals(opened.length, 1);
});

Deno.test("a region that joins before the first answer is not lost", async () => {
  const page = await bootLive([htmlAnswer(200, `<div id="stock">9</div>`)]);
  try {
    const doc = page.region.ownerDocument;
    opened[0].close();
    opened[0].emit("error");
    const side = doc.body.appendChild(doc.createElement("section"));
    side.innerHTML = stockPanel("tea");
    doc.dispatchEvent(new CustomEvent("htmx:after:settle"));
    await page.settle();
    assertEquals(doc.getElementById("tea").getAttribute("data-hsx-live"), "");
    assertEquals(page.events, []);
    assertEquals(opened.length, 2);
  } finally {
    page.restore();
  }
});

Deno.test("a change of a form during its first try does not stop it", async () => {
  const page = await bootSave([
    (signal) =>
      new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason));
        page.form.dispatchEvent(new Event("input"));
        page.settle().then(() => resolve(htmlAnswer(200, "Paid") as never));
      }),
  ]);
  try {
    assertEquals(await (await page.send()).text(), "Paid");
  } finally {
    page.restore();
  }
});

Deno.test("a text for another target does not contain that target", async () => {
  const doc = await boot(
    `<meta name="hsx-bus-config" content='{"root":"#source"}'>` +
      `<i id="source"></i><p id="link"></p>` +
      `<template data-hsx-on="back" data-hsx-act="set-text Live again on #link"></template>`,
  );
  doc.getElementById("source").dispatchEvent(new CustomEvent("back"));
  assertEquals(doc.getElementById("link").textContent, "Live again");
});

Deno.test("a region that joins after an outage is not lost while the others are live", async () => {
  const page = await bootLive([
    htmlAnswer(503, "busy"),
    htmlAnswer(200, `<div id="stock">9</div>`),
    htmlAnswer(200, `<div id="stock">10</div><div id="tea">Low</div>`),
  ]);
  try {
    const doc = page.region.ownerDocument;
    opened[0].close();
    opened[0].emit("error");
    await page.settle();
    globalThis.dispatchEvent(new Event("online"));
    await page.settle();
    opened[1].emit("open");
    // The stream stops again. No answer has come yet, so nothing is lost.
    opened[1].close();
    opened[1].emit("error");
    const side = doc.body.appendChild(doc.createElement("section"));
    side.innerHTML = stockPanel("tea");
    doc.dispatchEvent(new CustomEvent("htmx:after:settle"));
    assertEquals(doc.getElementById("tea").getAttribute("data-hsx-live"), "");
    assertEquals(page.events, ["hsx:live-lost stock", "hsx:live-back stock"]);
    await page.settle();
  } finally {
    page.restore();
  }
});
