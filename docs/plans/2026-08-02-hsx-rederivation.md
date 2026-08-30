# HSX rederivation plan

Status: proposed\
Date: 2026-08-02\
Baseline commit: `1afa01f` (`chore(release): hsx 1.5.1`)\
Scope: all seven packages, build tooling, examples, tests, public entrypoints,
documentation, and release gates

## Executive summary

HSX has a sound renderer core, an acyclic seven-package graph, 308 passing
tests, and green format, lint, type-check, and publish dry-run gates. Keep the
renderer, MCP protocol boundary, widget `Result` type, Lens data flow, and
package direction. Their measured complexity follows real protocol or security
cases.

Concentrate the rework on four gaps:

1. GenUI has one route regression test, loses provider events at valid network
   chunk boundaries, fails to preserve browser conversations, and can replay
   mutating agent turns.
2. Every widget catalog grants the model a raw HTML and CSS capability. The
   current Shadow DOM wrapper does not contain CSS that targets `:host`.
3. Published API claims exceed the implementation. The documented embed import
   does not compile, JSX route parameters are not tied to their route, and the
   styles package performs filesystem I/O at import time.
4. Format and lint now pass, but there are no named quality or complete-source
   coverage tasks. The aggregate coverage report still omits four executable
   GenUI and embed runtime modules.

Do not start with a renderer rewrite. `render.ts` is the largest library
hotspot, but its branches separate escaping, attribute serialization, raw-text
elements, component rendering, and resource limits. Replacing those cases with
dispatch tables would move the same decisions and obscure their order.

Headline measurements and targets:

- Published packages plus the widget build shell contain 5,251 token-bearing LOC
  and 698 AST branches. The whole measured repository contains 10,206 LOC and
  1,116 branches.
- The mechanical and duplicate-loop slice targets 698 to at most 683 branches:
  seven branches from local duplication and at least eight from replacing the
  two c14 provider loops with one core. This is the comparable mechanical
  after-value.
- Type-driven phases are measured separately. Explicit `TurnState`, protocol
  error, and capability cases may raise the final total while removing invalid
  states. Record the final total, but do not weaken exhaustiveness to preserve
  683.
- Current loaded-module coverage is 90.2% branch and 91.7% line, but it is not a
  complete-source score. The target is every executable published runtime file
  loaded, with each package at least 90% branch and 95% line coverage.

## Goals

- Make model-generated HTML an explicit least-privilege capability.
- Give every user message one stable conversation identity and one stable turn
  identity.
- Execute each agent turn at most once, including SSE reconnects and duplicate
  stream requests.
- Persist the full ordered transcript: user, assistant, tool call, and tool
  result.
- Parse provider SSE independently of transport chunking and fail visibly on
  malformed provider data.
- Replace the duplicated GenUI and app-agent loop with one typed orchestration
  core and two effect adapters.
- Restore the route and widget type claims at the public boundary.
- Make format, lint, complete-source coverage, tests, type checks, and publish
  dry-run reproducible gates.
- Reduce branches only where duplicated mechanics can be removed without
  weakening protocol or security handling.

## Non-goals

- Replacing Deno, JSX, HTMX, SSE, or the current package manager.
- Splitting the renderer into services or adding a dependency injection
  framework.
- Rewriting MCP dispatch, renderer escaping, form normalization, or route HTTP
  responses to chase a lower branch count.
- Hexagonalizing the examples. They should remain readable composition roots.
- Editing vendored HTMX, generated output, or historical version claims in the
  completed HTMX plan.
- Treating raw branch totals as a quality score. Explicit state handling may add
  branches while removing invalid states.

## Approval gates

Implementation must stop for approval before these public changes:

- Change `createCatalog()` so `hsx-raw` is disabled unless the caller grants a
  raw-content capability.
- Cut `GenUIHandler`, conversation repository, or chat-route contracts over to
  turn-aware APIs.
- Remove the disconnected JSX `params` prop, restrict unknown intrinsic props,
  or reject partial agent declarations at compile time.

The recommended choice is a direct cutover for each. Compatibility shims would
keep the unsafe or invalid states alive and make the final API harder to reason
about.

## Baseline measurements

The baseline uses TypeScript 6.0.3's parser on `.ts` and `.tsx` source. It
excludes tests, declarations, vendor directories, `node_modules`, and generated
outputs. The build shell is reported separately from published runtime source.

Token LOC is the number of physical lines on which a non-whitespace character
falls inside a parser-owned token range. JSDoc nodes, comments, blank lines, and
EOF are excluded. This avoids the raw TypeScript scanner's loss of lexical
context around template literals, regular expressions, and JSX.

AST branch count includes:

- `if`, plus one more when it has `else`
- conditional expressions and each non-default `case`
- `&&`, `||`, and `??`
- `for`, `for in`, `for of`, `while`, and `do`
- `catch`
- optional property, element, and call chains
- conditional returns inside the current function

