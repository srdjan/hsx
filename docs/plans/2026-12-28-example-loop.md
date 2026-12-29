# Example loop: plan and evidence

Status: complete, 10 of 10 rounds. Date: 2026-12-28.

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

| Unit             | Model  | Hard problem                                                    | HSX feature                          |
| ---------------- | ------ | --------------------------------------------------------------- | ------------------------------------ |
| `badge-press`    | Astra  | A form gives a page to a browser and a fragment to HTMX         | `native` of `hsxComponent`           |
| `status-wall`    | Fable  | A live page returns after an outage, a restart, or a sign-out   | Recovery of a placed region, `until` |
| `release-matrix` | Carbon | A page asks for the same 1,000 rows every 2 seconds             | `etag` of `hsxComponent`             |
| Renderer         | Astra  | A page of 1,000 rows was slower than the same page in React DOM | None: less time for the same HTML    |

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

### `etag`

The gap: a poll rendered and sent the complete HTML, also when nothing changed.
Other frameworks compute an `ETag` from the finished response, so they save the
bytes but not the render.

`etag?: (props) => string | number | undefined` runs after the handler. A
browser that holds the HTML for this value gets a 304, and HSX calls neither
`render` nor `native`. For 1,000 rows, the server time falls from 0.83 ms to
0.02 ms, and the body from 203,044 bytes to 0. Each value is the median of 500
runs. The browser needs 3 to 7 ms to compare the unchanged rows.

Two rules came from tests in Chrome. A page and a fragment at one address never
share a tag, because Chrome sends the tag of a cached fragment when it asks for
the page. A tag of an earlier process never matches, because new view code can
give other HTML for the same value. `serveRegion` has no automatic 304: two
people who use one browser can have the same revision and different HTML.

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

Preact is still faster: HSX needs 7 percent more time for the rows and 16
percent more for the forms. HSX does more checks: it refuses unsafe element and
attribute names, and `hsxPage` checks the page policies.

The comparison before the commit: 86 responses of the examples and 557 of 560
difficult inputs were identical. The other 3 pass an object as an element name,
and HSX now refuses it.

## Round 2

| Unit            | Model  | Hard problem                                                     | HSX feature                                      |
| --------------- | ------ | ---------------------------------------------------------------- | ------------------------------------------------ |
| `parts-catalog` | Fable  | The seventh page of a visit does not load, and Back loses state  | A placed region rests while nobody sees the page |
| `print-room`    | Astra  | Eight live parts of one page need eight connections              | One stream for all live regions of a page        |
| `payout-desk`   | Carbon | The answer to a payment gets lost, and the person sends it again | `once()`: a form is applied one time             |

The gap of `parts-catalog`, measured in Chrome with its default settings: the
back/forward cache keeps a page with an open live stream, and the stream stays
open. After six pages with one live region each, the seventh page showed nothing
in 5 seconds. With closed streams, ten pages loaded with one open stream.

### One stream for the live regions of a page

The gap: each live region used one connection, and a browser opens at most six
connections to one site with HTTP/1.1. With six live regions on a page, a click
got no answer in 5 seconds. With five, it got one in 77 ms.

Regions from `place()` with the same `href` now share one stream, and
`serveRegion(request, [a, b])` serves the list. Each region has its own event
name, revision, and state. For a slow reader, the server keeps only the latest
state of each region. One HTML request recovers all of them. In Chrome with
HTTP/1.1, five windows with nine live regions each used one stream per window,
and a click on Stop showed its result after 49 to 64 ms. In a test with 1,000
viewers, the server had 1,000 readers instead of 8,000. The client bus is 257
bytes larger after gzip.

### A browser form that gets a 204

The gap, found during a review: a person who submits a form before the scripts
load sends a browser form. An answer 204 then left a page whose scripts never
loaded. A component without `native` now answers such a form with a 303 to the
page that sent it, if that page is on the same host.

### `once()`

The gap: a failed save showed nothing. When a person sent it again, a payment
could go out two times. HTMX has no repeat for a form.

`once()` puts a random key into the form, and `run()` applies the form one time.
The same key with other data is a conflict, so a changed form cannot get the
result of the earlier one. The client bus sends only a form with a key again,
and only when no answer arrives or after 408, 429, 502, 503, or 504. The repeats
stay inside one HTMX request, so the indicator and a disabled button stay
correct. A change of the form stops them.

