/**
 * Unit tests for HSX rendering pipeline.
 * Focus on security-critical functionality.
 *
 * Run with: deno test --allow-read packages/hsx/render.test.ts
 */

import { DOMParser } from "@b-fuze/deno-dom";
import { assertEquals, assertThrows } from "@std/assert";
import {
  Fragment,
  hsxPage,
  isUnsafeHtml,
  PREFETCH_SCRIPT_HASH,
  render,
  renderHtml,
  route,
  type UnsafeHtml,
  unsafeHtml,
} from "./mod.ts";
import { jsx, VNODE } from "./jsx-runtime.ts";
import { BUS_HREF, HTMX_HREF } from "./script-hrefs.ts";

const assertAliasError = (
  tag: string,
  props: Record<string, unknown>,
  message: string,
) =>
  assertEquals(
    assertThrows(() => renderHtml(jsx(tag, props)), TypeError).message,
    message,
  );

Deno.test("dynamic shortcuts reject unsupported values on their hosts", () => {
  assertAliasError("a", { variant: "split" }, '<a> invalid variant "split"');
  assertAliasError("button", { size: "xl" }, '<button> invalid size "xl"');
  assertAliasError(
    "button",
    { variant: Object.create(null) },
    "<button> invalid variant object",
  );
  assertAliasError("td", { tone: "warning" }, '<td> invalid tone "warning"');
  assertAliasError("dl", { stats: "grid" }, '<dl> invalid stats "grid"');
  assertEquals(
    renderHtml(
      jsx("section", {
        variant: "split",
        tone: "warning",
        size: "xl",
        stats: "grid",
      }),
    ),
    '<section variant="split" tone="warning" size="xl" stats="grid"></section>',
  );
});

Deno.test("shortcuts reject defined destinations and competing class sources", () => {
  assertAliasError(
    "button",
    { size: "sm", "data-size": "sm" },
    "<button> size conflicts with data-size",
  );
  assertAliasError(
    "p",
    { "DATA-Tone": null, tone: "info" },
    "<p> tone conflicts with DATA-Tone",
  );
  assertAliasError(
    "button",
    { variant: "ghost", "data-variant": false },
    "<button> variant conflicts with data-variant",
  );
  assertAliasError(
    "dl",
    { stats: "split", "data-variant": "split" },
    "<dl> stats conflicts with data-variant",
  );
  assertAliasError(
    "dl",
    { class: "a", className: "b", stats: true },
    "<dl> class conflicts with className",
  );
  assertAliasError(
    "dl",
    { CLASS: "a", class: "b", stats: true },
    "<dl> CLASS conflicts with class",
  );
});

Deno.test("stats adds no class token for a boolean class", () => {
  assertEquals(
    renderHtml(jsx("dl", { class: false, stats: true })),
    '<dl class="stats"></dl>',
  );
});

Deno.test("stats adds no class token for a boolean className", () => {
  assertEquals(
    renderHtml(jsx("dl", { className: true, stats: "split" })),
    '<dl class="stats" data-variant="split"></dl>',
  );
});

Deno.test("undefined destinations leave shortcut attribute order unchanged", () => {
  assertEquals(
    renderHtml(
      jsx("button", { variant: "danger", size: "sm", "data-size": undefined }),
    ),
    '<button data-variant="danger" data-size="sm"></button>',
  );
  assertEquals(
    renderHtml(jsx("dl", { "data-variant": undefined, stats: "split" })),
    '<dl class="stats" data-variant="split"></dl>',
  );
  assertEquals(
    renderHtml(jsx("dl", { class: undefined, id: "a", stats: true })),
    '<dl id="a" class="stats"></dl>',
  );
});

Deno.test("an undefined shortcut leaves the raw attribute alone", () => {
  assertEquals(
    renderHtml(jsx("button", { variant: undefined, "data-variant": "brand" })),
    '<button data-variant="brand"></button>',
  );
});

// =============================================================================
// HTML Escaping Tests
// =============================================================================

Deno.test("escapes HTML entities in text content", () => {
  const html = renderHtml(
    jsx("div", { children: "<script>alert('xss')</script>" }),
  );
  assertEquals(
    html,
    "<div>&lt;script&gt;alert(&#x27;xss&#x27;)&lt;/script&gt;</div>",
  );
});

Deno.test("escapes HTML entities in attribute values", () => {
  const html = renderHtml(
    jsx("div", { title: '"><script>alert("xss")</script>' }),
  );
  assertEquals(
    html,
    '<div title="&quot;&gt;&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;"></div>',
  );
});

Deno.test("invalid attribute names cannot create parsed event handlers", () => {
  assertThrows(
    () =>
      renderHtml(
        jsx("div", { 'title" onmouseover="alert(1)': "injected" }),
      ),
    TypeError,
    "Invalid HTML attribute name",
  );

  const html = renderHtml(jsx("div", {
    "custom-attribute": "safe",
    "data-state": "ready",
    "aria-live": "polite",
  }));
  const document = new DOMParser().parseFromString(html, "text/html");
  const element = document?.querySelector("div");

  assertEquals(element?.getAttribute("onmouseover"), null);
  assertEquals(element?.getAttribute("custom-attribute"), "safe");
});

Deno.test("invalid element names cannot create parsed event handlers", () => {
  const malicious = 'div><img src=x onerror="alert(1)"><div';

  assertThrows(
    () => renderHtml(jsx(malicious, { children: "unsafe" })),
    TypeError,
    "Invalid HTML element name",
  );
});

Deno.test("inherited props are not rendered as attributes", () => {
  const props = Object.create({
    onmouseover: "globalThis.compromised = true",
  }) as Record<string, unknown>;
  props.children = "safe";

  const html = renderHtml(jsx("div", props));
  const document = new DOMParser().parseFromString(html, "text/html");

  assertEquals(html, "<div>safe</div>");
  assertEquals(
    document?.querySelector("div")?.getAttribute("onmouseover"),
    null,
  );
});

Deno.test("inline event-handler attributes cannot create executable DOM", () => {
  for (
    const props of [
      { onmouseover: "globalThis.compromised = true", children: "unsafe" },
      {
        ...{ ONCLICK: "globalThis.compromised = true" },
        children: "unsafe",
      },
    ]
  ) {
    assertThrows(
      () => renderHtml(jsx("div", props)),
      TypeError,
      "Inline event-handler attributes are not supported",
    );
  }
});

Deno.test("render preserves every HeadersInit form and explicit content type", () => {
  const cases: readonly HeadersInit[] = [
    { "x-source": "record" },
    [["x-source", "tuples"]],
    new Headers({ "x-source": "headers" }),
  ];

  for (const headers of cases) {
    const response = render(jsx("p", { children: "ok" }), { headers });
    assertEquals(response.headers.get("x-source") !== null, true);
    assertEquals(
      response.headers.get("content-type"),
      "text/html; charset=utf-8",
    );
  }

  const response = render(jsx("p", { children: "ok" }), {
    headers: new Headers({ "content-type": "application/xhtml+xml" }),
  });
  assertEquals(response.headers.get("content-type"), "application/xhtml+xml");
});