Function cyclomatic complexity starts at 1 and adds `if`, conditional
expressions, cases, loops, catches, and logical binary expressions. Nested
functions are measured separately. Coupling counts unique workspace package
edges and importing-file fan-in.

The pipeline was first checked against `packages/hsx-styles/mod.ts`. It reports
8 token LOC, 0 branches, and complexity 1 for `readStylesheet`, which matches a
manual source inspection of lines 32, 34-36, and 39-42. A second calibration on
template-heavy `packages/hsx/render.ts` reports 275 token LOC, 77 branches, and
`propsToAttrs` at c18 over 48 physical function lines. The same parser-backed
pipeline then measured all 81 source files.

### Source, coverage, and test baseline

Coverage percentages are Deno's isolated own-package branch and line figures.
`Partial` means some executable files in the module are absent from coverage.
Dependency counts are unique workspace packages importing in and imported out.

| Module             | Files | Token LOC | AST branches | Deps in/out | Highest measured function              |         Branch / line | Tests |  Wall |
| ------------------ | ----: | --------: | -----------: | ----------: | -------------------------------------- | --------------------: | ----: | ----: |
| `hsx`              |    12 |     1,730 |          201 |       5 / 0 | `propsToAttrs`, c18, 48 LOC            |         90.6% / 90.4% |   161 | 0.30s |
| `hsx-styles`       |     1 |         8 |            0 |       2 / 0 | `readStylesheet`, c1, 3 LOC            |           100% / 100% |     2 | 0.25s |
| `hsx-widgets`      |    16 |       961 |          142 |       4 / 1 | `sanitizeAttributes`, c13, 27 LOC      |         92.5% / 97.7% |    86 | 0.56s |
| `hsx-genui`        |     6 |       708 |           88 |       2 / 2 | Claude `stream`, c18, 101 LOC          | Partial 50.0% / 51.6% |     1 | 0.30s |
| `hsx-agent`        |     5 |       262 |           39 |       2 / 3 | stream `start`, c14, 117 LOC           |         87.9% / 92.0% |    10 | 0.37s |
| `hsx-lens`         |     3 |       858 |           83 |       0 / 2 | `collectComponentWarnings`, c6, 35 LOC |         83.2% / 92.5% |     5 | 0.45s |
| `hsx-mcp`          |     5 |       398 |          101 |       1 / 2 | `parseMessage`, c10, 18 LOC            |         95.4% / 97.2% |    34 | 0.56s |
| widget build shell |     4 |       326 |           44 |       0 / 0 | `parseArgs`, c6, 24 LOC                |               Partial |     9 | 0.56s |
| examples           |    29 |     4,955 |          418 |       0 / 6 | widget example handler, c12, 74 LOC    |         Not collected |     0 |   n/a |

Published packages: 4,925 token LOC and 654 AST branches.\
Published packages plus build shell: 5,251 LOC and 698 branches.\
Repository including examples: 10,206 LOC and 1,116 branches.\
Standard suite: 299 package tests and 9 build tests, all passing.\
Loaded-module aggregate: 90.2% branch, 94.3% function, 91.7% line.

The aggregate is not a complete workspace score. `hsx-genui/handler.ts`,
`providers/claude.ts`, and both browser embed runtimes remain absent. Public
barrels and other type-only files should be classified and excluded explicitly
rather than treated as missing executable coverage.

### Exported function size baseline

Function LOC is the physical span of each top-level exported callable. Nested
callbacks are measured for complexity but are not misreported as exports.

