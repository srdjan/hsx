# AGENTS.md

This file provides guidance to coding agents that work in this repository.
Claude Code reads it through `CLAUDE.md`.

## What is HSX?

HSX is an SSR-only JSX/TSX renderer for Deno that treats HTMX-style interactions
as native HTML attributes. It compiles `get`, `post`, `target`, `swap`,
`trigger`, `vals`, `headers` attributes to `hx-*` attributes on the server. The
browser never sees HSX attributes, only standard HTML with HTMX.

## Commands

```bash
# Run tests
deno task test               # Run all unit tests
deno task test:examples      # Run each example in Chrome (needs Google Chrome)
deno task test:bun           # Run the core tests in Bun (needs Bun)

# Type check
deno task check              # Type check all packages

# Lint, with the Light FP baseline check
deno task lint

# Full gate: run before each commit
deno task quality

# Run examples
deno task examples           # All examples on one page, port 8000
deno task dev                # The same page, and it follows each edit
deno task example:todos      # Todos example on port 8000
deno task example:hsx-components  # HSX Components example

# Run any server file directly
deno run --allow-net examples/todos/server.tsx
```

**Light FP lint:** `deno.json` pins the version of the plugin.
`tools/light_fp_baseline.json` records the permitted `light-fp-lint` findings
for each file and rule. Fix each new finding. When you remove a finding, lower
its count. Never raise a count without approval from the user. A new file that
serves HTTP, renders views, or runs in the browser starts with
`// @light-fp adapter -- <reason>`. Never add that header to hide findings. The
pre-commit hook runs `deno task lint`. Enable it once per clone with
`git config core.hooksPath .githooks`.

## Architecture

HSX is a monorepo with seven packages.

`docs/solutions/` has documented fixes and decisions, organized by category with
searchable `module`, `tags`, and `problem_type` frontmatter. It is relevant when
implementing or debugging documented areas.

**Packages:**

- `@srdjan/hsx` (packages/hsx/) - Core JSX renderer, `render()`, `renderHtml()`,
  `unsafeHtml()`, `isUnsafeHtml()`, `renderSSE()`, object-form
  `encodeSSEFrame()`, `route()`, `id()`, `idName()`, `event()`, `emitProps()`,
  `Fragment`, `hsxComponent()`, `serveComponents()`, `hsxPage()`, `Loading`,
  `SplitStats`, `ServerTabs`
- `@srdjan/hsx-styles` (packages/hsx-styles/) - `hsxStyles`, `HSX_STYLES_PATH`,
  `HSX_STYLES_HREF` (Semantik kit, vendored from a release tag of
  `../semantik`, + its dark theme)
- `@srdjan/hsx-widgets` (packages/hsx-widgets/) - Widget protocol,
  `widgetToHsxComponent()`, `collectWidgetStyles()`, `collectLightDomStyles()`,
  `LightDomStyleable`, Declarative Shadow DOM SSR, `GenUIWidget`,
  `createCatalog()`, `formatForAI()`
- `@srdjan/hsx-genui` (packages/hsx-genui/) - Generative UI server:
  `createGenUIHandler()`, `createGenUIRoutes()`, `AIProvider` port, Claude
  adapter
- `@srdjan/hsx-agent` (packages/hsx-agent/) - Agent-operable apps:
  `createAppAgent()`, `createAgentRegistry()`, `toRequest()`. Turns
  agent-callable `hsxComponent`s into validated AI tools behind an
  application-owned invocation boundary
- `@srdjan/hsx-lens` (packages/hsx-lens/) - Development workbench:
  `createHsxManifest()`, `createHsxLens()`, `findShadowedBindings()`,
  `findShadowedRoutes()`, `findSuppressedStatusSwaps()`, `traceHsxEvent()`,
  `findAgentSchemaMismatches()`. Maps explicit page samples, components,
  widgets, targets, and agent tools into a hypermedia manifest and static
  contract checks (opt-in via `HsxLensOptions.diagnostics`). The
  `@srdjan/hsx-lens/testing` entry point exports `formRequests()` to build HTMX
  and native requests from a rendered form.
- `@srdjan/hsx-mcp` (packages/hsx-mcp/) - MCP server adapter:
  `createMcpHandler()`. Mounts a Model Context Protocol endpoint (Streamable
  HTTP, stateless, POST-only) into the app's `Deno.serve`, exposing
  agent-callable components as MCP tools for external clients (Claude Code,
  Claude Desktop). Hand-rolled JSON-RPC subset, no SDK dependency

**JSX Transform Pipeline (packages/hsx/):**

