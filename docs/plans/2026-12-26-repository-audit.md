# Repository Audit

Status: all 56 findings fixed: 45 in code, 6 in documentation, 3 by removal of
the embed path, 1 in the JSR settings, and 1 in both the documentation and the
JSR settings. Some fixes leave a small part open, as listed below. Releases
`v3.1.0`, `v3.1.1`, and `v3.2.0` are on JSR. Date: 2026-12-26. Commit: `ff4487e`
(`v2.0.0`). Scope: all seven packages, 14 examples, tools, CI, and
documentation.

## How to read this ledger

Each finding has one evidence level:

- **Reproduced**: the main audit session ran it and saw the failure.
- **Read**: the main audit session re-read the cited code, and a scout ran it.
- **Scout**: a scout ran or read it, and the main session did not repeat it.

Effort is S, M, or L. Risk is the risk of the fix. Paths are relative to
`packages/` unless they start with `examples/`, `docs/`, `tools/`, or `README`.

## Remaining parts of fixed findings

- **K1**: HTMX itself still loads again after a boosted navigation. The visible
  effect is a second GET on Back. Clicks send one request.
- **A4**: the fix accepts a matching origin only on loopback hosts, or with
  authorization. `allowedOrigins` covers other hosts.
- **D2**: `page` still returns a fragment. The documents now show the host page.
- **W7**: the server still needs a key to start. The documents now say so.
- **A1, A2, A3**: tested against a local twin of the Messages API, not against
  the live API.
- **A9**: without the `owner` option, the conversation ID alone still gives
  access.
- **K11**: when one out-of-band element has more than one target, only the last
  target keeps the shadow root.
- **K13**: a Promise in a `<script>` or `<style>` is still dropped without an
  error.
- **K21**: `busTrigger` still accepts each string, because a custom DOM event
  can have any name. `load` and `every 5s` do nothing there. The guide says so.

Release `v3.1.0` contains the fixes for W1 to W6, W9, a part of W10, and the 16
fixes from foundation step 3 (`511eb8a` to `3a7224b`). The fixes for K18 and K19
came with `v3.1.1`. The fixes from `7765c21` to `4e342cf` came with `v3.2.0`.
The fixes from `f90898b` to `6d1a3f3` came after `v3.2.0`. Commits `bb0368c` and
`a208e0c` deleted the mini-book and five guides, so older paths in this ledger
can be absent.

## Baseline

This table describes `ff4487e`, before the fixes.

| Check                         | Result                                      |
| ----------------------------- | ------------------------------------------- |
| `fmt`, `lint`, `check`        | pass                                        |
| `test`                        | 459 passed, 0 failed (450 and 9)            |
| `test:styles:no-read`         | pass                                        |
| `coverage`                    | pass: branch 91.8-100%, line 95.5-100%      |
| `deno audit`                  | **fail**, exit 1, 7 advisories              |
| `deno publish --dry-run`      | pass                                        |
| `tools/release_check.ts`      | fail, because all versions are published    |
| JSR content against `ff4487e` | equal, except rewritten imports and pragmas |
| 14 examples                   | 13 start without a key, 1 does not (W7)     |

Source is about 9,600 lines, and tests are about 8,800 lines. The last commit is
from 2026-08-30. There are no open issues or pull requests.

**Common cause.** No test runs a real browser, and no test runs an example. The
bus tests use deno-dom with a fake `EventSource`. Findings K1, K2, K3, K11, and
W2 to W6 all pass the present gate.

## Gate and release

**R1 (fixed in `b8c7740`). The quality gate fails.** Reproduced. Effort S, risk
LOW. `deno.lock` pins `fast-uri` 3.1.6 through `ajv`. Two of the seven
advisories are high. Impact: `quality` and `release:check` cannot pass. In a
scratch copy, a lockfile-only move to 3.1.9 gave a clean audit, and the 72 agent
and MCP tests passed. Consumers resolve their own `fast-uri`.

**R2 (fixed in `aec7698` and `9c72358`). A patch release is not possible.**
Reproduced. Effort S, risk LOW. `tools/release_check.ts`
`validatePublishedVersions` fails when any of the seven versions is published. A
simulated 2.0.1 release failed because of the unchanged
`@srdjan/hsx-styles@1.3.0`. The same rule rejects a rerun after a partial
publish. Fix: apply the rule only to packages that changed since the last tag.

