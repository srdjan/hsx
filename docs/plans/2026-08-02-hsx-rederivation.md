# HSX rederivation plan

Status: proposed\
Date: 2026-08-02\
Baseline commit: `9fac3b2` (`chore(vendor): update HTMX to 4.0.0-beta6`)\
Scope: all seven packages, build tooling, examples, tests, public entrypoints,
documentation, and release gates

## Decision

Keep the package graph, renderer, MCP protocol boundary, widget `Result` type,
and Lens data flow. They are cohesive and their measured complexity follows real
protocol or security cases.

Concentrate the rework on four gaps:

1. GenUI has no tests, loses provider events at valid network chunk boundaries,
   fails to preserve browser conversations, and can replay mutating agent turns.
2. Every widget catalog grants the model a raw HTML and CSS capability. The
   current Shadow DOM wrapper does not contain CSS that targets `:host`.
3. Published API claims exceed the implementation. The documented embed import
   does not compile, JSX route parameters are not tied to their route, and the
   styles package performs filesystem I/O at import time.
4. The declared gate omits format, lint, complete-source coverage, and package
   artifact checks. Existing aggregate coverage hides the unexecuted GenUI
   package.

Do not start with a renderer rewrite. `render.ts` is the largest library
hotspot, but its branches separate escaping, attribute serialization, raw-text
elements, component rendering, and resource limits. Replacing those cases with
dispatch tables would move the same decisions and obscure their order.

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

## Measurement protocol

The baseline uses TypeScript 6.0.3's parser on `.ts` and `.tsx` source. It
excludes tests, declarations, vendor directories, and `node_modules`.

Token LOC is the number of physical lines containing scanner tokens, excluding
blank and comment-only lines. AST branch count includes:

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
edges and per-file fan-in.

The pipeline was first checked against `packages/hsx-styles/mod.ts`. It reports
8 token LOC, 0 branches, and complexity 1 for `readStylesheet`, which matches a
manual source inspection. The same pipeline then measured all 81 source files.

### Source, coverage, and test baseline

Coverage percentages are Deno's instrumented branch and line figures. A dash
means the standard package suite did not load the complete module, so no honest
package percentage exists.

| Module             | Files | Token LOC | AST branches | Highest measured function         | Branch / line coverage    | Tests | Isolated wall time |
| ------------------ | ----: | --------: | -----------: | --------------------------------- | ------------------------- | ----: | -----------------: |
| `hsx`              |    12 |     2,321 |          200 | `propsToAttrs`, c18, 48 LOC       | 92.6% / 92.5%             |   161 |              0.65s |
| `hsx-styles`       |     1 |         8 |            0 | `readStylesheet`, c1              | 100% / 100%               |     2 |              0.03s |
| `hsx-widgets`      |    16 |     1,101 |          142 | `sanitizeAttributes`, c13, 27 LOC | 92.5% / 97.7%             |    86 |              0.53s |
| `hsx-genui`        |     6 |       770 |           88 | Claude `stream`, c18, 101 LOC     | absent                    |     0 |                n/a |
| `hsx-agent`        |     5 |       293 |           39 | stream `start`, c14, 117 LOC      | 88.5% / 92.2%             |    10 |              0.34s |
| `hsx-lens`         |     3 |       968 |           83 | `collectComponentWarnings`, c6    | 83.2% / 92.5%             |     5 |              0.43s |
| `hsx-mcp`          |     5 |       434 |          100 | `parseMessage`, c10, 18 LOC       | 95.4% / 97.2%             |    34 |              0.51s |
| widget build shell |     4 |       369 |           44 | `parseArgs`, c6, 24 LOC           | partial, `gen-entry` only |     9 |              0.26s |
| examples           |    29 |     5,250 |          413 | widget example handler, c12       | not collected             |     0 |                n/a |

Library total: 6,264 token LOC and 696 AST branches.\
Repository total: 11,514 token LOC and 1,109 AST branches.\
Standard suite: 298 package tests and 9 build tests, all passing.\
Instrumented-only aggregate: 91.4% branch, 97.9% function, 94.2% line.

The aggregate is not a complete workspace score because Deno reports only loaded
modules. All six `hsx-genui` runtime files are absent. The future gate must
compare the coverage file list against the published runtime file list and fail
when a runtime file is missing.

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
- `deno task test`: passes, 307 tests in total.
- `deno publish --dry-run`: passes for the workspace.
- `deno fmt --check`: fails on 3 existing files.
- unconfigured `deno lint`: reports 396 diagnostics because it also scans
  vendored browser artifacts.