1. `jsx-runtime.ts` - Minimal JSX runtime producing VNode tree
2. `render.ts` - Walks VNode tree, normalizes HSX props per element type,
   auto-injects HTMX script before `</body>` when needed
3. `hsx-normalize.ts` - Maps HSX attributes → `hx-*` attributes, tracks HTMX
   usage via RenderContext

**Semantik shortcuts:** `semantik-attrs.ts` has the elements and values of
`variant`, `size`, `tone`, and `stats`. The types and the renderer read this one
table. The standard JSX factory marks its elements, and only marked elements
expand shortcuts. `plain-jsx-runtime.ts` makes elements without the mark.
`tools/semantik.test.tsx` checks each value with the kit checker in
`vendor/semantik/`.

**Latest Semantik, used its own way:** Before you change a view, and before each
release, compare the tag in `vendor/semantik/README.md` with the latest one:
`git ls-remote --tags --refs --sort=-v:refname https://github.com/srdjan/semantik.git | head -1`.
If the latest tag is newer, first update the checker and the stylesheets in
`packages/hsx-styles/vendor/` together. Then write each view in this order of
preference: a part from `docs/reference.md` of that Semantik tag, a typed
shortcut, `SplitStats` or `ServerTabs`, a raw `data-*` attribute, page CSS. Use
a raw `data-tone` only for a tone that the page defines.
`examples/semantik.test.ts` sends the pages of each example through the checker.
It does not see a state after a click, or page CSS that repeats a kit part.

**New kit components:** Add a component for a Semantik part to `@srdjan/hsx`
only when a page of a real application needs it, and only when IDs, roles, or
labels must agree. Put it beside `ServerTabs`. An example is not a reason: an
example keeps its components in its own folder.
`examples/tool-library/components.tsx` has a dialog with a form, a field, a
stacked table, and a toast. Start from these. To open a toast or a dialog from a
server answer, use the action `open` with the `HX-Trigger` header, not a custom
element. The kit keeps its own classes and CSS. The reasons and the test results
are in `docs/plans/2026-12-30-1045-hsx-components-proposal.md` of `../semantik`.

**Type System:**

- `hsx-types.ts` - `Route<Path>` templates with typed `bind()` and `match()`,
  `BoundRoute<Path>` URL values, `Id<Name>` branded `#name` strings with
  `idName()`, `EventName<Name, Detail>` with `emitProps()`, and
  `HsxSwap`/`HsxTrigger` unions
- `jsx-runtime.ts` - Contains the `JSX.IntrinsicElements` definitions.
  `GlobalAttrs` gives the HSX attributes to each element, and it is closed: an
  unknown name is a type error. Declare a new standard attribute there.
  `Renderable` includes `PageRenderable`, so `Page.render()` and
  `<Page.Component />` enforce the same page policies

**Rule:** Manual `hx-*` attributes are not allowed; render throws if they are
present. Always use HSX aliases (`get/post/put/patch/delete`, `target`, `swap`,
`trigger`, `vals`, `headers`, `behavior="boost"`).

**Render options:** `render` / `renderHtml` accept `injectHtmx?: boolean` to
force or suppress the injected HTMX script (default auto based on HSX usage),
`doctype?: boolean` to prepend `<!DOCTYPE html>` once without doubling `hsxPage`
output, and `onElement?: (tag, props, ancestors) => void` for per-element
validation during rendering (used by `hsxPage` to validate without
double-rendering components). `hsxPage` supports both zero-arg pages and
parameterized `hsxPage<P>((props) => ...)` layouts with `status`/`headers` on
`Page.render()`. `<a get={url}>` synthesizes `href` when `href` is omitted.

**Styling:** Style objects are supported; they render to inline CSS
(`backgroundColor` → `background-color`).

**Origins:** `hsxComponent` refuses POST, PUT, PATCH, and DELETE from another
origin with a 403, unless its `allowedOrigins` option lists the origin.

**Navigations and 304:** The `native` option of `hsxComponent` answers a browser
navigation with a page or a 303, and `render` answers HTMX. The `etag` option
gives a value that changes with the HTML: a browser that holds it gets a 304,
without a call of `render` or `native`. `native: "back"` answers a form that the
browser sends with a 303 to the page that sent it. The `errorPage` option of
`serveComponents` shows the text of an error in the layout of the application: a
browser navigation gets the page, a boosted link gets `HX-Redirect` to the same
address, and each other client gets the text.

**Another page after a change:** The `leave` option of `hsxComponent` returns a
route: HTMX gets a 204 with `HX-Redirect`, a browser navigation gets a 303, and
an agent gets `render`. `headers` can be a function of the handler result.
`HsxHttpError` has the same `leave` option for a guard. The second argument of a
`check` of `review()` has the values that pass the field rules.

