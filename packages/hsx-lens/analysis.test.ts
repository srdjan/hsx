// @light-fp adapter -- unit tests
import { assertEquals } from "@std/assert";
import { hsxComponent } from "@srdjan/hsx";
import { jsx } from "hsx/jsx-runtime";
import {
  createHsxManifest,
  findAgentSchemaMismatches,
  findShadowedBindings,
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
