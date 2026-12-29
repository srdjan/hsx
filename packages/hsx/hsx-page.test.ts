/**
 * Unit tests for HSX Page functionality.
 * Focus on validation rules and async component detection.
 *
 * Run with: deno test --allow-read packages/hsx/hsx-page.test.ts
 */

import {
  assertEquals,
  assertExists,
  assertStringIncludes,
  assertThrows,
} from "@std/assert";
import { assetHref, serveAssets } from "./assets.ts";
import { BUS_HREF, HTMX_HREF } from "./script-hrefs.ts";
import { hsxPage, TAG_POLICY } from "./hsx-page.ts";
import { HtmxConfig } from "./htmx-config.ts";
import { Loading } from "./loading.ts";
import { renderHtml } from "./render.ts";
import { jsx } from "./jsx-runtime.ts";
import type { JSX, Renderable, VNodeType } from "./jsx-runtime.ts";

// Helper to create a valid page structure
function validPage(bodyContent: Renderable) {
  return jsx("html", {
    children: [
      jsx("head", { children: jsx("title", { children: "Test" }) }),
      jsx("body", { children: bodyContent }),
    ],
  });
}

// =============================================================================
// Async Component Detection Tests
// =============================================================================

Deno.test("rejects async components with clear error", () => {
  const AsyncComponent = async () => {
    await Promise.resolve();
    return jsx("div", { children: "async content" });
  };

  const page = hsxPage(() =>
    validPage(jsx(AsyncComponent as unknown as VNodeType, {}))
  );

  assertThrows(
    () => page.render(),
    Error,
    "Async components are not supported",
  );
});

Deno.test("async component error includes component name", () => {
  async function MyAsyncWidget() {
    await Promise.resolve();
    return jsx("span", {});
  }

  const page = hsxPage(() =>
    validPage(jsx(MyAsyncWidget as unknown as VNodeType, {}))
  );

  assertThrows(
    () => page.render(),
    Error,
    "MyAsyncWidget",
  );
});

Deno.test("accepts synchronous components", () => {
  const SyncComponent = () => jsx("div", { children: "sync content" });

  const page = hsxPage(() => validPage(jsx(SyncComponent, {})));

  // Should not throw
  const result = page.Component({});
  assertEquals(
    typeof result === "object" && result !== null && "tag" in result &&
      result.tag,
    "page-renderable",
  );
});

// =============================================================================
// Root Element Validation Tests
// =============================================================================

Deno.test("requires root html element", () => {
  const page = hsxPage(() => jsx("div", { children: "not html" }));

  assertThrows(
    () => renderHtml(jsx(page.Component, {})),
    Error,
    "must return a root <html> element",
  );
});

Deno.test("requires head and body children", () => {
  const page = hsxPage(() =>
    jsx("html", {
      children: jsx("body", { children: "no head" }),
    })
  );

  assertThrows(
    () => renderHtml(jsx(page.Component, {})),
    Error,
    "requires both <head> and <body>",
  );
});

Deno.test("requires head before body", () => {
  const page = hsxPage(() =>
    jsx("html", {
      children: [
        jsx("body", { children: "content" }),
        jsx("head", { children: jsx("title", { children: "Test" }) }),
      ],
    })
  );

  assertThrows(
    () => renderHtml(jsx(page.Component, {})),
    Error,
    "<head> must appear before <body>",
  );
});

// =============================================================================
// Semantic Element Validation Tests
// =============================================================================

Deno.test("allows class on semantic elements", () => {
  const page = hsxPage(() =>
    validPage(jsx("section", {
      class: "card",
      children: jsx("h2", { className: "title", children: "Title" }),
    }))
  );

  assertStringIncludes(
    renderHtml(jsx(page.Component, {})),
    '<section class="card"><h2 class="title">Title</h2></section>',
  );
});

Deno.test("Page.Component and Page.render enforce the same page policy", () => {
  const page = hsxPage(() =>
    validPage(jsx("section", { style: "color:red", children: "Content" }))
  );

  assertThrows(
    () => page.render(),
    Error,
    "Semantic element <section> cannot have inline style",
  );
  assertThrows(
    () => renderHtml(jsx(page.Component, {})),
    Error,
    "Semantic element <section> cannot have inline style",
  );
});

Deno.test("rejects style on semantic elements", () => {
  const page = hsxPage(() =>
    validPage(jsx("section", { style: { color: "red" }, children: "Content" }))
  );

  assertThrows(
    () => page.render(),
    Error,
    "cannot have inline style",
  );
});