| Module                                | Exported callables as `name LOC/cyclomatic`                                                 |
| ------------------------------------- | ------------------------------------------------------------------------------------------- |
| `hsx/bus.ts`                          | `HsxBus 9/c4`                                                                               |
| `hsx/hsx-component.ts`                | `hsxComponent 171/c12`                                                                      |
| `hsx/hsx-normalize.ts`                | `normalizeAnchorProps 46/c11`, `normalizeFormProps 41/c11`, `normalizeGenericHsxProps 6/c1` |
| `hsx/hsx-page.ts`                     | `hsxPage 50/c1`                                                                             |
| `hsx/hsx-types.ts`                    | `event 5/c1`, `id 3/c1`, `route 6/c1`                                                       |
| `hsx/jsx-runtime.ts`                  | `Fragment 3/c2`, `isVNode 8/c4`, `jsx 3/c1`                                                 |
| `hsx/loading.ts`                      | `Loading 18/c3`                                                                             |
| `hsx/render.ts`                       | `escapeHtml 3/c1`, `render 13/c3`, `renderHtml 18/c1`                                       |
| `hsx/sse.ts`                          | `createSSEResponse 11/c1`, `encodeSSEFrame 9/c2`, `renderSSE 29/c3`                         |
| `hsx-widgets/catalog.ts`              | `createCatalog 53/c3`                                                                       |
| `hsx-widgets/design-guidelines.ts`    | `createDesignGuidelines 11/c6`, `formatForAI 20/c1`                                         |
| `hsx-widgets/embed/embed-handler.ts`  | `createEmbedHandler 46/c3`                                                                  |
| `hsx-widgets/embed/preact-element.ts` | `toCustomElement 89/c3`                                                                     |
| `hsx-widgets/raw-widget.ts`           | `renderRawWidget 14/c1`, `validateRawWidgetProps 23/c7`                                     |
| `hsx-widgets/result.ts`               | `ok 3/c1`, `fail 3/c1`, `match 6/c2`                                                        |
| `hsx-widgets/sanitize.ts`             | `sanitizeHtml 20/c1`                                                                        |
| `hsx-widgets/ssr-adapter.ts`          | `widgetToHsxComponent 39/c3`                                                                |
| `hsx-widgets/styles.ts`               | `WidgetStyles 5/c2`, `collectWidgetStyles 14/c4`                                            |
| `hsx-widgets/widget-wrapper.ts`       | `wrapWidgetContent 38/c7`                                                                   |
| `hsx-genui/components.tsx`            | `createGenUIRoutes 132/c2`                                                                  |
| `hsx-genui/conversation.ts`           | `createConversation 20/c3`, `createConversationStore 47/c3`                                 |
| `hsx-genui/handler.ts`                | `createGenUIHandler 131/c5`                                                                 |
| `hsx-genui/providers/claude.ts`       | `claudeProvider 118/c6`; nested `stream` is 101 LOC/c18                                     |
| `hsx-agent/app-agent.ts`              | `createAppAgent 147/c7`; nested handler is 126 LOC/c14                                      |
| `hsx-agent/component-tools.ts`        | `componentsToTools 24/c4`                                                                   |
| `hsx-agent/request-build.ts`          | `toRequest 35/c7`                                                                           |
| `hsx-lens/manifest.ts`                | `createHsxManifest 48/c4`                                                                   |
| `hsx-lens/workbench.tsx`              | `createHsxLens 19/c2`                                                                       |
| `hsx-mcp/jsonrpc.ts`                  | `isRecord 3/c3`, `parseMessage 18/c10`, `rpcError 12/c2`, `rpcOk 6/c1`                      |
| `hsx-mcp/mcp-handler.ts`              | `createMcpHandler 64/c3`                                                                    |
| `hsx-mcp/protocol.ts`                 | `createProtocolContext 19/c7`, `dispatch 33/c7`                                             |
| widget build                          | `buildEmbed 40/c5`, `generateEmbedEntry 31/c2`; seven noop shim callables are each 3 LOC/c1 |

### Current dependency direction

```text
hsx
|- styles
|- widgets -> hsx
|- genui -> hsx + widgets
|- agent -> hsx + widgets + genui
|- lens -> hsx + styles
`- mcp -> agent + widgets
```

The graph is acyclic. Keep it that way. Shared AI contracts currently live too
high in `hsx-genui` or too far out in `hsx-widgets`, but that can be corrected
with a small inward-facing module before considering another published package.

### Quality-gate baseline

- `deno task check`: passes.
- `deno task test`: passes, 308 tests in total.
- `deno publish --dry-run`: passes for the workspace.
- `deno fmt --check`: passes, 130 files checked.
- `deno lint`: passes, 104 files checked.

The root still has no named format, lint, complete-source coverage, quality, or
release-check task.

## Findings, ranked by leverage

| Rank | Class                      | Measured evidence                                                                    | Expected result                                                              | Risk                                        |
| ---: | -------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- | ------------------------------------------- |
|    1 | Type-driven raw authority  | Empty catalog exposes 1 raw tool; `:host` overlay and external link survive          | 0 raw tools and 0 raw render paths without an explicit capability            | High: deliberate public contract cut        |
|    2 | Type-driven turn authority | Two sends create 2 IDs; 2 reads of one stream perform the effect twice               | 1 stable conversation, 1 atomic turn claim, 1 effect                         | High: persistence and concurrency semantics |
|    3 | Protocol rederive          | Valid 3-chunk SSE input emits only `done`; decoder is 101 LOC/c18                    | Same events under every byte partition; explicit typed failures              | High: provider edge behavior                |
|    4 | Branch reduction           | GenUI and AppAgent contain 2 c14 loops and 38 combined file branches                 | One loop core; comparable slice at most 30 branches, at least 8 fewer        | Medium: preserve both adapters              |
|    5 | Public contract            | Documented embed import produces 2 `TS2305` errors                                   | 0 import errors through a new additive entrypoint                            | Low                                         |
|    6 | Type-driven route API      | Wrong params compile and render `/items/undefined`                                   | Compiler rejects wrong or missing params                                     | High: approved breaking cutover             |
|    7 | Capability boundary        | 4 modules reach filesystem, env/network, logger, or clock/ID globals                 | 0 import-time reads and explicit capabilities at effect edges                | Medium                                      |
|    8 | Branch reduction           | Normalizer is 46 branches; build task file is 38                                     | 43 and 34 branches, 7 fewer total                                            | Low                                         |
|    9 | Test correctness           | 4 executable runtime files absent; GenUI has 1 test; 6 widget tests are fixture-only | Every executable source loaded; at least 90% branch and 95% line per package | Medium                                      |

### P0: model-authored HTML is an ambient authority

`createCatalog()` always appends `hsx-raw` in
`packages/hsx-widgets/catalog.ts:192-230`, including an empty catalog. The raw
renderer accepts model HTML, preserves `<style>`, and inserts the result in a
closed shadow root (`sanitize.ts:83-85,173-219` and `raw-widget.ts:100-111`).
Attribute handling blocks `on*` and a few URI schemes. The docs incorrectly call
the whole sanitizer allowlist-based.

The following payload survives the current renderer:

```html
<style>
:host {
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  background: white;
}
</style>
<a href="https://example.invalid/login">Continue</a>
```

CSS Scoping explicitly lets `:host` select the shadow host. Shadow DOM prevents
ordinary selectors from reaching sibling DOM; it does not stop CSS from sizing
and positioning its own host. OWASP also treats direct untrusted CSS and HTML as
dangerous contexts and recommends a maintained HTML sanitizer.

Target contract:

```ts
type RawContentPolicy =
  | { readonly tag: "disabled" }
  | {
    readonly tag: "sandboxed";
    readonly sanitize: (html: string) => Result<SafeHtml, RawContentError>;
  };
