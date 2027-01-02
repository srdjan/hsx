# Post-v4.2.1 Additive Additions Implementation Plan

Status: complete, released as `v4.3.0`. Do not execute it again.

> **For agentic workers:** REQUIRED SUB-SKILL: Use
> superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver every remaining purely additive feature, UX/accessibility
improvement, refactor, conditional performance optimization, and verification
test from the approved post-v4.1.0 recommendation slate on top of `v4.2.1`
(`3349618`), preserving all existing public contracts and quality gates.

**Architecture:** The work is staged into four dependency-ordered phases: (1)
zero-API verification tests, release export census, and example/CI hygiene that
require no package bumps; (2) the two flagship additive features (`C2′`
cooperative `AbortSignal` propagation across `hsx-agent`/`hsx-mcp` and `C3′`
pure static route-shadowing analysis in `hsx-lens`); (3) opt-in additive
capabilities across `hsx-lens`, `hsx-mcp`, `hsx-agent`, and `hsx-widgets`; and
(4) core accessibility, client-bus edge hardening, compile-time `hsxPage` tag
classification, a benchmark-gated `createAssetHandler` check, docs parity, and
`v4.3.0` release manifests.

**Tech Stack:** Deno 2, TypeScript (strict), SSR JSX (`@srdjan/hsx`), HTMX
`4.0.2`, Semantik `v0.9.0` (`@srdjan/hsx-styles@2.0.1`), Playwright Chrome, Ajv
2020-12, `light-fp-lint`.

**Spec:** Approved post-v4.1.0 dual-model additive recommendations (Slate A +
critiques G1–G7), reconciled against `v4.2.1` (`3349618`) below.

## Reconciliation Against `v4.2.1` (`3349618`)

Three items from the post-`v4.1.0` slate already landed on `main` before this
plan and are intentionally omitted as tasks:

- **`C13b` (`hsx-genui` root `basePath: "/"` and trailing slash fix):** landed
  in `f6690b4`.
- **`C12b` (`hsx-lens` shared `handlesRoute` / `isRecord`):** landed in
  `4368e54`.
- **`C10′a` (CSS
  `[hidden]:not([hidden=until-found]) { display: none !important }`):** shipped
  via Semantik `v0.9.0` in `c60a385`
  (`packages/hsx-styles/vendor/semantik.css`). Task 13 adds the Playwright flex
  regression test proving it end-to-end.
- Note: `tools/assets.bench.ts` was removed in `b21140b` and `hsxPage` added
  `search`/`menu` in `6bdf0d0` (leaving 12 unlisted intrinsic tags). Tasks 14
  and 15 reflect these live baselines.

## Global Constraints

- **Strictly additive:** Zero breaking changes to `v4.2.1` public APIs, default
  wire envelopes, or `HsxManifest` v1 (`version: 1`, existing `HsxWarning` union
  unchanged).
- **Zero-hydration SSR philosophy:** No new client framework, no new runtime
  dependency, no manual `hx-*` / `data-hx-*` attributes in HSX views.
- **Exact Light FP baseline (`tools/light_fp_baseline.json`):** Never raise any
  file/rule count without explicit user approval; never add
  `// @light-fp adapter` to hide findings in pure modules; lower counts whenever
  a refactor removes an existing finding. New pure modules must produce 0
  findings (prefer `readonly T[]`, mapped types over `Record<>` where flagged,
  `export const fn = ...` without overloads, zero `as` casts).
- **Per-package coverage:** `deno task coverage` tests `packages/` and `tools/`
  only (example browser tests do NOT contribute). Every package must stay at >=
  90% branch and >= 95% line coverage; every new source file under `packages/`
  must be loaded by unit tests.
- **Git & Release:** Commit completed tasks atomically to local `main`; never
  run `git push`; `deno task release:check` must pass before completion.

## Review Focus

1. **GenUI durable turn vs aborted `POST /send` request (`Task 6`):** Aborting
   `sourceRequest`'s `AbortController` must NOT abort `invocation.signal` inside
   `createAppAgent`; `toRequest()` must never implicitly inherit
   `sourceRequest.signal`.
