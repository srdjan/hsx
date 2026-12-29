/**
 * Tests for HSX Lens manifest extraction and workbench routes.
 */

import {
  assert,
  assertEquals,
  assertExists,
  assertStringIncludes,
} from "@std/assert";
import { hsxComponent, id, route } from "@srdjan/hsx";
import { jsx } from "hsx/jsx-runtime";
import { createHsxLens, createHsxManifest } from "./mod.ts";

const ids = {
  results: id("results"),
  spinner: id("spinner"),
};

const SearchRoute = route("/search");

function samplePage() {
  return jsx("html", {
    children: [
      jsx("head", { children: jsx("title", { children: "Search" }) }),
      jsx("body", {
        children: jsx("main", {
          children: [
            jsx("form", {
              id: "search-form",
              get: SearchRoute.bind(),
              target: ids.results,
              swap: "outerHTML",
              trigger: "change",
              indicator: ids.spinner,
              vals: { q: "milk" },
              children: jsx("input", { name: "q" }),
            }),
            jsx("div", { id: "results", children: "Results" }),
            jsx("span", { id: "spinner", children: "Loading" }),
            jsx("ul", {
              id: "todo-list",
              swapOob: "true",
              children: jsx("li", { children: "One" }),
            }),
          ],
        }),
      }),
    ],
  });
}

Deno.test("createHsxManifest extracts interactions and targets from page samples", () => {
  const manifest = createHsxManifest({
    appName: "Search App",
    pages: [{ name: "Home", path: "/", render: samplePage }],
  });

  assertEquals(manifest.version, 1);
  assertEquals(manifest.pages, [{ name: "Home", path: "/" }]);
  assertEquals(manifest.targets.map((target) => target.selector), [
    "#search-form",
    "#results",
    "#spinner",
    "#todo-list",
  ]);

  const search = manifest.interactions.find((entry) =>
    entry.sourceAttr === "get"
  );
  assertExists(search);
  assertEquals(search.method, "GET");
  assertEquals(search.url, "/search");
  assertEquals(search.routePath, "/search");
  assertEquals(search.target, "#results");
  assertEquals(search.swap, "outerHTML");
  assertEquals(search.trigger, "change");
  assertEquals(search.indicator, "#spinner");
  assertEquals(search.vals, { q: "milk" });

  const oob = manifest.interactions.find((entry) => entry.swapOob === "true");
  assertExists(oob);
  assertEquals(oob.tag, "ul");
  assertEquals(manifest.warnings, []);
});

Deno.test("createHsxManifest warns when simple id targets are missing", () => {
  const manifest = createHsxManifest({
    appName: "Broken App",
    pages: [{
      name: "Home",
      path: "/",
      render: () =>
        jsx("html", {
          children: [
            jsx("head", { children: jsx("title", { children: "Broken" }) }),
            jsx("body", {
              children: jsx("button", {
                post: "/save",
                target: "#missing",
                children: "Save",
              }),
            }),
          ],
        }),
    }],
  });

  assertEquals(manifest.warnings.length, 1);
  assertEquals(manifest.warnings[0].tag, "missing_target");
  if (manifest.warnings[0].tag === "missing_target") {
    assertEquals(manifest.warnings[0].selector, "#missing");
    assertEquals(manifest.warnings[0].attr, "target");
  }
});

Deno.test("target and indicator lookup is isolated to each page sample", () => {
  const manifest = createHsxManifest({
    appName: "Two views at one URL",
    pages: [
      {
        name: "Missing locally",
        path: "/shared",
        render: () =>
          jsx("button", {
            post: "/save",
            target: "#result",
            indicator: "#spinner",
            children: "Save",
          }),
      },
      {
        name: "Defines the same ids elsewhere",
        path: "/shared",
        render: () => [
          jsx("div", { id: "result" }),
          jsx("span", { id: "spinner" }),
        ],
      },
    ],
  });

  assertEquals(
    manifest.warnings.map((warning) =>
      warning.tag === "missing_target"
        ? [warning.page, warning.attr, warning.selector]
        : [warning.tag]
    ),
    [
      ["Missing locally", "target", "#result"],
      ["Missing locally", "indicator", "#spinner"],
    ],
  );
});