```

- Default to `{ tag: "disabled" }` and omit `hsx-raw` from both `toTools()` and
  `render()`.
- Brand `SafeHtml` so only the sanitizer adapter can construct it.
- Render opted-in raw content in a sandboxed iframe without same-origin or
  script authority. Apply a restrictive CSP that blocks external loads. Shadow
  DOM can still be used for trusted widgets, but not as the untrusted-content
  boundary.
- Replace regex-only HTML parsing with a maintained parser/sanitizer and a
  separate CSS policy. If CSS cannot be parsed and constrained, disallow
  model-authored CSS.
- Test full-screen `:host`, fixed descendants, external `url()` and `@import`,
  malformed HTML, encoded URLs, SVG, and ordinary safe markup in a real browser.
- Correct `docs/USER_GUIDE.md:811-814`, which says the model never writes raw
  HTML while the catalog always grants that tool.

Acceptance:

- An ordinary catalog has no raw tool or raw render path.
- Opt-in raw content cannot cover elements outside its iframe or make network
  requests outside the CSP.
- Browser tests prove the containment boundary, not just sanitizer string
  output.

### P0: chat turns have no durable identity or at-most-once execution

The pre-built page form has no `conversation_id`
(`packages/hsx-genui/components.tsx:151-180`). The send handler accepts one but
creates a new conversation when the field is absent (`:182-203`). Its response
places the new ID only in a one-shot stream URL (`:207-225`), so the next form
submission starts over.

A browser-equivalent reproduction produced:

```json
{
  "sameConversation": false,
  "responseCarriesConversationField": false,
  "firstTurnProviderHistory": [],
  "secondTurnProviderHistory": []
}
```

Passing the ID manually still stores only prior user messages. Assistant and
tool-result messages live in a request-local array in `handler.ts:107-179` and
never reach the store.

The stream URL can also be requested more than once. Two GETs for the same ID
called `handleMessage("first", [])` twice. With `AppAgent`, that replays real
component mutations. Browser SSE reconnects and ordinary duplicate requests
therefore lack an at-most-once effect boundary.

Replace the message-only store with explicit immutable values:

```ts
type TurnState =
  | {
    readonly tag: "pending";
    readonly turnId: TurnId;
    readonly input: UserMessage;
  }
  | { readonly tag: "running"; readonly turnId: TurnId }
  | {
    readonly tag: "completed";
    readonly turnId: TurnId;
    readonly frames: readonly Uint8Array[];
  }
  | {
    readonly tag: "failed";
    readonly turnId: TurnId;
    readonly error: TurnError;
  };