2. **Single timeout error report (`Task 6`):** When a signal-aware handler
   throws `signal.reason` (`TimeoutError`) after `turnTimeoutMs`, `reportError`
   must be invoked exactly once (not duplicated by both GenUI's deadline handler
   and `app-agent`'s `executor_failure` branch).
3. **Percent-encoded static segments & distinct duplicate routes (`Task 7`):**
   `findShadowedRoutes()` must detect two distinct components at the same path
   and treat `/café` and `/caf%C3%A9` as equivalent, while returning `[]` for
   method-disjoint routes (`POST` before `GET`).
4. **Preserving panel content on `sseResume` terminal failure (`Task 13`):**
   Under `swap="textContent"` and `swap="none"`, appending
   `<p role="alert">Stream unavailable. Refresh to recover.</p>` must preserve
   existing panel content and mark the panel terminal (`finished`) without
   reopening.
5. **JSR subpath substitution bypassing version checks (`Task 2`):** Mapping
   `@srdjan/hsx-agent/registry` to `jsr:@srdjan/hsx-agent@^0.7.2` (correct
   package/version, dropped subpath) or pointing a workspace import alias at the
   wrong local file must fail `validateWorkspaceExports()`, while keeping
   existing `validateReleaseManifests()` alias fixtures (`hsx -> /core`) green.

## File Structure Map

| Area                                | Files Created / Modified                                                                                                                                                             | Responsibility                                                                                                                                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Example E2E & Hygiene               | `examples/client-bus.test.ts`, `examples/todos-copilot/components.tsx`, `examples/todos-copilot/server.tsx`, `examples/mcp-todos/server.tsx`                                         | Native Chrome SSE recovery (`C17`), flex `hide` check (`C10′`), decoupled `CopilotPanel` (`C12c′`), signal-forwarding invoker examples (`C2′`).                                                          |
| Release & CI Tooling                | `tools/release_check.ts`, `tools/release_check.test.ts`, `tools/channel-contract.test.tsx`, `tools/light_fp_baseline.ts`, `.github/workflows/quality.yml`                            | Workspace export census (`C18b`), three-channel `swapOob` contract (`C18a′`), pinned `light-fp-lint` CI + friendly missing-sibling diagnostic (`C14`).                                                   |
| `@srdjan/hsx-agent`                 | `packages/hsx-agent/types.ts`, `packages/hsx-agent/request-build.ts`, `packages/hsx-agent/app-agent.ts`, `packages/hsx-agent/mod.ts`, `packages/hsx-agent/*.test.ts`                 | `AgentToolInvocation.signal` + `toRequest(..., { signal })` + timeout report dedup (`C2′`), opt-in `observe` (`C6`), seeded `toRequest` property tests (`C18c`).                                         |
| `@srdjan/hsx-mcp`                   | `packages/hsx-mcp/types.ts`, `packages/hsx-mcp/protocol.ts`, `packages/hsx-mcp/mod.ts`, `packages/hsx-mcp/protocol.test.ts`                                                          | Uniform `signal: sourceRequest.signal` (`C2′`), opt-in `toolAnnotations` (`C1″`), opt-in `observe` (`C6`).                                                                                               |
| `@srdjan/hsx-lens`                  | `packages/hsx-lens/analysis.ts`, `packages/hsx-lens/workbench.tsx`, `packages/hsx-lens/mod.ts`, `packages/hsx-lens/analysis.test.ts`, `packages/hsx-lens/manifest.test.ts`           | `findShadowedRoutes` (`C3′`), `findSuppressedStatusSwaps` (`C5′`), `traceHsxEvent` (`C4′`), Agent Tools empty state + opt-in `diagnostics` panel (`C7′`).                                                |
| `@srdjan/hsx-widgets`               | `packages/hsx-widgets/styles.ts`, `packages/hsx-widgets/ssr-adapter.ts`, `packages/hsx-widgets/mod.ts`, `packages/hsx-widgets/styles.test.ts`, `packages/hsx-widgets/widget.test.ts` | `collectLightDomStyles` (`C11`), private `load_error` `{ cause }` preservation (`C13c`).                                                                                                                 |
| `@srdjan/hsx` & `@srdjan/hsx-genui` | `packages/hsx/loading.ts`, `packages/hsx/runtime/hsx-bus.js`, `packages/hsx/hsx-page.ts`, `packages/hsx/assets.ts` (gated), `packages/hsx-genui/components.tsx`, tests               | Motion-safe `Loading` (`C8′`), chat `aria-label` (`C9′`), swap-safe SSE error alert + `CSS.escape` (`C10′b`/`C18d′`), exhaustive `hsxPage` tag map (`C13a′`), conditional `createAssetHandler` (`C15′`). |
| Docs & Release                      | `docs/USER_GUIDE.md`, `CLAUDE.md`, `packages/*/deno.json`, `deno.lock`                                                                                                               | Reference docs + example cross-links (Task 16), `v4.3.0` version/caret bumps & full `release:check` (Task 17).                                                                                           |

---

## Phase 1 — Zero-API Verification, Release Integrity & Example Hygiene

### Task 1 (`C17`): Real-Browser Native `EventSource` `Last-Event-ID` Recovery E2E Test

**Files:**

- Modify: `examples/client-bus.test.ts:1-40` (imports/helper) and end of file
  (new test)

**Interfaces:**

- Consumes: `withPage` from `examples/test_support.ts`, `createSSEResponse`,
  `encodeSSEFrame`, `SSE_CLOSE_EVENT` from `@srdjan/hsx`.
- Produces: Native Chrome Playwright test verifying `Last-Event-ID` recovery
  end-to-end.

- [ ] **Step 1: Add the native `EventSource` recovery test to
      `examples/client-bus.test.ts`**

Import `SSE_CLOSE_EVENT` from `@srdjan/hsx` and add
`Deno.test("client bus: native EventSource resumes with Last-Event-ID and stops on close", ...)`:

- Use `withPage(respond, body)` directly (it already passes `request: Request`).
- Serve `/` with
  `<div id="feed" sseConnect="/resume" sseSwap="message" sseResume swap="beforeend"></div>`.
- On `/resume` hit #1: record
  `seenIds.push(request.headers.get("last-event-id"))`; return a
  `createSSEResponse` that enqueues
  `encodeSSEFrame({ id: "t:1", retry: 50, event: "message", data: "<p>one</p>" })`
  and immediately closes the stream **without** `SSE_CLOSE_EVENT` (never use
  `renderSSE()` here).
- On `/resume` hit #2: record
  `seenIds.push(request.headers.get("last-event-id"))`; return a
  `createSSEResponse` that enqueues
  `encodeSSEFrame({ id: "t:2", event: "message", data: "<p>two</p>" })` and
  `encodeSSEFrame({ event: SSE_CLOSE_EVENT, data: "" })`, then closes.
- On `/resume` hit >= 3: increment counter and return 204.
- In Chrome: `await expect(page.locator("#feed p")).toHaveText(["one", "two"])`,
  assert `seenIds` equals `[null, "t:1"]`, dispatch
  `new Event("htmx:after:settle")` on `document`, wait 150ms, and assert
  `requests === 2`.

- [ ] **Step 2: Run the browser test to verify it passes cleanly**

Run: `deno test --allow-all examples/client-bus.test.ts` Expected: PASS
including
`"client bus: native EventSource resumes with Last-Event-ID and stops on close"`
with zero console/page errors.

- [ ] **Step 3: Commit**

```bash
git add examples/client-bus.test.ts
git commit -m "test(examples): Verify native EventSource Last-Event-ID recovery"
```

---

### Task 2 (`C18b`): Workspace Export & Internal JSR Subpath Census

**Files:**

- Modify: `tools/release_check.ts:55-180,460-504`
- Test: `tools/release_check.test.ts`

**Interfaces:**

- Consumes: `expectedPackages`, `readRootManifest`, `readManifests` in
  `tools/release_check.ts`.
- Produces:
  `export function validateWorkspaceExports(rootManifest: unknown, manifests: ReadonlyMap<string, unknown>): ReadonlyArray<string>`
  called from `import.meta.main`.

- [ ] **Step 1: Write failing tests in `tools/release_check.test.ts`**

Add tests for `validateWorkspaceExports`:

- `"workspace export census passes for matching root aliases and internal JSR subpaths"`
  — accepts a valid fixture containing `@srdjan/hsx` exports
  `{ ".": "./mod.ts", "./core": "./core.ts", "./jsx-runtime": "./jsx-runtime.ts" }`,
  `@srdjan/hsx-agent` exports
  `{ ".": "./mod.ts", "./registry": "./registry-entry.ts" }`, root imports
  matching every export plus `hsx/jsx-runtime -> ./packages/hsx/jsx-runtime.ts`,
  and `hsx-mcp` importing
  `"@srdjan/hsx-agent/registry": "jsr:@srdjan/hsx-agent@^0.7.2/registry"`.
- `"workspace export census rejects dropped JSR subpaths and mispointed local aliases"`
  — (a) changing `@srdjan/hsx-agent/registry` in `hsx-mcp` to
  `"jsr:@srdjan/hsx-agent@^0.7.2"` reports subpath mismatch; (b) changing
  `jsr:@srdjan/hsx-agent@^0.7.2/wrong` reports nonexistent export `./wrong`; (c)
  pointing root `"@srdjan/hsx-agent/registry"` to
  `"./packages/hsx-agent/mod.ts"` reports expected
  `"./packages/hsx-agent/registry-entry.ts"`.
- `"workspace export census passes on the live repository manifests"` — reads
  root `deno.json` and all 7 `packages/*/deno.json` and asserts
  `validateWorkspaceExports(...)` returns `[]`.

- [ ] **Step 2: Run test to verify it fails**

Run: `deno test --allow-read tools/release_check.test.ts` Expected: FAIL
(`validateWorkspaceExports` is not exported).

- [ ] **Step 3: Implement `validateWorkspaceExports` in
      `tools/release_check.ts`**

- Parse each package's `exports` record (`"."` -> subpath `""`, `"./sub"` ->
  subpath `"/sub"`).
- Verify root `deno.json` `imports`: every exported entry of every expected
  package maps to `./${pkg.directory}/${target.replace(/^\.\//, "")}` (handling
  `hsx/jsx-runtime` -> `./packages/hsx/jsx-runtime.ts` explicitly).
- Verify each package's `imports`: for any `jsr:@srdjan/<pkg>@<range><subpath>`
  value, assert the export key (`"."` or `".${subpath}"`) exists in the target
  package's `exports`; AND when the alias key itself is canonical
  (`@srdjan/<pkg>` or `@srdjan/<pkg>/<subpath>` or `hsx/jsx-runtime`), assert
  its subpath matches the JSR subpath (leaving arbitrary non-canonical aliases
  like `hsx -> jsr:@srdjan/hsx@^3.1.2/core` valid).