Deno.test("escapes ampersands correctly", () => {
  const html = renderHtml(jsx("div", { children: "Tom & Jerry" }));
  assertEquals(html, "<div>Tom &amp; Jerry</div>");
});

Deno.test("escapes all special characters", () => {
  const html = renderHtml(jsx("span", { children: `<>&"'` }));
  assertEquals(html, "<span>&lt;&gt;&amp;&quot;&#x27;</span>");
});

Deno.test("an address that is code gets a scheme that no browser runs", () => {
  const code = [
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    " \u0001java\nscript\t:alert(1)",
    "js:alert(1)",
  ];
  const addresses = [
    ["a", "href"],
    ["a", "xlink:href"],
    ["iframe", "src"],
    ["object", "data"],
    ["form", "action"],
    ["button", "formAction"],
    ["button", "get"],
    ["button", "post"],
    ["button", "put"],
    ["button", "patch"],
    ["button", "delete"],
    ["button", "query"],
  ];
  for (const [tag, name] of addresses) {
    for (const value of code) {
      const element = new DOMParser().parseFromString(
        renderHtml(jsx(tag, { [name]: value }), { injectHtmx: false }),
        "text/html",
      ).querySelector(tag);
      assertEquals(
        [...element?.attributes ?? []].map((attribute) => attribute.value),
        [`unsafe:${value}`],
        `${name}=${value}`,
      );
    }
  }
});

Deno.test("only a complete code scheme changes an address, and other text stays", () => {
  const same = (tag: string, name: string, value: string): void =>
    assertEquals(
      renderHtml(jsx(tag, { [name]: value })),
      `<${tag} ${name}="${value}"></${tag}>`,
    );
  for (
    const address of [
      "/js:1",
      "jsx",
      "js/app.js",
      "javascript.html",
      "?q=js:1",
      "#js:",
    ]
  ) same("a", "href", address);
  same("p", "title", "js: the good parts");
  same("button", "value", "javascript:");
});

// =============================================================================
// CSS Injection Prevention Tests
// =============================================================================

Deno.test("rejects CSS injection via style property names", () => {
  // Malicious property name with injection attempt
  const style = {
    "color;background:url(javascript:alert('xss'))": "red",
  };
  const html = renderHtml(jsx("div", { style }));
  // Should filter out the malicious property entirely
  assertEquals(html, '<div style=""></div>');
});

Deno.test("rejects style property names with semicolons", () => {
  const style = { "color;": "red" };
  const html = renderHtml(jsx("div", { style }));
  assertEquals(html, '<div style=""></div>');
});

Deno.test("rejects style property names with colons", () => {
  const style = { "color:red;background": "blue" };
  const html = renderHtml(jsx("div", { style }));
  assertEquals(html, '<div style=""></div>');
});

Deno.test("accepts valid camelCase style properties", () => {
  const style = { backgroundColor: "red", fontSize: "16px" };
  const html = renderHtml(jsx("div", { style }));
  assertEquals(
    html,
    '<div style="background-color:red;font-size:16px;"></div>',
  );
});

Deno.test("accepts valid kebab-case style properties", () => {
  const style = { "background-color": "blue" };
  const html = renderHtml(jsx("div", { style }));
  assertEquals(html, '<div style="background-color:blue;"></div>');
});

Deno.test("filters NaN values from styles", () => {
  const style = { color: "red", width: NaN };
  const html = renderHtml(jsx("div", { style }));
  assertEquals(html, '<div style="color:red;"></div>');
});

Deno.test("filters Infinity values from styles", () => {
  const style = { color: "blue", height: Infinity };
  const html = renderHtml(jsx("div", { style }));
  assertEquals(html, '<div style="color:blue;"></div>');
});

Deno.test("sanitizes semicolons from style values", () => {
  const style = { color: "red; background: blue" };
  const html = renderHtml(jsx("div", { style }));
  assertEquals(html, '<div style="color:red background: blue;"></div>');
});

Deno.test("sanitizes curly braces from style values", () => {
  const style = { color: "red} .evil { background: blue" };
  const html = renderHtml(jsx("div", { style }));
  assertEquals(html, '<div style="color:red .evil  background: blue;"></div>');
});

// =============================================================================
// JSON Serialization Error Handling Tests
// =============================================================================

Deno.test("throws clear error for circular references in vals", () => {
  const circular: Record<string, unknown> = { a: 1 };
  circular.self = circular;

  assertThrows(
    () => renderHtml(jsx("button", { vals: circular })),
    Error,
    "circular reference detected",
  );
});

Deno.test("includes attribute name in circular reference error", () => {
  const circular: Record<string, unknown> = { x: 1 };
  circular.ref = circular;

  assertThrows(
    () => renderHtml(jsx("div", { headers: circular })),
    Error,
    '"hx-headers"',
  );
});

// =============================================================================
// Manual hx-* Attribute Rejection Tests
// =============================================================================

Deno.test("rejects manual hx-get attribute", () => {
  assertThrows(
    () => renderHtml(jsx("button", { "hx-get": "/api" })),
    Error,
    "Manual hx-* props are disallowed",
  );
});

Deno.test("rejects manual hx-post attribute", () => {
  assertThrows(
    () => renderHtml(jsx("form", { "hx-post": "/submit" })),
    Error,
    "Manual hx-* props are disallowed",
  );
});

Deno.test("rejects manual hx-target attribute", () => {
  assertThrows(
    () => renderHtml(jsx("button", { "hx-target": "#list" })),
    Error,
    "Manual hx-* props are disallowed",
  );
});

// HTMX reads the data- form too, and HTML ignores the case of a name.
Deno.test("rejects each spelling of a manual HTMX attribute", () => {
  for (
    const name of ["data-hx-get", "data-hx-on:click", "HX-Get", "Data-HX-Get"]
  ) {
    assertThrows(
      () => renderHtml(jsx("button", { [name]: "/api" })),
      Error,
      `Found ${name} on <button>`,
    );
  }
  assertEquals(
    renderHtml(jsx("i", { "data-hxid": "1" })),
    '<i data-hxid="1"></i>',
  );
});

// =============================================================================
// DoS Protection Tests
// =============================================================================

Deno.test("escapes each special character that stands alone", () => {
  const escaped = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#x27;",
  };
  for (const [character, entity] of Object.entries(escaped)) {
    assertEquals(
      renderHtml(jsx("p", { title: character, children: character })),
      `<p title="${entity}">${entity}</p>`,
    );
  }
});