Deno.test("allows only custom properties in the style of semantic elements", () => {
  const list = (style: string | Record<string, string | number>) =>
    renderValidPage(jsx("dl", { style, children: "" }));

  assertStringIncludes(
    list({ "--span": 10, "--start": 1 }),
    '<dl style="--span:10;--start:1;">',
  );
  assertStringIncludes(
    list("--span: 10; --start: 1;"),
    '<dl style="--span: 10; --start: 1;">',
  );

  for (
    const style of [
      { "--span": 10, color: "red" },
      "--span: 10; color: red",
      "color: red; --span: 10",
      "--span: 10; /* ; --x */ color: red",
    ]
  ) {
    assertThrows(() => list(style), Error, "Semantic element <dl>");
  }
});

Deno.test("allows class on non-semantic elements", () => {
  const page = hsxPage(() =>
    validPage(jsx("div", { class: "container", children: "Content" }))
  );

  // Should not throw
  const response = page.render();
  assertEquals(response.status, 200);
});

Deno.test("allows style on non-semantic elements", () => {
  const page = hsxPage(() =>
    validPage(jsx("span", { style: { color: "blue" }, children: "Text" }))
  );

  // Should not throw
  const response = page.render();
  assertEquals(response.status, 200);
});

Deno.test("allows inline text-level elements (s, del, ins, b, i, u, etc.)", () => {
  // <s> is used for struck-through completed items; the rest are common
  // phrasing content that should not 500 the page.
  const inlineTextTags = [
    "s",
    "del",
    "ins",
    "u",
    "i",
    "b",
    "var",
    "dfn",
    "bdi",
    "bdo",
  ];

  for (const tag of inlineTextTags) {
    const page = hsxPage(() =>
      validPage(jsx(tag as "div", { children: "text" }))
    );
    const response = page.render();
    assertEquals(response.status, 200, `<${tag}> should be allowed`);
  }
});

// =============================================================================
// Style Placement Validation Tests
// =============================================================================

Deno.test("rejects style tags outside head", () => {
  const page = hsxPage(() =>
    validPage(jsx("style", { children: ".foo { color: red; }" }))
  );

  assertThrows(
    () => page.render(),
    Error,
    "<style> tags must live inside <head>",
  );
});

Deno.test("allows style tags in head", () => {
  const page = hsxPage(() =>
    jsx("html", {
      children: [
        jsx("head", {
          children: [
            jsx("title", { children: "Test" }),
            jsx("style", { children: ".foo { color: red; }" }),
          ],
        }),
        jsx("body", { children: "Content" }),
      ],
    })
  );

  // Should not throw
  const response = page.render();
  assertEquals(response.status, 200);
});

// =============================================================================
// Allowed Tags Validation Tests
// =============================================================================

Deno.test("rejects unknown tags", () => {
  const page = hsxPage(() =>
    validPage(jsx("marquee" as "div", { children: "Content" }))
  );

  assertThrows(
    () => page.render(),
    Error,
    "Element <marquee> is not allowed",
  );
});

Deno.test("allows standard semantic tags", () => {
  const semanticTags = [
    "header",
    "main",
    "nav",
    "section",
    "article",
    "footer",
    "h1",
    "p",
    "ul",
    "li",
    "menu",
    "search",
  ];

  for (const tag of semanticTags) {
    const page = hsxPage(() =>
      validPage(jsx(tag as "div", { children: "Content" }))
    );

    // Should not throw
    page.render();
  }
});

Deno.test("allows non-semantic layout tags", () => {
  const layoutTags = ["div", "span", "button", "form", "input"];

  for (const tag of layoutTags) {
    const page = hsxPage(() =>
      validPage(jsx(tag as "div", { class: "styled" }))
    );

    // Should not throw
    page.render();
  }
});

Deno.test("allows anchor tags in body", () => {
  const page = hsxPage(() =>
    validPage(
      jsx("p", {
        children: ["Visit ", jsx("a", { href: "/about", children: "About" })],
      }),
    )
  );

  // Should not throw
  const response = page.render();
  assertEquals(response.status, 200);
});

// =============================================================================
// Depth Limit Tests
// =============================================================================