- Include `...validateWorkspaceExports(rootManifest, manifests)` in
  `import.meta.main`.

- [ ] **Step 4: Run test and Light FP check**

Run:
`deno test --allow-read tools/release_check.test.ts && deno task lint:light-fp`
Expected: PASS; Light FP baseline unchanged.

- [ ] **Step 5: Commit**

```bash
git add tools/release_check.ts tools/release_check.test.ts
git commit -m "test(release): Validate workspace exports and internal JSR subpaths"
```

---

### Task 3 (`C18a′`): Shared Three-Channel `swapOob` + Lens Contract Test

**Files:**

- Modify: `tools/channel-contract.test.tsx:1-242`

**Interfaces:**

- Consumes: `serveComponents`, `createAppAgent`, `createMcpHandler`,
  `createHsxManifest` (`@srdjan/hsx-lens`).
- Produces: Shared OOB contract test pinning identical inner
  `hx-swap-oob="true"` markup across HTTP, App Agent, MCP, and Lens manifest
  extraction.

- [ ] **Step 1: Add the shared OOB contract test to
      `tools/channel-contract.test.tsx`**

Import `createHsxManifest` from `@srdjan/hsx-lens` and add
`Deno.test("one swapOob component keeps identical OOB markup across HTTP, agent, MCP, and Lens", ...)`:

- Define `UpdateNote` (`POST /notes/:id`, `agentName: "update_note"`) rendering
  `<output id="note" swapOob="true">{text}</output>`.
- Verify with `{ id: "A&B/7", note: "hi" }`:
  - HTTP `serveComponents([UpdateNote], ...)` body equals
    `'<output id="note" hx-swap-oob="true">A&amp;B/7:hi</output>'`.
  - `createAppAgent` yields a tool frame containing the exact inner fragment
    wrapped inside
    `<div id="agent-tool-..." class="agent-result" hx-swap-oob="beforeend:#...">...</div>`,
    and transcript `tool_result` equals `"HTTP 200\n" + expectedFragment`.
  - `createMcpHandler` `tools/call` returns
    `content[0].text === "HTTP 200\n" + expectedFragment`.
  - `createHsxManifest` given a sample rendering
    `<UpdateNote.Component text="seed" />` records `swapOob: "true"` and exposes
    `update_note` in `manifest.components`.

- [ ] **Step 2: Run contract test and lint**

Run:
`deno test --allow-read --allow-net tools/channel-contract.test.tsx && deno task lint:light-fp`
Expected: PASS; Light FP baseline unchanged.

- [ ] **Step 3: Commit**

```bash
git add tools/channel-contract.test.tsx
git commit -m "test(contract): Pin swapOob output across HTTP, agent, MCP, and Lens"
```

---

### Task 4 (`C12c′`): Decouple `examples/mcp-todos` from `@srdjan/hsx-genui`

**Files:**

- Modify: `examples/todos-copilot/components.tsx:1-20,130-159`
- Modify: `examples/todos-copilot/server.tsx:1-40,115-135`

**Interfaces:**

- Consumes: `GenUIConversationField` moved to
  `examples/todos-copilot/server.tsx`.
- Produces: `examples/todos-copilot/components.tsx` with zero
  `@srdjan/hsx-genui` imports.

- [ ] **Step 1: Move `CopilotPanel` and its `GenUIConversationField` import into
      `examples/todos-copilot/server.tsx`**

Remove `import { GenUIConversationField } from "@srdjan/hsx-genui";` and
`export function CopilotPanel()` from `examples/todos-copilot/components.tsx`.
Define `CopilotPanel()` privately inside `examples/todos-copilot/server.tsx`
(which already imports `@srdjan/hsx-genui`).

- [ ] **Step 2: Verify zero GenUI dependency in `mcp-todos` and run both example
      tests**

Run:
`deno info --json examples/mcp-todos/server.tsx | rg -n "hsx-genui" || echo "NO_GENUI"`
Expected: `NO_GENUI`

Run:
`deno task check:examples && deno test --allow-all examples/mcp-todos/mcp.test.ts`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add examples/todos-copilot/components.tsx examples/todos-copilot/server.tsx
git commit -m "refactor(examples): Move CopilotPanel out of shared todo components"
```

---

### Task 5 (`C14`): Pin `light-fp-lint` in CI and Improve Missing-Sibling Diagnostic

**Files:**

- Modify: `.github/workflows/quality.yml:25-30`
- Modify: `tools/light_fp_baseline.ts:1-25`

**Interfaces:**

- Consumes: Sibling `../light-fp-lint` checkout (pinned SHA in CI).
- Produces: Deterministic CI lint clone + actionable error message if
  `../light-fp-lint` is missing locally.

- [ ] **Step 1: Inspect the current `light-fp-lint` HEAD SHA locally and pin it
      in `.github/workflows/quality.yml`**

Run: `git -C ../light-fp-lint rev-parse HEAD` Update
`.github/workflows/quality.yml` step `"Get the lint plugin"` to check out that
exact commit SHA (shallow fetch of that ref, not unpinned default branch).

- [ ] **Step 2: Load `light-fp-lint` cleanly in `tools/light_fp_baseline.ts`
      with a clear missing-checkout message**

Replace the static `import lightFp from "../../light-fp-lint/src/mod.ts"` with a
helper using dynamic `await import("../../light-fp-lint/src/mod.ts")` that
catches load failure and throws an explicit error telling contributors to run
`git clone https://github.com/srdjan/light-fp-lint ../light-fp-lint` (requires
zero new Deno permissions).

- [ ] **Step 3: Verify `deno task lint:light-fp` still passes**

Run: `deno task lint` Expected: PASS (`deno lint` + exact Light FP baseline
match).

- [ ] **Step 4: Commit**

```bash
git add .github/workflows/quality.yml tools/light_fp_baseline.ts
git commit -m "chore(ci): Pin light-fp-lint revision and clarify local setup error"
```

---

## Phase 2 — Core Top-3 Features (`C2′` & `C3′`) + Paired Property Tests (`C18c`)

### Task 6 (`C2′` + `C18c`, Rank #1): Cooperative `AbortSignal` Propagation & `toRequest` Property Suite

**Files:**

- Modify: `packages/hsx-agent/types.ts:25-35`
- Modify: `packages/hsx-agent/request-build.ts:45-90`
- Modify: `packages/hsx-agent/app-agent.ts:145-210`
- Modify: `packages/hsx-mcp/protocol.ts:190-210`
- Modify: `packages/hsx-agent/mod.ts`, `packages/hsx-mcp/mod.ts`,
  `examples/todos-copilot/server.tsx`, `examples/mcp-todos/server.tsx` (invoker
  snippets)
- Test: `packages/hsx-agent/app-agent.test.ts`,
  `packages/hsx-agent/request-build.test.ts`,
  `packages/hsx-mcp/protocol.test.ts`

**Interfaces:**

- Consumes: `handleTurn` `signal?: AbortSignal` from
  `packages/hsx-genui/components.tsx`.
- Produces:
  - `AgentToolInvocation.signal?: AbortSignal`
  - `export type ToRequestOptions = { readonly signal?: AbortSignal };`
  - `export function toRequest(component: AgentComponent, args: Record<string, unknown>, sourceRequest: Request, options?: ToRequestOptions): Request`

- [ ] **Step 1: Write failing tests across `request-build.test.ts`,
      `app-agent.test.ts`, and `protocol.test.ts`**