Deno.test("a single text child counts as a node", () => {
  const paragraph = jsx("p", { children: "text" });
  assertEquals(renderHtml(paragraph, { maxNodes: 2 }), "<p>text</p>");
  assertThrows(() => renderHtml(paragraph, { maxNodes: 1 }));
});

Deno.test("enforces maxDepth limit", () => {
  // Create deeply nested structure
  let node = jsx("div", { children: "leaf" });
  for (let i = 0; i < 15; i++) {
    node = jsx("div", { children: node });
  }

  assertThrows(
    () => renderHtml(node, { maxDepth: 10 }),
    Error,
    "Maximum render depth exceeded",
  );
});

Deno.test("enforces maxNodes limit", () => {
  const children = Array.from(
    { length: 20 },
    (_, i) => jsx("span", { children: String(i) }),
  );

  assertThrows(
    () => renderHtml(jsx("div", { children }), { maxNodes: 10 }),
    Error,
    "Maximum node count exceeded",
  );
});

// =============================================================================
// Void Elements Tests
// =============================================================================

Deno.test("renders void elements without closing tags", () => {
  const html = renderHtml(jsx("input", { type: "text", name: "test" }));
  assertEquals(html, '<input type="text" name="test">');
});

Deno.test("renders br as void element", () => {
  const html = renderHtml(jsx("br", {}));
  assertEquals(html, "<br>");
});

Deno.test("renders img as void element with attributes", () => {
  const html = renderHtml(jsx("img", { src: "/image.png", alt: "Test" }));
  assertEquals(html, '<img src="/image.png" alt="Test">');
});

// =============================================================================
// Raw Text Elements Tests
// =============================================================================

Deno.test("does not escape script content", () => {
  const html = renderHtml(jsx("script", { children: "const x = 1 < 2;" }));
  assertEquals(html, "<script>const x = 1 < 2;</script>");
});

Deno.test("does not escape style content", () => {
  const html = renderHtml(
    jsx("style", { children: ".foo > .bar { color: red; }" }),
  );
  assertEquals(html, "<style>.foo > .bar { color: red; }</style>");
});

// =============================================================================
// Fragment Tests
// =============================================================================

Deno.test("Fragment renders children without wrapper", () => {
  const html = renderHtml(
    jsx(Fragment, {
      children: [
        jsx("span", { children: "A" }),
        jsx("span", { children: "B" }),
      ],
    }),
  );
  assertEquals(html, "<span>A</span><span>B</span>");
});

// =============================================================================
// Boolean Attribute Tests
// =============================================================================

Deno.test("renders true boolean attributes without value", () => {
  const html = renderHtml(jsx("input", { disabled: true, type: "text" }));
  assertEquals(html, '<input disabled type="text">');
});

Deno.test("omits false boolean attributes", () => {
  const html = renderHtml(jsx("input", { disabled: false, type: "text" }));
  assertEquals(html, '<input type="text">');
});

// ARIA states are "true"/"false" strings. A valueless attribute reads as unset,
// and a collapsed control must say aria-expanded="false".
Deno.test("aria booleans render as true and false strings", () => {
  assertEquals(
    renderHtml(
      jsx("button", { "aria-pressed": true, "aria-expanded": false }),
    ),
    '<button aria-pressed="true" aria-expanded="false"></button>',
  );
  assertEquals(
    renderHtml(jsx("div", { "aria-hidden": undefined, "data-open": true })),
    "<div data-open></div>",
  );
});

// =============================================================================
// className to class Conversion Tests
// =============================================================================

Deno.test("converts className to class attribute", () => {
  const html = renderHtml(jsx("div", { className: "foo bar" }));
  assertEquals(html, '<div class="foo bar"></div>');
});

Deno.test("typed props with an HTML spelling reach the browser as that name", () => {
  assertEquals(
    renderHtml(jsx("label", { htmlFor: "email", children: "Email" })),
    '<label for="email">Email</label>',
  );
  assertEquals(
    renderHtml(jsx("meta", { httpEquiv: "refresh", content: "5" })),
    '<meta http-equiv="refresh" content="5">',
  );
  assertEquals(
    renderHtml(jsx("form", { acceptCharset: "utf-8" })),
    '<form accept-charset="utf-8"></form>',
  );
});

Deno.test("a textarea value becomes its escaped content", () => {
  assertEquals(
    renderHtml(jsx("textarea", { name: "note", value: "a </textarea> b" })),
    '<textarea name="note">a &lt;/textarea&gt; b</textarea>',
  );
});

// =============================================================================
// Primitive Rendering Tests
// =============================================================================

Deno.test("renders null as empty string", () => {
  const html = renderHtml(null);
  assertEquals(html, "");
});

Deno.test("renders undefined as empty string", () => {
  const html = renderHtml(undefined);
  assertEquals(html, "");
});

Deno.test("renders boolean false as empty string", () => {
  const html = renderHtml(false);
  assertEquals(html, "");
});

Deno.test("renders boolean true as empty string", () => {
  const html = renderHtml(true);
  assertEquals(html, "");
});

Deno.test("renders numbers correctly", () => {
  const html = renderHtml(jsx("span", { children: 42 }));
  assertEquals(html, "<span>42</span>");
});

Deno.test("renders string 0 correctly", () => {
  const html = renderHtml(jsx("span", { children: 0 }));
  assertEquals(html, "<span>0</span>");
});

// =============================================================================
// CSS Custom Properties Tests (Phase 1A)
// =============================================================================

Deno.test("accepts CSS custom properties (--variable-name)", () => {
  const style = { "--custom-color": "red", "--spacing-lg": "24px" };
  const html = renderHtml(jsx("div", { style }));
  assertEquals(
    html,
    '<div style="--custom-color:red;--spacing-lg:24px;"></div>',
  );
});

Deno.test("keeps the case of a CSS custom property", () => {
  const html = renderHtml(jsx("div", { style: { "--cardWidth": "9px" } }));
  assertEquals(html, '<div style="--cardWidth:9px;"></div>');
});

Deno.test("rejects malicious CSS custom property names", () => {
  const style = { "--foo;background:url(evil)": "red" };
  const html = renderHtml(jsx("div", { style }));
  assertEquals(html, '<div style=""></div>');
});

// =============================================================================
// CSS Value Sanitization Tests (Phase 1B)
// =============================================================================

// A function that loads a file, a CSS escape that can hide one, and old syntax.
Deno.test("leaves out a style declaration that can load a file", () => {
  for (
    const value of [
      'url("https://example.com/a")',
      "URL (https://example.com/a)",
      'ur;l("https://example.com/a")',
      '\\75rl("https://example.com/a")',
      'image-set("https://example.com/a" 1x)',
      '-webkit-image-set("https://example.com/a" 1x)',
      'image\\-set("https://example.com/a" 1x)',
      'image("https://example.com/a")',
      'src("https://example.com/a")',
      "expression(document.body.clientWidth)",
      "@import 'evil.css'",
    ]
  ) {
    const style = {
      width: "9px",
      background: value,
      "--img": value,
      color: "red",
    };
    assertEquals(
      renderHtml(jsx("div", { style })),
      '<div style="width:9px;color:red;"></div>',
    );
  }
});

