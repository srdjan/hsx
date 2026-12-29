/**
 * Unit tests for the client event bus: attribute normalization, script
 * injection, and the typed event() registry helper.
 *
 * The bus runtime itself (runtime/hsx-bus.js) runs in the browser and is
 * exercised by examples/event-bus; these tests cover the server-side surface.
 *
 * Run with: deno test --allow-read packages/hsx/hsx-bus.test.ts
 */

import { assertEquals, assertStringIncludes, assertThrows } from "@std/assert";
import { emitProps, event, HsxBus, Loading, renderHtml } from "./mod.ts";
import { jsx, type Renderable } from "./jsx-runtime.ts";
import { BUS_HREF } from "./script-hrefs.ts";

function bodyPage(child: Renderable): Renderable {
  return jsx("html", { children: jsx("body", { children: child }) });
}

// =============================================================================
// Attribute normalization
// =============================================================================

Deno.test("emit normalizes to data-hsx-emit and drops the source key", () => {
  const html = renderHtml(jsx("button", { emit: "toast", children: "Go" }));
  assertStringIncludes(html, 'data-hsx-emit="toast"');
  assertEquals(html.includes(" emit="), false);
});

Deno.test("on + act normalize to data-hsx-on / data-hsx-act", () => {
  const html = renderHtml(
    jsx("li", { on: "filter-changed", act: "toggle-class active" }),
  );
  assertStringIncludes(html, 'data-hsx-on="filter-changed"');
  assertStringIncludes(html, 'data-hsx-act="toggle-class active"');
});

Deno.test("emitDetail object serializes to escaped data-hsx-detail JSON", () => {
  const html = renderHtml(
    jsx("button", { emit: "toast", emitDetail: { message: "Saved!" } }),
  );
  // JSON is HTML-escaped: quotes become &quot;
  assertStringIncludes(html, "data-hsx-detail=");
  assertStringIncludes(html, "message");
  assertStringIncludes(html, "Saved!");
  assertEquals(html.includes(" emitDetail="), false);
});

Deno.test("busTrigger normalizes to data-hsx-trigger", () => {
  const html = renderHtml(jsx("div", { emit: "ping", busTrigger: "change" }));
  assertStringIncludes(html, 'data-hsx-trigger="change"');
});

Deno.test("sizeLimit gives the limit and its text to the bus", () => {
  const sizeLimit = { maxBytes: 1024, message: "Select at most 1 kB." };
  const html = renderHtml(bodyPage(jsx("input", { type: "file", sizeLimit })));
  assertStringIncludes(
    html,
    '<input type="file" data-hsx-max-bytes="1024" data-hsx-too-large="Select at most 1 kB.">',
  );
  assertStringIncludes(html, "/static/hsx-bus.js");
});

Deno.test("bus attributes never produce hx-* attributes", () => {
  const html = renderHtml(
    jsx("button", { emit: "toast", on: "x", act: "show" }),
  );
  assertEquals(html.includes("hx-"), false);
});

// =============================================================================
// Script injection
// =============================================================================

Deno.test("auto-injects the bus script when a bus attribute is used", () => {
  const html = renderHtml(bodyPage(jsx("button", { emit: "toast" })));
  assertStringIncludes(
    html,
    `<script src="${BUS_HREF}"></script></body>`,
  );
});

Deno.test("bus-only usage does not inject the HTMX script", () => {
  const html = renderHtml(bodyPage(jsx("button", { emit: "toast" })));
  assertEquals(html.includes("htmx.js"), false);
  assertStringIncludes(html, "hsx-bus.js");
});

Deno.test("does not inject the bus script for plain HTML", () => {
  const html = renderHtml(bodyPage(jsx("div", { children: "Hello" })));
  assertEquals(html.includes("hsx-bus.js"), false);
});

Deno.test("forces bus injection with injectBus: true", () => {
  const html = renderHtml(bodyPage(jsx("div", { children: "none" })), {
    injectBus: true,
  });
  assertStringIncludes(
    html,
    `<script src="${BUS_HREF}"></script></body>`,
  );
});

Deno.test("suppresses bus injection with injectBus: false", () => {
  const html = renderHtml(bodyPage(jsx("button", { emit: "toast" })), {
    injectBus: false,
  });
  assertEquals(html.includes("hsx-bus.js"), false);
});

Deno.test("a bridge element pulls in BOTH the htmx and bus scripts", () => {
  const html = renderHtml(
    bodyPage(
      jsx("div", { emit: "filter-changed", get: "/stats", trigger: "x" }),
    ),
  );
  assertStringIncludes(html, "htmx.js");
  assertStringIncludes(html, "hsx-bus.js");
});

// =============================================================================
// Interaction with the no-manual-hx-* rule
// =============================================================================

Deno.test("manual hx-* still throws even when bus attributes are present", () => {
  assertThrows(
    () => renderHtml(jsx("div", { "hx-get": "/x", emit: "e" })),
    Error,
    "Manual hx-* props are disallowed",
  );
});

// =============================================================================
// event() registry helper
// =============================================================================

Deno.test("event() returns the bare name string at runtime", () => {
  const e = event<{ message: string }>("toast");
  assertEquals(String(e), "toast");
  // The branded value is usable directly as the emit/on attribute value.
  const html = renderHtml(jsx("button", { emit: e }));
  assertStringIncludes(html, 'data-hsx-emit="toast"');
});

Deno.test("emitProps() renders byte-identical data-hsx-* attributes", () => {
  const changed = event<{ filter: "all" | "active" | "done" }>(
    "filter-changed",
  );
  const direct = renderHtml(
    jsx("button", {
      type: "button",
      emit: changed,
      emitDetail: { filter: "done" },
      children: "Done",
    }),
  );
  const typed = renderHtml(
    jsx("button", {
      type: "button",
      ...emitProps(changed, { filter: "done" }),
      children: "Done",
    }),
  );

  assertEquals(typed, direct);
  assertStringIncludes(typed, 'data-hsx-emit="filter-changed"');
  assertStringIncludes(
    typed,
    'data-hsx-detail="{&quot;filter&quot;:&quot;done&quot;}"',
  );
});

Deno.test("HsxBus serializes only non-default configuration", () => {
  assertEquals(
    renderHtml(HsxBus()),
    '<meta name="hsx-bus-config" content="{}">',
  );
  const configured = renderHtml(HsxBus({ root: "#app", debug: true }));
  assertStringIncludes(configured, "#app");
  assertStringIncludes(configured, "debug");
});

Deno.test("Loading renders default and explicit accessible placeholders", () => {
  const defaultLoading = renderHtml(Loading({}));
  assertStringIncludes(defaultLoading, "Loading...");
  assertStringIncludes(defaultLoading, 'data-loading="true"');

  const explicit = renderHtml(Loading({ id: "chart", message: "Preparing" }));
  assertStringIncludes(explicit, 'id="chart"');
  assertStringIncludes(explicit, "Preparing");
  assertStringIncludes(explicit, "@keyframes hsx-loading-pulse");
});

Deno.test("Loading respects prefers-reduced-motion and hides decorative dots", () => {
  const html = renderHtml(Loading({}));
  assertStringIncludes(html, "@media (prefers-reduced-motion: reduce)");
  assertStringIncludes(
    html,
    ".hsx-loading, .hsx-loading-dot { animation: none; }",
  );
  const hiddenDots = html.match(
    /<span class="hsx-loading-dot" aria-hidden="true"><\/span>/g,
  );
  assertEquals(hiddenDots?.length, 3);
  assertEquals(html.includes('role="status"'), false);
});
