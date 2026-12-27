# Rederivation plan: 2026-12-27

Status: phases 0, 1, 2, and 4 are complete on local `main`. They are not
released. Phase 3 waits for the next breaking hsx-genui version, and the owner
approved that delay on 2026-12-27.

| Phase                            | Commit    | Result                                               |
| -------------------------------- | --------- | ---------------------------------------------------- |
| 0: tests for the gaps            | `d45e9aa` | 5 new tests, and new rows in 5 existing tests        |
| 1: M3, the small cleanups        | `0cb0343` | 1,307 branches                                       |
| 2: M1, the decoder               | `798427b` | 1,241 branches, and complexity 12 in place of 66     |
| 3: M2, the shared turn loop      | waits     | `2-turn-projection.patch` still applies              |
| 4: D1, D2, and D3                | `f6690b4` | 3 fixes, each with a test that failed before the fix |
| Section 7, item 1: the benchmark | `b21140b` | The owner decided to delete it                       |

After phase 4, the source has 7,526 lines, 1,241 branches, and 979 lint
findings. The gate runs 532 unit tests and 27 browser tests.

Two parts of the plan were wrong or incomplete:

- **M1, speed.** A fourth run gave 10.9 to 3.4 ms for 4,000 tool deltas. The
  gain thus depends on the load of the computer: between 3 and 17 times in four
  runs.
- **Section 4, item 3.** A handler that ends without a terminal event now has a
  test. The forced condition in line 206 still survives, because the caller sees
  the same failure.

The rest of this file is the plan as it was written.

All line numbers and measurements refer to commit `bf49e95`, unless the text
names a different commit. The patches, scripts, and raw results are in
`handoffs/2026-12-27-rederive/`. Git ignores that folder, so it exists only on
the computer of the owner. If you do not have it, use the design in section 3.

## 1. Executive summary

The published source is in good condition. Coverage is high, no test is slow,
and ambient effects occur only in entry points and adapters. One function is the
exception: `consumeEvent` in the Claude stream decoder has a cyclomatic
complexity of 66. The next highest value is 23.

I wrote three independent patches and measured them together in a scratch copy.

| Metric                                 |  `bf49e95` | With all patches |
| -------------------------------------- | ---------: | ---------------: |
| Lines of code                          |      7,547 |            7,466 |
| Branches                               |      1,322 |            1,221 |
| Functions with a complexity over 15    |          6 |                5 |
| Highest complexity                     |         66 |               23 |
| Untested decoder conditions (note 1)   |  26 of 154 |          4 of 80 |
| Light FP lint findings                 |        986 |              969 |
| Time for 4,000 tool deltas (note 2)    |    56.9 ms |           3.4 ms |
| Time for 4,000 text deltas (note 2)    |     3.1 ms |           3.6 ms |
| Unit tests and browser tests that pass | 524 and 27 |       524 and 27 |

Note 1: the first number is from `be8dbd4`. Section 2 defines the break check.

Note 2: this is one measurement on a computer with other work in progress. Two
earlier runs gave 57.6 to 4.8 ms and 76.1 to 7.9 ms for tool deltas. They gave
3.1 to 3.4 ms and 4.3 to 4.5 ms for text deltas.

The review also found three defects and a set of test gaps. The defect fixes
change behavior, so the owner must decide on them. They are in phase 4.

## 2. Baseline measurements

Definitions:

- Lines of code (LOC): lines that are not blank and not comments.
- Branches: each `if`, `else`, ternary, `case`, `&&`, `||`, `??`, loop, `catch`,
  `?.`, and early return inside a branch.
- Complexity: the cyclomatic complexity, for the most complex function.
- Break check: a script forces each `if` and ternary condition to `true`, and
  then to `false`. It runs the tests of the package each time. A change that no
  test detects is a survivor. A survivor is a test gap, or it has no effect that
  a caller can observe.

### Packages

| Package | Files |   LOC | Branches | Line coverage | Branch coverage | Tests | Test time |
| ------- | ----: | ----: | -------: | ------------: | --------------: | ----: | --------: |
| hsx     |    17 | 2,772 |      485 |         96.3% |           92.2% |   270 |    0.37 s |
| genui   |     8 | 2,372 |      497 |         95.7% |           95.2% |    79 |    0.38 s |
| lens    |     4 | 1,096 |      113 |         99.8% |           97.4% |    16 |    0.02 s |
| mcp     |     6 |   508 |      117 |         98.1% |           97.4% |    51 |    1.05 s |
| widgets |     9 |   413 |       48 |         98.9% |           95.2% |    55 |    0.02 s |
| agent   |     6 |   379 |       62 |         97.5% |           97.6% |    32 |    0.86 s |
| styles  |     1 |     7 |        0 |          100% |     no branches |     3 |    0.00 s |

