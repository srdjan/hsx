# Rederivation plan: 2026-12-29

Status: done, except D3. The owner approved phases 0 to 4 on 2026-12-29, and
chose to keep D3 (`describe` without `input`) for the next major version.

All measurements of `main` refer to commit `6c07c7d`, unless the text names
another commit. The patches, tests, scripts, and raw results are in
`handoffs/2026-12-29-rederive/`. Git ignores that folder, so it exists only on
the computer of the owner. If you do not have it, use the designs in section 3.

## 1. Executive summary

The source grew from 7,526 to 13,050 lines in two days, and from 1,241 to 2,813
branches. Four files have 954 of these branches: the client bus, the two trace
files of the Lens, and the component handler. Three scouts wrote each of them
again from its contract, and measured the result against the old version.

| Metric                                | `main` | With the three patches |
| ------------------------------------- | -----: | ---------------------: |
| Lines of code                         | 13,050 |                 12,816 |
| Branches                              |  2,813 |                  2,598 |
| Functions with a complexity over 15   |     25 |                     18 |
| Highest complexity                    |     40 |                     24 |
| Branch coverage                       |  92.6% |                  93.4% |
| Line coverage                         |  90.2% |                  90.4% |
| Served size of the client bus, Brotli |  6,960 |                  6,358 |
| Unit tests that pass                  |    919 |                    987 |
| Browser tests that pass               |    209 |                    213 |

The size is in bytes. The 68 new unit tests and the 4 new browser tests close
gaps that the scouts found. The coverage values contain them. All three patches
together passed each part of `deno task quality` in a clone of `6c07c7d`.

The review also found four defects in the released packages: one in the client
bus, two in the component handler, and one in the Lens. I confirmed each one
with my own run. Section 5 has them as D1 to D4.

This plan recommended phases 0 to 3 at once, and a separate decision on phase 4.

## 2. Baseline measurements

Definitions: lines of code (LOC) are lines that are not blank and not comments.
Branches are each `if`, `else`, ternary, `case`, `&&`, `||`, `??`, `?.`, loop,
`catch`, and early return. Complexity is the cyclomatic complexity of the
largest function. A mutant is a copy of the code with one condition forced. A
survivor is a mutant that no test finds.

### Packages

| Package | Files |   LOC | Branches | Complexity |
| ------- | ----: | ----: | -------: | ---------: |
| hsx     |    40 | 6,358 |    1,427 |         40 |
| lens    |     7 | 2,542 |      621 |         33 |
| genui   |     8 | 2,453 |      453 |         23 |
| mcp     |     8 |   810 |      180 |         18 |
| agent   |     7 |   441 |       84 |         16 |
| widgets |     8 |   433 |       48 |          7 |
| styles  |     1 |    13 |        0 |          0 |

### The four files of this plan

| Module                   | LOC | Branches | Complexity | Branch cov. | Line cov. |  Survivors |
| ------------------------ | --: | -------: | ---------: | ----------: | --------: | ---------: |
| `hsx/runtime/hsx-bus.js` | 818 |      366 |         23 |       90.3% |     91.8% |  91 of 294 |
| `lens/testing.ts`        | 399 |      215 |         24 |       93.2% |     96.0% |  39 of 162 |
| `lens/swap.ts`           | 526 |      193 |         33 |       95.7% |     97.4% |  12 of 150 |
| `hsx/hsx-component.ts`   | 634 |      180 |         40 |       98.5% |      100% | see note 1 |

Note 1: a wider run changed each `&&`, `||`, `??`, and `?.` of the component
handler. It gave 43 survivors of 283. The survivors in the table refer to
`5a5fdb4` and to the unit tests only. The four files did not change after that
commit.

The 919 unit tests take 4 to 14 s, which depends on the load of the computer.

## 3. Findings, ranked by leverage

### M1. The client bus keeps the state of one element in three stores

**Problem.** `hsx-bus.js` is the largest module, and it has the most survivors.
Three stores describe one bound element. Timers, a waiting set, and an `online`
listener describe one recovery. The fault D1 in section 5 comes from this split.

**Design.** One record for each bound element. One table of swap styles for
frames, out-of-band elements, and refusals. One recovery loop.

