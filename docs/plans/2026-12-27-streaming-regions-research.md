# Streaming regions: research result and feature proposal

Status: F1 to F6, the second runtime check, and the features of ranks 1 to 3 are
built, without the WebSocket transport. Date: 2026-12-27.

The question was: which new features give HSX the most value, and are also
original, fast, and safe? The answer comes from 50 web research reports, one
synthesis by a second model (`gpt-6.3-astra`, `xhigh`), and 13 local
experiments. The raw material is local and not in Git:
`handoffs/2026-12-27-feature-research/`.

## Result

Add one concept, the **region**: a part of a page with one target, one
synchronous view, and one data source that can be cancelled. The same region
gives the late part of a streamed page, an HTMX fragment, an SSE stream, and a
WebSocket stream. In 100 random test schedules with 1,000 changes, no client
ended with a wrong state.

```tsx
const stock = (shop: Shop): Region<number, StockError> => ({
  target: id("stock"),
  href: stockRoute.bind(),
  source: watch(shop.onStockChange, () => shop.readStock()),
  view: (n) => <output>{n} available</output>,
  failed: (e) => <p role="alert">{e.tag}</p>,
});

// In the page: the current value streams in, and then stays live.
renderStream(
  <Product.Component panel={place(stock(shop), <Loading />, true)} />,
);

// At the route: fragment, SSE, or WebSocket, from the request.
serveRegion(req, stock(shop));
```

## Fix first

I reproduced each defect on commit `54e832a`. F1 to F6 are now fixed.

Two entries in the table were not correct. F4: HTML has no form for `DELETE`, so
that form now sends nothing without JavaScript, instead of a wrong GET. F7: this
needs no fix, because HTMX logs a warning and Lens reports `missing_target`.
Lens does not yet check `targetInherited` and the targets in `statusSwap`.

| Id | Defect                                                      | Effect                                                                                           | Fix                                                                            |
| -- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| F1 | Text in `<svg><style>` is not escaped                       | A script ran in Chrome (XSS)                                                                     | Use raw text rules only for HTML elements, not inside SVG or MathML            |
| F2 | `renderSSE` does not cancel a source that waits             | 20 of 20 sources stayed active after the clients left                                            | Also accept `(signal) => AsyncIterable`, and abort it in `cancel()`            |
| F3 | `hsxComponent` accepts cross-site POST requests             | The handler ran, status 200 (CSRF)                                                               | Check `Sec-Fetch-Site` and `Origin` for unsafe methods, on by default          |
| F4 | `<form delete>` and `<button post>` have no native fallback | Without JavaScript the browser sends a GET to the current page (HTML rule, not run in a browser) | Write the native attributes, or throw at render time                           |
| F5 | `commandfor={id("box")}` gives `#box`                       | The button cannot find its dialog                                                                | Convert with `idName()`                                                        |
| F6 | `data-hx-*` in `unsafeHtml` is active                       | A request started when the page loaded                                                           | Turn off the `data-hx-` prefix in the default HTMX configuration, after a test |
| F7 | A missing `target` replaces the button that was clicked     | Wrong content in the page (HTMX behavior)                                                        | Report it in development and in Lens                                           |

## Ranked features

Scores are judgments from 1 to 5. The order puts value and evidence first.
"Original" means that the limited search found no equal feature. It is not a
claim of a first invention.

| Rank | Feature                                                                      | Value | Original | Speed | Safety | Cost | Evidence                      |
| ---- | ---------------------------------------------------------------------------- | ----- | -------- | ----- | ------ | ---- | ----------------------------- |
| 1    | `Region` and `watch`: one view over four transports                          | 5     | 4        | 4     | 4      | M    | Prototype, 0 of 100 wrong     |
| 2    | `renderStream` and `defer`: only slow parts stream, and buttons work at once | 5     | 4        | 5     | 4      | L    | Prototype in 3 browsers       |
| 3    | Shared live view: one render for all viewers with equal access               | 5     | 4        | 5     | 3      | M    | Prototype, 500 clients        |
| 4    | Lens checks across targets, responses, forms, and AI tool inputs             | 5     | 4        | 5     | 5      | M    | Reports only                  |
| 5    | Typed failures: status, view, and page target for each expected error        | 4     | 4        | 4     | 5      | M    | Reports only                  |
| 6    | `form(schema)`: field names, limits, parsing, and tool input from one schema | 5     | 2        | 4     | 4      | M    | Strong earlier work           |
| 7    | Faster escaper                                                               | 3     | 1        | 5     | 5      | S    | +18% to +20% pages per second |
| 8    | WebSocket adapter with an origin check and a byte limit                      | 3     | 3        | 3     | 3      | L    | Prototype, no browser test    |
| 9    | Automatic `Vary`, and 304 for unchanged fragments                            | 3     | 2        | 4     | 4      | S    | Reports only                  |