- first-party TypeScript lint, excluding vendor and the authored browser
  runtime: 65 diagnostics. The largest groups are 30 inline import prefixes, 13
  unnecessary `async` declarations, 7 buttons without explicit types, and 2 JSX
  lists without keys.

The root has no lint task, no format task, and no complete-source coverage task.

## Verified defects and redesigns

### P0: model-authored HTML is an ambient authority

`createCatalog()` always appends `hsx-raw` in
`packages/hsx-widgets/catalog.ts:192-230`, including an empty catalog. The raw
renderer accepts model HTML, preserves `<style>`, and inserts the result in a
closed shadow root (`sanitize.ts:83-85,173-219` and `raw-widget.ts:100-111`).
Attribute handling is a blocklist for `on*` and a few URI schemes, despite docs
calling the whole sanitizer allowlist-based.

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

### P2: test and documentation gates need complete boundaries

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

Documentation fixes belong in the delivery unit that changes the contract:

- make `ARCHITECTURE_REVIEW.md` explicitly historical or archive it; its 2025
  no-tests and no-streaming findings are no longer current
- remove the false immutable Conversation label in `README.md:969` by making the
  value immutable, then keep the label
- replace the absolute "model never writes raw HTML" claim with the explicit
  capability policy
- narrow "zero client-side overhead" to "no mandatory HSX client runtime"
- correct `HsxPage.Component` validation claims if it continues to skip full
  element validation
- compile every public code block that names a package import

## Delivery order

Each unit must end green and be reviewable on its own.

### Unit 0: make the baseline enforceable

Files: `deno.json`, affected first-party TypeScript/TSX, the 3 unformatted
files, and a small metrics/coverage tool.

1. Configure lint to exclude vendor only. Give authored browser runtimes their
   correct lint/type context instead of hiding them.
2. Move inline imports into the root import map, remove unnecessary `async` and
   unused imports, add explicit button types and JSX keys after checking their
   end-user behavior.
3. Add `fmt`, `lint`, `coverage`, `quality`, and `release:check` tasks.
4. Make coverage fail when any published runtime source is absent.
5. Add the AST metric tool with the `hsx-styles` 8 LOC / 0 branch calibration.
6. Normalize publish excludes so test files are either intentionally shipped or
   consistently excluded with recursive globs.

Verify:

```sh
deno fmt --check
deno lint
deno task check
deno task test
deno publish --dry-run
```

### Unit 1: repair the additive public embed boundary

Files: `packages/hsx-widgets/deno.json`, a new embed barrel, docs, example
imports, and import-contract tests.

Add `./embed`, move consumers to it, and type-check documented imports. Do not
export build internals.

### Unit 2: close raw-content authority

Files: widget catalog, raw renderer, sanitizer/sandbox adapter, tests, and GenUI
docs.

Add the tagged policy, disable raw by default after approval, move opted-in
content to the sandboxed boundary, and run browser containment tests.

### Unit 3: fix the provider protocol edge

Files: `packages/hsx-genui/providers/claude.ts`, new pure codec modules, and
provider contract tests.

Land arbitrary-chunk decoding, indexed tool assembly, typed protocol errors, and
injected transport. Keep request and stream behavior observable through the
public provider.

### Unit 4: make chat turns durable and at most once

Files: GenUI provider/handler/conversation/routes, app-agent adapter, the
todos-copilot example, and E2E tests.

Introduce branded IDs, the `TurnState` ADT, async repository port, full
transcript events, atomic claim, and replay. Preserve the user-facing route
facade where that does not keep an invalid state alive.

### Unit 5: unify the agent loop

Files: the inward-facing AI contracts, GenUI handler, app-agent, and their
tests.

Replace both provider loops with `runToolLoop()`. Keep widget rendering and real
component execution as separate injected capabilities. Re-measure the two c14
functions and combined package branch count.

### Unit 6: restore type claims and remove ambient effects

Files: route/JSX types and normalization, component option types, widget error
types, styles packaging, structured logging, examples, compile fixtures, and
docs.

Land bound routes and recursive path parsing first. Apply breaking intrinsic and
agent-option restrictions only after approval. Embed styles at build time and
inject logging policy.

### Unit 7: take the measured mechanical cuts

Files: `hsx-normalize.ts`, widget build tasks, and focused tests.

Apply only the three accepted reductions. Record before and after LOC, AST
branches, maximum function complexity, and test time in this plan or its
completion note.

## Final gates and target state

The work is complete when:

- format, lint, check, tests, complete-source coverage, and publish dry-run pass
- every published runtime file appears in coverage
- `hsx-genui` reaches at least 90% branch and 95% line coverage through behavior
  tests, with no snapshot-only substitute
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

## Keep as-is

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