1. In `packages/hsx-agent/request-build.test.ts`:
   - `"toRequest forwards explicit options.signal across GET, DELETE, QUERY, and POST without inheriting sourceRequest.signal"`
     — tests pre-aborted controller, post-aborted controller, and verifies
     aborting `sourceRequest`'s controller does NOT abort the built request when
     `options.signal` is omitted; verifies `req.signal.aborted` and
     `req.signal.reason` (never strict identity `===` per Fetch spec).
   - `"toRequest preserves params and fields across 500 seeded cases"` (`C18c`)
     — deterministic Mulberry32 PRNG generating 500 combinations of path params
     (`/?#&%` and Unicode), scalar/array fields, and
     `GET`/`DELETE`/`QUERY`/`POST`, asserting `component.handle(toRequest(...))`
     observes identical decoded params and field values as HTMX encoding.
2. In `packages/hsx-agent/app-agent.test.ts`:
   - `"turn timeout aborts invocation.signal, lets a handler skip late mutation, and reports the timeout once"`
     — pauses a real `hsxComponent` handler before mutating state under
     `createGenUIRoutes({ turnTimeoutMs: 10, reportError })`; waits for
     `req.signal` abort (`reason.name === "TimeoutError"`), skips mutation,
     asserts `mutations === 0`, asserts `reported.length === 1`, and confirms a
     follow-up turn on the same conversation succeeds.
   - `"aborting sourceRequest does not abort invocation.signal in createAppAgent"`
     — passes a `sourceRequest` created with an `AbortController`, aborts it
     before the tool runs, and asserts `receivedSignal?.aborted !== true`.
3. In `packages/hsx-mcp/protocol.test.ts`:
   - `"tools/call forwards sourceRequest.signal on AgentToolInvocation"` —
     passes an `AbortController`-backed `sourceRequest`, aborts it, and asserts
     `invocation.signal?.aborted === true`.

- [ ] **Step 2: Run the targeted tests to verify they fail**

Run:
`deno test --allow-read packages/hsx-agent/ packages/hsx-mcp/protocol.test.ts`
Expected: FAIL (type/runtime errors on missing `signal` / 4th `toRequest`
argument).

- [ ] **Step 3: Implement `C2′` across `hsx-agent` and `hsx-mcp` and update
      invoker snippets**

- `packages/hsx-agent/types.ts`: add `readonly signal?: AbortSignal;` to
  `AgentToolInvocation`.
- `packages/hsx-agent/request-build.ts`: export `ToRequestOptions` and accept
  `options?: ToRequestOptions`; pass
  `...(options?.signal ? { signal: options.signal } : {})` to both
  `new Request(...)` branches (never reading `sourceRequest.signal`). Export
  `ToRequestOptions` from `packages/hsx-agent/registry-entry.ts`.
- `packages/hsx-agent/app-agent.ts`: pass `signal` in
  `invokeTool({ args: resolution.args, component: resolution.component, sourceRequest, signal })`.
  In the `"failed"` switch branch, skip `reportFailure` when
  `event.error.tag === "executor_failure" && signal?.aborted && event.error.cause === signal.reason`.
- `packages/hsx-mcp/protocol.ts`: pass `signal: sourceRequest.signal` into
  `ctx.invokeTool(...)`.
- Update canonical invoker snippets in `packages/hsx-agent/mod.ts`,
  `packages/hsx-mcp/mod.ts`, `examples/todos-copilot/server.tsx`, and
  `examples/mcp-todos/server.tsx` to forward
  `({ args, component, sourceRequest, signal }) => component.handle(toRequest(component, args, sourceRequest, { signal }))`.

- [ ] **Step 4: Verify tests, Light FP baseline, and coverage**

Run:
`deno test --allow-read --allow-net packages/hsx-agent/ packages/hsx-mcp/ tools/channel-contract.test.tsx && deno task lint:light-fp`
Expected: PASS; zero Light FP changes.

- [ ] **Step 5: Commit**

```bash
git add packages/hsx-agent/ packages/hsx-mcp/ examples/todos-copilot/server.tsx examples/mcp-todos/server.tsx
git commit -m "feat(agent,mcp): Forward cooperative AbortSignal to tool invocations"
```

---

### Task 7 (`C3′`, Rank #2): Static Route-Shadowing Analyzer (`findShadowedRoutes`)

**Files:**

- Modify: `packages/hsx-lens/analysis.ts`
- Modify: `packages/hsx-lens/mod.ts`
- Test: `packages/hsx-lens/analysis.test.ts`

**Interfaces:**

- Consumes: `AgentDescriptor`, `HttpMethod` from `@srdjan/hsx`.
- Produces:
  - `export type HsxRouteInspectableComponent = { readonly path: string; readonly methods: readonly HttpMethod[]; readonly agent?: AgentDescriptor };`
  - `export type HsxShadowedRoute = { readonly kind: "full" | "partial"; readonly method: HttpMethod; readonly intendedRoute: string; readonly winningRoute: string; readonly agentCallable: boolean; readonly tool?: string };`
  - `export const findShadowedRoutes: (components: readonly HsxRouteInspectableComponent[]) => readonly HsxShadowedRoute[];`

- [ ] **Step 1: Write failing tests in `packages/hsx-lens/analysis.test.ts`**

Add tests for `findShadowedRoutes`:

- `"reports full shadow when parameterized route precedes static route on shared method"`
  — `GET /items/:id` before agent-callable `GET /items/new`
  (`agentName: "new_item"`) yields
  `[{ kind: "full", method: "GET", intendedRoute: "/items/new", winningRoute: "/items/:id", agentCallable: true, tool: "new_item" }]`.
- `"distinguishes partial overlap when static route precedes parameterized route"`
  — `GET /items/new` before agent-callable `GET /items/:id` yields
  `kind: "partial"` (zero `"full"` entries).
- `"detects duplicate distinct components and percent-encoded static equivalence"`
  — two distinct `GET /café` and `GET /caf%C3%A9` components produce 1 `"full"`
  shadow; `POST /items/:id` before `GET /items/new` returns `[]`; different
  segment counts return `[]`.
- `"flags non-agent dead HTTP routes with agentCallable false"` —
  `GET /docs/:slug` before non-agent `GET /docs/about` returns
  `agentCallable: false` and `tool: undefined`.

- [ ] **Step 2: Run test to verify it fails**

Run: `deno test --allow-read packages/hsx-lens/analysis.test.ts` Expected: FAIL
(`findShadowedRoutes` not exported).

- [ ] **Step 3: Implement `findShadowedRoutes` in
      `packages/hsx-lens/analysis.ts` and export from `mod.ts`**

Pure algorithm (keep `analysis.ts` at **0** Light FP findings):

- Normalize static segments via `encodeStatic(segment)`
  (`segment.replace(/\P{ASCII}+/gu, (text) => encodeURIComponent(text))`)
  mirroring `packages/hsx/hsx-types.ts`.
- Split each path on `"/"`; compare every ordered pair
  `(earlierIndex < laterIndex)` sharing any `method` in `later.methods` (also
  respecting `earlier.methods.includes(method)`):
  - Skip if segment lengths differ.
  - Skip if any position has two non-param segments whose `encodeStatic` forms
    differ.
  - If every position has `earlier` as `:param` OR equal static segments ->
    `"full"`.
  - Else (at least one position has `earlier` static and `later` `:param`) ->
    `"partial"`.
- Report only the **first** winning earlier route per
  `(laterIndex, method, kind)` (or first full winner, skipping partials once
  fully shadowed).
