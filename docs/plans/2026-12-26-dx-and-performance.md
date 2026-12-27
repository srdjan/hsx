# Developer Experience and Performance Proposal

Status: all six units are committed on local `main`. None is released.

| Unit | Commit    | Result                                                            |
| ---- | --------- | ----------------------------------------------------------------- |
| U1   | `f4f7d84` | `hsxComponent()` and `renderSSE()` log unexpected failures        |
| U2   | `9c798e3` | 11 examples and the quick start use `serveComponents()`           |
| U3   | `eb0d1bf` | A second page load transfers 300 B for each file                  |
| U4   | `dbe26e9` | HTMX arrives as 13 KB with Brotli, down from 104 KB               |
| U5   | `3ac5ef9` | 1000 HTMX rows render in 1.9 ms, down from 3.4 ms                 |
| U6   | `fa846b1` | A misspelled attribute is a type error. This is a breaking change |

Two parts of the proposal were wrong or incomplete:

- **U6.** Many element types did not declare the HSX attributes, although the
  renderer accepts them on each element. The types now declare them everywhere.
- **U1.** `hsx-genui`, `hsx-agent`, and `hsx-mcp` still write nothing without
  `reportError`. The Light FP baseline does not permit a `console` call in
  `handler.ts`, `app-agent.ts`, and `protocol.ts`. A higher count needs
  approval.

The rest of this file is the proposal as it was written.

Measured on 2026-12-26 at commit `af25d81`, with Deno 2.9.10 on an Apple M5 Max.
The scripts and the prototype patch are local, in
`handoffs/2026-12-26-dx-performance/`.

## Result

The renderer is not the main cost. A page with 1000 HTMX rows renders in 3.3 ms.
In the examples, a page load also sends 131 KB of uncompressed script and
stylesheet, with no cache header. The largest DX costs are silent errors and
code that each application must write by hand.

## Units, in the recommended order

### U1: Show handler errors

`hsxComponent()` catches an unexpected error and answers `500`. Without
`reportError` it writes nothing, so the developer sees no cause. The user guide
does not name this option in the Components section.

Change: when `reportError` is absent, write the cause to `console.error`. The
response stays generic. Do not write an `HsxHttpError`, because it is an
intended answer. `hsx-genui`, `hsx-agent`, `hsx-mcp`, and the SSE helper have
the same option. Their default needs a check before they change.

Acceptance: a handler that throws gives a generic `500` and one server log
entry.

### U2: Add one dispatch function

Nine of 14 examples repeat a loop that calls `match()` and then
`methods.includes()`. That loop answers `404` to `HEAD` and to a wrong method.
`handle()` answers `200` and `405` to the same requests.

Change: add `serveComponents(components, req)`. It returns a `Response`, or
`null` when no path matches, which is also the `createMcpHandler` contract. Two
components can share a path, so it tries each one before it answers `405`.

Acceptance: `HEAD` gives `200`, a wrong method gives `405` with a full `Allow`
header, and the examples use the function.

### U3: Ship the browser files in the package

An application must download `htmx.js` and `hsx-bus.js` with `curl`. A package
upgrade does not change those copies, so the versions can differ without a
warning. No example except `auras-showcase` sets `cache-control`.

Change: add the entry point `@srdjan/hsx/assets` with
`serveAssets(req, extra?)`. It serves both scripts, and `extra` adds files such
as `hsxStyles`. It sends an `ETag` and `cache-control: no-cache`, and it answers
`304` to a matching request. Ship the minified HTMX file. A separate entry point
keeps the import time of the core package unchanged.

Acceptance: the quick start works without `curl`, and a second page load
transfers no script body.

### U4: Turn on compression

`Deno.serve` does not compress by default. Set `automaticCompression: true` in
the quick start, the user guide, and the examples.

| File          | Now       | gzip     | Brotli   |
| ------------- | --------- | -------- | -------- |
| `htmx.js`     | 104,422 B | 35,881 B | 22,754 B |
| `htmx.min.js` | not used  | 18,882 B | 13,066 B |
| Styles        | 26,661 B  | 8,834 B  | 5,449 B  |

Deno did not compress or delay a `text/event-stream` response in the test. The
guide must name one risk: compression can expose a secret on an HTTPS page that
also repeats user input (the BREACH attack).

### U5: Normalize attributes in one pass

`hsx-normalize.ts` copies the props, checks 55 names for each element that has
an HSX attribute, and deletes keys. A prototype visits only the keys that the
element has.

| Case, mean of three runs | Now     | Prototype |
| ------------------------ | ------- | --------- |
| 1000 HTMX rows           | 3.30 ms | 2.00 ms   |
| 1000 plain rows          | 0.64 ms | 0.65 ms   |

The prototype passes 321 tests in `hsx`, `hsx-widgets`, and `hsx-lens`, and is
16 lines shorter. The gain is small for a usual page.

### U6: Reject unknown attributes in the types

Each HTML element type includes `Record<string, unknown>`. Therefore
`tagret={list}` passes `deno check`, and the button has no target. With closed
types, the compiler reports the error and suggests `target`.

All packages, examples, and tests pass with closed types. But 36 of 82 sampled
attributes fail, and most are standard: `inputmode`, `popover`, `inert`,
`spellcheck`, `fetchpriority`, and others. Declare the standard attributes
first. Custom elements such as `<my-card>` have no type now, although `hsxPage`
accepts them. Add a type for names that contain a hyphen.

This change can break the type check of an application, so it needs a major
version.

## Not recommended

- **Precompiled JSX.** From a reading of the code, it would skip the `hx-*`
  check and the `hsxPage` checks. This was not tested.
- **A faster route table.** A miss over 50 routes takes 0.5 microseconds.
- **Lazy loading of Ajv.** `hsx-agent` and `hsx-mcp` import in about 25 ms, one
  time for each process. The core package imports in 1.4 ms.