Deno.test("enforces depth limit to prevent infinite recursion", () => {
  // Create a component that recurses deeply
  let depth = 0;
  const DeepComponent = (): Renderable => {
    depth++;
    if (depth > 100_000) return jsx("div", { children: "leaf" });
    return jsx("div", { children: jsx(DeepComponent, {}) });
  };

  const page = hsxPage(() => validPage(jsx(DeepComponent, {})));

  // renderHtml's maxDepth (or stack overflow) prevents infinite recursion
  assertThrows(
    () => page.render(),
    Error,
  );
});

// =============================================================================
// Render Method Tests
// =============================================================================

Deno.test("render() returns Response object", () => {
  const page = hsxPage(() => validPage(jsx("div", { children: "Hello" })));

  const response = page.render();

  assertEquals(response instanceof Response, true);
  assertEquals(
    response.headers.get("content-type"),
    "text/html; charset=utf-8",
  );
});

Deno.test("render() returns 200 status", () => {
  const page = hsxPage(() => validPage(jsx("div", { children: "Content" })));

  const response = page.render();

  assertEquals(response.status, 200);
});

// =============================================================================
// Component Reference Tests
// =============================================================================

Deno.test("Component property returns the validated component", () => {
  const page = hsxPage(() => validPage(jsx("div", { children: "Test" })));

  assertEquals(typeof page.Component, "function");
});

Deno.test("Component can be called multiple times", () => {
  let callCount = 0;
  const page = hsxPage(() => {
    callCount++;
    return validPage(jsx("div", { children: `Call ${callCount}` }));
  });

  page.Component({});
  page.Component({});
  page.Component({});

  assertEquals(callCount, 3);
});

// =============================================================================
// Single Execution Test (verifies no double-render)
// =============================================================================

Deno.test("components execute exactly once during render", async () => {
  let componentCallCount = 0;
  const CountingComponent = () => {
    componentCallCount++;
    return jsx("div", { children: `called ${componentCallCount} times` });
  };

  const page = hsxPage(() => validPage(jsx(CountingComponent, {})));

  const response = page.render();
  const html = await response.text();

  // Component should have been called exactly once (not twice)
  assertEquals(componentCallCount, 1);
  assertEquals(html.includes("called 1 times"), true);
});

// =============================================================================
// Default htmx-config
// =============================================================================

// HTMX 4 swaps every status except 204 and 304, so a page with no config would
// paint a bare "Internal Server Error" body into the target.
Deno.test("hsxPage adds a default htmx-config meta to head", async () => {
  const page = hsxPage(() => validPage(jsx("p", { children: "hi" })));
  const html = await page.render().text();

  // Appended, not prepended: a config a child component renders lands earlier
  // in document order and so wins HTMX's first-match lookup.
  assertEquals(
    html.includes(
      '<meta name="htmx-config" content="{&quot;noSwap&quot;:' +
        '[204,304,&quot;4xx&quot;,&quot;5xx&quot;],&quot;prefix&quot;:&quot;&quot;}"></head>',
    ),
    true,
    html,
  );
});

Deno.test("hsxPage keeps the page's own HtmxConfig", async () => {
  const page = hsxPage(() =>
    jsx("html", {
      children: [
        jsx("head", {
          children: [
            jsx("title", { children: "Test" }),
            HtmxConfig({ noSwap: [204, 304], transitions: true }),
          ],
        }),
        jsx("body", { children: jsx("p", { children: "hi" }) }),
      ],
    })
  );
  const html = await page.render().text();

  assertEquals(html.split('name="htmx-config"').length - 1, 1, html);
  assertEquals(html.includes("&quot;transitions&quot;:true"), true, html);
});

// configOf omits anything left at the HTMX 4 default, so the emitted meta
// carries only what the page actually asked for.
Deno.test("HtmxConfig emits every non-default option", () => {
  const html = renderHtml(HtmxConfig({
    noSwap: [204],
    transitions: true,
    history: "reload",
    defaultSwap: "outerHTML",
    defaultTimeout: 5000,
    logAll: true,
    extensions: "my-ext",
  }));

  for (
    const fragment of [
      "&quot;noSwap&quot;:[204]",
      "&quot;transitions&quot;:true",
      "&quot;history&quot;:&quot;reload&quot;",
      "&quot;defaultSwap&quot;:&quot;outerHTML&quot;",
      "&quot;defaultTimeout&quot;:5000",
      "&quot;logAll&quot;:true",
      "&quot;extensions&quot;:&quot;my-ext&quot;",
    ]
  ) {
    assertEquals(
      html.includes(fragment),
      true,
      `${fragment} missing from ${html}`,
    );
  }
});