The lead replaced most of the first version: the repeat code went from 232 to
104 lines, and the example from 550 to 272. A break of the code in 22 ways made
a test fail each time. The results are in the memory of one process. With
several processes, an application needs a unique key in its database.

## Round 3

| Unit         | Model | Hard problem                                                              | HSX feature                                    |
| ------------ | ----- | ------------------------------------------------------------------------- | ---------------------------------------------- |
| `price-desk` | Fable | An agent starts a change, and the data changes before a person agrees     | `preview` of `hsxComponent`                    |
| `box-office` | Astra | The HTMX request and the browser request of one form book different seats | `formRequests()` in `@srdjan/hsx-lens/testing` |

### `preview`

The gap: a confirmation shows the arguments of a change, not its effect. In a
trial, an agent deleted 3 of 5 records, and no person saw it. In another trial,
a person approved a change of 3 rows, and the handler changed 4.

`preview` answers a POST with 202 and a form that shows the plan. The approval
is an HMAC over the request and the HTML of the preview, so the server keeps no
state. `handler` gets the approved plan. If the HTML is different at the
approval, the answer is a 409 with the new preview. The same form works without
JavaScript. A model never gets the approval: `hsx-agent` and `hsx-mcp` remove it
from the text and refuse it as an argument.

In the tests, the handler writes 0 rows that the person did not see. The lead
broke the code in 14 ways, and a test failed for each one. The review found one
fault: a browser sends CRLF for a line break and HTMX sends LF, so a person had
to approve such a text two times.

### `formRequests()`

The gap: a test wrote its own request, so a renamed field or a wrong `action` in
the page did not fail the test. Astra put ten faults into two examples. The
present checks found four, and eight with the new function. Astra selected the
faults, so this is not a rate for real projects.

`formRequests()` reads the rendered form, sets the values that the person gives,
and returns the HTMX request and the browser request. A test sends both to the
real handler. In Chrome, seven kinds of forms gave the same method, address, and
body as the function, with and without JavaScript. It supports 26 of the 30
forms of the examples, and it reports the other four as not supported.

## Round 4

| Unit           | Model | Hard problem                                          | HSX feature                                                   |
| -------------- | ----- | ----------------------------------------------------- | ------------------------------------------------------------- |
| `import-desk`  | Fable | A long import stops when the person closes the window | `work()`: it continues, starts one time, and stops on request |
| `invoice-desk` | Astra | A form has lines that a person adds and removes       | Rows in `formFields()`                                        |
| `file-upload`  | Fable | A file that is too large shows its error after 31 s   | `sizeLimit`, `uploadProgress`, and `uploadStop`               |

### `work()`

The gap: `share()` stops its source when the last viewer leaves. In a trial, the
import reached step 3 of 10. With `work()`, it reached step 10.

`work()` holds long work for a key: `start`, `stop`, and a `source` with the
status and the last value for a live region. A second start of the same key does
nothing. In Chrome, the window closed at 600 rows, and a new window showed
1,100. Stop got its answer in 321 ms. The work is in the memory of one process,
and a restart of the server ends it.

### Rows in a form

The gap: `formFields()` read only fields with a fixed name. An invoice needed
its own parser, its own errors, and its own schema for an agent.

`formFields({ lines: { rows, max } })` reads a group of rows. Each row has a
key, and its controls have names such as `lines.k3.quantity`. An error stays at
its row after a person removes another row. The agent gets an array for the same
group. The lead rewrote the parser: each row is a small flat form. A break of
the code in 20 ways found four promises without a test and one filter that did
nothing.

### Upload

The gap: `fetch` reports no upload progress, and HTMX 4 uses `fetch`. A file
above the limit went to the server completely before its error came.

`sizeLimit` on a file input refuses a large file before a request. The events
`uploadProgress` and `uploadStop` show the progress and stop the request. Fable
measured a file of 30 MB at 1,000 kB per second: the message now comes after 21
ms with 0 requests, and before it came after 30.9 seconds.

Two limits stay. An answer 307 to another origin that permits it still receives
the file. A selection that the browser restores gets only the check of the
server.

### A smaller client bus

The bus went to the browser with its comments. It now goes out without them:
from 11,612 to 7,307 bytes after gzip, and 7,847 bytes with the upload. A test
keeps it below 8,000 bytes.

## Round 5