- Set
  `agentCallable: later.agent !== undefined && later.agent.method === method`
  (and `tool: later.agent?.name` when `agentCallable` is true).

- [ ] **Step 4: Run tests and Light FP check**

Run: `deno test --allow-read packages/hsx-lens/ && deno task lint:light-fp`
Expected: PASS; `packages/hsx-lens/analysis.ts` stays at 0 Light FP findings.

- [ ] **Step 5: Commit**

```bash
git add packages/hsx-lens/analysis.ts packages/hsx-lens/mod.ts packages/hsx-lens/analysis.test.ts
git commit -m "feat(lens): Add static findShadowedRoutes analyzer"
```

---

## Phase 3 — Opt-In Additive Features Across Lens, MCP, Agent & Widgets

### Task 8 (`C5′` & `C4′`): Suppressed `statusSwap` Analyzer & Descriptive Event Tracer

**Files:**

- Modify: `packages/hsx-lens/analysis.ts`
- Modify: `packages/hsx-lens/mod.ts`
- Test: `packages/hsx-lens/analysis.test.ts`

**Interfaces:**

- Consumes: `HsxManifest`, `HsxInteraction` from
  `packages/hsx-lens/manifest.ts`; `DEFAULT_NO_SWAP`, `EventsDescriptor` from
  `@srdjan/hsx`.
- Produces:
  - `export type HsxSuppressedStatusSwap = { readonly page: string; readonly pagePath: string; readonly elementPath: string; readonly statusKey: string; readonly swapSpec: string; readonly message: string };`
  - `export const findSuppressedStatusSwaps: (manifest: HsxManifest, noSwap?: readonly (number | string)[]) => readonly HsxSuppressedStatusSwap[];`
    (defaults `noSwap` to `DEFAULT_NO_SWAP`).
  - `export type HsxEventInspectableComponent = { readonly path: string; readonly events?: EventsDescriptor };`
  - `export type HsxEventTrace = { readonly event: string; readonly emitters: readonly HsxInteraction[]; readonly listeners: readonly HsxInteraction[]; readonly htmxTriggers: readonly HsxInteraction[]; readonly unanalysedTriggers: readonly HsxInteraction[]; readonly declaredEmitters: readonly string[]; readonly declaredConsumers: readonly string[] };`
  - `export const traceHsxEvent: (eventName: string, manifest: HsxManifest, components?: readonly HsxEventInspectableComponent[]) => HsxEventTrace;`

- [ ] **Step 1: Write failing tests in `packages/hsx-lens/analysis.test.ts`**

- `"findSuppressedStatusSwaps flags exact noSwap matches without flagging narrower codes"`
  — sample with
  `statusSwap={{ "422": "target:#e", "42x": "target:#e", "4xx": "target:#e" }}`:
  returns only `"4xx"` under default `DEFAULT_NO_SWAP`, and `[]` under
  `[204, 304]`.
- `"traceHsxEvent connects emitters, listeners, simple from:body triggers, complex triggers, and declared .events"`
  — reproduces `examples/event-bus` wiring for `"filter-changed"` (3 emitters, 2
  `on` listeners, 1 `trigger="filter-changed from:body"` HTMX request, 1
  declared component consumer) plus a complex trigger
  (`"filter-changed delay:200ms, click"`) placed in `unanalysedTriggers`.

- [ ] **Step 2: Run test to verify it fails**

Run: `deno test --allow-read packages/hsx-lens/analysis.test.ts` Expected: FAIL
(`findSuppressedStatusSwaps` / `traceHsxEvent` not exported).

- [ ] **Step 3: Implement both pure helpers in `packages/hsx-lens/analysis.ts`
      and export from `mod.ts`**

- `findSuppressedStatusSwaps`: stringify `noSwap` entries (`String(entry)`);
  inspect `interaction.attrs?.statusSwap` when it is a plain object; emit a
  finding only when `suppressedSet.has(key)`.
- `traceHsxEvent`: match `interaction.attrs?.emit === eventName`; match
  space-delimited tokens in `interaction.attrs?.on`; classify
  `interaction.trigger`: if exact `^<eventName>\s+from:body$` -> `htmxTriggers`,
  else if it mentions `eventName` as a token -> `unanalysedTriggers`; read
  `component.events?.emits` / `.consumes` for declared paths. Maintain 0 Light
  FP findings.

- [ ] **Step 4: Run tests and Light FP check**

Run: `deno test --allow-read packages/hsx-lens/ && deno task lint:light-fp`
Expected: PASS; 0 Light FP findings in `analysis.ts`.

- [ ] **Step 5: Commit**

```bash
git add packages/hsx-lens/analysis.ts packages/hsx-lens/mod.ts packages/hsx-lens/analysis.test.ts
git commit -m "feat(lens): Add findSuppressedStatusSwaps and traceHsxEvent"
```

---

### Task 9 (`C7′`): Lens Workbench Agent Tools Empty State & Opt-In Diagnostics Panel

**Files:**

- Modify: `packages/hsx-lens/workbench.tsx`
- Test: `packages/hsx-lens/manifest.test.ts`

**Interfaces:**

- Consumes: `findShadowedRoutes`, `findShadowedBindings`,
  `findAgentSchemaMismatches` from `packages/hsx-lens/analysis.ts`.
- Produces: `HsxLensOptions.diagnostics?: boolean` (default `false`; when
  `true`, renders a `"Static Checks"` panel alongside `"Warnings"` and renders
  an empty state when no Agent Tools exist; `manifest.json` stays untouched).

- [ ] **Step 1: Write failing tests in `packages/hsx-lens/manifest.test.ts`**

- `"createHsxLens keeps default workbench HTML unchanged when diagnostics is omitted"`
  — verifies no `"Static Checks"` panel and `manifest.json` stays v1.
- `"createHsxLens with diagnostics true renders shadowed routes, schema mismatches, Agent Tools empty state, and unavailable notice for metadata-only components"`
  — (a) with real components having a shadowed route + missing required path
  param, HTML contains both findings; (b) with metadata-only components lacking
  `match()`, HTML explicitly displays
  `"Bound interaction check unavailable (metadata-only components)"` rather than
  claiming clean; (c) with zero agent tools, renders
  `"No agent-callable components."`; (d) zero `<script>` tags emitted.

- [ ] **Step 2: Run test to verify it fails**

Run: `deno test --allow-read packages/hsx-lens/manifest.test.ts` Expected: FAIL.

- [ ] **Step 3: Implement opt-in `diagnostics` panel in
      `packages/hsx-lens/workbench.tsx`**

- Add `readonly diagnostics?: boolean` to `HsxLensOptions`.
- Compute static diagnostics once at `createHsxLens()` construction only when
  `options.diagnostics === true`:
  - Always run `findShadowedRoutes(components)` and
    `findAgentSchemaMismatches(components)`.
  - Run `findShadowedBindings(manifest, components)` only when every component
    in `options.components ?? []` has `typeof c.match === "function"`; otherwise
    mark binding check `"unavailable"`.
- Render the `"Static Checks"` panel and the `"No agent-callable components."`
  empty state only when `options.diagnostics === true`, keeping default
  workbench HTML byte-identical when `diagnostics` is omitted or `false`.

- [ ] **Step 4: Run tests and Light FP check**

Run: `deno test --allow-read packages/hsx-lens/ && deno task lint:light-fp`
Expected: PASS; baseline unchanged.

- [ ] **Step 5: Commit**