Deno.test("response-side select does not require an element in the current page", () => {
  const manifest = createHsxManifest({
    appName: "Response selection",
    pages: [{
      name: "Home",
      path: "/",
      render: () =>
        jsx("button", {
          get: "/fragment",
          select: "#response-fragment",
          children: "Load",
        }),
    }],
  });

  assertEquals(manifest.warnings, []);
});

Deno.test("createHsxManifest mirrors agent metadata and warns on duplicates", () => {
  const schema = { type: "object", properties: {} } as const;
  const first = hsxComponent("/todos", {
    methods: ["POST"],
    agentName: "dup_tool",
    describe: "Add a todo.",
    input: { schema },
    handler: () => ({}),
    render: () => jsx("ul", {}),
  });
  const second = hsxComponent("/todos", {
    methods: ["POST"],
    agentName: "dup_tool",
    describe: "Also add a todo.",
    input: { schema },
    handler: () => ({}),
    render: () => jsx("ul", {}),
  });

  const manifest = createHsxManifest({
    appName: "Todos",
    components: [first, second],
  });

  assertEquals(manifest.components[0].agent?.name, "dup_tool");
  assertEquals(manifest.components[0].agent?.method, "POST");
  assertEquals(manifest.components[0].agent?.schema, schema);
  assertEquals(
    manifest.warnings.map((warning) => warning.tag),
    ["duplicate_component_route", "duplicate_agent_tool"],
  );
});

Deno.test("createHsxManifest includes widget metadata without rendering widgets", () => {
  const manifest = createHsxManifest({
    appName: "Widget App",
    widgets: [{
      tag: "hsx-status",
      description: "Shows status.",
      schema: { type: "object" },
      category: "display",
      shadow: "open",
      observed: ["label"],
    }],
  });

  assertEquals(manifest.widgets, [{
    tag: "hsx-status",
    description: "Shows status.",
    schema: { type: "object" },
    category: "display",
    shadow: "open",
    observed: ["label"],
  }]);
});

Deno.test("createHsxLens serves the workbench and manifest JSON", async () => {
  const lens = createHsxLens({
    appName: "Search App",
    pages: [{ name: "Home", path: "/", render: samplePage }],
  });

  const page = lens.handle(new Request("http://localhost/__hsx"));
  assertExists(page);
  assertEquals(page.status, 200);
  const html = await page.text();
  // Without a doctype the browser lays the page out in quirks mode.
  assert(html.startsWith("<!DOCTYPE html>"));
  assertStringIncludes(html, "HSX Lens");
  assertStringIncludes(html, "Search App");
  assertStringIncludes(html, "Manifest JSON");

  const json = lens.handle(new Request("http://localhost/__hsx/manifest.json"));
  assertExists(json);
  assertEquals(
    json.headers.get("content-type"),
    "application/json; charset=utf-8",
  );
  const body = await json.json();
  assertEquals(body.appName, "Search App");
  assertEquals(body.version, 1);

  assertEquals(lens.handle(new Request("http://localhost/elsewhere")), null);
});

// The manifest is what an agent reads to discover the app's interactions, so a
// verb missing from VERB_ATTRS makes that interaction invisible rather than
// wrong. HTMX 4 added QUERY, and hsx-normalize emits hx-query for it.
Deno.test("createHsxManifest records a query interaction", () => {
  const manifest = createHsxManifest({
    appName: "Search demo",
    pages: [
      {
        name: "Search",
        path: "/",
        render: () =>
          jsx("button", {
            query: "/search",
            target: id("results"),
            children: "Search",
          }),
      },
    ],
  });

  const found = manifest.interactions.find((entry) =>
    entry.sourceAttr === "query"
  );
  assertExists(found);
  assertEquals(found.method, "QUERY");
  assertEquals(found.url, "/search");
});