Deno.test("HtmxConfig omits options left at their HTMX default", () => {
  const html = renderHtml(HtmxConfig({ history: true, transitions: false }));
  assertEquals(html.includes("history"), false, html);
  assertEquals(html.includes("transitions"), false, html);
});

for (
  const path of ["/static/htmx.js", "/static/hsx-bus.js", "/static/hsx-drag.js"]
) {
  Deno.test(`a page loads the immutable version of ${path}`, async () => {
    const page = hsxPage(() =>
      validPage(jsx("button", { get: "/x", emit: "saved", drag: true }))
    );
    const file = await serveAssets(new Request(`http://localhost${path}`));
    assertExists(file);
    const href = await assetHref(path, await file.text());
    assertStringIncludes(await page.render().text(), `<script src="${href}">`);
    const res = await serveAssets(new Request(`http://localhost${href}`));
    assertEquals(
      res?.headers.get("cache-control"),
      "public, max-age=31536000, immutable",
    );
  });
}

Deno.test("page options decide the scripts and the config tag on both render paths", async () => {
  const plain = jsx("p", { children: "hi" });
  const live = jsx("button", { type: "button", get: "/x", emit: "saved" });
  const tags = [
    `<script src="${HTMX_HREF}">`,
    `<script src="${BUS_HREF}">`,
    '<meta name="htmx-config"',
  ];
  const cases = [
    [plain, {}, [false, false, true]],
    [plain, { injectHtmx: true }, [true, false, true]],
    [plain, { injectBus: true }, [false, true, true]],
    [live, {}, [true, true, true]],
    [live, { injectHtmx: false }, [false, true, true]],
    [live, { injectBus: false }, [true, false, true]],
    [live, { injectHtmxConfig: false }, [true, true, false]],
  ] as const;

  for (const [body, options, expected] of cases) {
    const page = hsxPage(() => validPage(body), options);
    const html = await page.render().text();
    assertEquals(tags.map((tag) => html.includes(tag)), [...expected], html);
    assertEquals(renderHtml(jsx(page.Component, {})), html);
  }
});

// Without a doctype the browser lays the page out in quirks mode.
Deno.test("a page starts with the doctype on both render paths", async () => {
  const page = hsxPage(() => validPage(jsx("p", { children: "Hi" })));

  const rendered = await page.render().text();
  assertEquals(rendered.startsWith("<!DOCTYPE html><html"), true);
  assertEquals(renderHtml(jsx(page.Component, {})), rendered);
});

function renderValidPage(bodyContent: Renderable): string {
  return renderHtml(jsx(hsxPage(() => validPage(bodyContent)).Component, {}));
}

Deno.test("accepts noscript, custom elements, and Loading", () => {
  const html = renderValidPage([
    Loading({ id: "pending" }),
    jsx("noscript", { children: "Turn on JavaScript." }),
    jsx("x-chart", { class: "wide", children: "chart" }),
  ]);

  assertStringIncludes(html, "<noscript>Turn on JavaScript.</noscript>");
  assertStringIncludes(html, '<x-chart class="wide">chart</x-chart>');
  assertStringIncludes(html, 'class="hsx-loading"');
  assertStringIncludes(html, "@media (prefers-reduced-motion: reduce)");
});

Deno.test("allows a style anywhere inside head", () => {
  const page = hsxPage(() =>
    jsx("html", {
      children: [
        jsx("head", {
          children: jsx("noscript", {
            children: jsx("style", { children: ".js{display:none}" }),
          }),
        }),
        jsx("body", { children: "content" }),
      ],
    })
  );

  assertStringIncludes(
    renderHtml(jsx(page.Component, {})),
    "<noscript><style>.js{display:none}</style></noscript>",
  );
});

Deno.test("page rules do not apply inside the shadow root of a custom element", () => {
  const html = renderValidPage(
    jsx("x-card", {
      children: jsx("template", {
        shadowrootmode: "open",
        children: [
          jsx("style", { children: "p{color:red}" }),
          jsx("section", {
            class: "card",
            children: jsx("p", { style: "margin:0", children: "text" }),
          }),
        ],
      }),
    }),
  );

  assertStringIncludes(html, "<style>p{color:red}</style>");
  assertStringIncludes(html, '<section class="card">');
});