Deno.test("preserves calc() in style values", () => {
  const style = { width: "calc(100% - 20px)" };
  const html = renderHtml(jsx("div", { style }));
  assertEquals(html, '<div style="width:calc(100% - 20px);"></div>');
});

Deno.test("preserves gradients in style values", () => {
  const style = { backgroundImage: "linear-gradient(red, blue)" };
  const html = renderHtml(jsx("div", { style }));
  assertEquals(
    html,
    '<div style="background-image:linear-gradient(red, blue);"></div>',
  );
});

// =============================================================================
// Multi-Verb Form Validation Tests (Phase 1F)
// =============================================================================

Deno.test("rejects form with multiple HTTP verbs", () => {
  assertThrows(
    () => renderHtml(jsx("form", { post: "/submit", get: "/data" })),
    Error,
    "cannot have multiple HTTP verb attributes",
  );
});

Deno.test("allows form with single HTTP verb", () => {
  const html = renderHtml(jsx("form", { post: "/submit" }));
  assertEquals(html.includes('hx-post="/submit"'), true);
});

// =============================================================================
// HTMX Script Auto-Injection Tests (Phase 2C)
// =============================================================================

Deno.test("auto-injects HTMX script when HSX attributes are used", () => {
  const html = renderHtml(
    jsx("html", {
      children: jsx("body", {
        children: jsx("button", { get: "/api/data", children: "Load" }),
      }),
    }),
  );
  assertEquals(
    html.includes(`<script src="${HTMX_HREF}"></script></body>`),
    true,
  );
});

Deno.test("does not inject HTMX script for plain HTML", () => {
  const html = renderHtml(
    jsx("html", {
      children: jsx("body", {
        children: jsx("div", { children: "Hello" }),
      }),
    }),
  );
  assertEquals(html.includes("htmx.js"), false);
});

Deno.test("forces HTMX injection with injectHtmx: true", () => {
  const html = renderHtml(
    jsx("html", {
      children: jsx("body", {
        children: jsx("div", { children: "No HSX attrs" }),
      }),
    }),
    { injectHtmx: true },
  );
  assertEquals(
    html.includes(`<script src="${HTMX_HREF}"></script></body>`),
    true,
  );
});

Deno.test("suppresses HTMX injection with injectHtmx: false", () => {
  const html = renderHtml(
    jsx("html", {
      children: jsx("body", {
        children: jsx("button", { get: "/api", children: "Load" }),
      }),
    }),
    { injectHtmx: false },
  );
  assertEquals(html.includes("htmx.js"), false);
});

// =============================================================================
// SSE Attribute Normalization Tests
// =============================================================================

// HTMX 4 removed hx-ext: including an extension script is enough. The alias is
// gone, so `ext` is now an ordinary attribute with no special meaning.
Deno.test("ext is no longer an HSX alias", () => {
  const html = renderHtml(jsx("div", { ext: "sse" }));
  assertEquals(html, '<div ext="sse"></div>');
});

// HTMX 4 dropped SSE from core, so these compile to the client bus, not HTMX.
Deno.test("normalizes sseConnect attribute to data-hsx-sse-connect", () => {
  const html = renderHtml(jsx("div", { sseConnect: "/events" }));
  assertEquals(html, '<div data-hsx-sse-connect="/events"></div>');
});

Deno.test("normalizes sseSwap attribute to data-hsx-sse-swap", () => {
  const html = renderHtml(jsx("div", { sseSwap: "message" }));
  assertEquals(html, '<div data-hsx-sse-swap="message"></div>');
});

Deno.test("normalizes sseResume as an explicit bus capability", () => {
  assertEquals(
    renderHtml(jsx("div", { sseConnect: "/events", sseResume: true })),
    '<div data-hsx-sse-connect="/events" data-hsx-sse-resume></div>',
  );
  assertEquals(
    renderHtml(jsx("div", { sseConnect: "/events", sseResume: false })),
    '<div data-hsx-sse-connect="/events"></div>',
  );
});

Deno.test("sseConnect injects the bus runtime, not the HTMX script", () => {
  const html = renderHtml(
    jsx("body", { children: jsx("div", { sseConnect: "/events" }) }),
  );
  assertEquals(
    html,
    '<body><div data-hsx-sse-connect="/events"></div>' +
      `<script src="${BUS_HREF}"></script></body>`,
  );
});

// =============================================================================
// Form Fallback Action/Method Tests (Phase 2E)
// =============================================================================

Deno.test("form with post gets action and method auto-populated", () => {
  const html = renderHtml(jsx("form", { post: "/submit" }));
  assertEquals(html.includes('action="/submit"'), true);
  assertEquals(html.includes('method="post"'), true);
  assertEquals(html.includes('hx-post="/submit"'), true);
});

Deno.test("form with get gets action and method auto-populated", () => {
  const html = renderHtml(jsx("form", { get: "/search" }));
  assertEquals(html.includes('action="/search"'), true);
  assertEquals(html.includes('method="get"'), true);
  assertEquals(html.includes('hx-get="/search"'), true);
});

Deno.test("explicit action is not overridden by HSX verb", () => {
  const html = renderHtml(jsx("form", { post: "/submit", action: "/custom" }));
  assertEquals(html.includes('action="/custom"'), true);
  assertEquals(html.includes('hx-post="/submit"'), true);
});

Deno.test("explicit method is not overridden by HSX verb", () => {
  const html = renderHtml(jsx("form", { post: "/submit", method: "dialog" }));
  assertEquals(html.includes('method="dialog"'), true);
  assertEquals(html.includes('hx-post="/submit"'), true);
});

// =============================================================================
// Multi-Attribute HSX Tests
// =============================================================================

Deno.test("get + target + swap render together", () => {
  const html = renderHtml(
    jsx("button", { get: "/data", target: "#list", swap: "innerHTML" }),
  );
  assertEquals(html.includes('hx-get="/data"'), true);
  assertEquals(html.includes('hx-target="#list"'), true);
  assertEquals(html.includes('hx-swap="innerHTML"'), true);
});

Deno.test("post + vals + headers render together", () => {
  const html = renderHtml(jsx("form", {
    post: "/submit",
    vals: JSON.stringify({ extra: "data" }),
    headers: JSON.stringify({ "X-Custom": "value" }),
  }));
  assertEquals(html.includes('hx-post="/submit"'), true);
  assertEquals(html.includes("hx-vals="), true);
  assertEquals(html.includes("hx-headers="), true);
});