**Return after a sign-in:** `pageOf(req)` gives the page that a person sees, for
a visit, a fragment, a form, or a live region. `localRoute(text)` makes a route
from untrusted text, or gives `undefined` for another site. `serveComponents`
turns an `HsxHttpError` of a plain route object into its answer, so a region
route can call the same guard. See `examples/rental-shop/`.

**Approval of a change:** The `preview` option of `hsxComponent` answers a POST
with 202 and a form that shows the change. `handler` runs only with the plan
that the person saw: other data gives a 409 with the new preview. `preview.ts`
makes this decision. `hsx-agent` and `hsx-mcp` remove the approval from each
text for a model (`removeApprovals`) and refuse it as an argument.

**Rows in a form:** `formFields({ lines: { rows, max } })` reads rows that a
person or an agent adds and removes. Each row has a key, and its controls have
names such as `lines.k3.quantity`.

**Repeated forms:** `once()` gives a form a hidden key, and `run()` applies the
form one time. The client bus sends only a form with this key again after a lost
answer (`data-hsx-save`, events `saveLost` and `saveBack`).

**Load before the click:** `<a href={...} prefetch>` loads a page when the
pointer rests on the link, and `prefetch="tap"` when the press starts. The rules
are a constant inline script (`PREFETCH_SCRIPT_HASH`). After a change, the page
drops the loaded pages.

**Content Security Policy:** The `policy` option of `hsxPage` with
`pagePolicy()` sends a strict policy with each page. A new inline script of HSX
needs its hash in `pagePolicy()`.

**Drag:** `drag` on a submit button and `drop={{ name: "value" }}` on each
target. A drop calls `form.requestSubmit(handle)`, and the values go into the
`formdata` event. `runtime/hsx-drag.js` is its own file (`/static/hsx-drag.js`),
and a change of it needs a new version of `DRAG_HREF`. See
`examples/week-planner/`.

**Uploads:** `sizeLimit` on a file input makes the browser refuse larger files
before a request. A request with a file reports `uploadProgress` when an element
listens for it, and `uploadStop` stops it. The bus then uses `XMLHttpRequest`.

**Safety:** `script`/`style` children are not HTML-escaped, but `</script` (and
`<!--` as `\u003c!--`) inside `<script>` and `</style` inside `<style>` are
escaped to prevent closing-tag breakout. `unsafeHtml()` emits pre-sanitized HTML
verbatim via an unforgeable sentinel `VNode`; never pass untrusted user input.

**HSX Widgets Shadow DOM:** Widgets with `shadow: "open"` or `shadow: "closed"`
render via Declarative Shadow DOM (`<template shadowrootmode="...">`). The
wrapper becomes the custom element tag instead of `<div>`, and styles always go
inside the shadow root (hoistStyles is ignored).

**Imports (Workspace-aware):**

```ts
import {
  Fragment,
  hsxComponent,
  hsxPage,
  id,
  render,
  renderSSE,
  route,
} from "@srdjan/hsx";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";
import { createCatalog, type GenUIWidget } from "@srdjan/hsx-widgets";
import {
  createGenUIHandler,
  createGenUIRoutes,
  createInMemoryConversationRepository,
} from "@srdjan/hsx-genui";
import { claudeProvider } from "@srdjan/hsx-genui/claude";
import { createAppAgent, toRequest } from "@srdjan/hsx-agent";
import type { AgentToolInvoker } from "@srdjan/hsx-agent";
import { createMcpHandler } from "@srdjan/hsx-mcp";
```

**Tree-shaking entry points:**

- `@srdjan/hsx/plain` - a `jsxImportSource` without the Semantik shortcuts, for
  a project that needs literal `variant`, `size`, `tone`, or `stats` attributes
- `@srdjan/hsx/routes` - pure, renderer-free `route`, `id`, `idName`, and
  route/ID types (zero SSR/HTTP imports for hexagonal domain/core layers)
- `@srdjan/hsx/core` - render, renderHtml, unsafeHtml, renderSSE, escapeHtml,
  route, id, Fragment (smaller bundle)