The other 18 tests are for `tools/` and take 0.39 s. The slowest test takes 0.37
s. The test counts and times are from `be8dbd4`. The total at `bf49e95` is
also 524.

### Modules with 20 or more branches

"Fan-in" is the number of source modules that import the module.

| Module                          | LOC | Branches | Complexity | Imports | Fan-in | Line cov. | Branch cov. | Survivors |
| ------------------------------- | --: | -------: | ---------: | ------: | -----: | --------: | ----------: | --------: |
| genui/providers/claude-codec.ts | 469 |      186 |         66 |       2 |      1 |     95.1% |       92.2% | 26 of 154 |
| hsx/runtime/hsx-bus.js          | 346 |      134 |         23 |       0 |      1 |     94.9% |       86.8% |  36 of 98 |
| genui/components.tsx            | 557 |      124 |         18 |       5 |      1 |     89.4% |       92.9% |  15 of 78 |
| hsx/render.ts                   | 344 |      106 |         20 |       3 |      4 |     93.9% |       93.9% |  14 of 86 |
| genui/conversation.ts           | 613 |       84 |          7 |       1 |      3 |     99.6% |       98.2% |   4 of 72 |
| hsx/hsx-normalize.ts            | 323 |       70 |         15 |       1 |      3 |     96.8% |       96.2% |  21 of 70 |
| lens/manifest.ts                | 460 |       61 |          6 |       2 |      3 |     99.7% |       97.1% |   not run |
| mcp/mcp-handler.ts              | 178 |       56 |         12 |       5 |      1 |     98.2% |       96.8% |   2 of 32 |
| genui/providers/claude.ts       | 261 |       47 |         14 |       2 |      0 |     99.5% |       99.1% |   5 of 38 |
| hsx/hsx-page.ts                 | 291 |       43 |         11 |       4 |      1 |     98.1% |       85.5% |  10 of 46 |
| mcp/protocol.ts                 | 216 |       43 |          9 |       3 |      1 |     97.2% |       97.1% |   not run |
| hsx/hsx-component.ts            | 224 |       38 |         12 |       3 |      2 |     99.4% |       97.0% |   not run |
| agent/app-agent.ts              | 198 |       29 |         10 |       6 |      1 |     95.7% |       98.4% |   not run |
| lens/analysis.ts                | 160 |       28 |          7 |       2 |      1 |      100% |        100% |   not run |
| hsx/hsx-types.ts                | 177 |       28 |          6 |       1 |      4 |     98.2% |       94.0% |   not run |
| genui/agent-loop.ts             | 163 |       27 |         21 |       2 |      2 |     98.3% |       98.6% |   1 of 20 |
| hsx/sse.ts                      | 120 |       26 |          9 |       2 |      1 |     92.2% |       88.6% |   not run |
| genui/handler.ts                | 191 |       26 |         10 |       5 |      2 |     96.6% |       95.7% |   not run |
| lens/workbench.tsx              | 443 |       24 |          5 |       3 |      1 |      100% |       95.0% |   not run |

The other 32 files have fewer than 20 branches each. The full list is in
`baseline-measurements.json` in the handoff folder. The break check did not run
on those files.

The six functions with a complexity over 15 are: `consumeEvent` (66), `runAct`
in `hsx-bus.js` (23), `runAgentLoop` (21), `propsToAttrs` in `render.ts` (20),
`executeTurn` (18), and `createGenUIRoutes` (17).

I also ran the three Chrome suites that use the client bus against 48 of these
survivors. They detected 16. Of the 32 that remain, 26 are in `hsx-bus.js`.

## 3. Findings, ranked by leverage

### Mechanical findings: fewer branches for the same behavior

#### M1. The Claude decoder puts all events in one function

Problem: `consumeEvent` in `packages/hsx-genui/providers/claude-codec.ts` holds
the rules for each event, each block type, and each phase. It repeats
`if (!x.ok) return x` after each read.

Evidence: 186 branches, complexity 66, and 26 of 154 forced conditions that no
test detects. A tool block collects its input as an array that the decoder
copies for each delta. The time thus grows with the square of the input length.