Deno.test("get + trigger + swap on div", () => {
  const html = renderHtml(
    jsx("div", { get: "/poll", trigger: "every 2s", swap: "outerHTML" }),
  );
  assertEquals(html.includes('hx-get="/poll"'), true);
  assertEquals(html.includes('hx-trigger="every 2s"'), true);
  assertEquals(html.includes('hx-swap="outerHTML"'), true);
});

// =============================================================================
// HTMX v4 alias mapping tests
// =============================================================================

Deno.test("indicator maps to hx-indicator", () => {
  const html = renderHtml(
    jsx("button", { get: "/data", indicator: "#spinner" }),
  );
  assertEquals(html.includes('hx-indicator="#spinner"'), true);
  assertEquals(html.includes(" indicator="), false);
});

Deno.test("disableElt maps to hx-disable", () => {
  const html = renderHtml(jsx("button", { post: "/save", disableElt: "this" }));
  assertEquals(html.includes('hx-disable="this"'), true);
});

Deno.test("sync maps to hx-sync", () => {
  const html = renderHtml(jsx("div", { get: "/x", sync: "this:abort" }));
  assertEquals(html.includes('hx-sync="this:abort"'), true);
});

Deno.test("confirm maps to hx-confirm", () => {
  const html = renderHtml(
    jsx("button", { delete: "/item/1", confirm: "Sure?" }),
  );
  assertEquals(html.includes('hx-confirm="Sure?"'), true);
});

Deno.test("select maps to hx-select", () => {
  const html = renderHtml(jsx("button", { get: "/page", select: "#content" }));
  assertEquals(html.includes('hx-select="#content"'), true);
});

Deno.test('pushUrl boolean true serializes as hx-push-url="true"', () => {
  const html = renderHtml(jsx("a", { get: "/page", pushUrl: true }));
  assertEquals(html.includes('hx-push-url="true"'), true);
  // must be the string form, not a bare attribute (bare is falsy to htmx)
  assertEquals(html.includes("hx-push-url>"), false);
});

// HTMX pushes the URL of a boosted link unless the attribute says "false".
Deno.test("pushUrl false emits the literal false", () => {
  assertEquals(
    renderHtml(jsx("a", { get: "/page", pushUrl: false })),
    '<a hx-get="/page" hx-push-url="false" href="/page"></a>',
  );
  assertEquals(
    renderHtml(jsx("nav", { pushUrlInherited: false })),
    '<nav hx-push-url:inherited="false"></nav>',
  );
});

Deno.test("pushUrl accepts an explicit URL string", () => {
  const html = renderHtml(jsx("a", { get: "/page", pushUrl: "/canonical" }));
  assertEquals(html.includes('hx-push-url="/canonical"'), true);
});

Deno.test('swapOob boolean true serializes as hx-swap-oob="true"', () => {
  const html = renderHtml(jsx("div", { swapOob: true, id: "msg" }));
  assertEquals(html.includes('hx-swap-oob="true"'), true);
});

Deno.test("swapOob accepts a swap spec string", () => {
  const html = renderHtml(jsx("div", { swapOob: "beforeend:#messages" }));
  assertEquals(html.includes('hx-swap-oob="beforeend:#messages"'), true);
});

Deno.test("swapOob boolean false omits hx-swap-oob (not out-of-band)", () => {
  // HTMX marks any element with an [hx-swap-oob] attribute as OOB regardless of
  // value, so false must drop the attribute entirely - not emit "false".
  const html = renderHtml(jsx("div", { id: "m", swapOob: false }));
  assertEquals(html.includes("hx-swap-oob"), false);
});

Deno.test("indicator alone triggers HTMX script injection", () => {
  const html = renderHtml(
    jsx("html", {
      children: jsx("body", { children: jsx("button", { indicator: "#s" }) }),
    }),
  );
  assertEquals(
    html.includes(`<script src="${HTMX_HREF}"></script></body>`),
    true,
  );
});

Deno.test("rejects manual hx-indicator attribute", () => {
  assertThrows(
    () => renderHtml(jsx("button", { "hx-indicator": "#spinner" })),
    Error,
    "Manual hx-* props are disallowed",
  );
});

// =============================================================================
// SVG Rendering Tests
// =============================================================================

Deno.test("renders basic SVG with viewBox and children", () => {
  const html = renderHtml(
    jsx("svg", {
      viewBox: "0 0 100 100",
      xmlns: "http://www.w3.org/2000/svg",
      children: jsx("circle", { cx: 50, cy: 50, r: 40, fill: "red" }),
    }),
  );
  assertEquals(html.includes("<svg"), true);
  assertEquals(html.includes('viewBox="0 0 100 100"'), true);
  assertEquals(html.includes("<circle"), true);
  assertEquals(html.includes('cx="50"'), true);
  assertEquals(html.includes('fill="red"'), true);
  assertEquals(html.includes("</svg>"), true);
});

Deno.test("renders SVG group with nested elements", () => {
  const html = renderHtml(
    jsx("g", {
      class: "my-group",
      children: [
        jsx("rect", { x: 0, y: 0, width: 100, height: 50, rx: 8 }),
        jsx("text", {
          x: 50,
          y: 25,
          "text-anchor": "middle",
          children: "Hello",
        }),
      ],
    }),
  );
  assertEquals(html.includes('<g class="my-group">'), true);
  assertEquals(html.includes('<rect x="0"'), true);
  assertEquals(html.includes('rx="8"'), true);
  assertEquals(html.includes("<text"), true);
  assertEquals(html.includes('text-anchor="middle"'), true);
  assertEquals(html.includes("Hello"), true);
  assertEquals(html.includes("</g>"), true);
});

Deno.test("renders SVG path and line elements", () => {
  const html = renderHtml(
    jsx("svg", {
      width: 200,
      height: 200,
      children: [
        jsx("path", { d: "M 10 10 L 90 90", fill: "none", stroke: "black" }),
        jsx("line", { x1: 0, y1: 0, x2: 100, y2: 100, "stroke-width": 2 }),
      ],
    }),
  );
  assertEquals(html.includes('d="M 10 10 L 90 90"'), true);
  assertEquals(html.includes('stroke="black"'), true);
  assertEquals(html.includes("<line"), true);
  assertEquals(html.includes('stroke-width="2"'), true);
});

Deno.test("renders SVG defs with marker", () => {
  const html = renderHtml(
    jsx("defs", {
      children: jsx("marker", {
        id: "arrow",
        viewBox: "0 0 10 10",
        refX: 10,
        refY: 5,
        markerWidth: 6,
        markerHeight: 6,
        orient: "auto",
        children: jsx("path", { d: "M 0 0 L 10 5 L 0 10 z" }),
      }),
    }),
  );
  assertEquals(html.includes('<marker id="arrow"'), true);
  assertEquals(html.includes('refX="10"'), true);
  assertEquals(html.includes("</marker>"), true);
  assertEquals(html.includes("</defs>"), true);
});