Deno.test("rejects a style in the light DOM of a custom element", () => {
  assertThrows(
    () =>
      renderValidPage(
        jsx("x-card", { children: jsx("style", { children: "p{}" }) }),
      ),
    Error,
    "<style> tags must live inside <head>",
  );
});

Deno.test("allows svg title and desc text alternatives in hsxPage", () => {
  const html = renderValidPage(
    jsx("svg", {
      role: "img",
      "aria-labelledby": "chart-title chart-desc",
      children: [
        jsx("title", { id: "chart-title", children: "Request durations" }),
        jsx("desc", {
          id: "chart-desc",
          children: "Median 42 ms across 100 requests.",
        }),
      ],
    }),
  );

  assertStringIncludes(
    html,
    '<title id="chart-title">Request durations</title>',
  );
  assertStringIncludes(
    html,
    '<desc id="chart-desc">Median 42 ms across 100 requests.</desc>',
  );
});

Deno.test("hsxPage enforces explicit policy for every intrinsic tag in JSX.IntrinsicElements", () => {
  type IntrinsicTagName = Exclude<
    keyof JSX.IntrinsicElements,
    `${string}-${string}`
  >;
  type Unclassified = Exclude<IntrinsicTagName, keyof typeof TAG_POLICY>;
  const allClassified: Unclassified extends never ? true : never = true;
  assertEquals(allClassified, true);

  const entries = Object.entries(TAG_POLICY);
  assertEquals(entries.length, 144);

  const allowedSemantic = ["main", "search", "menu"] as const;
  for (const tag of allowedSemantic) {
    assertEquals(TAG_POLICY[tag], "semantic");
    const html = renderValidPage(jsx(tag, { children: "ok" }));
    assertStringIncludes(html, `<${tag}>ok</${tag}>`);
    assertThrows(
      () => renderValidPage(jsx(tag, { style: "color:red", children: "no" })),
      Error,
      `Semantic element <${tag}> cannot have inline style`,
    );
  }

  const allowedPage = ["head", "meta"] as const;
  for (const tag of allowedPage) {
    assertEquals(TAG_POLICY[tag], "page");
  }
  const pageHtml = renderHtml(
    jsx(
      hsxPage(() =>
        jsx("html", {
          children: [
            jsx("head", { children: jsx("meta", { charset: "utf-8" }) }),
            jsx("body", { children: jsx("div", { children: "ok" }) }),
          ],
        })
      ).Component,
      {},
    ),
  );
  assertStringIncludes(pageHtml, '<head><meta charset="utf-8">');

  const allowedFree = ["div", "svg", "datalist"] as const;
  for (const tag of allowedFree) {
    assertEquals(TAG_POLICY[tag], "free");
    const html = renderValidPage(jsx(tag, { style: "color:red" }));
    assertStringIncludes(html, `<${tag} style="color:red">`);
  }

  const deniedTags = [
    "area",
    "base",
    "embed",
    "hgroup",
    "iframe",
    "map",
    "object",
    "param",
    "rp",
    "rt",
    "ruby",
    "track",
  ] as const;
  for (const tag of deniedTags) {
    assertEquals(TAG_POLICY[tag], "denied");
    assertThrows(
      () => renderValidPage(jsx(tag, {})),
      Error,
      `Element <${tag}> is not allowed in hsxPage`,
    );
  }

  const counts = entries.reduce(
    (acc, [, policy]) => ({
      semantic: acc.semantic + (policy === "semantic" ? 1 : 0),
      page: acc.page + (policy === "page" ? 1 : 0),
      free: acc.free + (policy === "free" ? 1 : 0),
      denied: acc.denied + (policy === "denied" ? 1 : 0),
    }),
    { semantic: 0, page: 0, free: 0, denied: 0 },
  );
  assertEquals(counts, { semantic: 37, page: 9, free: 86, denied: 12 });
});

Deno.test("zero-arg hsxPage.render forwards status and custom headers", async () => {
  const page = hsxPage(() => validPage(jsx("p", { children: "Missing" })), {
    injectHtmx: false,
    injectHtmxConfig: false,
  });

  const response = page.render({
    status: 404,
    headers: {
      "content-security-policy": "default-src 'self'",
      "cache-control": "no-store",
    },
  });

  assertEquals(response.status, 404);
  assertEquals(
    response.headers.get("content-type"),
    "text/html; charset=utf-8",
  );
  assertEquals(
    response.headers.get("content-security-policy"),
    "default-src 'self'",
  );
  assertEquals(response.headers.get("cache-control"), "no-store");
  const body = await response.text();
  assertEquals(body.startsWith("<!DOCTYPE html><html>"), true);
  assertStringIncludes(body, "<p>Missing</p>");
});