Proposed change:

1. Add `andThen(result, next)`, which calls `next` only for a successful result.
   Use it in place of the repeated early returns.
2. Replace `consumeEvent` with `transition(state, type, raw)`. It checks the
   phase once, with a list of the event types that need an open message. Then it
   has one `switch` on the event type.
3. Move each event to one function: `startBlock`, `extendBlock`, `stopBlock`,
   and `stopMessage`. `openBlock` parses the start of a block.
4. Keep the tool input as one string `json` in place of an array of chunks.

Expected result: 120 branches, complexity 12, 485 lines, and 4 of 80 survivors.
In three runs, tool input took between 1/10 and 1/17 of the time. The line count
goes up by 16.

Evidence that the behavior stays: I sent the same random streams to both
decoders and compared each result and event. The last run compared 9.8 million
events, with 324,920 complete replies and 37 different outcomes. There were no
differences.

Risk: low. The public API does not change. The decoder state is internal, and
its shape does change. Patch: `1-decoder.patch`.

#### M2. The agent and the generative UI handler contain the same turn loop

Problem: `handleTurn` in `packages/hsx-genui/handler.ts:137` and in
`packages/hsx-agent/app-agent.ts:124` turn the same loop events into the same
frames. Only the ID prefix and the class of the tool element are different.

Evidence: both copies handle text, tool output, transcript, completion, failure,
and an exception. A change to one of these rules needs two edits.

Proposed change: add this generator to `handler.ts` and export it from
`packages/hsx-genui/mod.ts`. Both handlers call it.

```ts
renderTurn(options: {
  readonly turnId: TurnId;
  readonly loop: RunAgentLoopOptions<string>;
  readonly toolElement: { readonly idPrefix: string; readonly className: string };
  readonly reportError: GenUIErrorReporter;
}): AsyncGenerator<RenderedTurnEvent>
```

The agent passes `agent-tool` and `agent-result`. The generative UI handler
passes `genui-tool` and `genui-tool-output`.

Expected result: `app-agent.ts` goes from 29 to 9 branches and from 198 to 113
lines. `handler.ts` stays at 26 branches and goes from 191 to 212 lines.

Risk: low for behavior, medium for the release. `renderTurn` becomes public API.
`hsx-agent` must require the hsx-genui version that contains it. Patch:
`2-turn-projection.patch`.

#### M3. Small duplicates and conditions that have no effect

Each item keeps the behavior. Patch: `3-cleanups.patch`.

1. `hsx-normalize.ts`, `normalizeFormProps`: use `HTTP_VERBS.filter` in place of
   a counter and an array. Remove the second copy of the props, because
   `baseNormalize` already made one when an `hx-*` verb is present.
2. `hsx-normalize.ts`, `normalizeAnchorProps`: remove the first early return.
   The code after it returns the same object.
3. `hsx-page.ts:164`, `pathString`: remove the conditions for an empty path. The
   function always receives the current tag.
4. `hsx-component.ts` and `sse.ts`: move the two copies of `reportFailure` to a
   new internal file, `packages/hsx/report-failure.ts`.
5. `hsx-component.ts:214`: remove the comment for a member that no longer
   exists.
6. `registry.ts:80`: remove the check that the arguments are an object. The
   registry accepts only a schema with an object root, so Ajv does this check.
7. `catalog.ts:198`: remove `frozenMap`, a second name for `widgetMap`.

Expected result: 15 fewer branches and 34 fewer lines.

Risk: low. Item 4 adds one internal file that starts with the
`@light-fp
adapter` header, because it calls code of the application.

### Type-driven findings: a wrong state that the type can prevent

Do not judge this finding by its branch count.

#### T1. `subscribe` throws for an expected result

Problem: `ConversationRepository.subscribe` throws `FutureReplayCursorError` or
`ReplayGapError` when a browser reconnects with an old or wrong cursor. The type
does not show these results. A custom repository can omit them, and the compiler
does not report it.

Evidence: the stream route in `components.tsx` uses two `instanceof` checks and
one `throw` to separate these results from a real failure.

Proposed change: return a tagged union, as `claimTurn` does.

- `{ tag: "subscribed", frames }`
- `{ tag: "future_cursor", newestSequence }`
- `{ tag: "replay_gap", oldestAvailableSequence }`

Expected result: the compiler requires each caller to handle the three results.
I did not write a prototype, so the metric change needs to be measured.