```bash
git add packages/hsx-lens/workbench.tsx packages/hsx-lens/manifest.test.ts
git commit -m "feat(lens): Add opt-in workbench static diagnostics panel"
```

---

### Task 10 (`C1″` & `C6`): Opt-In MCP `toolAnnotations` & Shared Opt-In `observe` Hook

**Files:**

- Modify: `packages/hsx-agent/app-agent.ts`
- Modify: `packages/hsx-mcp/types.ts`
- Modify: `packages/hsx-mcp/protocol.ts`
- Modify: `packages/hsx-mcp/mod.ts` (export `McpToolAnnotations`,
  `McpToolAnnotationContext`)
- Test: `packages/hsx-agent/app-agent.test.ts`,
  `packages/hsx-mcp/protocol.test.ts`

**Interfaces:**

- Consumes: `AgentComponent`, `HttpMethod` from `@srdjan/hsx-agent/registry` /
  `@srdjan/hsx`.
- Produces:
  - `AppAgentOptions.observe?: (status: number, html: string) => string`
  - `McpToolAnnotations = { readonly title?: string; readonly readOnlyHint?: boolean; readonly destructiveHint?: boolean; readonly idempotentHint?: boolean; readonly openWorldHint?: boolean }`
  - `McpToolAnnotationContext = { readonly name: string; readonly method: HttpMethod; readonly path: string }`
  - `McpHandlerOptions.toolAnnotations?: (tool: McpToolAnnotationContext) => McpToolAnnotations | undefined`
    (default OFF; emits zero annotations when omitted)
  - `McpHandlerOptions.observe?: (status: number, html: string) => string`

- [ ] **Step 1: Write failing tests in `packages/hsx-mcp/protocol.test.ts` and
      `packages/hsx-agent/app-agent.test.ts`**

- In `protocol.test.ts`:
  - `"tools/list omits annotations by default across GET, POST, PUT, and DELETE"`
    — asserts exact `{ name, description, inputSchema }` objects with zero
    `annotations` key.
  - `"tools/list attaches opt-in toolAnnotations declared by the application"` —
    supplies
    `toolAnnotations: ({ method }) => method === "GET" ? { readOnlyHint: true } : undefined`,
    asserts GET tool has `annotations: { readOnlyHint: true }` and POST tool
    omits `annotations`, while `ctx.tools` stays unchanged.
  - `"tools/call uses custom observe hook when provided"` — asserts
    `content[0].text` equals custom `observe(status, html)` output.
- In `app-agent.test.ts`:
  - `"createAppAgent uses custom observe hook for model tool_result while streaming raw HTML to SSE"`
    — asserts transcript `tool_result.content` equals custom `observe` output
    while streamed SSE frame still carries the rendered HTML.

- [ ] **Step 2: Run tests to verify they fail**

Run:
`deno test --allow-read packages/hsx-agent/app-agent.test.ts packages/hsx-mcp/protocol.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement opt-in `toolAnnotations` and `observe`**

- In `packages/hsx-mcp/protocol.ts`: precompute frozen `listedTools` once in
  `createProtocolContext()` by matching each registered tool back to its
  `component` (preserving `ctx.tools` / `McpHandler.tools` untouched); attach
  `annotations` only when `options.toolAnnotations?.({ name, method, path })`
  returns a non-empty object. Use
  `options.observe ? options.observe(response.status, html) : projectObservation(response.status, html, ctx.observationCap)`
  in `callTool`.
- In `packages/hsx-agent/app-agent.ts`: use
  `options.observe ? options.observe(response.status, html) : projectObservation(response.status, html, observationCap)`.
- Document security warning on `toolAnnotations` noting that MCP clients may
  auto-retry or parallelize tools marked `idempotentHint`/`readOnlyHint`.

- [ ] **Step 4: Run tests and Light FP check**

Run:
`deno test --allow-read packages/hsx-agent/ packages/hsx-mcp/ && deno task lint:light-fp`
Expected: PASS; baseline unchanged.

- [ ] **Step 5: Commit**

```bash
git add packages/hsx-agent/ packages/hsx-mcp/
git commit -m "feat(agent,mcp): Add opt-in toolAnnotations and observe hooks"
```

---

### Task 11 (`C11` & `C13c`): Shadow-Aware `collectLightDomStyles` & Private Widget `load_error` Cause

**Files:**

- Modify: `packages/hsx-widgets/styles.ts`
- Modify: `packages/hsx-widgets/mod.ts`
- Modify: `packages/hsx-widgets/ssr-adapter.ts:130-148`
- Test: `packages/hsx-widgets/styles.test.ts`,
  `packages/hsx-widgets/widget.test.ts`

**Interfaces:**

- Consumes: `Widget` from `packages/hsx-widgets/widget.ts`.
- Produces:
  - `export function collectLightDomStyles(widgets: ReadonlyArray<LightDomStyleable>): string`
    exported from `./styles` and `.`.
  - `WidgetToHsxOptions.reportError?: HsxErrorReporter` forwarded to
    `hsxComponent()`.

- [ ] **Step 1: Write failing tests in `packages/hsx-widgets/styles.test.ts` and
      `packages/hsx-widgets/widget.test.ts`**

- In `styles.test.ts`:
  `"collectLightDomStyles excludes open and closed shadow widgets while keeping none and omitted shadow modes"`
  — given `[lightA, shadowOpenB, shadowClosedC, omittedShadowD, lightA]`,
  returns deduplicated CSS of `lightA` + `omittedShadowD` only, while
  `collectWidgetStyles` still returns all four in order.
- In `widget.test.ts`:
  `"widgetToHsxComponent preserves load_error as private error cause while returning generic 500"`
  — pass `reportError: (cause) => reported.push(cause)` via
  `WidgetToHsxOptions.reportError`, trigger a widget `load_error`, and assert
  HTTP status `500`, body `"Internal Server Error"`, and `reported.length === 1`
  with `(reported[0] as Error).cause` equal to the `load_error` object.

- [ ] **Step 2: Run tests to verify they fail**

Run: `deno test --allow-read packages/hsx-widgets/` Expected: FAIL.

- [ ] **Step 3: Implement `collectLightDomStyles` and `{ cause: error }` in
      `packages/hsx-widgets/`**

- `packages/hsx-widgets/styles.ts`: define
  `type LightDomStyleable = Styleable & Pick<import("./widget.ts").Widget<never>, "shadow">;`
  and `collectLightDomStyles(widgets)` filtering
  `w.shadow !== "open" && w.shadow !== "closed"` before delegating to
  `collectWidgetStyles`. Re-export from `packages/hsx-widgets/mod.ts`.
- `packages/hsx-widgets/ssr-adapter.ts`: forward optional `reportError` in
  `WidgetToHsxOptions` to `hsxComponent`, and change `throw new Error(message);`
  to `throw new Error(message, { cause: error });`.

- [ ] **Step 4: Run tests and Light FP check**

Run: `deno test --allow-read packages/hsx-widgets/ && deno task lint:light-fp`
Expected: PASS; baseline unchanged.

- [ ] **Step 5: Commit**

```bash
git add packages/hsx-widgets/
git commit -m "feat(widgets): Add collectLightDomStyles and preserve load_error cause"
```

---

## Phase 4 — Core Accessibility, Client-Bus & `hsxPage` Hardening, Conditional Perf Gate & Release Prep

### Task 12 (`C8′` & `C9′`): Motion-Safe `Loading` & GenUI Chat Input Accessible Name

**Files:**

- Modify: `packages/hsx/loading.ts:24-73`
- Modify: `packages/hsx-genui/components.tsx:445-465`
- Test: `packages/hsx/hsx-bus.test.ts`, `packages/hsx/hsx-page.test.ts`,
  `packages/hsx-genui/components.test.ts`

**Interfaces:**

- Consumes: `LOADING_STYLES` exact identity check in
  `packages/hsx/hsx-page.ts:229-236`.
- Produces: Motion-safe `Loading` (reduced-motion media query +
  `aria-hidden="true"` on dots; NO `role="status"`) and accessible
  `<input aria-label="Message">` in GenUI page (NO `role="log"`, NO `required`).

- [ ] **Step 1: Write failing tests**

- In `packages/hsx/hsx-bus.test.ts`: assert `renderHtml(Loading({}))` includes
  `@media (prefers-reduced-motion: reduce)`, disables animation on
  `.hsx-loading` and `.hsx-loading-dot`, and emits `aria-hidden="true"` on all
  three `.hsx-loading-dot` spans (and does NOT emit `role="status"`).
- In `packages/hsx/hsx-page.test.ts`: assert `<Loading />` inside `hsxPage()`
  still validates cleanly.
- In `packages/hsx-genui/components.test.ts`: assert rendered chat page
  `<input>` has `aria-label="Message"` and `#genui-messages` does NOT have
  `role="log"`.