Deno.test("parameterized hsxPage renders typed props and forwards response options", async () => {
  interface LayoutProps {
    readonly title: string;
    readonly children?: Renderable;
  }

  const Layout = hsxPage<LayoutProps>(
    (props) =>
      jsx("html", {
        children: [
          jsx("head", { children: jsx("title", { children: props.title }) }),
          jsx("body", { children: props.children }),
        ],
      }),
    { injectHtmx: false, injectHtmxConfig: false },
  );

  const response = Layout.render(
    { title: "Admin", children: jsx("main", { children: "Dashboard" }) },
    { status: 201, headers: { "x-frame-options": "DENY" } },
  );

  assertEquals(response.status, 201);
  assertEquals(response.headers.get("x-frame-options"), "DENY");
  const html = await response.text();
  assertEquals(html.startsWith("<!DOCTYPE html><html>"), true);
  assertStringIncludes(html, "<title>Admin</title>");
  assertStringIncludes(html, "<main>Dashboard</main>");

  const fromComponent = renderHtml(
    Layout.Component({
      title: "Inline",
      children: jsx("p", { children: "Hello" }),
    }),
  );
  assertEquals(fromComponent.startsWith("<!DOCTYPE html><html>"), true);
  assertStringIncludes(fromComponent, "<title>Inline</title>");
  assertStringIncludes(fromComponent, "<p>Hello</p>");
});

Deno.test("parameterized hsxPage props named status are not confused with response options", async () => {
  const StatusPage = hsxPage(
    (props: { readonly status: string }) =>
      validPage(jsx("p", { children: props.status })),
    { injectHtmx: false, injectHtmxConfig: false },
  );

  const response = StatusPage.render({ status: "healthy" });
  assertEquals(response.status, 200);
  assertStringIncludes(await response.text(), "<p>healthy</p>");
});

Deno.test("default-parameter hsxPage does not misread string status or headers props as response options", async () => {
  const DefaultedPage = hsxPage<
    { readonly status?: string; readonly headers?: string }
  >(
    (props = {}) =>
      validPage(
        jsx("p", {
          children: `${props.status ?? "none"}|${props.headers ?? "none"}`,
        }),
      ),
    { injectHtmx: false, injectHtmxConfig: false },
  );

  const r1 = DefaultedPage.render({ status: "healthy" });
  assertEquals(r1.status, 200);
  assertStringIncludes(await r1.text(), "<p>healthy|none</p>");

  const r2 = DefaultedPage.render({ headers: "summary" });
  assertEquals(r2.status, 200);
  assertStringIncludes(await r2.text(), "<p>none|summary</p>");

  const ZeroArg = hsxPage(() => validPage(jsx("p", { children: "ok" })), {
    injectHtmx: false,
    injectHtmxConfig: false,
  });
  const r3 = ZeroArg.render({ status: 202, headers: [["x-a", "1"]] });
  assertEquals(r3.status, 202);
  assertEquals(r3.headers.get("x-a"), "1");

  const r4 = ZeroArg.render({ headers: new Headers({ "x-b": "2" }) });
  assertEquals(r4.status, 200);
  assertEquals(r4.headers.get("x-b"), "2");
});

Deno.test("parameterized hsxPage re-validates dynamic children unless validateOnce is true", () => {
  const Layout = hsxPage((props: { readonly children?: Renderable }) =>
    validPage(props.children)
  );

  assertEquals(
    Layout.render({ children: jsx("p", { children: "ok" }) }).status,
    200,
  );
  assertThrows(
    () =>
      Layout.render({
        children: jsx("section", { style: "color:red", children: "bad" }),
      }),
    Error,
    "cannot have inline style",
  );

  const OnceLayout = hsxPage(
    (props: { readonly children?: Renderable }) => validPage(props.children),
    { validateOnce: true },
  );
  assertEquals(
    OnceLayout.render({ children: jsx("p", { children: "ok" }) }).status,
    200,
  );
  assertEquals(
    OnceLayout.render({
      children: jsx("section", { style: "color:red", children: "skipped" }),
    }).status,
    200,
  );
});