| Unit          | Model  | Hard problem                                     | HSX feature                  |
| ------------- | ------ | ------------------------------------------------ | ---------------------------- |
| `final-eight` | Astra  | Fifty changes in two seconds cause fifty updates | `minIntervalMs` of `watch()` |
| Task `dev`    | Carbon | After an edit, the browser keeps the old page    | `@srdjan/hsx/dev`            |

### `minIntervalMs`

The gap: when each viewer reads fast enough, each change causes a read, a
render, and an update for each viewer.

`watch(subscribe, read, { minIntervalMs })` starts at most one read in each
interval. The first change after a quiet time comes at once, and the last change
always arrives. Astra measured `votes` with 1,000 viewers and 50 votes at
intervals of 40 ms. Each value is the median of five runs.

| Measurement                          |   Before | With 250 ms |
| ------------------------------------ | -------: | ----------: |
| Processor time of the server         |   451 ms |      210 ms |
| Bytes of all updates                 |  11.8 MB |      2.3 MB |
| All viewers have the last vote after | 1,970 ms |    2,159 ms |

### The development module

The gap: `deno run --watch` starts the server again after an edit, but the
browser keeps the old page. A person had to load it again, and lost the typed
texts and the open dialog. A click that caused a server fault showed nothing.

`deno run --watch --preload=jsr:@srdjan/hsx/dev` loads a module that wraps
`Deno.serve`. The application does not import it, so it cannot run in production
by accident. After a start of the server, the page gets its HTML again and
changes in place with the morph of HTMX. In Chrome, an edit was visible 279 ms
after the save, and Deno needed 247 ms of this to start again. Each value is the
median of seven edits.

The lead replaced the first version: from 464 to 235 lines. Its Chrome test
never ran, because its server used functions that HSX does not have.

## Round 6

Two agents used a new method. Fable built a rental shop from the guide alone and
wrote down each problem. Astra built one parts-ordering application in HSX, in
Hono with HTMX, and in Datastar, and measured all three.

| Unit          | Model | Hard problem                                                 | HSX feature                      |
| ------------- | ----- | ------------------------------------------------------------ | -------------------------------- |
| `rental-shop` | Fable | After a sign-out or a save, HTMX stays on the wrong page     | Done: `leave` of a component     |
| Asset files   | Astra | Each page asks the server again for three unchanged files    | Addresses with a content version |
| Defects       | Lead  | An "All" filter fails, and an error changes only the address | None                             |

### The comparison of Astra

Each value is the median of five runs. The numbers are from before the change of
the asset files.

| Measurement                             |    HSX | Hono and HTMX | Datastar |
| --------------------------------------- | -----: | ------------: | -------: |
| Lines of the application                |    149 |           168 |      154 |
| First load, all bytes                   | 23,302 |        14,972 |   15,753 |
| Requests of the first load              |      4 |             3 |        3 |
| One change, all bytes                   |    685 |           669 |      640 |
| Server time for a page, without network |  13 us |          4 us |     4 us |
| Works without JavaScript                |    yes |           yes |      yes |

HSX has the fewest lines and the largest first load. The client bus is 7.8 kB of
it. The bus has the recovery of live regions, the repeat of a lost form, and the
upload progress, which the other two applications do not have.

### Addresses with a content version

The gap: the browser asked for HTMX, the bus, and the style kit again on each
page. A stylesheet stops the first paint, so each page waited for the network.

The address of each file now has the start of its content hash, and the browser
keeps the file for a year. `assetHref()` does this for the files of an
application. The server compares the version with the present file, so an old
address never gets a wrong promise. In Chrome with 100 ms latency, for the page
after the first one:

| Measurement              | Before |    Now |
| ------------------------ | -----: | -----: |
| First paint              | 236 ms | 124 ms |
| Requests for these files |      3 |      0 |

### Another page after a change

The gap: with HTMX, a sign-out or a save could not open another page. The
application had to know the header `HX-Redirect` and answer a browser form in a
different way. A `check` also could not compare two fields.

`leave` of `hsxComponent` returns a route. HTMX gets a 204 with `HX-Redirect`, a
browser form gets a 303, and an agent gets the normal result. `HsxHttpError` has
the same option, so one guard can send a signed-out visitor to the sign-in page.
`headers` can use the result of the handler, for example for a session cookie.
The second argument of a `check` has the other valid values.

`rental-shop` shows this with a sign-in and a rental between two dates. Open
limits: the cookie was tested in Chrome only. A `Secure` cookie does not work on
plain HTTP outside `localhost`.