Risk: this breaks each application that has its own repository. The owner
deferred it to the next breaking hsx-genui version, in
`docs/plans/2026-12-27-light-fp-throws-and-ambient-effects.md`.

## 4. Test-correctness findings

No test is flaky in the runs that I made, and no unit test takes 1 s. The gaps
below are survivors of the break check. The code is correct today, but a wrong
change can pass the tests. Ranked by effect:

1. `mcp-handler.ts:53`: no test sends an incomplete bearer token. Without the
   length check, `Bearer s` passes when the token is `s3cret`. Add rows for a
   shorter and a longer token.
2. `render.ts:361` and `render.ts:364`: no unit or browser test detects the
   removal of the `injectHtmx` and `injectBus` options of `hsxPage`.
   `hsx-page.ts:346` has the same gap for `injectHtmxConfig: false`.
3. `components.tsx:206`: no test has a handler that ends without a terminal
   event. Line 197 has the same gap for a turn that is aborted before a read.
4. `components.tsx:489`, `553`, and `570`: no test sends a file as the message,
   a `POST` to the stream route, or an unknown path to the stream route.
5. `components.tsx:328` and `348`: no test detects a change to the
   `Sec-Fetch-Site` check or to a cursor that is not a safe integer.
6. New decoder, lines 128, 312, 324, and 334: no test sends an index that is not
   an integer. No test sends a text, thinking, or signature delta to a block of
   a different type. Add one table test with these rows.
7. `agent-loop.ts:122`: no test detects the loss of the text transcript when a
   reply is truncated.
8. `hsx-bus.js`: 26 of 98 forced conditions survive the unit tests and the
   Chrome tests. The lines are 36, 37, 56, 60, 63, 66, 83, 93, 94, 101, 109,
   112, 115, 123, 134, 147, 183, 194, 298, 322, 328, 341, 408, 424, and 463. One
   line can have two survivors.

The remaining survivors are in `break-check/` in the handoff folder. Some have
no observable effect. Examples are `conversation.ts:384` and the fast paths in
`hsx-normalize.ts:345` and `443`. Do not write tests for those.

One test is coupled to the implementation: `packages/hsx-styles/mod.test.ts:23`
reads the CSS source with a regular expression. Keep it for now. The Chrome test
does not measure `--surface-raised`, `--border-strong`, or `--text-muted`.

## 5. Architecture findings

The boundaries are correct. The console, clock, and random IDs occur only in
`mod.ts` files and adapters. The AI provider, the repository, and the tool
invoker are ports that the application can replace.

Two small functions have a second copy in a different package:

- `projectObservation` in hsx-agent and hsx-mcp.
- The loopback host pattern in hsx-genui and hsx-mcp.

I recommend no change. Each shared function needs a new public export, and that
costs more than the copy. The two `originAllowed` functions have the same name
but apply different rules, so they are not duplicates.

The review found three defects at the boundaries. I reproduced each one with
`defects.ts`.

- **D1, base path**: `createGenUIRoutes` with `basePath: "/"` renders a form
  that posts to `//send`. A browser reads that as a different host. With
  `"/genui/"`, the form posts to `/genui//send`. Places: `components.tsx:382`,
  `453`, and `471`.
- **D2, stream route failure**: when `getTurn` or `subscribe` of the repository
  fails, the stream route rejects with the raw error and does not call
  `reportError`. The page and send routes return a generic 500 response. Places:
  `components.tsx:581` and the last `throw` in `handle`.
- **D3, synchronous exception**: `getConversation` and `getTurn` of the
  in-memory repository throw before they return a promise when the supplied
  clock throws. The other methods reject. Places: `conversation.ts:483` and
  `516`.

## 6. Documents to update

- `docs/USER_GUIDE.md`, "Generative UI" chapter: describe `renderTurn` after
  phase 3. Describe the `subscribe` union if phase 3 includes T1.
- `CLAUDE.md`: add `renderTurn` to the hsx-genui list after phase 3.
- `docs/plans/2026-12-27-light-fp-throws-and-ambient-effects.md`: change the
  status of the `subscribe` proposal if phase 3 includes T1.
- Phases 0, 1, and 2 need no change to the documents.

## 7. Additional tasks

1. `tools/assets.bench.ts` has no reference in the repository. The owner must
   decide if it stays.