**R3 (fixed in the JSR settings). Multi-package releases fail in CI.**
Reproduced with `v3.0.0`, GitHub run 52013227618. Effort S, risk LOW. CI
published `hsx`, then `hsx-widgets` and `hsx-lens` failed with
`actorNotAuthorized`, and the other three were skipped. Cause: only `hsx` and
`hsx-styles` are linked to `srdjan/hsx` on JSR, so CI has no permission for the
other five. The earlier probable cause, a version that JSR does not serve yet,
was wrong. Fix: all seven packages are now linked, and the five missing 0.3.0
versions were published with a local `deno publish` from the tag. For `v3.1.0`,
CI published all changed packages.

**R4 (fixed in `29437a9`). CI runs only on release tags.** Reproduced. Effort S,
risk LOW. `.github/workflows/publish.yml` is the only workflow. No run reports a
problem such as R1 before a release. Fix: run `quality` on push and on a weekly
schedule.

**R5 (fixed in `7765c21`). HTMX is two patch releases behind.** Reproduced.
Effort S, risk LOW. The vendored version is 4.0.0, and 4.0.2 is current. The
4.0.1 notes list fixes for `hx-sync` replace, history navigation, and filtered
polling.

## Core package

**K1 (fixed in `36f4d2e`). The client bus runs more than once after
navigation.** Reproduced in a browser. Effort S, risk LOW.
`hsx/render.ts:299-306` puts the scripts in `<body>`, and HTMX runs them again
after a boosted navigation or Back. `hsx/runtime/hsx-bus.js` has no run-once
guard. One click that must add 1 item added 4, then 9, and 16 after Back.
`toggle-class` cancels itself. A scout also saw one SSE panel open three
connections. Fix: add a guard on `globalThis`.

**K2 (fixed in `cf2c510`). Every page loads in quirks mode.** Reproduced: 14 of
14 examples report `BackCompat`. Effort S, risk MED, because layout can change.
`hsxPage.render()` sends no doctype. Only the `renderHtml` comment
(`hsx/render.ts:438`) says so. Fix: `hsxPage.render()` adds `<!DOCTYPE html>`.

**K3 (fixed in `382d3e9`). Typed props render as dead attributes.** Reproduced.
Effort S, risk LOW. `hsx/render.ts:120` maps only `className`. `htmlFor`,
`httpEquiv`, and `acceptCharset` pass through unchanged, and `<textarea value>`
shows an empty box. All 3 labels in `examples/form-validation` have no control.
A CSP that uses `httpEquiv` has no effect.

**K4 (fixed in `6ed1c1b`). ARIA booleans are wrong.** Reproduced. Effort S, risk
LOW. `hsx/render.ts:130-133`. `aria-pressed={true}` renders without a value, and
the browser does not report the button as pressed. `aria-expanded={false}` is
dropped. The types accept booleans. Fix: write `"true"` or `"false"`.

**K5 (fixed in `d7da458`). A native `target` is lost.** Output reproduced.
Effort S, risk LOW. `hsx/hsx-normalize.ts:46`. `target="_blank"` becomes
`hx-target="_blank"`, also on `<base>` and `<form>`. Fix: pass the four reserved
keywords through.

**K6 (fixed in `59875e7`). Plain JSON can become markup.** Reproduced. Effort S,
risk LOW-MED. `isVNode` in `hsx/jsx-runtime.ts` accepts any object with `type`
and `props`. A component that renders an unvalidated JSON field can output a
live `<script>`. Form posts are not affected. Fix: brand VNodes with a symbol.

**K7 (fixed in `511eb8a`). A 204 or 304 response fails.** Reproduced. Effort S,
risk LOW. `hsx/render.ts:521`, `hsx/hsx-component.ts:71`. The handler runs, and
the client receives 500. `HsxHttpError(304)` makes `handle()` reject.

**K8 (fixed in `84eeb50`). `bind()` accepts dot segments.** Reproduced. Effort
S, risk LOW. `hsx/hsx-types.ts:110`. The ID `..` in `/users/:id/edit` resolves
to `/edit`, and an empty ID gives a URL that `match()` rejects. Fix: throw for
these values.