- [ ] **Step 2: Run tests to verify they fail**

Run:
`deno test --allow-read packages/hsx/hsx-bus.test.ts packages/hsx/hsx-page.test.ts packages/hsx-genui/components.test.ts`
Expected: FAIL.

- [ ] **Step 3: Apply minimal changes in `loading.ts` and `components.tsx`**

- Append
  `@media (prefers-reduced-motion: reduce) { .hsx-loading, .hsx-loading-dot { animation: none; } }`
  inside the existing `LOADING_STYLES` constant and add `"aria-hidden": "true"`
  to the three `.hsx-loading-dot` spans.
- Add `"aria-label": "Message"` (JSX `aria-label="Message"`) to the built-in
  GenUI chat `<input>`.

- [ ] **Step 4: Run tests and Light FP check**

Run:
`deno test --allow-read packages/hsx/ packages/hsx-genui/components.test.ts && deno task lint:light-fp`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/hsx/loading.ts packages/hsx/hsx-bus.test.ts packages/hsx/hsx-page.test.ts packages/hsx-genui/components.tsx packages/hsx-genui/components.test.ts
git commit -m "fix(a11y): Add reduced-motion to Loading and aria-label to GenUI input"
```

---

### Task 13 (`C10′` & `C18d′`): Swap-Safe SSE Failure Alert, Escaped Bus Selector & Flex `hide` Regression Test

**Files:**

- Modify: `packages/hsx/runtime/hsx-bus.js:180-190,420-445`
- Test: `packages/hsx/runtime/hsx-bus-sse.test.ts`,
  `examples/client-bus.test.ts`

**Interfaces:**

- Consumes: `hsxStyles`, `HSX_STYLES_PATH` from `@srdjan/hsx-styles` in
  `examples/client-bus.test.ts`.
- Produces: Safe terminal SSE failure alerts across `none`/`textContent` swap
  modes, selector-safe event names, and verified flex `hide`/`show` with
  Semantik styles.

- [ ] **Step 1: Write failing tests**

- In `packages/hsx/runtime/hsx-bus-sse.test.ts`:
  - `"sseResume terminal failure appends alert without losing content under swap=none and swap=textContent"`
    — seeds existing text/node inside panel, triggers closed EventSource error,
    asserts `<p role="alert">Stream unavailable. Refresh to recover.</p>` is
    present, existing content is preserved, `data-hsx-sse-error` is set, and
    rescan does not reopen.
  - `"client bus dispatches event names containing selector characters safely"`
    — emits an event containing `"` or `]` (`item:"quoted"`) and verifies
    subscriber executes without throwing `SyntaxError`.
- In `examples/client-bus.test.ts`:
  - `"client bus: hide and show work on display:flex elements with hsx-styles"`
    — loads `/static/hsx.css` via
    `serveAssets(req, { [HSX_STYLES_PATH]: hsxStyles })`, styles `#panel` with
    `display: flex`, clicks hide/show buttons, and asserts `#panel` becomes
    hidden (`display: none`) then visible (`display: flex`).

- [ ] **Step 2: Run tests to verify new unit tests fail**

Run: `deno test --allow-read packages/hsx/runtime/hsx-bus-sse.test.ts` Expected:
FAIL on `swap="none"`/`swap="textContent"` alert and quoted event name.

- [ ] **Step 3: Update `packages/hsx/runtime/hsx-bus.js`**

- In `onBusEvent`: escape `ev.type` via
  `globalThis.CSS?.escape ? CSS.escape(ev.type) : ev.type.replace(/["\\]/g, "\\$&")`
  inside `[data-hsx-on~="..."]`.
- In the `data-hsx-sse-resume` terminal error branch: if
  `pos === "none" || pos === "textContent"`, append the parsed
  `<p role="alert">Stream unavailable. Refresh to recover.</p>` directly via
  `el.append(...parse(alertHtml).childNodes)` instead of routing through
  `insert(el, pos, ...)`; otherwise keep `insert(el, pos, alertHtml)`.

- [ ] **Step 4: Run unit and Chrome browser tests**

Run:
`deno test --allow-read packages/hsx/runtime/hsx-bus-sse.test.ts && deno test --allow-all examples/client-bus.test.ts && deno task lint:light-fp`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/hsx/runtime/hsx-bus.js packages/hsx/runtime/hsx-bus-sse.test.ts examples/client-bus.test.ts
git commit -m "fix(bus): Preserve SSE failure alerts and escape bus event selectors"
```

---

### Task 14 (`C13a′`): Exhaustive Compile-Time `hsxPage` Tag Classification

**Files:**

- Modify: `packages/hsx/hsx-page.ts:1-165`
- Test: `packages/hsx/hsx-page.test.ts`

**Interfaces:**

- Consumes: `JSX.IntrinsicElements` from `packages/hsx/jsx-runtime.ts`.
- Produces: Exhaustive compile-time mapped classification of all 142 intrinsic
  HTML/SVG tags preserving exact `v4.2.1` runtime policy (130 allowed, 12
  explicitly `"denied"`).

- [ ] **Step 1: Write failing parity test in `packages/hsx/hsx-page.test.ts`**

Add
`"hsxPage enforces explicit policy for every intrinsic tag in JSX.IntrinsicElements"`:

- Verify representative allowed semantic (`main`, `search`, `menu`), page
  (`head`, `meta`), and free (`div`, `svg`) tags pass, and all 12 explicitly
  denied tags (`area`, `base`, `embed`, `hgroup`, `iframe`, `map`, `object`,
  `param`, `rp`, `rt`, `ruby`, `track`) throw the exact
  `Element <tag> is not allowed in hsxPage` error.
- Add a compile-time assertion (using exported or internal coverage) that every
  non-custom-element key of `JSX.IntrinsicElements` is classified.

- [ ] **Step 2: Refactor `SEMANTIC_TAGS` / `STANDARD_PAGE_TAGS` /
      `NON_SEMANTIC_TAGS` in `packages/hsx/hsx-page.ts`**

Define:

```ts
type IntrinsicTagName = Exclude<
  keyof JSX.IntrinsicElements,
  `${string}-${string}`