Deno.test("manifest records bus, inherited, and other HSX attributes", () => {
  const manifest = createHsxManifest({
    appName: "Attributes",
    pages: [{
      name: "Home",
      path: "/",
      render: () =>
        jsx("div", {
          targetInherited: "#list",
          children: [
            jsx("button", { emit: "saved", emitDetail: { id: 7 } }),
            jsx("p", { on: "saved", act: "set-text $detail.id" }),
            jsx("a", { href: "/next", behavior: "boost", class: "nav" }),
            jsx("form", {
              post: "/save",
              target: "#list",
              statusSwap: { "422": "target:#errors" },
            }),
            jsx("p", { class: "plain" }),
          ],
        }),
    }],
  });

  assertEquals(
    manifest.interactions.map(({ tag, target, attrs }) => ({
      tag,
      target,
      attrs,
    })),
    [
      { tag: "div", target: undefined, attrs: { targetInherited: "#list" } },
      {
        tag: "button",
        target: undefined,
        attrs: { emit: "saved", emitDetail: { id: 7 } },
      },
      {
        tag: "p",
        target: undefined,
        attrs: { on: "saved", act: "set-text $detail.id" },
      },
      { tag: "a", target: undefined, attrs: { behavior: "boost" } },
      {
        tag: "form",
        target: "#list",
        attrs: { statusSwap: { "422": "target:#errors" } },
      },
    ],
  );
});

Deno.test("manifest warns when no listed component handles a bound route", () => {
  const page = {
    name: "Home",
    path: "/",
    render: () =>
      jsx("main", {
        children: [
          jsx("button", { get: route("/items/:id").bind({ id: "7" }) }),
          jsx("button", { delete: route("/items/:id").bind({ id: "7" }) }),
          jsx("button", { get: route("/missing").bind() }),
          jsx("button", { get: "/elsewhere" }),
        ],
      }),
  };
  const manifest = createHsxManifest({
    appName: "Routes",
    pages: [page],
    components: [
      { path: "/items/:id", methods: ["GET"] },
      { path: "/items/:id", methods: ["GET"] },
    ],
  });

  assertEquals(manifest.warnings, [{
    tag: "unresolved_route",
    page: "Home",
    pagePath: "/",
    elementPath: "main > button",
    routePath: "/items/:id",
    message: "No listed component handles DELETE /items/:id.",
  }, {
    tag: "unresolved_route",
    page: "Home",
    pagePath: "/",
    elementPath: "main > button",
    routePath: "/missing",
    message: "No listed component handles GET /missing.",
  }, {
    tag: "duplicate_component_route",
    route: "GET /items/:id",
    message: "Duplicate component route: GET /items/:id",
  }]);
  assertEquals(
    createHsxManifest({ appName: "Routes", pages: [page] }).warnings,
    [],
  );
});

Deno.test("manifest contains safe render warnings and optional metadata", () => {
  const manifest = createHsxManifest({
    appName: "Boundary cases",
    pages: [
      {
        name: "Broken",
        path: "/broken",
        description: "A page that cannot render.",
        render: () => {
          throw "render failed";
        },
      },
      {
        name: "Selectors",
        path: "/selectors",
        render: () =>
          jsx("div", {
            children: [
              jsx("button", {
                post: "/submit",
                target: ".result",
                indicator: "#present",
                pushUrl: true,
                vals: ["not", "a", "record"],
                headers: { accept: "text/html" },
              }),
              jsx("span", { id: "present" }),
            ],
          }),
      },
    ],
    components: [{ path: "/plain", methods: ["GET"] }],
    widgets: [{ tag: "boundary-widget" }],
  });

  assertEquals(manifest.pages[0].description, "A page that cannot render.");
  assertEquals(manifest.components, [{ path: "/plain", methods: ["GET"] }]);
  assertEquals(manifest.widgets, [{ tag: "boundary-widget" }]);
  assertEquals(manifest.interactions[0].url, "/submit");
  assertEquals(manifest.interactions[0].pushUrl, "true");
  assertEquals(manifest.interactions[0].vals, undefined);
  assertEquals(manifest.interactions[0].headers, { accept: "text/html" });
  assertEquals(manifest.warnings, [{
    tag: "page_render_error",
    page: "Broken",
    pagePath: "/broken",
    message: "render failed",
  }]);
});

