# Plan: HTMX 4 conformance audit and upgrade

Status: complete Date: 2026-08-30 Owner: srdjan

> The version numbers below describe the state this plan was written against.
> `4.0.0` stable shipped the same day and the repository now vendors it, so
> every `4.0.0-beta6` reference here is history, not current state.

## Context

The vendored runtime is already `4.0.0-beta6` (`vendor/htmx/htmx.js`). The
2026-06-08 plan completed the version bump and added seven v4 aliases. This plan
closes the conformance gaps that bump left behind: attributes HSX still emits
that HTMX 4 no longer reads, HTMX 4 attributes HSX cannot emit at all, and one
client-side feature that stopped working.

Baseline before any change: `deno task test` = 308 passed, 0 failed.

## Audit result

Clean, no action needed:

- No camelCase `htmx:` event names anywhere in the repo.
- No `hx-vars`, `hx-disinherit`, `hx-inherit`, `hx-params`, `hx-history`,
  `hx-request=`, `htmx.defineExtension`, `HX-Trigger-Name`, or
  `HX-Trigger-After-*`.
- No server code reads any `HX-*` request header, so the v4 `HX-Trigger` to
  `HX-Source` rename and the `tag#id` format change affect nothing.
- `disableElt` already maps to the v4 meaning of `hx-disable`.
- No `delete=` sits inside a `<form>`, so the v4 change to DELETE form data
  affects nothing.
- `hx-swap-oob` is still read by beta6, so the `swapOob` alias stays correct.

Defects, addressed by the workstreams below:

1. SSE is dead in the browser. `packages/hsx-genui/components.tsx:216` emits
   `ext="sse"` plus `sse-connect` and `sse-swap`. HTMX 4 removed `hx-ext`
   (`grep -c hx-ext vendor/htmx/htmx.js` = 0) and moved SSE to the `hx-sse.js`
   extension, which is not vendored. Core beta6 contains zero references to
   `sse-connect` or `sse-swap`. Every AI streaming path is broken client-side.
2. The `ext` alias emits `hx-ext`, an attribute HTMX 4 ignores.
3. Attribute inheritance is unreachable. Beta6 defaults
   `implicitInheritance: false`, so inheritance needs the `:inherited` modifier,
   HSX emits no such attribute, and `render.ts:158` throws on any manual `hx-*`
   prop.
4. Fourteen HTMX 4 attributes have no HSX alias and are therefore unreachable.
5. Every example returns bare-text 404 and 500 responses. HTMX 4 swaps every
   status except 204 and 304, so failures now paint raw error text into the UI.

## Workstreams

### A: first-party SSE in the client bus

HSX owns its SSE client instead of vendoring `hx-sse.js`.

- `hsx-normalize.ts`: move `sseConnect` and `sseSwap` out of the HTMX alias
  table into the bus table, emitting `data-hsx-sse-connect` and
  `data-hsx-sse-swap`. They now mark `usesBus`, not `usesHtmx`.
- `runtime/hsx-bus.js`: open one `EventSource` per `[data-hsx-sse-connect]`
  element, listen for the event named by `data-hsx-sse-swap` (default
  `message`), and insert each frame's data at the position named by the
  element's `hx-swap` attribute (default `beforeend`). Call
  `window.htmx?.process` on inserted content so nested `hx-*` works. Re-scan on
  `htmx:after:swap` and close sources whose element left the document.
- Close protocol. `renderSSE`, the GenUI handler, and the app agent all close
  the stream with no sentinel, so a plain `EventSource` would reconnect and
  re-run the whole AI turn. Export `SSE_CLOSE_EVENT` from `sse.ts` and emit a
  final frame with that event name from all three producers. The bus closes the
  source when it arrives.

Verify: unit tests for the new normalization and for the close frame; boot the
GenUI page and confirm the rendered markup carries `data-hsx-sse-connect` and
the bus script.

### B: delete the `ext` alias

`hx-ext` does not exist in HTMX 4; including an extension script is enough.
Remove the alias from `hsx-normalize.ts`, the `ext` prop from `jsx-runtime.ts`,
the `HsxExt` type from `hsx-types.ts`, the `ext="sse"` use in
`hsx-genui/components.tsx`, the doc comment in `sse.ts`, and replace the
`render.test.ts` test that locks the dead behavior in with one asserting `ext`
is no longer special.

### C: `:inherited` support through suffixed props

For every non-verb alias, generate an `<name>Inherited` variant that emits
`hx-<attr>:inherited`. Add `behavior="boost"` handling to generic elements,
which emits `hx-boost:inherited="true"` because boost on a non-anchor is always
meant for descendants.

### D: full HTMX 4 alias surface

Add `include`, `encoding`, `preserve`, `selectOob`, `replaceUrl`, `validate`,
`config`, `morphSkip`, `morphSkipChildren`, `ignore`, and `historyElt`. Add
`status` as a record alias emitting one `hx-status:<code>` attribute per key.

Two attributes are deliberately excluded, with reasons:

- `hx-action` and `hx-method` collide with the native `action` and `method`
  attributes that `normalizeFormProps` already writes. A typed `Route` covers
  the static case.
- `hx-on:` is inline JavaScript. The client bus (`on` / `act`) is HSX's no-eval
  answer, and `on` is already taken by it.

### E: default `htmx-config` meta

Add an `HtmxConfig` component mirroring `HsxBus`: it renders only
`<meta name="htmx-config">`, never a script. `hsxPage` injects a default
carrying `noSwap: [204, 304, "4xx", "5xx"]` into `<head>` unless the page
already provides its own `htmx-config` meta. This is a deliberate defaults
choice, not a migration bridge: HSX pages keep the behavior where a 4xx or 5xx
body does not swap, and any page can override it.

### Found while implementing

Two more HTMX 2 leftovers surfaced during workstream A, both invisible to the
original sweep because it only searched `.ts`, `.tsx`, and `.md`:

6. `runtime/hsx-bus.js` listened for `htmx:afterSettle`, an HTMX 2 event name.
   HTMX 4 fires `htmx:after:settle`, so the bus never re-scanned after a swap.
   Renamed.
7. `examples/todos-copilot/server.tsx` served `/static/htmx.js` but not
   `/static/hsx-bus.js`, so the newly injected bus script would have 404'd.
   Added, alongside the `serveAsset` helper the event-bus example already used.

Workstream A also exposed a design gap: script injection is detected from the
page being rendered, and the copilot's SSE panel arrives with the AI's first
reply. `HsxPageOptions` gained `injectHtmx` and `injectBus` passthroughs, and
the copilot page sets `injectBus: true`.

## Verification

Run on 2026-08-30, all green:

- `deno task check` clean across 7 packages and 14 examples.
- `deno task test`: 321 passed, 0 failed (up from 308; 13 new tests).
- `deno fmt --check` and `deno lint` clean.
- All 14 examples boot, return HTTP 200, serve HTMX `4.0.0-beta6`, carry the
  `htmx-config` meta, and emit no `hx-ext`.
- SSE verified in a real browser (Playwright) against a page carrying
  `data-hsx-sse-connect` and the real bus runtime: both `message` frames swapped
  in at `beforeend` in order, and after the `hsx-sse-close` frame the stream
  endpoint saw no reconnect over six seconds and no duplicate content.

### Note on the swap sinks

The bus inserts SSE frames with `innerHTML` / `outerHTML` /
`insertAdjacentHTML`, which are the same sinks HTMX uses for a normal swap. The
trust boundary is therefore identical: frames are HTML from the app's own
origin. Point `sseConnect` only at an origin you control. Untrusted HTML has a
separate path, `packages/hsx-widgets/sanitize.ts`.