**K9 (fixed in `f1925e9`). `pushUrl={false}` cannot stop a boosted push.**
Reproduced. Effort S, risk LOW. `hsx/hsx-normalize.ts:158-166` says that absence
means off, but `vendor/htmx/htmx.js` `#resolveHistoryAction` pushes by default
for boosted links. `docs/HTMX_INTEGRATION.md:59` also states the wrong output.
Two tests pin it.

**K10 (fixed in `723c047`). `hsxPage` rejects the project's own components.**
Reproduced. Effort S-M, risk LOW. `hsx/hsx-page.ts:203, 230-236`. `<Loading/>`,
custom elements, and `<noscript>` throw. No test puts a shadow widget in an
`hsxPage`.

**K11 (fixed in `4e7d3d6`). Streamed shadow widgets are blank.** Read; the
browser rule is reproduced. Effort M, risk MED. `hsx/runtime/hsx-bus.js:243-311`
uses `innerHTML`, which does not create declarative shadow roots. Fix: use
`Document.parseHTMLUnsafe`.

**K12 (fixed in `4e7d3d6`). The bus loses valid out-of-band frames.** Read; the
selector error is reproduced. Effort S, risk LOW.
`hsx/runtime/hsx-bus.js:249-257` does not escape IDs, so an ID that starts with
a digit throws and the frame is lost.

**K13 (fixed in `15a8f5d`). A forgotten `await` shows `[object Promise]`.**
Reproduced. Effort S, risk LOW. `hsx/render.ts:373-376`. Fix: throw for a
Promise child.

**K14 (fixed in `6818b40`). A non-ASCII static route never matches.**
Reproduced. Effort S, risk LOW. `hsx/hsx-types.ts:73-80, 102`. `/café/:id`
returns 404 for its own URL.

**K15 (fixed in `4e7d3d6`). A `textContent` SSE panel shows HTML entities.**
Read. Effort S, risk LOW. `hsx/runtime/hsx-bus.js:291-293`. One test pins this
output.

**K16 (fixed in `f2edc0b`). `renderSSE` reports an error for a normal
disconnect.** Read. Effort S, risk LOW. `hsx/sse.ts:135-164` has no cancelled
flag.

**K17 (fixed in `6996c54`). A panel removed by a `delete` swap keeps its
connection.** Scout. Effort S, risk LOW. `hsx/runtime/hsx-bus.js:410` cleans up
only on `htmx:after:settle`.

**K18 (fixed in `a0c5c3b`). Style values change.** Partly reproduced. Effort S,
risk LOW. `hsx/render.ts:86-107`. `--myVar` becomes `--my-var`. A valid
`url(...)` becomes invalid CSS, while `image-set("https://...")` passes the
filter.

**K19 (fixed in `092280c`). `data-hx-*` bypasses the manual attribute ban.**
Reproduced. Effort S, risk LOW. `hsx/render.ts:168`.

**K20 (fixed in `f55e5fd`). HEAD returns 405 for GET components.** Reproduced.
Effort S, risk LOW. `hsx/hsx-component.ts:344`.

**K21 (fixed in `1263ad6` and `777c26c`). Some documented bus behaviour does
nothing.** Scout, partly read. Effort S, risk LOW. `act="hide"` needs a
`.hsx-hidden` rule that only the event-bus example defines. `busTrigger` accepts
`load` and `every 5s`, but they never fire. `behavior="link"` has no output.

## AI packages

**A1 (fixed in `c39a4a4`). The Claude adapter fails on thinking, unknown, and
error events.** Reproduced. Effort M, risk MED.
`hsx-genui/providers/claude-codec.ts:176, 212,
253`. The default
`claude-sonnet-4-6` has thinking off, so it works. Every 5-series model thinks
by default, and most reject `"disabled"`. An `overloaded_error` loses its real
cause. Fix: ignore unknown events, type the `error` event, and return thinking
blocks with tool results.

**A2 (fixed in `b1cf821`). A tool call without arguments can fail.** Code defect
reproduced; the live event shape is not confirmed. Effort S, risk LOW.
`claude-codec.ts:101-107` runs `JSON.parse("")`. The `clear_done` tool in
`todos-copilot` has no arguments. One live call can confirm the trigger.

**A3 (fixed in `5e53021`). An empty reply is stored in the history.** Read.
Effort S-M, risk LOW. `hsx-genui/agent-loop.ts:108-112`. Anthropic documents
empty replies after tool results. The next request then probably fails with 400.
`refusal` and `max_tokens` also look like success, because the stop reason is
ignored.