- `@srdjan/hsx/components` - hsxComponent, hsxPage only
- `@srdjan/hsx/regions` - `Region`, `watch`, `place`, `serveRegion`, and the
  `Result` helpers. One view for a page, an HTMX fragment, and a live SSE panel.
  A source sends complete states, and `serveRegion` closes a live connection
  after `maxAgeMs` so that the route checks the access again. `share` gives all
  live viewers with one key the same source and render. `work` runs long work
  for a key when no viewer watches it: `start`, `stop`, and a `source` of its
  status and last value. On each visible page, live regions from `place()` with
  the same `href` share one stream. Pass the list to `serveRegion` after you
  check access to every region. The client bus makes one HTML request per `href`
  for recovery. Each region has its own `data-hsx-live` state (`lost` or
  `ended`) and events (`liveLost` and `liveBack` in `@srdjan/hsx`). A hidden
  page closes these streams without an event. A visible page opens them again.
  Each raw `sseConnect` keeps its own stream. Also page streaming: `defer` for
  one slow part, `renderStream` (`Page.stream()` in `hsxPage`), and
  `STREAM_SCRIPT_HASH` for a Content Security Policy. A change of
  `STREAM_SCRIPT` needs a new hash
- `@srdjan/hsx/assets` - `serveAssets`, `createAssetHandler`, and `assetHref`,
  for the HTMX and client-bus files and for your own files. An address with the
  current content version (`?v=`) stays in the browser for a year. A change of
  `hsx-bus.js` needs a new version in `script-hrefs.ts`, and then
  `deno task brotli`, which writes the compressed scripts. A change of the kit
  needs a new version in `HSX_STYLES_HREF`: a test prints it.
  `runtime/htmx-page.js` is a part of `/static/htmx.js`: a page request that
  loses its connection goes to the browser, a new page request drops an older
  page that still loads, after a swap of `<body>` a screen reader hears the
  title, and a button that `disableElt` disabled gets the focus back. A change
  of it needs a new version of `HTMX_HREF`
- `@srdjan/hsx/dev` - a module for `deno run --watch --preload`, never an
  import: the open page follows each edit and shows server faults. In this
  repository, a bare name after `--preload` fails with `--watch`, so use the
  file path

**GenUI (packages/hsx-genui/):**

Generative UI support - AI models select pre-registered widgets to render via
tool calling, streamed to the browser via SSE + HTMX.

- `provider.ts` - `AIProvider` port interface with `Message`, `ToolCall`,
  `StreamEvent` types
- `providers/claude.ts` - Concrete Claude adapter using raw fetch + SSE (no SDK
  dependency)
- `agent-loop.ts` - Shared provider and tool-execution loop
- `handler.ts` - `createGenUIHandler()` exposes typed `handleTurn()` events
- `conversation.ts` - Async `ConversationRepository` port plus an in-memory
  adapter with branded IDs, atomic turn claims, immutable snapshots, and bounded
  frame replay
- `components.tsx` - `createGenUIRoutes()` provides the chat page, send route,
  and replayable SSE stream route. The Stop button posts `stop_turn` to the send
  route. Optional `owner` binds a conversation to a user, `turnTimeoutMs` ends a
  stalled turn, and `maxBodyBytes` limits the send body

**GenUI Widget Catalog (packages/hsx-widgets/):**

- `genui-widget.ts` - `GenUIWidget<P>` extends `Widget<P>` with AI metadata
  (description, JSON schema, examples, category)
- `catalog.ts` - `createCatalog()` registers widgets, generates AI tool
  definitions, renders widgets from tool calls
- `design-guidelines.ts` - `createDesignGuidelines()` and `formatForAI()` for AI
  system prompts
- `widget-wrapper.ts` - Shared wrapping logic for SSR and catalog rendering
  (Light DOM or Shadow DOM)

**Agent-Operable Apps (packages/hsx-agent/):**

Lets an AI drive the application's real `hsxComponent`s (not inert widgets). A
component is agent-callable only when it declares both `describe` and `input` in
its `hsxComponent` options; this produces a pure-metadata `.agent` descriptor on
the component (`{ name, description, schema, method, view? }`). Components
without it are invisible to the agent (opt-in by declaration).

- `hsx-component.ts` (in `@srdjan/hsx`) -
  `describe`/`input`/`agentName`/`agentView` options and the derived `.agent`
  descriptor (`AgentDescriptor`, `AgentInputSchema`)
- `observation.ts` - `agentView: id("plan")` gives a model only this element, in
  both packages. The renderer finds the element (`agent-view.ts` in
  `@srdjan/hsx`), and the header `hsx-agent-view` says where it is
- `registry-entry.ts` - the `@srdjan/hsx-agent/registry` entry point, which
  `hsx-mcp` uses because it runs no chat code
- `registry.ts` - `createAgentRegistry()` compiles schemas with Ajv's JSON
  Schema 2020-12 validator, rejects invalid schemas at construction, and
  validates each tool call before effects
- `request-build.ts` - `toRequest(component, args, sourceRequest, options?)`
  splits tool-call args into path params vs body and uses the originating
  request only for its URL origin; optional `ToRequestOptions.signal` forwards
  an `AbortSignal` (never derive GenUI turn signals from `sourceRequest.signal`)