**Result.** 818 to 710 lines, 366 to 261 branches, and complexity 23 to 16. The
survivors go from 91 of 294 to 54 of 214. A browser gets 602 fewer bytes.

**Evidence.** 2,400 random sequences of the live feed gave 6 differences, and
the scout explained each one. The final version had 0 differences in 300 more.
This comparison does not cover the HTMX morph: only the Chrome tests judge that
path.

**Risk: medium.** These differences are intended, and the owner must accept
them:

1. The bus sees that a panel left the page through a `MutationObserver` and
   scans, not at each event.
2. After an error of a raw stream, the manual removal of `data-hsx-sse-error`
   does not open the same address again. The user guide does not promise this.
3. An ended recovery can leave a timer without effect for up to 37.5 s.
4. A region at two places of one page, with a list route, now updates at both.
5. `clone-template` without `into`, and a payload that is a JSON number or
   string, behave differently. The types forbid that payload.
6. The bus does not check the types of the `HsxBus` configuration.

Patch: `bus.patch`. It also changes the version of the script address and the
compressed script.

### M2. One function answers each request of a component

**Problem.** `respond` in `hsx-component.ts:765` has a complexity of 40, the
highest in the repository. It mixes the preview, the entity tag, the redirect,
and the choice between a page and a fragment.

**Design.** `respond` checks the request and calls `ask` or `show`. `show` is
one sequence. One function holds all rules of the entity tag. A new file
`preview.ts` decides "run" or "ask" and returns the form as data.

**Result.** 180 to 157 branches, and complexity 40 to 18. The number of code
lines is almost the same (634 and 622).

**Evidence.** 100,000 random pairs of options and requests gave the same status,
headers, body, call order, and reported causes. One difference exists: `Vary` is
one header line in place of up to three, with the same meaning.

**Risk: low.** A plain GET took 0.10 to 0.19 µs more, of about 5 µs. The
computer had a high load during this measurement.

Patch: `component.patch`.

### M3. The Lens trace mixes the reading of a page with the swap rules

**Problem.** `swap.ts` follows the depth of elements with arithmetic while the
page renders. `testing.ts` has two maps for the same controls, and reads each
type of control in a long chain.

**Design.** In `swap.ts`, one function reads a sample into a tree, and pure
functions apply the template, title, ignore, and out-of-band rules. In
`testing.ts`, one table maps each control type to its reader, and one field list
gives both requests.

**Result.** `swap.ts`: 526 to 434 lines, 193 to 160 branches, complexity 33
to 24. `testing.ts`: 399 to 377 lines, 215 to 161 branches, complexity 24 to 20.
With the gap tests, 0 and 1 mutants survive.

**Evidence.** 0 differences in 600,000 random swap traces and 80,000 random form
requests.

**Risk: low.** Four malformed inputs change: an element in an `<svg>` in a
`<title>`, a `<template>` with both `hx` and `shadowrootmode`, a `type`
attribute on `<select>` or `<textarea>`, and a submit button in a `<datalist>`.

Patch: `lens.patch`.

### Type-driven findings

These changes would let the compiler find a wrong state. T1 is done. The others
have no patch.

- **T1.** `hsx-component.ts:805`: a handler can declare a `plan` parameter
  without the `preview` option. It compiles, and `plan` is `undefined`. Fixed in
  `bab8e1f`.
- **T2.** `hsx-component.ts:757`: `preview` without `methods: ["POST"]`
  compiles, and throws when the module loads.
- **T3.** `swap.ts:45` and `54`: the public trace types permit states that do
  not occur, such as `noSwap` with `rule: null`. A change breaks the public API.

## 4. Test-correctness findings

Each new test passes on the old and on the new version, except the one test of
fault D1.

| File                                         | Tests | Target                        |
| -------------------------------------------- | ----: | ----------------------------- |
| `lens-gaps.test.tsx`                         |    21 | the existing Lens tests       |
| `component-gaps.test.tsx`                    |    14 | the component tests           |
| `bus-gap-unit.ts`                            |    33 | `hsx-bus-sse.test.ts`         |
| `bus-gap-chrome.test.ts`, which needs Chrome |     4 | `examples/client-bus.test.ts` |

The most important contracts that had no test:

- **Bus:** a second outage sends the events again. A hidden page opens no
  stream. A refusal after an outage sends no `liveBack`. A timeout of 0 means no
  limit.
- **Component:** a browser form without `native` gets `render`, not a 303. An
  `HsxHttpError` of 400 or more sends `HX-Push-Url: false`. `pageOf` for
  `//other.test/a` gives `/`.
- **Lens:** the errors for a missing source, a missing target, and two writes to
  one target. Two checked boxes with one name are both sent.

One assertion is weak: the `problem` helper in `testing.test.tsx` uses
`assertStringIncludes`, so `action` also accepts `formaction`. Use equality.

Some bus behavior still has no test: a clone without `data-hsx-ttl`, `set-attr`
without `=`, `$detail` alone, and the `reportValidity()` call. `bus.json` lists
the 124 survivors of the wider run on the new version (of 526, in place of 222
of 700). None of them ran in Chrome, and some have no effect.

## 5. Architecture findings

### Defects

- **D1, client bus.** A region that joins after a second outage shows `lost` and
  sends `liveLost`, although the other regions are live. The new version of M1
  corrects it. A gap test shows it.
- **D2, `hsx-component.ts:125`.** An `HsxHttpError` with a status such as 1000,
  or with an invalid header name, makes `handle()` reject. The application gets
  an exception in place of an answer. Correction: check both in the constructor.
- **D3, `hsx-component.ts:228`.** `describe` without `input` gives no agent
  tool, and no message. Correction: throw when the component is defined.
- **D4, Lens.** Three different rules decide what a simple ID selector is:
  `manifest.ts:234`, `swap.ts:229`, and `testing.ts:380`. For `#card.active` the
  manifest reports `missing_target`, although `#card` exists. It gives no report
  for a missing `#_gone`. Correction: one shared rule, that of `swap.ts`.

### Boundaries

- `preview.ts` and `hsx-component.ts` import each other after M2. If
  `HsxHttpError` moves to its own file, this ends. The move takes 5 permitted
  lint findings to a new entry of `tools/light_fp_baseline.json`, so it needs
  the approval of the owner. The total does not change.
- The component handler reads the time, random values, and process state
  directly. This is an adapter file, so the plan does not change it.

## 6. Documents to update

- `AGENTS.md`: name `preview.ts` in the paragraph "Approval of a change".
- `docs/USER_GUIDE.md`: only for D3, one sentence about `describe` and `input`.
- The release note of the next version: D1 to D4, and the differences of M1.

## 7. Additional tasks

- Let `deno task release:check` fail when a newer Semantik tag exists. It needs
  the network, so do not add it to `deno task quality`.
- The next modules by complexity are `runAgentLoop` (23), `propsToAttrs` (22),
  and `renderElement` (20). They did not grow much, so measure them again before
  a later review.

## 8. Phased plan

Run `deno task quality` before each commit. Phases 1, 2, and 3 do not depend on
each other.

| Phase | Change                                                        | Check after it                              |
| ----- | ------------------------------------------------------------- | ------------------------------------------- |
| 0     | The gap tests, without the test of D1, and the weak assertion | 986 unit and 213 browser tests              |
| 1     | M3: `lens.patch`                                              | 2,726 branches                              |
| 2     | M2: `component.patch`                                         | 2,703 branches, highest complexity 24       |
| 3     | M1: `bus.patch` with the test of D1                           | 2,598 branches, 987 unit tests, 6,358 bytes |
| 4     | D2, D3, and D4, each with a test that fails first             | 3 or more new tests                         |

All phases are done, except D3. A throw for D3 can stop an application that
starts today, so it waits for the next major version of `hsx`.

## 9. What not to touch

- **Bus:** the morph and shadow-host algorithm, the focus restore, the marker
  rules in `reconcile`, the separate XHR and fetch paths, the `setHTMLUnsafe`
  fallback, and the same-origin check.
- **Component:** `processId` must stay in `hsx-component.ts`, because a test
  imports that file twice. Keep `native &&` before `isNavigation`.
- **Lens:** the public types, the order in which problems are reported, and the
  capture of `statusSwap` during the render.
- `claude-codec.ts` and `conversation.ts` did not grow, and the plan of
  2026-12-27 already covered them.