**A4 (fixed in `97f7b45`). The MCP origin guard does not stop DNS rebinding.**
Reproduced with forged headers, not with a browser attack. Effort S, risk MED.
`hsx-mcp/mcp-handler.ts:88-105` compares `Origin` with a URL that comes from the
`Host` header. A matching forged pair got 200, and the tool ran. A bearer token
blocks it. Fix: without authorization, accept only loopback and listed hosts.

**A5 (fixed in `a1c1c65`). A stalled provider blocks a conversation without
limit.** Read. Effort M, risk MED. `hsx-genui/provider.ts:70-76` has no
`AbortSignal`, and `conversation.ts:357-366` never evicts a running turn. Fix:
add a turn deadline.

**A6 (fixed in `05b48df` and `f4e0555`). The chat send route accepts cross-site
requests.** Read. Effort S, risk LOW-MED. `hsx-genui/components.tsx:369-392` has
no `Origin` check, and no document mentions CSRF. `SameSite` cookies reduce the
risk for applications with login.

**A7 (fixed in `3a7224b`). Each text delta sends the whole reply again.** Read.
Effort M, risk MED. `hsx-agent/app-agent.ts:141-150` and the same case in
`hsx-genui/handler.ts`. A scout measured 1.7 MB of SSE for an 8,000-character
reply with 20-character deltas. That exceeds the 1 MiB replay limit, so a
reconnect can get 409.

**A8 (fixed in `99bd7f9`). Request bodies have no size limit.** Read. Effort S,
risk LOW. `hsx-genui/components.tsx:372`, `hsx-mcp/mcp-handler.ts:166`. A scout
sent a 50 MiB chat message and got 200.

**A9 (fixed in `593d04c`). A conversation has no owner.** Read. Effort M, risk
MED. `hsx-genui/conversation.ts:81-89`. The random ID alone gives read and write
access.

**A10 (fixed in `5b2a63a`). Parallel tool results are sent separately, without
`is_error`.** Read. Effort S, risk LOW. `hsx-genui/providers/claude.ts:71-80`.
The vendor documentation says that this shape reduces parallel tool use.

**A11 (fixed in `197e179`). Common JSON Schema keywords are rejected.**
Reproduced. Effort S, risk LOW. `hsx-agent/registry.ts:31-36`. `format: "email"`
and `example` throw when the registry is created.

**A12 (fixed in `fb79d74`). Truncation can split an emoji.** Read. Effort S,
risk LOW. `hsx-agent/app-agent.ts:69-71`, `hsx-mcp/protocol.ts:154-156`.

**A13 (fixed in `6d1a3f3`). An expired conversation restarts without notice.**
Read. Effort S, risk LOW. `hsx-genui/components.tsx:381-384`.

**A14 (fixed in `b0522bb`, `70e920a`, `f5c7d28`, and `4e342cf`). Smaller
items.** Scout. Effort S each. There is no retry for 429 or 529. `toRequest()`
sends an array as one JSON string. A JSON body to the send route returns 500.
The error reporter helper exists in seven copies. Five copies of the reporter
helper remain: two in `hsx`, and one each in `hsx-genui`, `hsx-agent`, and
`hsx-mcp`.

## Widgets, lens, and examples

**W1 (removed in `2f77562`). The embed build fails for the documented import.**
Reproduced, build exit 1. Effort S, risk LOW. The filter `/^@srdjan\/hsx/` in
`hsx-widgets/build/tasks.ts:154` also catches `@srdjan/hsx-widgets`. The
built-in widgets avoid it with relative imports.

**W2 (removed in `2f77562`). The documented greeting embed URL is blank.**
Reproduced. Effort S, risk LOW. The widget requires `message`, but four places
give only `?name=World`.

**W3 (fixed in `a3afb82`). The polling example stops after one request.**
Reproduced: in 12 seconds, `/stats` 1, `/feed` 1, `/status` 8. Effort S, risk
LOW. `examples/polling/server.tsx:308-315`.

**W4 (fixed in `18fbb8f`). The hsx-components example keeps old counters.**
Reproduced: three counters show after two adds. Effort S, risk LOW.
`examples/hsx-components/server.tsx:50-85`.