### Two defects

A `<select>` with an "All" option sends an empty value, and `parse()` refused
it, so each filter of the page failed. After a 4xx or 5xx answer, `pushUrl`
changed the address, but the page stayed.

## Round 7

Fable was an outside developer again, with a part of the RealWorld application
"Conduit". It wrote down each problem and compared its lines with a SvelteKit
version. Astra compared HSX with the present agent protocols.

| Unit          | Model  | Hard problem                                                | HSX feature                 |
| ------------- | ------ | ----------------------------------------------------------- | --------------------------- |
| `newsroom`    | Fable  | A link to a deleted article does nothing                    | Done: `errorPage`, `"back"` |
| Task `dev`    | Carbon | A click changes nothing, and no message says why            | Done: messages in the page  |
| None          | Astra  | A client with only the present MCP revision gets a 400      | Done: revision `2026-07-28` |
| `room-change` | Astra  | A model and a chat get private notes and hidden form values | Done: `agentView`, MCP Apps |

### An error is a page

The gap: HTMX does not swap a 4xx answer, so a boosted link to a deleted article
did nothing. Without JavaScript the person got a bare text without navigation.

`errorPage` of `serveComponents` shows the text of an error in the layout of the
application, with the same status. For a boosted link, HTMX gets `HX-Redirect`
to the same address, and the browser loads the page. This takes two requests,
because HTMX applies `noSwap` last. Fable wrote the same by hand in 23 lines,
and an application now needs 4.

`native: "back"` returns a browser form to the page that sent it, with its
filter and page number.

### Why nothing changed

In development, the page now names a 4xx answer that no status rule permits, an
out-of-band element without a target, and an ID that two elements have. HTMX is
silent in each case.

### The present MCP revision

One endpoint answers `2026-07-28` and three older revisions. The official client
works with it in three modes: pinned to the newest revision, automatic, and
pinned to `2025-11-25`. Before, the automatic client used the old revision, and
the pinned one failed.

### One part of an answer for a model

The gap: a model read the complete HTML of an answer, also a private note and
the hidden fields of a form.

`agentView: id("plan")` gives a model only this element. In `room-change`, the
model gets 380 characters, and the complete answer has 750. A client with MCP
Apps shows the same element in the chat, without a second view.

The first design searched the element with an HTML parser. It refused comments,
scripts, and text areas, and it needed 22 test cases. Now the renderer reports
the position of the element. The time for 1,000 rows stays at 0.30 ms.

### Three defects

- HTMX started again after each boosted link, so Back asked for the same page
  two times. The served file now starts one time in a page.
- With `swapOob={true}`, HTMX ignored the answer of a second fast click. The
  todos copilot showed a wrong list. The guide now names `outerMorph` for this.
- A browser form with a 204 lost its `Set-Cookie` header.

## Round 8

The three models did not look for new examples first. Fable did an accessibility
audit of all examples, Astra did a load test, and Carbon measured navigation.
Each one found defects, and each one gave one new feature.

| Unit            | Model  | Hard problem                                              | HSX feature                       |
| --------------- | ------ | --------------------------------------------------------- | --------------------------------- |
| None            | Fable  | A screen reader is silent after a boosted link            | Done: title and focus in the page |
| `bulk-archive`  | Astra  | A person closes the chat, and the agent continues to work | Done: stop of an agent turn       |
| `parts-catalog` | Carbon | A native link waits for the server after the click        | Done: `prefetch` on a link        |
| None            | Carbon | A slow answer replaces the page of a later click          | Done: the newest click wins       |

### The accessibility audit

Fable ran axe 276 times on the examples and pressed 134 controls with the
keyboard. Two axe rules failed, and 16 of the 134 controls lost the focus. The
examples now give a changed element an `id` or morph it. Two causes were in HSX:

- After a boosted link, HTMX replaces `<body>`, and a screen reader does not say
  the new title. A native page load says it.
- `disableElt` disables the button that the person pressed, so the focus moves
  to `<body>`. HTMX enables the button again, but does not return the focus.

`/static/htmx.js` now does both, with 348 more bytes after gzip. The development
module names a swap that loses the focus.

Not measured: a test with a person who uses a screen reader. The tests read the
accessibility tree of Chrome.

### The load test

Astra compared HSX with Hono on Deno 2.9.10, median of three runs. The lead did
not repeat this test.