Deno.test("renders SVG textPath with href", () => {
  const html = renderHtml(
    jsx("text", {
      children: jsx("textPath", {
        href: "#my-path",
        startOffset: "50%",
        children: "Along the path",
      }),
    }),
  );
  assertEquals(html.includes('<textPath href="#my-path"'), true);
  assertEquals(html.includes("Along the path"), true);
});

Deno.test("renders SVG pattern element", () => {
  const html = renderHtml(
    jsx("pattern", {
      id: "grid",
      width: 20,
      height: 20,
      patternUnits: "userSpaceOnUse",
      children: jsx("circle", { cx: 1, cy: 1, r: 0.5, fill: "gray" }),
    }),
  );
  assertEquals(html.includes('<pattern id="grid"'), true);
  assertEquals(html.includes('patternUnits="userSpaceOnUse"'), true);
});

Deno.test("renders SVG polygon element", () => {
  const html = renderHtml(
    jsx("polygon", { points: "28,2 32,5 28,8", fill: "blue" }),
  );
  assertEquals(html.includes('<polygon points="28,2 32,5 28,8"'), true);
  assertEquals(html.includes('fill="blue"'), true);
});

// =============================================================================
// HTMX 4 Attribute Surface
// =============================================================================

Deno.test("normalizes the HTMX 4 aliases added for v4 parity", () => {
  const html = renderHtml(
    jsx("div", {
      include: "#extra",
      encoding: "multipart/form-data",
      preserve: true,
      validate: true,
      config: "timeout:5000",
      selectOob: "#side",
      replaceUrl: true,
      morphSkip: true,
      morphSkipChildren: true,
      ignore: true,
      historyElt: true,
    }),
  );
  assertEquals(
    html,
    '<div hx-select-oob="#side" hx-replace-url="true" hx-include="#extra"' +
      ' hx-encoding="multipart/form-data" hx-preserve="true"' +
      ' hx-validate="true" hx-config="timeout:5000"' +
      ' hx-morph-skip="true" hx-morph-skip-children="true"' +
      ' hx-ignore="true" hx-history-elt="true"></div>',
  );
});

// =============================================================================
// Attribute Inheritance (HTMX 4 defaults implicitInheritance to false)
// =============================================================================

Deno.test("suffixed props emit the :inherited modifier", () => {
  const html = renderHtml(
    jsx("div", {
      targetInherited: "#list",
      headersInherited: { "X-Token": "abc" },
      children: jsx("button", { get: "/items" }),
    }),
  );
  assertEquals(
    html,
    '<div hx-target:inherited="#list"' +
      ' hx-headers:inherited="{&quot;X-Token&quot;:&quot;abc&quot;}">' +
      '<button hx-get="/items"></button></div>',
  );
});

Deno.test("boostInherited boosts descendants", () => {
  const html = renderHtml(jsx("div", { boostInherited: true }));
  assertEquals(html, '<div hx-boost:inherited="true"></div>');
});

Deno.test("a non-inheritable alias has no inherited variant", () => {
  // swapOob is per-element by definition, so swapOobInherited stays a plain
  // attribute rather than becoming hx-swap-oob:inherited.
  const html = renderHtml(jsx("div", { swapOobInherited: "true" }));
  assertEquals(html, '<div swapOobInherited="true"></div>');
});

// HTMX 4 resolves these through its attributeValue path, so each one honors
// the :inherited modifier and needs an alias.
Deno.test("every attribute HTMX 4 inherits has an inherited variant", () => {
  const html = renderHtml(
    jsx("div", {
      triggerInherited: "click",
      valsInherited: { a: 1 },
      disableEltInherited: "#save",
      selectInherited: "#row",
      selectOobInherited: "#side",
      pushUrlInherited: true,
      replaceUrlInherited: "/here",
    }),
  );
  assertEquals(
    html,
    '<div hx-trigger:inherited="click"' +
      ' hx-vals:inherited="{&quot;a&quot;:1}"' +
      ' hx-disable:inherited="#save" hx-select:inherited="#row"' +
      ' hx-select-oob:inherited="#side" hx-push-url:inherited="true"' +
      ' hx-replace-url:inherited="/here"></div>',
  );
});

// =============================================================================
// Per-Status Swap Overrides
// =============================================================================

Deno.test("statusSwap emits one hx-status attribute per code", () => {
  const html = renderHtml(
    jsx("div", {
      get: "/x",
      statusSwap: {
        "404": "swap:none",
        "40x": "target:#e",
        "5xx": "swap:none",
      },
    }),
  );
  assertEquals(
    html,
    '<div hx-get="/x" hx-status:404="swap:none" hx-status:40x="target:#e"' +
      ' hx-status:5xx="swap:none"></div>',
  );
});

Deno.test("statusSwap rejects a key that is not a response code or class", () => {
  assertThrows(
    () =>
      renderHtml(jsx("div", { statusSwap: { 'x" onload="y': "swap:none" } })),
    Error,
    "Invalid statusSwap key",
  );
});

Deno.test("statusSwap rejects a non-object value", () => {
  assertThrows(
    () => renderHtml(jsx("div", { statusSwap: "swap:none" })),
    Error,
    "statusSwap must be an object keyed by response code",
  );
});

// An empty object emits no attribute, so it must not drag in the HTMX script.
Deno.test("an empty statusSwap object does not inject HTMX", () => {
  const html = renderHtml(
    jsx("body", { children: jsx("div", { statusSwap: {} }) }),
  );
  assertEquals(html, "<body><div></div></body>");
});

// =============================================================================
// QUERY (HTMX 4.0.0)
// =============================================================================

Deno.test("normalizes the query verb to hx-query", () => {
  const html = renderHtml(jsx("button", { query: "/search" }));
  assertEquals(html, '<button hx-query="/search"></button>');
});

Deno.test("query counts as a verb for the one-verb-per-form rule", () => {
  assertThrows(
    () => renderHtml(jsx("form", { query: "/search", post: "/save" })),
    Error,
    "cannot have multiple HTTP verb attributes",
  );
});

// =============================================================================
// Tri-state Boolean Attributes
// =============================================================================

// HTMX never replaces the URL by default, so absence already means off.
Deno.test("replaceUrl false omits the attribute", () => {
  assertEquals(renderHtml(jsx("div", { replaceUrl: false })), "<div></div>");
});

// hx-validate is compared against a computed default (htmx.js:398) and
// hx-boost reads `!== "false"` (htmx.js:949), so for these "false" is how a
// child opts out of behaviour it would otherwise get.
Deno.test("validate false emits the literal false", () => {
  assertEquals(
    renderHtml(jsx("form", { validate: false })),
    '<form hx-validate="false"></form>',
  );
});

