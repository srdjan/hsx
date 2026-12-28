// @light-fp adapter -- unit tests
import { assertEquals } from "@std/assert";
import { event, formFields, hsxComponent } from "@srdjan/hsx";
import { jsx } from "hsx/jsx-runtime";
import {
  createHsxManifest,
  findAgentSchemaMismatches,
  findShadowedBindings,
  findShadowedRoutes,
  findSuppressedStatusSwaps,
  traceHsxEvent,
} from "./mod.ts";

Deno.test("findShadowedBindings detects both conflicting binding directions without altering manifest v1", () => {
  const Item = hsxComponent("/items/:id", {
    methods: ["GET"],
    handler: (_req, params) => ({ id: params.id }),
    render: ({ id }) => jsx("p", { children: id }),
  });
  const NewItem = hsxComponent("/items/new", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("form", {}),
  });

  const sample = [{
    name: "Index",
    path: "/",
    render: () =>
      jsx("div", {
        children: [
          jsx("button", { get: NewItem.bind(), children: "New" }),
          jsx("button", { get: Item.bind({ id: "new" }), children: "Item" }),
          jsx("button", { get: Item.bind({ id: "42" }), children: "Normal" }),
        ],
      }),
  }];

  // Parameter route registered first: NewItem.bind() is shadowed by /items/:id
  const paramFirst = [Item, NewItem] as const;
  const manifestParamFirst = createHsxManifest({
    appName: "Shop",
    pages: sample,
    components: paramFirst,
  });
  assertEquals(manifestParamFirst.version, 1);
  assertEquals(manifestParamFirst.warnings, []);
  assertEquals(findShadowedBindings(manifestParamFirst, paramFirst), [{
    page: "Index",
    pagePath: "/",
    elementPath: "div > button",
    method: "GET",
    url: "/items/new",
    intendedRoute: "/items/new",
    winningRoute: "/items/:id",
  }]);

  // Literal route registered first: Item.bind({ id: "new" }) is shadowed by /items/new
  const literalFirst = [NewItem, Item] as const;
  const manifestLiteralFirst = createHsxManifest({
    appName: "Shop",
    pages: sample,
    components: literalFirst,
  });
  assertEquals(manifestLiteralFirst.warnings, []);
  assertEquals(findShadowedBindings(manifestLiteralFirst, literalFirst), [{
    page: "Index",
    pagePath: "/",
    elementPath: "div > button",
    method: "GET",
    url: "/items/new",
    intendedRoute: "/items/:id",
    winningRoute: "/items/new",
  }]);
});

Deno.test("findShadowedBindings identifies the intended route of a filtered link", () => {
  const Tab = hsxComponent("/org/:org/:tab", {
    methods: ["GET"],
    handler: () => null,
    render: () => null,
  });
  const Search = hsxComponent("/org/:org/search", {
    methods: ["GET"],
    handler: () => null,
    render: () => null,
  });
  const components = [Tab, Search];
  const filters = formFields({ q: {}, sort: {} });
  const get = filters.link(Search.bind({ org: "a+b" }), {
    q: "A+B",
    sort: "early",
  });
  const manifest = createHsxManifest({
    appName: "Teams",
    components,
    pages: [{
      name: "Home",
      path: "/",
      render: () => jsx("a", { get, children: "Search" }),
    }],
  });
  assertEquals(findShadowedBindings(manifest, components), [{
    page: "Home",
    pagePath: "/",
    elementPath: "a",
    method: "GET",
    url: "/org/a%2Bb/search?q=A%2BB&sort=early",
    intendedRoute: "/org/:org/search",
    winningRoute: "/org/:org/:tab",
  }]);
});