| Measurement                       | HSX    | Hono   |
| --------------------------------- | ------ | ------ |
| Pages of 100 rows for each second | 29,685 | 16,887 |
| Last of 1,000 live viewers, ms    | 19.9   | 23.1   |
| Memory for each live viewer, kB   | 12.1   | 14.4   |

The test found three defects, and all are repaired:

- `once()` ran a form a second time when its store had 10,000 newer keys.
- `work()` kept the results of old keys after their viewers left.
- `status-wall` lost visits after 100 entries.

### Stop of an agent turn

The gap: after the reader left at step 2, all 8 steps ran. The chat of
`createGenUIRoutes` now has a Stop button. No tool starts after the stop. A tool
that already runs can complete, and the chat says so.

### The newest click wins

Each boosted link has its own queue in HTMX. The first answer that arrives last
replaced the page of the later click, also after the Back button. The browser
now drops the older page request, as it does for native links.

### A page before the click

`prefetch` on `<a>` loads a page when the pointer rests on the link, or with
`"tap"` when the press starts. HSX writes one constant script with speculation
rules. Carbon measured the time from the click to the new page: 180 ms for a
plain link, 96 ms with `"tap"`, and 16 ms with hover.

A loaded page can be old after a change. After each change that HTMX sends, the
page drops the loaded pages. After a form of the browser, and after `leave`, the
answer has the header `Clear-Site-Data: "prefetchCache"`. Firefox and Safari
ignore the rules.

## Round 9

Fable built a week calendar as an outside developer. Astra reviewed the safety
of applications. Carbon measured the first visit on a slow connection.

| Unit           | Model | Hard problem                                                        | HSX feature                       |
| -------------- | ----- | ------------------------------------------------------------------- | --------------------------------- |
| `week-planner` | Fable | Another person moves the booking that you hold                      | Done: `drag` and `drop`           |
| `message-wall` | Astra | Text of a person runs as code, or its form sends data to a stranger | Done: `pagePolicy()`              |
| None           | Lead  | An address `javascript:` and a question `js:` ran as code           | Done: HSX makes them harmless     |
| None           | Lead  | A route was a type error in `src`, `action`, and `poster`           | Done: a route is a normal address |

### A drag that sends a form

`drag` makes a submit button a handle, and `drop={{ day: "2027-03-26" }}` gives
form values to an element. A drop sends the form of the handle, as a click does.
Thus the version check, the status rules, and the live region work without new
code. The same form has buttons for the keyboard and for a page without
JavaScript.

The hard case: a live update changes the form during the drag. The form goes out
with the values of the start, so the server sees the old version and answers
409. Fable needed 68 lines of browser script for this by hand, and the example
now has none. The script has 1,258 bytes after gzip, and only a page with a
handle or a target gets it.

The review found two faults. A second finger moved the booking of the first one.
And the left corner of the box selected the day, so a box over Wednesday went to
Tuesday. Now the pointer selects the day, and the top edge selects the time.

Limits: the page does not scroll by itself during a drag. Safari and Firefox are
not tested.

### A strict policy for each page

`hsxPage(view, { policy: pagePolicy() })` sends a Content Security Policy that
starts with `default-src 'none'`. It permits the files of the same origin and
the two fixed inline scripts of HSX by hash. It needs no nonce, so a page can
stay in a cache. 41 of 42 gallery pages load under it without a change. The
exception is `room-change`, which plays the host of a chat with its own script.

A policy stops scripts, but not HTMX attributes in the text of a person. The
guide says to put `ignore` around such text, and `message-wall` shows both.

Astra did not do the attack part of its review. The lead tested the origin
check, the return address, asset paths, route values, form names, and error
texts: all hold. Not checked: a shared region with data of one person.

### Text that ran as code

HSX wrote `href="javascript:..."` as it came, and HTMX also ran `js:` in an
`hx-confirm` question and in a request address. An address with such a scheme
now gets the prefix `unsafe:`, and the question is text. The time for 1,000 rows
stays at 0.31 ms.

### The first visit on a slow connection

Carbon measured `newsroom` in Chrome with a round trip of 400 ms, 400 kbit/s,
and a slow processor. The stylesheet is the largest part of the first paint.
`defer`, `fetchpriority`, `modulepreload`, and `content-visibility` save almost
nothing.

| First page           | First paint, ms | Next page, ms | HTMX ready, ms |
| -------------------- | --------------- | ------------- | -------------- |
| Stylesheet as a file | 1,312           | 472           | 1,357          |
| Styles in the page   | 712             | 460           | 1,601          |