Deno.test("boostInherited false emits the literal false", () => {
  assertEquals(
    renderHtml(jsx("div", { boostInherited: false })),
    '<div hx-boost:inherited="false"></div>',
  );
});

Deno.test("preserve false stays presence-keyed and drops", () => {
  assertEquals(renderHtml(jsx("div", { preserve: false })), "<div></div>");
});

// =============================================================================
// HTMX 4 Swap Styles
// =============================================================================

Deno.test("swap accepts an HTMX 4 morph style", () => {
  assertEquals(
    renderHtml(jsx("div", { get: "/x", swap: "outerMorph" })),
    '<div hx-get="/x" hx-swap="outerMorph"></div>',
  );
});

Deno.test("swap accepts a style with modifiers", () => {
  assertEquals(
    renderHtml(jsx("div", { get: "/x", swap: "beforeend swap:100ms" })),
    '<div hx-get="/x" hx-swap="beforeend swap:100ms"></div>',
  );
});

// `status` is a plausible attribute on a custom element. The per-status swap
// alias is deliberately named statusSwap so a page using `status` keeps working.
Deno.test("a plain status attribute renders untouched", () => {
  assertEquals(
    renderHtml(jsx("span", { status: "active", children: "x" })),
    '<span status="active">x</span>',
  );
});

// An outer-style swap detaches the element the stream is bound to, so the bus
// closes the connection after the first frame. Reject it instead of truncating.
Deno.test("an outer swap on an SSE panel is rejected", () => {
  assertThrows(
    () => renderHtml(jsx("div", { sseConnect: "/s", swap: "outerHTML" })),
    Error,
    "cannot be combined with sseConnect",
  );
});

Deno.test("an additive swap on an SSE panel is allowed", () => {
  assertEquals(
    renderHtml(jsx("div", { sseConnect: "/s", swap: "beforeend" })),
    '<div hx-swap="beforeend" data-hsx-sse-connect="/s"></div>',
  );
});

// A browsing-context keyword is never a CSS target, so it stays native and does
// not pull HTMX into a page that uses no HTMX.
Deno.test("browser target keywords stay native", () => {
  assertEquals(
    renderHtml(jsx("body", {
      children: jsx("a", { href: "https://x.test", target: "_blank" }),
    })),
    '<body><a href="https://x.test" target="_blank"></a></body>',
  );
  assertEquals(
    renderHtml(jsx("form", { action: "/export", target: "_top" })),
    '<form action="/export" target="_top"></form>',
  );
  assertEquals(
    renderHtml(jsx("base", { href: "/", target: "preview" })),
    '<base href="/" target="preview">',
  );
  assertEquals(
    renderHtml(jsx("a", { get: "/x", target: "#list" })),
    '<a hx-get="/x" hx-target="#list" href="/x"></a>',
  );
});

Deno.test("a Promise child is an error that asks for an await", () => {
  const name = Promise.resolve("Ada") as unknown as string;

  assertThrows(
    () => renderHtml(jsx("p", { children: ["Hello ", name] })),
    TypeError,
    "await",
  );
});

Deno.test("onElement gives each element an ancestor list that does not change later", () => {
  const seen: (readonly [string, readonly string[]])[] = [];
  renderHtml(
    jsx("main", { children: jsx("p", { children: jsx("b", {}) }) }),
    { onElement: (tag, _props, ancestors) => void seen.push([tag, ancestors]) },
  );
  assertEquals(seen, [["main", []], ["p", ["main"]], ["b", ["main", "p"]]]);
});

Deno.test("onText exposes root and nested text before escaping", () => {
  const seen: (readonly [string, readonly string[]])[] = [];
  const onText = (text: string, ancestors: readonly string[]) =>
    seen.push([text, ancestors]);
  const html = renderHtml(
    jsx(Fragment, {
      children: [
        jsx(() => "<&", {}),
        jsx("p", { children: [0, false, null, unsafeHtml("<br>")] }),
        jsx("b", { children: "one" }),
        jsx("style", { children: "p{}" }),
      ],
    }),
    { onText },
  );
  assertEquals(html, "&lt;&amp;<p>0<br></p><b>one</b><style>p{}</style>");
  assertEquals(seen, [["<&", []], ["0", ["p"]], ["one", ["b"]]]);
});

Deno.test("anchor get synthesizes href for progressive enhancement", () => {
  const post = route("/posts/:slug");
  assertEquals(
    renderHtml(jsx("a", { get: "/posts/hello", children: "Read" })),
    '<a hx-get="/posts/hello" href="/posts/hello">Read</a>',
  );
  assertEquals(
    renderHtml(
      jsx("a", { get: post.bind({ slug: "a b" }), children: "Read" }),
    ),
    '<a hx-get="/posts/a%20b" href="/posts/a%20b">Read</a>',
  );
  assertEquals(
    renderHtml(
      jsx("a", { get: "/partial", href: "/fallback", children: "Read" }),
    ),
    '<a href="/fallback" hx-get="/partial">Read</a>',
  );
  assertEquals(
    renderHtml(jsx("a", { post: "/action", children: "Run" })),
    '<a hx-post="/action">Run</a>',
  );
});

Deno.test("script raw text escapes closing tags and HTML comments without corrupting JSON-LD", () => {
  const payload = {
    x: "</script></SCRIPT><!-- <script><img src=x onerror=alert(1)></script>",
  };
  const html = renderHtml(
    jsx("script", {
      type: "application/ld+json",
      children: JSON.stringify(payload),
    }),
  );

  const inner = html.slice(
    '<script type="application/ld+json">'.length,
    -"</script>".length,
  );
  assertEquals(inner.includes("</script>"), false);
  assertEquals(inner.includes("</SCRIPT>"), false);
  assertEquals(inner.includes("<!--"), false);

  const document = new DOMParser().parseFromString(
    `<!DOCTYPE html><html><head>${html}</head><body></body></html>`,
    "text/html",
  );
  const scripts = document?.querySelectorAll("script");
  assertEquals(scripts?.length, 1);
  assertEquals(document?.querySelectorAll("img").length, 0);
  assertEquals(JSON.parse(scripts?.[0]?.textContent ?? ""), payload);
});

Deno.test("style raw text escapes closing style tags while preserving valid CSS", () => {
  const html = renderHtml(
    jsx("style", {
      children: 'content: "</style></STYLE></>"; a > b { color: red; }',
    }),
  );
  assertEquals(
    html,
    '<style>content: "<\\/style><\\/STYLE></>"; a > b { color: red; }</style>',
  );
});

Deno.test("unsafeHtml emits pre-sanitized HTML verbatim while escaping siblings", () => {
  const raw: UnsafeHtml = unsafeHtml("<p><strong>safe</strong></p>");
  assertEquals(isUnsafeHtml(raw), true);
  assertEquals(
    renderHtml(jsx("section", { children: [raw, "<unsafe>"] })),
    "<section><p><strong>safe</strong></p>&lt;unsafe&gt;</section>",
  );
});