Deno.test("workbench covers empty, agent, warning, and normalized base paths", async () => {
  const component = hsxComponent("/save", {
    methods: ["POST"],
    describe: "Save the item.",
    input: { schema: { type: "object", properties: {} } },
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  const lens = createHsxLens({
    appName: "Boundary workbench",
    basePath: "inspect///",
    pages: [{
      name: "Missing target",
      path: "/",
      render: () => jsx("button", { post: "/save", target: "#missing" }),
    }],
    components: [component],
  });

  const page = lens.handle(new Request("http://localhost/inspect"));
  assertExists(page);
  const html = await page.text();
  assertStringIncludes(html, "post_save");
  assertStringIncludes(html, "missing_target");
  assertStringIncludes(html, "/inspect/manifest.json");

  const bus = createHsxLens({
    appName: "Bus",
    pages: [{
      name: "Home",
      path: "/",
      render: () => jsx("button", { emit: "saved", emitDetail: { id: 7 } }),
    }],
  }).handle(new Request("http://localhost/__hsx"));
  assertExists(bus);
  const busHtml = await bus.text();
  assertStringIncludes(busHtml, "emit=saved");
  assertStringIncludes(busHtml, "emitDetail={&quot;id&quot;:7}");
  assertEquals(busHtml.includes("(no route)"), false);

  const empty = createHsxLens({ appName: "Empty" });
  const emptyPage = empty.handle(new Request("http://localhost/__hsx/"));
  assertExists(emptyPage);
  const emptyHtml = await emptyPage.text();
  assertStringIncludes(emptyHtml, "No HSX interactions found in samples.");
  assertStringIncludes(emptyHtml, "No warnings.");
});

Deno.test("workbench mounted at root basePath serves / and /manifest.json without double slashes", async () => {
  const lens = createHsxLens({
    appName: "Root Lens",
    basePath: "/",
  });

  const rootRes = lens.handle(new Request("http://localhost/"));
  assertExists(rootRes);
  assertEquals(rootRes.status, 200);
  const rootHtml = await rootRes.text();
  assertStringIncludes(rootHtml, 'href="/manifest.json"');
  assertEquals(rootHtml.includes("//manifest.json"), false);

  const jsonRes = lens.handle(new Request("http://localhost/manifest.json"));
  assertExists(jsonRes);
  assertEquals(jsonRes.status, 200);
  assertEquals((await jsonRes.json()).appName, "Root Lens");

  assertEquals(lens.handle(new Request("http://localhost/other")), null);
});

Deno.test("createHsxLens keeps default workbench HTML unchanged when diagnostics is omitted", async () => {
  const options = {
    appName: "Default Lens",
    pages: [{ name: "Home", path: "/", render: samplePage }],
  };
  const omittedLens = createHsxLens(options);
  const falseLens = createHsxLens({ ...options, diagnostics: false });

  const omittedRes = omittedLens.handle(new Request("http://localhost/__hsx"));
  const falseRes = falseLens.handle(new Request("http://localhost/__hsx"));
  assertExists(omittedRes);
  assertExists(falseRes);

  const omittedHtml = await omittedRes.text();
  const falseHtml = await falseRes.text();
  assertEquals(omittedHtml.includes("Static Checks"), false);
  assertEquals(omittedHtml.includes("No agent-callable components."), false);
  assertEquals(falseHtml, omittedHtml);

  const jsonRes = omittedLens.handle(
    new Request("http://localhost/__hsx/manifest.json"),
  );
  assertExists(jsonRes);
  const manifestJson = await jsonRes.json();
  assertEquals(manifestJson.version, 1);
  assertEquals("diagnostics" in manifestJson, false);
});

Deno.test("createHsxLens with diagnostics true renders shadowed routes, schema mismatches, Agent Tools empty state, and unavailable notice for metadata-only components", async () => {
  const ItemByIdRoute = route("/items/:id");
  const NewItemRoute = route("/items/new");
  const dynamicFirst = hsxComponent("/items/:id", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  const staticSecond = hsxComponent("/items/new", {
    methods: ["GET"],
    agentName: "new_item",
    describe: "Open new item form.",
    input: { schema: { type: "object", properties: {} } },
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  const mismatchedAgent = hsxComponent("/orders/:orderId", {
    methods: ["POST"],
    agentName: "update_order",
    describe: "Update an order.",
    input: { schema: { type: "object", properties: {} } },
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  const partialFirst = hsxComponent("/docs/:section/edit", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  const partialSecond = hsxComponent("/docs/intro/:tab", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  const realLens = createHsxLens({
    appName: "Diagnostics Real",
    diagnostics: true,
    pages: [{
      name: "Home",
      path: "/",
      render: () =>
        jsx("main", {
          children: [
            jsx("a", { get: NewItemRoute.bind(), children: "New" }),
            jsx("a", { get: ItemByIdRoute.bind({ id: "42" }), children: "42" }),
          ],
        }),
    }],
    components: [
      dynamicFirst,
      staticSecond,
      mismatchedAgent,
      partialFirst,
      partialSecond,
    ],
  });

  const realRes = realLens.handle(new Request("http://localhost/__hsx"));
  assertExists(realRes);
  const realHtml = await realRes.text();
  assertStringIncludes(realHtml, "Static Checks");
  assertStringIncludes(realHtml, "shadowed_route");
  assertStringIncludes(realHtml, "partially_shadowed_route");
  assertStringIncludes(realHtml, "/items/new");
  assertStringIncludes(realHtml, "/items/:id");
  assertStringIncludes(realHtml, "new_item");
  assertStringIncludes(realHtml, "shadowed_binding");
  assertStringIncludes(realHtml, "missing_required_path_param");
  assertStringIncludes(realHtml, "orderId");
  assertEquals(realHtml.includes("No agent-callable components."), false);
  assertEquals(realHtml.includes("<script"), false);
  assertEquals(realLens.manifest.version, 1);

  const metaLens = createHsxLens({
    appName: "Diagnostics Meta",
    diagnostics: true,
    components: [{ path: "/items/:id", methods: ["GET"] }],
  });

  const metaRes = metaLens.handle(new Request("http://localhost/__hsx"));
  assertExists(metaRes);
  const metaHtml = await metaRes.text();
  assertStringIncludes(metaHtml, "Static Checks");
  assertStringIncludes(
    metaHtml,
    "Bound interaction check unavailable (metadata-only components)",
  );
  assertEquals(metaHtml.includes("No static check issues."), false);
  assertStringIncludes(metaHtml, "No agent-callable components.");
  assertEquals(metaHtml.includes("<script"), false);
});

Deno.test("createHsxLens with diagnostics true renders clean state and empty component list cleanly", async () => {
  const cleanAgent = hsxComponent("/health/:zone", {
    methods: ["GET"],
    agentName: "check_health",
    describe: "Check zone health.",
    input: {
      schema: {
        type: "object",
        required: ["zone"],
        properties: { zone: { type: "string" } },
      },
    },
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  const cleanLens = createHsxLens({
    appName: "Diagnostics Clean",
    diagnostics: true,
    components: [cleanAgent],
  });
  const cleanRes = cleanLens.handle(new Request("http://localhost/__hsx"));
  assertExists(cleanRes);
  const cleanHtml = await cleanRes.text();
  assertStringIncludes(cleanHtml, "Static Checks");
  assertStringIncludes(cleanHtml, "No static check issues.");
  assertStringIncludes(cleanHtml, "check_health");
  assertEquals(cleanHtml.includes("<script"), false);

  const emptyLens = createHsxLens({
    appName: "Diagnostics Empty",
    diagnostics: true,
  });
  const emptyRes = emptyLens.handle(new Request("http://localhost/__hsx"));
  assertExists(emptyRes);
  const emptyHtml = await emptyRes.text();
  assertStringIncludes(emptyHtml, "Static Checks");
  assertStringIncludes(emptyHtml, "No static check issues.");
  assertStringIncludes(emptyHtml, "No agent-callable components.");
  assertEquals(emptyHtml.includes("<script"), false);
});

Deno.test("the manifest names a missing target only for a selector of one ID", () => {
  const warningsFor = (target: string) =>
    createHsxManifest({
      appName: "Shop",
      pages: [{
        name: "Shop",
        path: "/",
        render: () =>
          jsx("main", {
            children: [
              jsx("section", { id: "card", class: "active" }),
              jsx("section", { id: "größe" }),
              jsx("form", { get: "/cards", target }),
            ],
          }),
      }],
    }).warnings.map((warning) => warning.tag);

  for (const present of ["#card", "#card.active", "#größe"]) {
    assertEquals(warningsFor(present), [], present);
  }
  for (const missing of ["#gone", "#_gone", "#-gone", "#größer"]) {
    assertEquals(warningsFor(missing), ["missing_target"], missing);
  }
});