**W5 (fixed in `75d2ab0`). The tabs-modal example does not update its state.**
Reproduced. Effort S, risk LOW. The selected tab never changes, and Confirm
leaves the modal open.

**W6 (fixed in `1c021b6`). The todos example nests its root and loses the
filter.** Reproduced. Effort S, risk LOW. `#todo-app` appears twice after one
action, and the Active filter returns to All. `examples/todos/server.tsx:79`
tells the user to copy HTMX v2.

**W7 (documentation fixed in `1263ad6`). `todos-copilot` does not start without
an API key.** Reproduced. Effort S, risk LOW. `examples/README.md:20` says that
`/mcp` needs no key, but `claudeProvider()` throws at startup.

**W8 (fixed in `23111d8`). The lens misses interactions.** Read. Effort S-M,
risk LOW. `hsx-lens/manifest.ts:175-189` omits bus, inherited, and several HTMX
aliases. Nothing emits the `unresolved_route` warning.

**W9 (removed in `2f77562`). The custom-element path is dead code.** Read.
Effort S-M, risk LOW. `toCustomElement` and `buildEmbed` have no production
caller. The build configuration exists three times, and no test runs the real
build task.

**W10 (fixed in `2f77562`, `5462ff7`, `f90898b`, and `e908123`). Smaller
items.** Scout. Effort S each. `catalog.render` throws when a validator throws.
The embed CSP blocks an absolute `bundlePath`. The GenUI prompt includes HTML
guidelines that the model cannot use. Four example `ids.ts` files are unused.

## Documentation

**D1 (fixed in `1263ad6`). The main `hsxPage` example does not type-check.**
Reproduced, TS2741. `README.md:259`, `docs/USER_GUIDE.md:481`. `.Component` does
not call the handler.

**D2 (fixed in `1263ad6`). The generative UI quick start shows no reply.** Read.
Effort M. `hsx-genui/components.tsx:342-367` returns a bare `<div>`, so neither
HTMX nor the bus loads. The README calls it a page shell.

**D3 (fixed in `1263ad6`). The README weather widget depends on `load`.** Read.
`hsx-widgets/catalog.ts:92-118` never calls it.

**D4 (fixed in `1263ad6`). The client bus has almost no documentation.**
Reproduced for the asset. A JSR user must serve `hsx-bus.js`, but no export or
document gives its source. The file is available at
`https://jsr.io/@srdjan/hsx/2.0.0/runtime/hsx-bus.js`.

**D5 (fixed in `1263ad6`). The README shows embeds as published.** Read. Only
the user guide states that they are not.

**D6 (fixed in `1263ad6` and in the JSR settings). Smaller items.** Scout,
partly read. `htmx.logAll()` does not exist in HTMX 4. The quoted manual
attribute error is not the real text. The README examples table omits `ats` and
`event-bus`. No document describes the `ConversationRepository` port. Six JSR
packages have no description.

## Direction options

These are options, not defects.

1. **Browser tests over the examples.** Done in `9f65766`: `quality` runs one
   Chrome test for each of the 14 examples.
2. **Exported browser assets.** An export or helper for `htmx.js` and
   `hsx-bus.js` removes the largest gap for a new JSR user (D4).
3. **A keyless MCP start.** W7 blocks the shortest path to a first MCP tool
   call.
4. **One durable conversation adapter.** The documentation recommends one, and
   none exists.

## Checked and sound

- Text, attribute, and JSON escaping, name validation, and the `on*` ban.
- Rendering time is linear: 10,000 HTMX rows took 23 ms, and 100,000 took 255
  ms.
- Emitted `hx-*` names match what the vendored HTMX reads.
- Turn claims, transcript pairing, and SSE cursor validation.
- MCP authorization runs before the body is read. Raw errors stay private.
- Source has one `any` and no unfinished markers.
- Documentation: 151 imports, 58 links, 69 task names, and 66 paths are correct.

## Rejected candidates

- Superlinear rendering: repeated runs with a prebuilt tree showed noise only.
- `javascript:` URLs and verbatim `<script>` children: documented decisions.
- MCP batch rejection: a deliberate, tested choice, although the 2025-03-26
  revision requires batch support.
- `anthropic-version: 2023-06-01`: still listed by the vendor.

## Limits

- No paid API call was made, so A2 and A3 need one live check.
- The A4 attack used forged headers, not a browser.
- Only Chromium was used. Visual design was not reviewed.
