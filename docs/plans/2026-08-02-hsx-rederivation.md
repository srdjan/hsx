# HSX 2.0 Rederivation Implementation Record

Status: implemented on local `main` on 2026-08-30.

This file records the result of the HSX rederivation. It is not an open plan or
a compatibility guide. Git history contains the superseded proposal, baseline
measurements, and phased migration notes.

## Direct-Cutover Assumptions

- HSX 2.0 has no compatibility layer for the removed route builder, JSX `params`
  prop, raw-content widget, conversation store, or component-tool helper.
- Current examples and package documentation use only the new contracts.
- Application code owns authorization for agent and MCP tool effects.
- Errors exposed to browsers and models stay generic. Applications can receive
  raw causes through private reporter callbacks.
- Generated and vendored artifacts remain outside the rederivation authority
  unless a dedicated task changes them.

## Implemented Contracts

### Core rendering and routes

- `route(path)` derives parameters from the path template. `bind()` validates
  and URL-encodes the final parameter set; `match()` returns decoded strings.
  Parameters have non-empty names and occupy complete slash-delimited path
  segments. Bindings use own properties only.
- JSX URL attributes accept strings or `BoundRoute` values. The disconnected JSX
  `params` prop is invalid, and unbound route objects fail at runtime as well as
  compile time.
- Element and attribute names are validated. Inherited properties and inline
  `on*` event-handler attributes never enter serialized HTML.
- `hsxComponent()` exposes the same `bind()` and `match()` contract as a route.
- `Renderable` includes `PageRenderable`. `Page.render()` and rendering
  `<Page.Component />` apply the same root validation, element checks, and
  runtime-injection policy.
- `encodeSSEFrame()` accepts one `{ event, data, id?, retry? }` object and
  validates protocol-sensitive fields before encoding.

### Widgets and generated UI

- Widget catalogs expose only explicitly registered widgets.
- The built-in raw-content tool, sanitizer, and raw widget module were removed.
- The shared agent loop owns provider turns and tool-call sequencing.
  `createGenUIHandler()` and `createAppAgent()` adapt that loop through the same
  `handleTurn()` event contract.

### Agent registry and effect authority

- `createAgentRegistry()` discovers agent-callable components once, rejects
  duplicate tool names, and compiles each input schema with Ajv's JSON Schema
  2020-12 implementation.
- A schema without `$schema` uses JSON Schema 2020-12. Invalid schemas fail at
  registry construction. Invalid arguments and unknown tools do not invoke
  application effects.
- `createAppAgent()` and `createMcpHandler()` require `AgentToolInvoker`.
  Validated arguments, the selected component, and the originating request cross
  this application-owned authorization and execution boundary.
- `toRequest()` uses the source request only for its URL origin. It does not
  copy credentials or cookies into the component request.
- Optional error reporters receive raw causes. Reporter failures cannot change
  or delay public behavior, and raw failures do not enter model or HTTP
  responses. This includes transport authorization failures.

### Conversation and turn durability

- `GenUIHandler` exposes
  `handleTurn({ turnId, message, history, sourceRequest })` and emits tagged
  frame, transcript, completed, or failed events.
- `ConversationRepository` is an async port with branded conversation and turn
  IDs, immutable snapshots, append-only transcripts, and exhaustive turn states:
  pending, running, completed, or failed.
- The send route queues execution immediately after creating a turn, independent
  of whether a browser opens its stream. Atomic claims serialize turns and keep
  provider and tool effects at most once; stream readers only subscribe to
  stored and live frames. The POST-owned worker retries transient claim failures
  with a bounded policy. Exhaustion atomically fails the pending turn with safe
  error and close frames so it cannot block later turns.
- SSE frames carry stable IDs. `Last-Event-ID` resumes after a sequence number,
  so reconnects replay cached output without repeating the turn.
- The in-memory adapter bounds replay by age and bytes and disconnects slow
  subscribers whose queue limit is exceeded. Applications can provide a durable
  repository without changing the route contract.
- A frame larger than the replay budget is rejected before mutation. If a
  reconnect cursor predates retained frames, the stream returns HTTP 409 with
  `X-HSX-Oldest-Event-ID` instead of silently replaying an incomplete suffix.
  Malformed or future cursors return HTTP 400. A resumable client that reaches a
  terminal connection error presents an explicit generic recovery state.

### MCP transport

- The stateless POST endpoint preserves transport authorization and origin
  checks before protocol handling.
- Supported protocol versions are centralized newest-first as `2025-11-25`,
  `2025-06-18`, and `2025-03-26`.
- An absent `MCP-Protocol-Version` header defaults to `2025-03-26`. Invalid or
  unsupported values return HTTP 400 before JSON-RPC dispatch and tool effects.
- Initialize negotiation echoes a supported requested version or returns the
  newest supported version.
- The default `serverInfo.version` comes from the MCP package manifest.

### Edge and package boundaries

- `@srdjan/hsx-styles` imports CSS as text modules and has no import-time Deno
  filesystem access. The quality gate proves this with `--deny-read`.
- The todos-copilot example binds its listener to `127.0.0.1` and supplies one
  explicit tool invoker to its app agent and MCP handler.
- The root dependency set uses esbuild 0.28.2, Preact 10.29.8, and `@std/path`
  1.1.6. Deno owns lockfile generation.

### Release safety

- Complete-source coverage fails on missing or malformed LCOV records and
  enforces at least 90% branch and 95% line coverage for each published package.
- Release validation reads the root workspace, requires the exact package set,
  validates internal import identity and versions, and compares changed packages
  with the previous reachable release tag.
- Tagged CI fetches complete history and supplies the release tag explicitly.
  The checker verifies that tag points at `HEAD` and matches the main HSX
  package version before any publish dry-run.
- Recursive publish exclusions keep nested tests out of every package.

## Verification Authority

The repository tasks are the release gates:

```bash
deno task test:e2e
deno task quality
deno task release:check
git diff --check
```

Focused contract checks live beside the affected packages:

- route binding, JSX typing, `PageRenderable`, and SSE frame tests in
  `packages/hsx/`
- registry, invocation, and safe-error tests in `packages/hsx-agent/`
- turn claim, transcript, replay, and route tests in `packages/hsx-genui/`
- protocol header, negotiation, manifest-version, and zero-effect tests in
  `packages/hsx-mcp/`
- per-sample target validation in `packages/hsx-lens/`
- import-without-read-permission coverage in `packages/hsx-styles/`

This record has no remaining implementation phases. New work belongs in a new
dated plan tied to a new contract or defect.