- `app-agent.ts` - `createAppAgent()` adapts the shared loop to real components.
  It requires `invokeTool`, the application's authorization and execution
  boundary, accepts optional
  `observe?: (status: number, html: string) => string`, and exposes
  `handleTurn()` for `createGenUIRoutes`
- `types.ts` - `AgentComponent`, the structural subset of `HsxComponent` the
  runner needs, `AgentToolInvocation` (with optional `signal?: AbortSignal`),
  `AgentToolInvoker`, and private error-reporting types

The `examples/todos-copilot/` example wires this end to end: the same mutating
components serve the human form and the agent, and render the list with
`swapOob` so changes update the canonical `#todo-list` out-of-band from either
path. It also mounts `/mcp` so external MCP clients drive the same components.

**MCP Server (packages/hsx-mcp/):**

`createMcpHandler({ components, invokeTool, basePath?, serverName?,
serverVersion?, instructions?, observationCap?, observe?, toolAnnotations?,
reportError?, authorize?, bearerToken?, allowedOrigins?, maxBodyBytes?,
manifest?, viewStyles? })`
returns `{ tools, handle(req) }`; `handle` returns `null` when the path does not
match. The shared Ajv registry validates every call before the required
application-owned `invokeTool` boundary, and `tools/call` forwards
`signal: sourceRequest.signal` on `AgentToolInvocation`. `toolAnnotations` is
off by default (`McpToolAnnotationContext` → `McpToolAnnotations | undefined`);
MCP clients may auto-retry or parallelize tools marked `idempotentHint` or
`readOnlyHint`. Passing a lens manifest exposes it as MCP resource
`hsx://manifest`. Tools with `agentView` share the MCP Apps document
`ui://hsx/view` with optional CSS from `viewStyles`. Only the tool result
carries the selected HTML and site origin in `_meta["hsx/view"]`. See
`examples/room-change/`.

The endpoint answers `2026-07-28` and the older revisions `2025-11-25`,
`2025-06-18`, and `2025-03-26`. `modern.ts` has the rules of the newest one: no
handshake, a version and the client capabilities in `params._meta`, and headers
that must match the body (`-32020`). An unknown version gets a 400 with
`-32022`. No tool runs after such an error.

Tools mutate real app state - never mount publicly without `authorize` or
`bearerToken`. Connect with
`claude mcp add --transport http <name> http://localhost:8000/mcp`.

## Key Patterns

HSX offers two API styles. **Do not mix them** - choose one per project.

### hsxComponent Style (Recommended)

Co-locates route, handler, and render. The component itself is the route:

```ts
const TodoList = hsxComponent("/todos", {
  methods: ["GET", "POST"],
  handler(req) { return { todos: [...] }; },
  render: ({ todos }) => <ul>...</ul>,
});

<form post={TodoList.bind()}>...</form>  // → hx-post="/todos"
```

### Low-Level API Style

Manual `route()` definitions, separate handlers. For simple cases or learning:

```ts
const routes = { todos: route("/todos") };
<form post={routes.todos.bind()}>...</form>; // → hx-post="/todos"
```

### Shared Patterns

**Branded IDs** - Create with `id()`, use in `target`:

```ts
const ids = { list: id("todo-list") };  // Type: Id<"todo-list"> = "#todo-list"
<button get={...} target={ids.list}>    // → hx-target="#todo-list"
```

**HSX attributes on elements:**

- `get`, `post`, `put`, `patch`, `delete` → `hx-get`, etc.
- `target`, `swap`, `trigger`, `vals`, `headers` → `hx-target`, etc.
- `<a behavior="boost">` → `hx-boost="true"`

**HTMX script injection** - Automatic when any HSX attribute is used; served
from `/static/htmx.js` by `serveAssets(req)` from `@srdjan/hsx/assets`.

## JSX Configuration

Files using JSX rely on root `deno.json` compilerOptions (already configured):

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "hsx"
  }
}
```

The workspace `imports` map resolves `hsx/jsx-runtime` to
`packages/hsx/jsx-runtime.ts`.

# Behavioral Guidelines

Behavioral guidelines to reduce common LLM coding mistakes. Merge with
project-specific instructions as needed.

**Tradeoff:** These guidelines bias toward caution over speed. For trivial
tasks, use judgment.

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:

- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes,
simplify.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:

- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:

- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:

- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:

```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it
work") require constant clarification.

---

**These guidelines are working if:** fewer unnecessary changes in diffs, fewer
rewrites due to overcomplication, and clarifying questions come before
implementation rather than after mistakes.