>;
type TagPolicy = "semantic" | "page" | "free" | "denied";
const TAG_POLICY: { readonly [Tag in IntrinsicTagName]: TagPolicy } = { ... };
```

Derive `SEMANTIC_TAGS` and `ALLOWED_TAGS` from `Object.entries(TAG_POLICY)` so
`deno check` fails whenever a future tag is added to `jsx-runtime.ts` without an
explicit `hsxPage` security policy decision. Verify zero increase (or exact
baseline update if lowered!) in `tools/light_fp_baseline.json`.

- [ ] **Step 3: Run tests, type check, and Light FP check**

Run:
`deno task check && deno test --allow-read packages/hsx/hsx-page.test.ts && deno task lint:light-fp`
Expected: PASS; exact Light FP match.

- [ ] **Step 4: Commit**

```bash
git add packages/hsx/hsx-page.ts packages/hsx/hsx-page.test.ts
git commit -m "refactor(hsx): Exhaustively classify intrinsic tags in hsxPage"
```

---

### Task 15 (`C15′` — Conditional Performance Gate): Benchmark `/static/hsx.css` & Conditionally Add `createAssetHandler`

**Files:**

- Scratch benchmark only (outside repo, e.g. in `/tmp` or scratch dir — do NOT
  commit unused bench files per `b21140b`)
- Conditional modify (ONLY if gate passes): `packages/hsx/assets.ts`,
  `packages/hsx/assets.test.ts`

**Interfaces (if gate passes):**

- Produces:
  `export function createAssetHandler(extra?: AssetFiles): (req: Request) => Promise<Response> | null`
  in `@srdjan/hsx/assets`.

- [ ] **Step 1: Measure warm `/static/hsx.css` (Semantik `hsxStyles`) 200 and
      304 latency**

Run a one-off `deno bench` script in scratch comparing
`serveAssets(req, { [HSX_STYLES_PATH]: hsxStyles })` against a prototype
`createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles })` (with isolated
per-handler ETag `Map` + shared module-level `TEXT_ENCODER`) for warm 200, warm
304, and concurrent 304 requests.

- [ ] **Step 2: Evaluate the decision gate**

- **Gate:** Proceed to Step 3 ONLY if warm 304 p75 latency improves by >= 5x
  (and warm 200 improves measurably). Otherwise stop Task 15 here, record the
  measured numbers in the execution recap, and leave `packages/hsx/assets.ts`
  untouched.

- [ ] **Step 3 (Conditional): Write failing tests in
      `packages/hsx/assets.test.ts`**

Add tests verifying:

- Two independent `createAssetHandler({ "/a.css": ... })` instances serving
  different `/a.css` contents return distinct ETags, matching weak/strong
  `If-None-Match` returns 304, and never collide.
- Mutating the caller's original `extra` object after construction does not
  alter the handler's fixed snapshot.
- Unmatched paths and non-GET/HEAD requests synchronously return `null`.
- Bundled `/static/htmx.js` and `/static/hsx-bus.js` continue to work and can be
  overridden by `extra`.

- [ ] **Step 4 (Conditional): Implement `createAssetHandler` in
      `packages/hsx/assets.ts` and verify**

Capture a frozen copy of `extra`, allocate a per-handler
`Map<string, Promise<string>>` evicting rejected promises (matching
`bundledEtags`), share a module-level `TEXT_ENCODER`, and leave
`serveAssets(req, extra)` semantics completely unchanged. Run:
`deno test --allow-read packages/hsx/assets.test.ts && deno task lint:light-fp`
Expected: PASS.

- [ ] **Step 5 (Conditional): Commit**

```bash
git add packages/hsx/assets.ts packages/hsx/assets.test.ts
git commit -m "perf(hsx): Add createAssetHandler with isolated ETag caching"
```

---

### Task 16: Documentation & Runnable Example Cross-Linking

**Files:**

- Modify: `docs/USER_GUIDE.md`
- Modify: `CLAUDE.md`

**Interfaces:**

- Consumes: All landed public symbols from Tasks 6–15.
- Produces: Accurate reference documentation and `deno task example:<name>`
  links across `docs/USER_GUIDE.md`.

- [ ] **Step 1: Update `docs/USER_GUIDE.md` and `CLAUDE.md`**

- Document `AgentToolInvocation.signal`, `toRequest(..., { signal })`
  (explicitly warning never to derive GenUI turn signals from
  `sourceRequest.signal`), `findShadowedRoutes`, `findSuppressedStatusSwaps`,
  `traceHsxEvent`, `HsxLensOptions.diagnostics`,
  `McpHandlerOptions.toolAnnotations` (with retry/concurrency security warning),
  `observe`, `collectLightDomStyles`, and `createAssetHandler` (if Task 15
  passed its gate).
- Link relevant runnable `deno task example:<name>` commands from the
  Components, Pages, Client Bus, Styles, Widgets, Agent, and MCP sections of
  `docs/USER_GUIDE.md`.

- [ ] **Step 2: Verify formatting and markdown link integrity**

Run: `deno task fmt` Expected: PASS (0 formatting issues).

- [ ] **Step 3: Commit**

```bash
git add docs/USER_GUIDE.md CLAUDE.md
git commit -m "docs(hsx): Document post-v4.2.1 additions and link examples"
```

---

### Task 17: Release Manifests (`v4.3.0`), Lockfile Sync & Full Verification Gate

**Files:**

- Modify: `packages/hsx/deno.json` (`4.2.1 -> 4.3.0`)
- Modify: `packages/hsx-agent/deno.json` (`0.7.2 -> 0.8.0`, update internal
  caret floors)
- Modify: `packages/hsx-mcp/deno.json` (`0.5.2 -> 0.6.0`, update internal caret
  floors)
- Modify: `packages/hsx-lens/deno.json` (`0.6.1 -> 0.7.0`, update internal caret
  floors)
- Modify: `packages/hsx-widgets/deno.json` (`0.5.0 -> 0.6.0`, update internal
  caret floors)
- Modify: `packages/hsx-genui/deno.json` (`0.6.2 -> 0.6.3`, update internal
  caret floors)
- Keep unchanged: `packages/hsx-styles/deno.json` (`2.0.1` — untouched since
  `v4.2.1`)
- Modify: `deno.lock`

**Interfaces:**

- Consumes: `tools/release_check.ts` (including new `validateWorkspaceExports`).
- Produces: Release-ready manifests on local `main` passing the entire
  `deno task release:check` gate.

- [ ] **Step 1: Bump changed package versions and internal `jsr:` caret floors,
      then sync `deno.lock`**

Update only packages changed since `v4.2.1` (`hsx`, `hsx-agent`, `hsx-mcp`,
`hsx-lens`, `hsx-widgets`, `hsx-genui`) so every changed package's internal
caret floor starts at the workspace target version, keeping `hsx-styles` at
`2.0.1`. Refresh `deno.lock` via `deno cache` / `deno check`.

- [ ] **Step 2: Run the complete release verification gate**

Run: `deno task release:check` Expected: Exit 0 across `fmt`, `deno lint`,
`lint:light-fp` (exact baseline), `check`, `test`, `test:examples` (Chrome),
`test:styles:no-read`, `coverage` (>= 90% branch / >= 95% line on all 7
packages), `deno audit --frozen-lockfile`, `tools/release_check.ts` (including
`validateWorkspaceExports`), and `deno publish --dry-run --allow-dirty`.

- [ ] **Step 3: Commit release manifests to local `main` (never push)**

```bash
git add packages/*/deno.json deno.lock
git commit -m "chore(release): Prepare hsx 4.3.0 and changed packages"
```