type Conversation = {
  readonly id: ConversationId;
  readonly transcript: readonly Message[];
  readonly turns: ReadonlyMap<TurnId, TurnState>;
};
```

- POST validates a non-empty user message, resolves one branded conversation ID,
  creates one branded turn ID, and returns both to the browser.
- The generated form owns a stable conversation field. Custom chat forms use a
  small exported field/component rather than copying a hidden protocol.
- GET streams by turn ID, not by "last user message". The repository atomically
  claims `pending -> running` before any provider or tool effect.
- A repeated request never calls the provider or tool executor again. It
  subscribes to the running turn or replays cached frames from a completed turn.
- The loop emits transcript events as well as UI frames. The route adapter
  persists user, assistant, tool-call, and tool-result messages in order.
- Disconnects do not cancel transcript persistence. A failed turn has an
  explicit retry policy and never returns to `pending` by accident.
- `createConversation()` becomes truly immutable. Inject `Clock` and ID
  capabilities into the in-memory repository. Make repository methods async so a
  database adapter does not require another public redesign.

Acceptance:

- A two-message route test sees one conversation ID and the complete first turn
  in the second provider request.
- Two concurrent or sequential GETs for one turn execute each tool call once.
- Reconnect receives the same frames without re-running the model.
- Empty messages return 400 and do not create state.
- Clock-controlled tests cover TTL, LRU, replacement, and expiry without sleeps.

### P0: the Claude SSE decoder drops valid events

`parseSSEStream()` declares `currentData` inside its per-read loop
(`packages/hsx-genui/providers/claude.ts:155-184`). When a `data:` line ends one
network chunk and its blank event delimiter starts the next, the decoder loses
the data.

A fake fetch response split into three valid chunks produced only `done`:

```json
{
  "chunks": ["data: {text_delta...}\\n", "\\n", "data: {message_stop}\\n\\n"],
  "events": [{ "tag": "done" }]
}
```

Implement a stateful decoder with pure transitions:

```ts
type SseDecoderState = {
  readonly textBuffer: string;
  readonly dataLines: readonly string[];
};

type DecodeResult =
  | { readonly tag: "need_more"; readonly state: SseDecoderState }
  | {
    readonly tag: "events";
    readonly state: SseDecoderState;
    readonly events: readonly ProviderEvent[];
  }
  | { readonly tag: "error"; readonly error: ProviderProtocolError };
```

- Preserve state across every `reader.read()` call.
- Handle `\n`, `\r\n`, `data:` with or without one space, multiline data, and
  final EOF.
- Decode UTF-8 with a final flush.
- Treat malformed provider JSON and invalid event-state transitions as typed
  errors. Do not silently skip them or turn malformed tool arguments into `{}`.
- Track partial tools by provider content-block index instead of one mutable
  global tool object.
- Split the adapter into pure request conversion, the pure stream reducer, and
  an injected `AnthropicTransport`. Read the API key and choose `fetch` at the
  application composition root.

Acceptance:

- The same event sequence decodes identically under every byte partition used by
  a property or table-driven chunking test.
- Multiple indexed tool blocks cannot overwrite each other.
- Non-2xx, bodyless, malformed, and truncated streams produce explicit errors.
- EOF without `message_stop` follows one documented policy and is tested.

### P1: the two agent loops duplicate one control-flow class

`createGenUIHandler()` is 131 LOC with an inner c14 stream function.
`createAppAgent()` is 147 LOC with another c14 stream function. Both implement
the same turn counter, provider iteration, text accumulation, pending tool
calls, transcript feedback, SSE error framing, and stream closure.

Create one `runToolLoop()` in an inward-facing AI contract module. It accepts:

- an `AIProvider`
- immutable messages and tool definitions
- an `executeTool(call)` capability
- a turn limit

It yields a tagged `LoopEvent` stream containing UI output, transcript entries,
protocol errors, and completion. GenUI supplies a widget executor. AppAgent
supplies a real-component executor. The HTTP/SSE adapter frames events at the
edge.

Keep `AIProvider`, `Message`, `ToolCall`, `StreamEvent`, and `ToolDefinition`
together in this inward-facing module. Do not add a published package unless a
third independent consumer appears; a package-private module is enough today.

Success criteria:

- One exhaustive orchestration spine replaces both c14 functions.
- GenUI and AppAgent adapters contain no provider loop.
- Duplicate tool-call IDs have an explicit reject or replay policy.
- Reaching `maxTurns` emits a typed terminal result instead of closing silently.
- Combined branches fall after behavior is fixed. The target is removal of the
  duplicated loop class, not an arbitrary repository-wide count.

### P1: documented widget embed imports do not compile

`docs/WIDGETS.md:117-135` and `docs/USER_GUIDE.md:746-760` import
`createEmbedHandler` and `EmbeddableWidget` from `@srdjan/hsx-widgets`.
`packages/hsx-widgets/mod.ts` exports neither, and the package exports only `.`,
`./ssr`, and `./styles`.

The exact documented import fails with two `TS2305` errors. The runnable widget
example bypasses the package boundary through private relative imports.

- Add a public `./embed` entrypoint exporting the server-side handler and types.
- Decide separately whether the browser registration helper belongs at
  `./embed/client`.
- Switch docs and examples to exported package paths.
- Add consumer fixtures that type-check every documented entrypoint.
- Run those fixtures from `deno task check` and `deno publish --dry-run`.

This is additive and can land before the larger GenUI redesign.

### P1: JSX route parameters lose their type relation

`Route<Path, Params>` is type-safe in isolation. `Urlish` erases it to
`build(Record<string, unknown>)`, and JSX stores the route and `params` in
separate fields (`hsx-types.ts:266-277`, `jsx-runtime.ts:61-72`).

This compiles:

```tsx
const detail = route("/items/:id", ({ id }) => `/items/${id}`);
const wrong = <button get={detail} params={{ wrong: 1 }}>Open</button>;
```

It renders `hx-get="/items/undefined"`.

Prefer a bound value:

```ts
type BoundUrl = string & { readonly __boundUrl: unique symbol };