2. `packages/hsx-styles`: 14 `revert-layer` lines can go if seven light values
   move to `@layer tokens`. This changes the order of the styles for an
   application with its own layer rules, so it is not in a phase.
3. The packages genui, agent, lens, and mcp have unreleased internal changes in
   `7330812` and `4368e54`. The release check requires a new version for each
   changed package.

## 8. Phased plan

Apply the phases in this order. Make one commit for each phase, after
`deno task quality` ends with exit code 0. A patch applies from the repository
root with `git apply -p2 <patch>`. When a lint count goes down, lower it in
`tools/light_fp_baseline.json`. No count goes up in these phases.

### Phase 0: tests for the gaps

Changes: add the tests for items 1 to 5 and item 7 of section 4. Add the item 6
rows also, because the current decoder has the same rules. Force the condition
by hand first, and confirm that the new test fails.

Verification: `deno task quality`, then the break check for each changed area:

```sh
deno run -A --no-lock handoffs/2026-12-27-rederive/mutate.ts \
  packages/hsx-mcp/mcp-handler.ts 6 packages/hsx-mcp
```

The script copies the last commit. To check work that is not committed, set
`SRC` to a copy of the repository.

Expected result: the lines of items 1 to 7 are no longer in the survivor list.
The source metrics do not change.

### Phase 1: M3, the small cleanups

Verification: `deno task quality`.

Expected result: 1,307 branches and 7,513 lines. Lint counts go down for
`hsx-normalize.ts` (`no-discarded-values` 3, `operator-forms` 21) and for
`hsx-page.ts` (`function-forms` 1, `no-discarded-values` 0).

### Phase 2: M1, the decoder

Verification: `deno task quality`. Then compare the old and new decoder, with
`OLD` and `NEW` set to a copy of the repository before and after the change:

```sh
OLD=<before> NEW=<after> deno run -A handoffs/2026-12-27-rederive/fuzz.ts 25 31
```

Run it with four seeds at the same time.

Expected result: 1,241 branches, 7,529 lines, and complexity 12 for the decoder.
The comparison reports 0 differences. The lint count `type-forms` for
`claude-codec.ts` goes down to 4.

### Phase 3: M2, the shared turn loop

Raise the versions of hsx-genui and hsx-agent. Change the hsx-genui range in
`packages/hsx-agent/deno.json`, for both entries. I recommend T1 in the same
release, so applications adapt to one breaking version.

Verification: `deno task quality`, then `deno task release:check`.

Expected result without T1: 1,221 branches and 7,466 lines. The lint file keeps
only `type-forms` 3 for `app-agent.ts`, of the six counts that change. For
`handler.ts`, `type-forms` goes down to 5.

### Phase 4: D1, D2, and D3

This phase changes behavior, so it needs the approval of the owner. For each
defect, write the test first and confirm that it fails.

- D1: remove the trailing slashes from `basePath` once. Use `basePath || "/"`
  for the page route. `normalizeBasePath` in `packages/hsx-lens/workbench.tsx`
  does the same.
- D2: put one `try` around the work of the stream `handle`. Report the cause and
  return the generic 500 response. The test at `components.test.ts:572` expects
  the rejection, so it must change with this decision.
- D3: put `Promise.try` around both methods, as `createTurn` has.

Verification: `deno task quality`. The metric change needs to be measured.

## 9. What not to change

- `conversation.ts`: the highest complexity is 7, and branch coverage is 98.2%.
- `runAgentLoop`: complexity 21, but only 1 of 20 forced conditions survives.
- `propsToAttrs` in `render.ts`: the complexity is a list of independent checks.
- `runAct` in `hsx-bus.js`: do not rederive it before the tests close its gaps.
- `jsx-runtime.ts`: 258 lint findings, but most of them are type declarations.
- The lens and mcp packages: no finding is worth a change.
- The retry guard for the ETag in `assets.ts`: it handles a failed digest.
- The list of verbs in `hsx-bus.js:50`: it does not contain `hx-query`, and that
  is not a defect. In Chrome, a `query` form with `emit` works as a `post` form
  does.

## Checks and their scope

- The full gate passed at `bf49e95` and on a copy with the three patches:
  format, lint, type check, 524 unit tests, 27 browser tests, coverage, and
  audit.
- I did not run the gate on each patch alone. The expected totals for phases 1
  and 2 are sums of the measured changes per file.
- The break check did not run on the modules marked "not run" in section 2.
- I did not run `deno task release:check`, because no version changed.
