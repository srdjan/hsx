# Regions: implementation plan

Status: phases A, B, and C are built. Date: 2026-12-27.

Phase A differs from the plan in three points. `LoadFault` has the one tag
`unavailable`, so that phase B can use it for a late region too. `renderSSE` got
the option `maxAgeMs`, and `serveRegion` uses it. `serveRegion` also has the
option `reportError`, as the other handlers do.

Phase B differs from the plan in three points. The options of `defer()` are
`view` and `failed`, not `ok` and `err`, because `Region` has these names and
`ok()` is a function in the same entry point. A late part that breaks a page
rule shows `failed`. The start script tells the client bus about each part with
the event `hsx:part`.

Phase C is the function `share()`, not a key in `Region`. The key would need one
list for the process, and two applications in one process could then show each
other's data. Only live clients share: a page and a fragment read the current
state themselves, so that a user sees their own change.

The research and the measured values are in
[2026-12-27-streaming-regions-research.md](2026-12-27-streaming-regions-research.md).
This plan covers regions with fragments and SSE (phase A), page streaming (phase
B), and the shared live view (phase C). WebSocket is not in this plan.

## Goal

An application writes one part of a page once. It then uses that part in the
page, as an HTMX fragment, and as a live SSE panel. TypeScript checks the value,
the error, and the target.

## Public API

The API goes in a new entry point, `@srdjan/hsx/regions`. An application that
does not use regions then loads no new code.

```ts
/** The complete current state, again after each change. */
type Source<T> = (signal: AbortSignal) => AsyncIterable<T>;

type Region<T, E> = {
  readonly target: Id<string>;
  readonly href: BoundRoute;
  readonly source: Source<Result<T, E>>;
  readonly view: (value: T) => Renderable;
  readonly failed: (error: E | LoadFault) => Renderable;
};

/** Subscribes, then reads. Reads again after each change, and skips old states. */
const watch: <T>(
  subscribe: (wake: () => void) => () => void,
  read: (signal: AbortSignal) => Promise<T>,
) => Source<T>;

/** The region inside a page. */
const place: <T, E>(
  region: Region<T, E>,
  fallback: Renderable,
  live?: boolean,
) => Renderable;

/** The region at its route: HTML for a GET, a stream for an EventSource. */
const serveRegion: <T, E>(
  request: Request,
  region: Region<T, E>,
  options?: { readonly maxAgeMs?: number },
) => Promise<Response>;
```

Phase B adds `defer(load, { fallback, view, failed, timeoutMs? })`,
`renderStream(node, options)`, `Page.stream()`, and `STREAM_SCRIPT_HASH`.

## Rules

1. `render()` and `renderHtml()` stay synchronous. No component becomes async.
2. With `render()`, `place()` writes the fallback, and HTMX or the client bus
   loads the region. With `renderStream()`, the same JSX puts the region in the
   page stream.
3. A live region always sends complete states, so a reconnect is safe. It sets
   `sseResume`. The client bus then needs no change.
4. `maxAgeMs` closes a stream without the `hsx-sse-close` frame. The browser
   connects again, and the route checks the access again.
5. The new modules have no Light FP finding and no adapter header, except the
   file that creates the HTTP response. The prototypes had 180 findings, so the
   code must be written again, not copied.
6. `Result`, `ok`, and `fail` exist in `@srdjan/hsx-widgets`. The core package
   cannot import them, because widgets depends on the core. Move them to the
   core, and export them again from widgets.
7. The new modules use no `Deno` name, so that `deno task test:bun` runs them.

## Phase A: regions with fragments and SSE

**A1. Result in the core.** Move `packages/hsx-widgets/result.ts` to
`packages/hsx/result.ts`. Accept: no test changes, and widgets exports the same
names.

**A2. `Source` and `watch`.** New file `packages/hsx/source.ts`. Accept: with
100 random orders of read and change, the last value is always the newest state.
After an abort, no subscription stays.

**A3. `serveRegion`.** New file `packages/hsx/region.ts`. A GET with
`accept: text/event-stream` gets a stream from `renderSSE`, and other requests
get the first value. Both responses have `vary: accept`. Accept: an HTTP test
gets the same HTML from both, and a client that leaves stops the source.
`maxAgeMs` ends the stream, and the next request runs the route again.

**A4. `place`.** Accept: a Chrome test shows the fallback, then the state, and
then each change. It also closes the page, and no subscription stays.

**A5. Guide and example.** Change `examples/polling/` or add
`examples/live-region/`, and add a guide section. Accept: the example test runs
in Chrome.

## Phase B: page streaming

**B1. `defer` and `renderStream`.** Status, headers, and cookies are final when
the stream starts. A region that is ready in 20 ms goes into the page with no
placeholder. Accept: fast, slow, nested, failed, and late regions give the same
DOM in Chrome, Firefox, and WebKit.

**B2. Early start.** Send one constant script with the first part of the page.
It starts HTMX and the client bus, and moves late regions in Firefox and WebKit.
Export its CSP hash. Accept: a click on a visible button during the stream sends
one request in all 3 browsers. This works with a policy that has only the hash.

**B3. `hsxPage`.** Add `Page.stream()`, which applies the same page rules. The
rules must also check a late region. Accept: a late region with a forbidden
element reports an error and shows no wrong HTML.

**B4. Compression.** Measure a compressed stream on Deno. The browser must get
each part when the server sends it. Result on Deno 2.9.10 with
`automaticCompression`: a raw client got each part after at most 0.7 ms with
gzip and brotli, and Chrome after at most 1.7 ms with brotli.

## Phase C: shared live view

**C1. One render for one access key.** A region with a key renders once for all
clients with that key. The view gets the key, and never the request. Accept: 100
clients and 100 changes need at most 100 renders, and each client ends with the
newest state. A slow client gets only the newest state.

## Work and review

One `sonnet-implementer` agent does each unit, in the given order. A2 and A1 can
run at the same time. The turn budget is not measured. The main session reviews
each diff and runs `deno task quality` and `deno task test:bun`. Each unit is
one commit.

Phase A adds names and changes none, so a minor version is sufficient.

## Decisions

The user accepted the recommended option for each decision on 2026-12-27.

1. **Names.** (a) `Region`, `place`, `serveRegion`, `watch`. (b) Other names.
   Recommended: (a).
2. **Entry point.** (a) `@srdjan/hsx/regions`. (b) The main entry point.
   Recommended: (a).
3. **Default for `maxAgeMs`.** (a) No limit, and the guide explains the option.
   (b) A limit for each live region. Recommended: (b), because a stream without
   a limit keeps its access after a logout. The value needs your choice: I
   propose 5 minutes, and I did not measure it.