Deno.test("findShadowedBindings respects HTTP methods, QUERY, encoded paths, query strings, and ignores unresolved or literal URLs", () => {
  const PostItem = hsxComponent("/items/:id", {
    methods: ["POST"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  const GetNew = hsxComponent("/items/new", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  const QueryAll = hsxComponent("/search/:scope", {
    methods: ["QUERY"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  const QueryFeatured = hsxComponent("/search/featured", {
    methods: ["QUERY"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  const Unlisted = hsxComponent("/ghost/new", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  const CafeParam = hsxComponent("/café/:id", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  const CafeSpecial = hsxComponent("/café/special", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  const components = [
    PostItem,
    GetNew,
    QueryAll,
    QueryFeatured,
    CafeParam,
    CafeSpecial,
  ] as const;

  const manifest = createHsxManifest({
    appName: "Methods",
    pages: [{
      name: "Page",
      path: "/",
      render: () =>
        jsx("div", {
          children: [
            // Preceding POST /items/:id does NOT shadow GET /items/new
            jsx("button", { get: GetNew.bind(), children: "Get new" }),
            // Preceding QUERY /search/:scope DOES shadow QUERY /search/featured
            jsx("button", {
              query: QueryFeatured.bind(),
              children: "Featured",
            }),
            // Encoded non-ASCII static segment shadowed by param route
            jsx("button", { get: CafeSpecial.bind(), children: "Cafe" }),
            // Unbound literal string URL is skipped
            jsx("button", { get: "/items/new", children: "Literal" }),
            // Unresolved bound route is skipped (manifest.warnings owns it)
            jsx("button", { get: Unlisted.bind(), children: "Ghost" }),
          ],
        }),
    }],
    components,
  });

  // Also verify query strings on bound URLs are stripped before matching
  const manifestWithQuery = {
    ...manifest,
    interactions: [
      ...manifest.interactions,
      {
        id: "/:99",
        page: "Page",
        pagePath: "/",
        tag: "button",
        elementPath: "div > button",
        method: "QUERY" as const,
        sourceAttr: "query",
        url: "/search/featured?limit=10#top",
        routePath: "/search/featured",
      },
    ],
  };

  assertEquals(findShadowedBindings(manifestWithQuery, components), [
    {
      page: "Page",
      pagePath: "/",
      elementPath: "div > button",
      method: "QUERY",
      url: "/search/featured",
      intendedRoute: "/search/featured",
      winningRoute: "/search/:scope",
    },
    {
      page: "Page",
      pagePath: "/",
      elementPath: "div > button",
      method: "GET",
      url: "/caf%C3%A9/special",
      intendedRoute: "/café/special",
      winningRoute: "/café/:id",
    },
    {
      page: "Page",
      pagePath: "/",
      elementPath: "div > button",
      method: "QUERY",
      url: "/search/featured?limit=10#top",
      intendedRoute: "/search/featured",
      winningRoute: "/search/:scope",
    },
  ]);
});

Deno.test("findAgentSchemaMismatches flags missing required path params and invalid path param types", () => {
  const MissingRequired = hsxComponent("/todos/:id/toggle", {
    methods: ["POST"],
    agentName: "toggle_todo",
    describe: "Toggle a todo.",
    input: {
      schema: {
        type: "object",
        properties: { id: { type: "string" } },
      },
    },
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  const WrongType = hsxComponent("/orgs/:org/items/:id", {
    methods: ["POST"],
    agentName: "update_item",
    describe: "Update item.",
    input: {
      schema: {
        type: "object",
        properties: {
          org: { type: "boolean" },
          id: { type: ["string", "null"] },
        },
        required: ["org", "id"],
      },
    },
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  const ValidTool = hsxComponent("/users/:id/posts/:postId", {
    methods: ["POST"],
    agentName: "edit_post",
    describe: "Edit post.",
    input: {
      schema: {
        type: "object",
        properties: {
          id: { type: "integer" },
          postId: { type: ["string", "number"] },
        },
        required: ["id", "postId"],
      },
    },
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  const NonAgent = hsxComponent("/plain/:id", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  const UntypedAndEmptyProps = hsxComponent("/raw/:id", {
    methods: ["POST"],
    agentName: "raw_item",
    describe: "Raw schema edge cases.",
    input: {
      schema: {
        type: "object",
        properties: { id: { type: [] } },
        required: ["id"],
      },
    },
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  const NoProperties = hsxComponent("/bare/:id", {
    methods: ["POST"],
    agentName: "bare_item",
    describe: "No properties object.",
    input: {
      schema: {
        type: "object",
        required: ["id"],
      },
    },
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  const NonRecordProperty = hsxComponent("/weird/:id", {
    methods: ["POST"],
    agentName: "weird_item",
    describe: "Non-record property.",
    input: {
      schema: {
        type: "object",
        properties: { id: true },
        required: ["id"],
      },
    },
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  assertEquals(
    findAgentSchemaMismatches([
      MissingRequired,
      WrongType,
      ValidTool,
      NonAgent,
      UntypedAndEmptyProps,
      NoProperties,
      NonRecordProperty,
    ]),
    [
      {
        tag: "missing_required_path_param",
        tool: "toggle_todo",
        route: "/todos/:id/toggle",
        param: "id",
        message:
          'Agent tool "toggle_todo" schema does not require path parameter "id" of "/todos/:id/toggle".',
      },
      {
        tag: "invalid_path_param_type",
        tool: "update_item",
        route: "/orgs/:org/items/:id",
        param: "org",
        actualType: "boolean",
        message:
          'Agent tool "update_item" path parameter "org" must be string, number, or integer (found "boolean").',
      },
      {
        tag: "invalid_path_param_type",
        tool: "update_item",
        route: "/orgs/:org/items/:id",
        param: "id",
        actualType: "string | null",
        message:
          'Agent tool "update_item" path parameter "id" must be string, number, or integer (found "string | null").',
      },
    ],
  );
});

Deno.test("findShadowedRoutes reports full shadow when parameterized route precedes static route on shared method", () => {
  const Item = hsxComponent("/items/:id", {
    methods: ["GET"],
    handler: (_req, params) => ({ id: params.id }),
    render: ({ id }) => jsx("p", { children: id }),
  });
  const NewItem = hsxComponent("/items/new", {
    methods: ["GET"],
    agentName: "new_item",
    describe: "Open the new item form.",
    input: { schema: { type: "object", properties: {} } },
    handler: () => ({}),
    render: () => jsx("form", {}),
  });

  assertEquals(findShadowedRoutes([Item, NewItem]), [{
    kind: "full",
    method: "GET",
    intendedRoute: "/items/new",
    winningRoute: "/items/:id",
    agentCallable: true,
    tool: "new_item",
  }]);
});

Deno.test("findShadowedRoutes distinguishes partial overlap when static route precedes parameterized route", () => {
  const NewItem = hsxComponent("/items/new", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("form", {}),
  });
  const Item = hsxComponent("/items/:id", {
    methods: ["GET"],
    agentName: "get_item",
    describe: "Fetch an item by id.",
    input: {
      schema: {
        type: "object",
        properties: { id: { type: "string" } },
        required: ["id"],
      },
    },
    handler: (_req, params) => ({ id: params.id }),
    render: ({ id }) => jsx("p", { children: id }),
  });

  const findings = findShadowedRoutes([NewItem, Item]);
  assertEquals(findings, [{
    kind: "partial",
    method: "GET",
    intendedRoute: "/items/:id",
    winningRoute: "/items/new",
    agentCallable: true,
    tool: "get_item",
  }]);
  assertEquals(findings.filter((entry) => entry.kind === "full"), []);
});

Deno.test("findShadowedRoutes detects duplicate distinct components and percent-encoded static equivalence", () => {
  const CafeRaw = hsxComponent("/café", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  const CafeEncoded = hsxComponent("/caf%C3%A9", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  assertEquals(findShadowedRoutes([CafeRaw, CafeEncoded]), [{
    kind: "full",
    method: "GET",
    intendedRoute: "/caf%C3%A9",
    winningRoute: "/café",
    agentCallable: false,
  }]);

  const MultiByteRaw = hsxComponent("/€😀", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  const MultiByteEncoded = hsxComponent("/%E2%82%AC%F0%9F%98%80", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  assertEquals(findShadowedRoutes([MultiByteRaw, MultiByteEncoded]), [{
    kind: "full",
    method: "GET",
    intendedRoute: "/%E2%82%AC%F0%9F%98%80",
    winningRoute: "/€😀",
    agentCallable: false,
  }]);

  const PostItem = hsxComponent("/items/:id", {
    methods: ["POST"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  const GetNew = hsxComponent("/items/new", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  assertEquals(findShadowedRoutes([PostItem, GetNew]), []);

  const ShortRoute = hsxComponent("/items/:id", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  const LongRoute = hsxComponent("/items/new/details", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  assertEquals(findShadowedRoutes([ShortRoute, LongRoute]), []);

  const AlphaRoute = hsxComponent("/items/alpha", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  const BetaRoute = hsxComponent("/items/beta", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  assertEquals(findShadowedRoutes([AlphaRoute, BetaRoute]), []);
});

Deno.test("findShadowedRoutes treats empty static segments as disjoint from route params", () => {
  const Root = hsxComponent("/", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  const RootClone = hsxComponent("/", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("main", {}),
  });
  const Slug = hsxComponent("/:slug", {
    methods: ["GET"],
    handler: (_req, params) => ({ slug: params.slug }),
    render: ({ slug }) => jsx("p", { children: slug }),
  });
  const ItemById = hsxComponent("/items/:id", {
    methods: ["GET"],
    handler: (_req, params) => ({ id: params.id }),
    render: ({ id }) => jsx("p", { children: id }),
  });
  const ItemsTrailingSlash = hsxComponent("/items/", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });

  assertEquals(findShadowedRoutes([Slug, Root]), []);
  assertEquals(findShadowedRoutes([Root, Slug]), []);
  assertEquals(findShadowedRoutes([ItemById, ItemsTrailingSlash]), []);
  assertEquals(findShadowedRoutes([Root, RootClone]), [{
    kind: "full",
    method: "GET",
    intendedRoute: "/",
    winningRoute: "/",
    agentCallable: false,
  }]);
});

Deno.test("findShadowedRoutes flags non-agent dead HTTP routes with agentCallable false", () => {
  const DocSlug = hsxComponent("/docs/:slug", {
    methods: ["GET"],
    handler: (_req, params) => ({ slug: params.slug }),
    render: ({ slug }) => jsx("p", { children: slug }),
  });
  const DocAbout = hsxComponent("/docs/about", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("p", {}),
  });

  const findings = findShadowedRoutes([DocSlug, DocAbout]);
  assertEquals(findings.length, 1);
  assertEquals(findings[0].agentCallable, false);
  assertEquals(findings[0].tool, undefined);
  assertEquals(findings, [{
    kind: "full",
    method: "GET",
    intendedRoute: "/docs/about",
    winningRoute: "/docs/:slug",
    agentCallable: false,
  }]);
});

Deno.test("findShadowedRoutes prefers the first full winner over partials and checks agent.method", () => {
  const StaticItem = hsxComponent("/items/new", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("div", {}),
  });
  const FirstParam = hsxComponent("/items/:first", {
    methods: ["GET"],
    handler: (_req, params) => ({ first: params.first }),
    render: () => jsx("div", {}),
  });
  const SecondParam = hsxComponent("/items/:second", {
    methods: ["GET", "POST"],
    agentName: "create_item",
    describe: "Create item.",
    input: {
      schema: {
        type: "object",
        properties: { second: { type: "string" } },
        required: ["second"],
      },
    },
    handler: (_req, params) => ({ second: params.second }),
    render: () => jsx("div", {}),
  });

  // On GET, agent.method is POST so agentCallable is false and FirstParam wins over StaticItem (partial)
  const findings = findShadowedRoutes([StaticItem, FirstParam, SecondParam]);
  assertEquals(findings, [
    {
      kind: "partial",
      method: "GET",
      intendedRoute: "/items/:first",
      winningRoute: "/items/new",
      agentCallable: false,
    },
    {
      kind: "full",
      method: "GET",
      intendedRoute: "/items/:second",
      winningRoute: "/items/:first",
      agentCallable: false,
    },
  ]);
});

Deno.test("findSuppressedStatusSwaps flags exact noSwap matches without flagging narrower codes", () => {
  const manifest = createHsxManifest({
    appName: "Errors",
    pages: [{
      name: "Form",
      path: "/form",
      render: () =>
        jsx("div", {
          children: [
            jsx("form", {
              post: "/submit",
              statusSwap: {
                "422": "target:#e",
                "42x": "target:#e",
                "4xx": "target:#e",
              },
            }),
            jsx("button", { get: "/plain", children: "Plain" }),
          ],
        }),
    }],
    components: [],
  });

  // Under default DEFAULT_NO_SWAP ([204, 304, "4xx", "5xx"]), only "4xx" matches.
  assertEquals(findSuppressedStatusSwaps(manifest), [{
    page: "Form",
    pagePath: "/form",
    elementPath: "div > form",
    statusKey: "4xx",
    swapSpec: "target:#e",
    message:
      'statusSwap key "4xx" is suppressed by noSwap ([204, 304, 4xx, 5xx]) and will never fire.',
  }]);

  // Under [204, 304], none of the 4xx/42x/422 keys are suppressed.
  assertEquals(findSuppressedStatusSwaps(manifest, [204, 304]), []);

  // Numeric noSwap entries match string statusSwap keys, and non-record /
  // non-string statusSwap values are ignored safely.
  const malformedManifest = {
    ...manifest,
    interactions: [
      ...manifest.interactions,
      {
        id: "/form:10",
        page: "Form",
        pagePath: "/form",
        tag: "div",
        elementPath: "div > div",
        attrs: { statusSwap: "swap:none" },
      },
      {
        id: "/form:11",
        page: "Form",
        pagePath: "/form",
        tag: "div",
        elementPath: "div > div",
        attrs: { statusSwap: { "204": 123, "422": "target:#e" } },
      },
    ],
  };
  assertEquals(findSuppressedStatusSwaps(malformedManifest, [204, 422]), [
    {
      page: "Form",
      pagePath: "/form",
      elementPath: "div > form",
      statusKey: "422",
      swapSpec: "target:#e",
      message:
        'statusSwap key "422" is suppressed by noSwap ([204, 422]) and will never fire.',
    },
    {
      page: "Form",
      pagePath: "/form",
      elementPath: "div > div",
      statusKey: "422",
      swapSpec: "target:#e",
      message:
        'statusSwap key "422" is suppressed by noSwap ([204, 422]) and will never fire.',
    },
  ]);
});

Deno.test("traceHsxEvent connects emitters, listeners, simple from:body triggers, complex triggers, and declared .events", () => {
  const filterChanged = event<{ filter: "all" | "active" | "done" }>(
    "filter-changed",
  );
  const toast = event<{ message: string }>("toast");

  const Stats = hsxComponent("/stats", {
    methods: ["GET"],
    consumes: [filterChanged],
    handler: () => ({}),
    render: () => jsx("span", { children: "Stats" }),
  });

  const Publisher = hsxComponent("/publisher", {
    methods: ["POST"],
    emits: [filterChanged],
    handler: () => ({}),
    render: () => jsx("span", { children: "Pub" }),
  });

  const Unrelated = hsxComponent("/unrelated", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => jsx("span", { children: "Other" }),
  });

  const manifest = createHsxManifest({
    appName: "EventBus",
    pages: [{
      name: "Home",
      path: "/",
      render: () =>
        jsx("main", {
          children: [
            jsx("div", {
              on: filterChanged,
              act: "set-attr data-active=$detail.filter",
              children: [
                jsx("button", { emit: filterChanged, children: "All" }),
                jsx("button", { emit: filterChanged, children: "Active" }),
                jsx("button", { emit: filterChanged, children: "Done" }),
              ],
            }),
            jsx("ul", {
              id: "todo-list",
              on: `${toast}\t${filterChanged}\nother`,
              act: "set-attr data-filter=$detail.filter",
            }),
            jsx("div", {
              get: Stats.bind(),
              trigger: "filter-changed from:body",
              target: "#stats",
            }),
            jsx("div", {
              get: "/debounced",
              trigger: "filter-changed delay:200ms, click",
            }),
            jsx("div", {
              get: "/comma-separated",
              trigger: "filter-changed, click",
            }),
            jsx("div", {
              get: "/padded",
              trigger: " filter-changed from:body ",
            }),
            jsx("div", {
              get: "/prefix-only",
              trigger: "filter-changed-extra from:body",
            }),
            jsx("button", { emit: toast, children: "Toast" }),
          ],
        }),
    }],
    components: [Stats, Publisher, Unrelated],
  });

  const trace = traceHsxEvent("filter-changed", manifest, [
    Stats,
    Publisher,
    Unrelated,
  ]);

  assertEquals(trace.event, "filter-changed");
  assertEquals(trace.emitters.length, 3);
  assertEquals(
    trace.emitters.every((item) => item.attrs?.emit === "filter-changed"),
    true,
  );
  assertEquals(trace.listeners.length, 2);
  assertEquals(
    trace.listeners.map((item) => item.tag),
    ["div", "ul"],
  );
  assertEquals(trace.htmxTriggers.length, 1);
  assertEquals(
    trace.htmxTriggers[0].trigger,
    "filter-changed from:body",
  );
  assertEquals(
    trace.unanalysedTriggers.map((item) => item.trigger),
    [
      "filter-changed delay:200ms, click",
      "filter-changed, click",
      " filter-changed from:body ",
    ],
  );
  assertEquals(trace.declaredEmitters, ["/publisher"]);
  assertEquals(trace.declaredConsumers, ["/stats"]);

  // Default components argument and non-string attrs edge cases
  const bareTrace = traceHsxEvent("filter-changed", {
    ...manifest,
    interactions: [
      {
        id: "/:90",
        page: "Home",
        pagePath: "/",
        tag: "div",
        elementPath: "div",
        attrs: { on: 42 },
      },
      {
        id: "/:91",
        page: "Home",
        pagePath: "/",
        tag: "div",
        elementPath: "div",
      },
    ],
  });
  assertEquals(bareTrace, {
    event: "filter-changed",
    emitters: [],
    listeners: [],
    htmxTriggers: [],
    unanalysedTriggers: [],
    declaredEmitters: [],
    declaredConsumers: [],
  });
});