Deno.test("unsafeHtml cannot be forged from JSON, rejects non-strings, and stays ignored in raw text", () => {
  const forged = JSON.parse('{"html":"<img onerror=1>"}');
  assertEquals(isUnsafeHtml(forged), false);
  assertEquals(
    renderHtml(jsx("div", { children: forged })),
    "<div>[object Object]</div>",
  );

  assertThrows(
    () => unsafeHtml(123 as unknown as string),
    TypeError,
    "unsafeHtml requires a string",
  );

  const valid = unsafeHtml("<p>ok</p>");
  const malformed = { [VNODE]: true, type: valid.type, props: { html: 42 } };
  assertEquals(isUnsafeHtml(malformed), false);
  assertEquals(
    renderHtml(jsx("div", { children: malformed as unknown as string })),
    "<div></div>",
  );

  assertEquals(
    renderHtml(
      jsx("script", {
        children: unsafeHtml("</script><img onerror=1>"),
      }),
    ),
    "<script></script>",
  );

  const page = hsxPage(() =>
    jsx("html", {
      children: [
        jsx("head", { children: jsx("title", { children: "Doc" }) }),
        jsx("body", {
          children: jsx("section", { children: unsafeHtml("<p>ok</p>") }),
        }),
      ],
    })
  );
  const pageHtml = renderHtml(jsx(page.Component, {}));
  assertEquals(pageHtml.includes("<section><p>ok</p></section>"), true);
});

Deno.test("doctype option prepends <!DOCTYPE html> once on renderHtml and render", async () => {
  const doc = jsx("html", { children: jsx("body", { children: "hi" }) });
  assertEquals(renderHtml(doc), "<html><body>hi</body></html>");
  assertEquals(
    renderHtml(doc, { doctype: true }),
    "<!DOCTYPE html><html><body>hi</body></html>",
  );

  const response = render(doc, {
    doctype: true,
    status: 201,
    headers: { "x-csp": "strict" },
  });
  assertEquals(response.status, 201);
  assertEquals(response.headers.get("x-csp"), "strict");
  assertEquals(
    await response.text(),
    "<!DOCTYPE html><html><body>hi</body></html>",
  );

  const page = hsxPage(() =>
    jsx("html", {
      children: [
        jsx("head", { children: jsx("title", { children: "Doc" }) }),
        jsx("body", { children: "ok" }),
      ],
    })
  );
  const pageHtml = renderHtml(jsx(page.Component, {}), { doctype: true });
  assertEquals(pageHtml.startsWith("<!DOCTYPE html><html>"), true);
  assertEquals(pageHtml.includes("<!DOCTYPE html><!DOCTYPE html>"), false);
});

Deno.test("a page has the prefetch rules one time, and only when a link needs them", () => {
  const page = (...links: readonly Record<string, unknown>[]) =>
    renderHtml(jsx("html", {
      children: jsx("body", {
        children: links.map((props) =>
          jsx("a", { href: "/", ...props, children: "Link" })
        ),
      }),
    }));
  const link = '<a href="/">Link</a>';
  assertEquals(
    page({}, { prefetch: false }),
    `<html><body>${link}${link}</body></html>`,
  );
  const rules = page({ prefetch: true }, { prefetch: "tap" })
    .match(/<script[^>]*>/g);
  assertEquals(rules, ['<script type="speculationrules">']);
});

Deno.test("PREFETCH_SCRIPT_HASH matches the text of the speculationrules script", async () => {
  const html = renderHtml(
    jsx("html", {
      children: jsx("body", {
        children: jsx("a", { href: "/all", prefetch: true, children: "All" }),
      }),
    }),
  );
  const open = '<script type="speculationrules">';
  const close = "</script></body></html>";
  const start = html.indexOf(open);
  assertEquals(start > 0 && html.endsWith(close), true);
  const text = html.slice(start + open.length, -close.length);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  const expected = `sha256-${
    btoa(String.fromCharCode(...new Uint8Array(digest)))
  }`;
  assertEquals(PREFETCH_SCRIPT_HASH, expected);
});

Deno.test("behavior says whether HTMX loads the page of a link", () => {
  const link = (props: Record<string, unknown>) =>
    renderHtml(jsx("a", { ...props, children: "Parts" }));
  assertEquals(
    link({ href: "/parts", behavior: "boost" }),
    '<a href="/parts" hx-boost="true">Parts</a>',
  );
  assertEquals(
    link({ href: route("/parts").bind(), behavior: "link" }),
    '<a href="/parts" hx-boost="false">Parts</a>',
  );
  assertEquals(
    link({ get: "/parts", behavior: "boost" }),
    '<a hx-get="/parts" hx-boost="true" href="/parts">Parts</a>',
  );
  const page = (behavior: string) =>
    renderHtml(jsx("body", { children: jsx("a", { href: "/", behavior }) }))
      .includes(HTMX_HREF);
  assertEquals([page("boost"), page("link")], [true, false]);
});

Deno.test("prefetch says when the browser loads the page of a link", () => {
  const link = (prefetch: unknown) =>
    renderHtml(jsx("a", { href: "/parts", prefetch }));
  assertEquals(link(true), '<a href="/parts" data-hsx-prefetch="hover"></a>');
  assertEquals(link("tap"), '<a href="/parts" data-hsx-prefetch="tap"></a>');
});

Deno.test("the script options of render() also apply to a page without these options", () => {
  const Page = hsxPage(() =>
    jsx("html", {
      children: [
        jsx("head", { children: jsx("title", { children: "Parts" }) }),
        jsx("body", {
          children: [
            jsx("button", { get: "/parts", children: "Load" }),
            jsx("button", { emit: "load", children: "Tell" }),
          ],
        }),
      ],
    })
  );
  const html = renderHtml(jsx(Page.Component, {}), {
    injectHtmx: false,
    injectBus: false,
  });
  assertEquals([HTMX_HREF, BUS_HREF].filter((src) => html.includes(src)), []);
});

Deno.test("without JavaScript, a button in a form sends its own request, and a verb that HTML does not have sends nothing", () => {
  const button = (props: Record<string, unknown>) =>
    renderHtml(jsx("form", { children: jsx("button", props) }));
  assertEquals(
    button({ post: "/take" }),
    '<form><button hx-post="/take" formaction="/take" formmethod="post"></button></form>',
  );
  assertEquals(
    button({ delete: "/take" }),
    '<form><button hx-delete="/take" formmethod="dialog"></button></form>',
  );
  for (const props of [{ type: "button" }, { trigger: "load" }]) {
    assertEquals(
      button({ post: "/take", ...props }).includes("formaction"),
      false,
    );
  }
});
