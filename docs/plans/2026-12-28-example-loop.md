# Example loop: plan and evidence

Status: in progress. Date: 2026-12-28.

## Goal

Fable, Astra, and Carbon add examples that solve a hard problem of a real
application, in at most 10 rounds. An example can need a new HSX feature. The
loop stops when a round gives no good idea. The target: HSX is better, faster,
and has more features than other server-rendered UI frameworks, with measured
evidence.

## Work in each round

1. Each model researches other frameworks in one area and proposes at most three
   ideas. It proves each gap with code or with a number.
2. The lead selects ideas that do not overlap, and tests each risky claim in
   Chrome before the build.
3. Each model builds its idea in a detached worktree: first a test that fails
   for the reason of the gap, then the feature, then the example.
4. The lead reviews the diff, breaks the code on purpose to test the tests, runs
   the full gate, and commits to local `main`.

## Round 1

| Unit          | Model | Hard problem                                                    | HSX feature                          |
| ------------- | ----- | --------------------------------------------------------------- | ------------------------------------ |
| `badge-press` | Astra | A form gives a page to a browser and a fragment to HTMX         | `native` of `hsxComponent`           |
| `status-wall` | Fable | A live page returns after an outage, a restart, or a sign-out   | Recovery of a placed region, `until` |
| Renderer      | Astra | A page of 1,000 rows was slower than the same page in React DOM | None: less time for the same HTML    |

### `native`

The gap: the address of a component answers with a fragment. A person without
JavaScript, or a person who opens the address, saw a fragment as the page.

`native?: (props) => Response | BoundRoute` answers a navigation. A route gives
a 303. HSX selects `native` for `HX-Request-Type: full`, for
`Sec-Fetch-Mode: navigate`, and, for a client that sends neither header, for
`Accept: text/html` without `HX-Request`. The history of HTMX and a boosted link
need the first rule: without it, Back replaced the page with a fragment.

### Recovery of a live region

The gap: `EventSource` stops for ever after an answer that is not a stream, for
example a 502 of a proxy. The page then showed old data as if it was live.

The client bus now requests `href` as HTML, waits 1 to 30 seconds between two
requests, and opens the stream again. `data-hsx-live` is `lost` or `ended`, and
the events are `liveLost` and `liveBack`. Only a region from `place()` recovers.
The generative UI chat uses the same attribute, and a second request there can
repeat an effect. `until?: AbortSignal` of `serveRegion` and `renderSSE` ends a
live view at once, for example at a sign-out.

### Renderer

Time for one page, with the conversion to bytes. Each renderer ran in its own
process, in alternating order. Each value is the median of 5 rounds.

| Renderer                       | 1,000 rows | Page with forms |
| ------------------------------ | ---------: | --------------: |
| HSX `renderHtml`, before       |    1.42 ms |         2.76 ms |
| HSX `renderHtml`, now          |    0.84 ms |         1.73 ms |
| HSX `hsxPage`, now             |    1.00 ms |         1.98 ms |
| Preact render-to-string 11.3.0 |    0.78 ms |         1.49 ms |
| React DOM server 19.3.1        |    1.12 ms |         2.00 ms |
| Hono JSX 5.0.6                 |    1.54 ms |         3.05 ms |

Preact is still faster: 7 percent for the rows and 14 percent for the forms. HSX
does more checks: it refuses unsafe element and attribute names, and `hsxPage`
checks the page policies.

The comparison before the commit: 86 responses of the examples and 557 of 560
difficult inputs were identical. The other 3 pass an object as an element name,
and HSX now refuses it.

## Candidates

- **Connections.** Six live regions block each other request of a page over
  HTTP/1.1. A click got no answer in 5 seconds with six regions, and an answer
  in 77 ms with five. A hidden tab can close its streams, and one stream can
  serve all live regions of a page.
- **A failed save.** A `post` that fails shows nothing. `retry` can send it
  again with one key, and a store on the server can apply it one time.
- **`formRows()`.** Typed repeated rows with fixed keys.
- **`memoView()`.** The HTML of an unchanged row stays for the next render. The
  faster renderer makes it less useful.
- **`prefetch`.** A page or a fragment loads on hover or tap.