### Measured values

- **Streaming:** the main content appeared after 88 ms, and after 828 ms with a
  buffered page. HTMX lazy loading also needed 88 ms, but each region came 165
  to 171 ms later, with 4 more requests and layout movement (CLS 0.174, not 0).
- **Buttons during the stream:** HTMX waits for the end of the page. Without
  help, a click on a visible button was lost in all 3 browsers. One constant
  script (483 bytes gzip, no class, allowed by a CSP hash) corrected this. It
  also gives Firefox and WebKit the late regions, which only Chrome and Edge
  support without a script.
- **Shared live view:** 100 viewers and 100 changes used 142 ms of server CPU. A
  render for each viewer used 1,346 ms. "Notify and refetch" used 1,571 ms.
- **Pages without slow parts:** no slowdown was seen (1,453 and 1,449 pages per
  second).
- **WebSocket:** a client that stops reading made a simple server queue 248 MB.
  With the byte limit, the queue was 1 MB.

### Nearest earlier work

Phoenix LiveView, Turbo, Livewire, and Datastar push HTML from the server.
React, Marko, and Solid stream late regions. StreetJS uses one view for pages
and fragments. `microsoft/webui` combines native patches with a fallback script.
`htmx-analyzer` checks that a target exists, and `ghtmx` checks status names at
compile time. The combination in ranks 1 to 4 did not appear in the results. No
source that we found describes the lost clicks during a stream.

## API rules from the experiments

1. Keep `renderHtml` synchronous. Do not add async components.
2. Use `defer(load, { fallback, ok, err })`. TypeScript then infers all types,
   and a missing error view does not compile. Do not use `NoInfer` on the error.
3. Wait a short time (20 ms in the test) before the first byte. A region that is
   ready in that time needs no placeholder.
4. A live source subscribes first, and then reads. It sends complete states, and
   skips old ones. Use a log with `Last-Event-ID` for chat messages and AI text.
5. A shared render gets only an access key, never the `Request`.
6. Decide status, cookies, and redirects before the stream starts.

## Do not build

Async JSX, LiveView-style diffs, Deno JSX precompile (it bypasses the HSX
attribute rules), client signals, a global middleware chain, an effect runtime,
WebTransport, 103 Early Hints, presence, and a shared connection for tabs.
Compression for each SSE stream saves many bytes, but it needs memory for each
client and can leak secrets. Keep it for a later, optional feature.

## Platform risk

On 2026-10-09 the Deno team announced one more year of fixes and security
updates: <https://deno.com/blog/cloudflare>. After that they end their
development of the runtime. Deno Deploy closes in April 2027. JSR continues.

The core, routes, and components of HSX already load in Node 24 and Bun 1.4.
Only `assets` fails, in Node, because of its text imports. Add one CI step that
runs the core tests in Node or Bun, and keep each Deno call behind a parameter.

## Not tested

A real network, a proxy that buffers, compression, more than one server process,
access that expires during a stream, back and forward cache, `hsxPage`
validation of late regions, and WebSocket in a browser. Most browser results are
one run. The prototypes have 180 Light FP findings and are not product code.

## Order of work

The units for steps 3 to 5 are in
[2026-12-27-regions-implementation.md](2026-12-27-regions-implementation.md).

1. F1, F2, F3, each with an end-to-end test that fails first. Then F4 to F7.
2. The faster escaper, and the CI step for a second runtime.
3. `Source`, `watch`, `Region`, `serveRegion`, for fragments and SSE.
4. `defer` and `renderStream`, with early HTMX and client bus start.
5. The shared live view, with access expiry.
6. Lens checks and typed failures, and then forms.
7. The WebSocket adapter, only if an application needs it.