function bindRoute<Path extends string>(
  route: Route<Path>,
  params: ParamsFromPath<Path>,
): BoundUrl;
```

Request aliases then accept `string | BoundUrl`. Deprecate the disconnected
`params` prop, update examples, and remove `isRoute()` plus runtime parameter
casts after the approved cutover. A direct `.build({ id })` remains the simplest
escape hatch.

Also:

- replace the hand-unrolled five-segment `PathParams` type with terminating
  recursive segment extraction
- type-check deep routes and incorrect params with `@ts-expect-error` fixtures
- model agent exposure as private or a complete tool declaration, rather than
  permitting only `describe`, only `input`, or `agentName` alone
- require a non-empty methods tuple at the type boundary
- split widget validation errors from loader errors at their producer ports

Restricting `ExtensibleAttrs` to explicit, `data-*`, and `aria-*` props is
desirable but breaking. Keep it behind the approval gate and measure the example
migration before cutting.

### P2: import and logging effects are ambient

Importing `@srdjan/hsx-styles` synchronously reads two files at module
initialization (`packages/hsx-styles/mod.ts:34-42`). Importing it without
`--allow-read` fails. The public API presents `hsxStyles` as a plain string.

Generate the bundled string before publish and expose it as source data, or
offer an explicit `loadHsxStyles(readText)` adapter. Prefer build-time embedding
because it preserves the synchronous string API and removes runtime authority.
Verify source hashes in the build step.

`hsxComponent.handle()` also logs expected and unexpected failures directly to
global `console.error` (`hsx-component.ts:377-435`), including the full request
URL and raw error. Move logging policy to an injected edge callback with a
structured, redactable event. Expected `HsxHttpError` responses should not be
logged as server faults unless policy requests it.

### P2: local mechanical branch reductions are available

These changes preserve behavior and do not replace semantic case handling:

1. Merge `normalizeNonVerb()` and `normalizeBus()` through one readonly mapped
   attribute descriptor loop (`hsx-normalize.ts:125-155`). Preserve target
   precedence, source deletion, marker selection, and HTMX boolean coercion.
   Estimated file change: 46 to about 43 AST branches.
2. Define immutable ordered build plans for `embeds`, `snippet`, and `all`
   (`packages/hsx-widgets/build/tasks.ts:234-244`). Keep sequential execution.
   Estimated file change: 38 to about 35 branches.
3. Extract the repeated esbuild result interpretation at `tasks.ts:169-175` and
   `:221-227`. Keep build configuration and cleanup separate. Estimated
   reduction: 1 branch.

Add direct tests before each change. Rerun the same AST definitions and record
actual deltas. Do not add generic dispatch abstractions elsewhere to force a
lower total.

## Test-correctness findings

The standard suite is fast and all 308 tests pass, but it cannot yet judge the
highest-risk rederives. No individual test exceeded one second; the slowest
observed case was the dual-compile test at roughly 100ms.

### TC1: GenUI and browser runtime coverage is incomplete

Add behavior tests for every `hsx-genui` module:

- conversation identity, immutable append, clock-controlled TTL and LRU
- route form state, methods, not-found paths, full history, and reconnect
- text, widget, validation, tool, error, max-turn, and transcript loop behavior
- Claude request conversion, every stream partition, multiple tools, malformed
  events, and HTTP failures

Keep the integration-shaped app-agent, MCP, catalog, and SSR adapter tests.
Remove or fold the six fixture-only tests at
`packages/hsx-widgets/widget.test.ts:103-161`; they only call behavior declared
inside the fixture. Add thin public-entrypoint smoke tests for `mod.ts`,
`./ssr`, `./styles`, and the new `./embed` path.

The one current GenUI test in `components.test.ts:6-28` is useful: it proves
synchronous handler failures become rejected promises. It does not load
`handler.ts`, `provider.ts`, `mod.ts`, or `providers/claude.ts`, and it does not
exercise conversation identity, history, TTL, LRU, tool loops, or stream
partitioning. These tests must land before Units 3-5.

## Architecture findings

The package graph is acyclic and should stay intact. Move effects and contracts
inward within the current packages.

| Boundary                  | Current measurement                                                                   | Target boundary                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Provider-neutral AI types | `ToolDefinition` is consumed across 4 packages and appears in 9 non-test source files | Keep provider, message, tool, and loop events in one inward-facing private contract module |
| Runtime capabilities      | 4 modules reach 4 ambient capability classes                                          | Inject transport, clock/ID, and logger; embed styles at build time                         |
| Conversation state        | Mutable closure plus string IDs and no turn state                                     | Branded IDs and exhaustive `TurnState` ADT                                                 |
| Route binding             | Route and params are two unrelated JSX fields                                         | One bound URL value that cannot represent mismatched params                                |
| Agent declaration         | `describe`, `input`, and `agentName` vary independently                               | Private or one complete tagged declaration                                                 |
| Widget failures           | Validation and loader share one catch-all error union                                 | Separate producer-owned error types                                                        |

No hidden mutable singleton was found. Module-level sets are fixed lookup
tables, and mutable maps are factory-local. Four modules still reach platform
capabilities directly.

## Docs to update

Documentation fixes belong in the delivery unit that changes the contract:

- ~~make `ARCHITECTURE_REVIEW.md` explicitly historical or archive it~~ done
  2026-08-30: the file is deleted. Nine of its findings check out as fixed
  against the current code (CSS injection, async handler crashes, circular
  references, async components in `hsxPage`, the undocumented segment limit,
  per-render validation cost, the dead form-attribute branch, absent tests,
  absent CI). Its still-open items moved to "Carried from the 2025 architecture
  review" below.
- remove the false immutable Conversation label in `README.md:969` by making the
  value immutable, then keep the label
- replace the absolute "model never writes raw HTML" claim with the explicit
  capability policy
- narrow "zero client-side overhead" to "no mandatory HSX client runtime"
- correct `HsxPage.Component` validation claims if it continues to skip full
  element validation
- compile every public code block that names a package import

## Carried from the 2025 architecture review

Open items from `ARCHITECTURE_REVIEW.md` (2025-12-26), kept in their original
wording. Items the findings above already cover are not repeated: the `target`
type conflict and the unsafe path-matching assertion both sit inside "P1: JSX
route parameters lose their type relation".

- Validate URL parameters in route `build()` - no encoding or validation today
- Remove `ExtensibleAttrs` or restrict to `data-*`/`aria-*`
- Add error boundary component pattern
- Implement streaming render option
- Add development mode with better error messages
- No standardized middleware for request/response transformation
- No support for partial hydration markers

## Additional re-basing tasks

- Commit the parser-backed measurement tool. Its tests must pin both the styles
  calibration and the template-heavy renderer calibration. A raw scanner is a
  known invalid implementation.
- Generate a published-source manifest from package exports and classify each
  entry as executable, browser-only, or type-only. Coverage fails only for
  missing executable sources.
- Add real-browser containment tests for raw widgets and browser embed runtimes.
- Add consumer fixtures for every documented package entrypoint and run them
  from the quality gate.
- Normalize package publish excludes and run `deno publish --dry-run` from one
  named release task.
- Keep the dependency graph report in the measurement tool and fail on cycles.

## Phased plan

Each unit must end green and be reviewable on its own.

### Unit 0: make the baseline enforceable

Files: `deno.json`, a small metrics/coverage tool, package export manifests, and
publish configuration. Format and lint cleanup already landed before this
baseline and must not be repeated.

1. Add `fmt`, `lint`, `coverage`, `quality`, and `release:check` tasks.
2. Make coverage fail when any classified executable published source is absent.
3. Add the parser-backed metric tool with both the styles 8 LOC / 0 branch and
   renderer 275 LOC / 77 branch calibrations.
4. Normalize publish excludes so test files are either intentionally shipped or
   consistently excluded with recursive globs.

Expected measurement: the current 5,251 LOC / 698 branch baseline reproduces;
all named gates pass; missing executable sources make `coverage` fail.

Verify:

```sh
deno task metrics
deno task coverage
deno task release:check
```

### Unit 1: repair the additive public embed boundary

Files: `packages/hsx-widgets/deno.json`, a new embed barrel, docs, example
imports, and import-contract tests.

Add `./embed`, move consumers to it, and type-check documented imports. Do not
export build internals.

Expected measurement: the exact documented import moves from 2 `TS2305` errors
to 0; no runtime branch change is expected.

Verify:
`deno task check && deno task test:hsx-widgets && deno publish --dry-run`.

### Unit 2: close raw-content authority

Files: widget catalog, raw renderer, sanitizer/sandbox adapter, tests, and GenUI
docs.

Add the tagged policy, disable raw by default after approval, move opted-in
content to the sandboxed boundary, and run browser containment tests.

Expected measurement: an empty catalog exposes 0 raw tools and rejects 1 raw
render attempt; browser probes observe 0 outside-host coverage and 0 external
requests. Branch count is recorded but not used to reject the ADT.

Verify: `deno task test:hsx-widgets && deno task test:browser`.

### Unit 3: fix the provider protocol edge

Files: `packages/hsx-genui/providers/claude.ts`, new pure codec modules, and
provider contract tests.

Land arbitrary-chunk decoding, indexed tool assembly, typed protocol errors, and
injected transport. Keep request and stream behavior observable through the
public provider.

Write partition, malformed-data, multi-tool, HTTP, and EOF tests before
replacing the parser. Expected measurement: every partition emits the same event
sequence; `hsx-genui` reaches at least 90% branch and 95% line coverage.

Verify:
`deno test --allow-read --allow-net packages/hsx-genui/ && deno task coverage`.

### Unit 4: make chat turns durable and at most once

Files: GenUI provider/handler/conversation/routes, app-agent adapter, the
todos-copilot example, and E2E tests.

Introduce branded IDs, the `TurnState` ADT, async repository port, full
transcript events, atomic claim, and replay. Preserve the user-facing route
facade where that does not keep an invalid state alive.

Write two-turn and duplicate-stream E2E tests first. Expected measurement: 2
sends retain 1 conversation ID; concurrent and sequential reads perform 1 tool
effect; the second provider request receives the full first transcript.

Verify:
`deno test --allow-read --allow-net packages/hsx-genui/ packages/hsx-agent/ && deno task test:browser`.

### Unit 5: unify the agent loop

Files: the inward-facing AI contracts, GenUI handler, app-agent, and their
tests.

Replace both provider loops with `runToolLoop()`. Keep widget rendering and real
component execution as separate injected capabilities. Re-measure the two c14
functions and combined package branch count.

Expected measurement: 2 c14 loop implementations become 1 exhaustive core; the
comparable 38-branch loop slice is at most 30. Adapter behavior and coverage
stay green.

Verify:
`deno test --allow-read --allow-net packages/hsx-genui/ packages/hsx-agent/ && deno task metrics`.

### Unit 6: restore type claims and remove ambient effects

Files: route/JSX types and normalization, component option types, widget error
types, styles packaging, structured logging, examples, compile fixtures, and
docs.

Land bound routes and recursive path parsing first. Apply breaking intrinsic and
agent-option restrictions only after approval. Embed styles at build time and
inject logging policy.

Expected measurement: wrong route params and partial agent declarations fail
compile fixtures; style import performs 0 runtime reads; `hsxComponent` performs
0 direct `console.error` calls. Branch count is recorded without a ceiling.

Verify:
`deno task check && deno task test && deno run --no-lock tests/fixtures/styles_import_no_read.ts`.

### Unit 7: take the measured mechanical cuts

Files: `hsx-normalize.ts`, widget build tasks, and focused tests.

Apply only the three accepted reductions. Record before and after LOC, AST
branches, maximum function complexity, and test time in this plan or its
completion note.

Expected measurement: `hsx-normalize.ts` moves from 46 to at most 43 branches;
widget `build/tasks.ts` moves from 38 to at most 34. The comparable baseline
moves from 698 to at most 683 after the loop reduction. The final total after
type-driven work is reported separately.

Verify: `deno task test && deno task metrics && deno task release:check`.

## Final gates and target state

The work is complete when:

- format, lint, check, tests, complete-source coverage, and publish dry-run pass
- every classified executable published runtime file appears in coverage
- every published package reaches at least 90% branch and 95% line coverage
  through behavior tests, with no snapshot-only substitute
- arbitrary provider chunking preserves the same events
- one browser conversation carries a complete ordered transcript across turns
- duplicate stream requests cannot duplicate a component mutation
- raw HTML is absent without an explicit capability and contained when enabled
- all documented package imports compile against public exports
- wrong route params fail at compile time instead of rendering `undefined`
- importing the style constant needs no runtime filesystem permission
- GenUI and AppAgent use one exhaustive loop core
- `hsx-normalize.ts` and widget build tasks meet their measured local branch
  targets without changes to renderer or MCP policy cases
- the source dependency graph remains acyclic
- current docs make no claim contradicted by a public behavior test

## What not to touch

- `packages/hsx/render.ts`: keep explicit escaping, raw-text, node-kind, and
  resource-limit cases.
- form and anchor normalization in `hsx-normalize.ts`: their branches encode
  different public rules.
- MCP JSON-RPC parsing and dispatch: the tagged message union and ordered
  authorization/protocol gates are already explicit and well tested.
- `Result<T, E>`: refine error ownership but keep the small tagged result type.
- Lens manifest collection: it is pure, explicit, and separate from the HTTP
  workbench adapter.
- package dependency direction: fix contract placement without creating cycles
  or a new package by default.
- examples as composition roots: fix broken public imports and E2E behavior, but
  do not abstract every `Deno.serve` call.
- completed HTMX plan and vendored HTMX files: they are historical evidence and
  generated upstream artifacts, not refactor targets.

## Evidence commands used for this baseline

```sh
deno --version
deno task check
deno task test
deno fmt --check
deno lint
deno publish --dry-run
deno test --allow-read --allow-net --coverage=<temp> \
  --ignore=packages/hsx-widgets/build/ packages/
deno test --allow-all packages/hsx-widgets/build/
deno coverage --lcov --output=<temp>/main.lcov <temp>
```

Security references:

- [OWASP Cross Site Scripting Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html)
- [W3C CSS Scoping Module Level 1, host selectors](https://www.w3.org/TR/css-scoping-1/#host-selector)