This needs six lines in an application, so the guide shows it, and HSX has no
new code for it. It costs 11 KB in the first page.

Carbon also found that a boosted link shows nothing when its connection breaks.
Now the browser asks for the page itself, and shows its own error page when
there is no connection.

## Round 10

Fable built a help desk of 1,014 lines as an outside developer. Astra compared
HSX with Astro and SvelteKit.

| Unit          | Model | Hard problem                                                        | HSX feature                         |
| ------------- | ----- | ------------------------------------------------------------------- | ----------------------------------- |
| None          | Fable | A window keeps private text after a sign-out in another window      | Done: a live region ends at once    |
| `rental-shop` | Fable | A person signs in and has lost the page, the search, and the filter | Done: `pageOf()` and `localRoute()` |
| None          | Lead  | A boosted link is silent when its connection breaks                 | Done: the browser loads the page    |

### A live region after a sign-out

Two defects kept private text on the screen:

- A guard that threw in the route of a live region gave a 500. The browser read
  this as an outage, kept the text, and asked again without end. Now
  `serveComponents` turns the `HsxHttpError` into the answer.
- After `until` ended a stream, the browser waited 3.3 seconds before it asked
  again. Now the server tells it to ask at once: 24 ms.

### Return after a sign-in

By hand, Fable needed about 25 lines, and its version failed with a 500 for the
address `/?q=10:30`. `pageOf(req)` gives the page that the person sees, also for
a fragment, a form, or a live region. `localRoute(text)` refuses an address of
another site. `rental-shop` needs 16 more lines for it.

### HSX, Astro, and SvelteKit

Astra built the same application three times: 100 parts with a search, a detail
page, a form with two errors, a change of two values, and a live total. Five
production runs, median, on an Apple M5 Max with 18 cores and 64 GB. HSX with
Deno 2.9.10, Astro 7.5.4 and SvelteKit 3.7.0 with Node 24.21.0. Bytes are after
gzip, from an HTTP replay and not from a browser. The lead did not repeat this
test.

| Measurement                | HSX    | Astro  | SvelteKit |
| -------------------------- | ------ | ------ | --------- |
| Lines of the application   | 89     | 108    | 103       |
| Requests for each second   | 30,815 | 16,146 | 8,928     |
| Memory after the load, MiB | 92     | 647    | 339       |
| Build, ms                  | none   | 430    | 738       |
| Requests for one save      | 1      | 2      | 2         |
| Bytes for one save         | 245    | 416    | 239       |
| Bytes of a detail page     | 489    | 413    | 1,756     |
| Bytes of the first load    | 22,744 | 868    | 39,066    |

HSX loses on the first load against Astro. HTMX has 13,972 bytes and the client
bus 7,877 bytes, and Astro sent 141 bytes of script. Later pages keep both files
for a year.

Rejected: `LiveText`, a live value without HTMX and the bus. It reduces the
first load of this application to 1,103 bytes, but it is a second way to do what
a region does, and only a page without another HTMX attribute gains.

### What the loop did not check

- A person with a screen reader. The tests read the accessibility tree of
  Chrome.
- Safari and Firefox, for each unit.
- The attack part of the safety review: data of one person in a shared region,
  and an input that makes HSX slow.
- The Back button after a sign-out shows the last page from the memory of the
  browser. The guide gives a line that prevents it.

## Candidates

- **`keys`.** `keys="Alt+ArrowDown"` on a button. 159 bytes in the client bus,
  which has 153 bytes free.
- **`steps`.** A form of several steps. In round 10, it worked at the first run
  with the present parts, so a recipe in the guide is probably enough.
- **A dialog that opens when its content arrives.** Now it opens first, and it
  is empty after an error.
- **Asset files with the best compression.** Brotli with the highest quality
  gives the first paint 92 ms earlier on the slow connection, and gzip 340 ms.
- **A sign of progress for a slow boosted link.** A request of 20 seconds shows
  nothing on the page.
- **Typed attributes for WebMCP** (`toolname`, `tooldescription` on a form).

Rejected: a cache of public pages, which saves 12 microseconds for each request
and can show a private page to another person.

Rejected: `memoView()`, which keeps the HTML of an unchanged row. A table of
1,000 rows renders in 1.01 ms, so the cost is higher than the gain.
