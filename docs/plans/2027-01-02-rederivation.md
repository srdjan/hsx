# Rederivation plan: 2027-01-02

Status: complete on local `main`, and not released. On 2027-01-02, the owner
approved all four phases, and chose the next version of `hsx` for T1.

| Phase                    | Commit    |
| ------------------------ | --------- |
| 0: the gap tests         | `34f5ee0` |
| 1: T1, `NoInfer`         | `bab8e1f` |
| 2: M1, the release check | `543b8e4` |
| 3: M2, the link rules    | `acecc93` |

Each commit passed all parts of `deno task quality`. The next release needs a
new version of `@srdjan/hsx`. The rest of this file is the plan as it was
written.

All measurements of `main` refer to commit `a1fcdfc`. The patches, scripts, and
raw results are in `handoffs/2027-01-02-rederive/`. Git ignores that folder, so
it exists only on the computer of the owner. If you do not have it, use the
designs in section 3.

## 1. Executive summary

The packages need no large rederivation now. They have not changed since
`v5.1.1`, and the plan of 2026-12-29 covered their most complex files. I
therefore measured the files that no earlier plan covered, and wrote five of
them again. Two of the five are better than the present code. I reject the other
three, and section 9 has their numbers.

The strongest result is one word. `NoInfer` lets the compiler reject a handler
that reads a `plan` without the `preview` option. Today that code compiles, and
`plan` is `undefined`.

The second result is the release check. It has the most complex function of the
repository, and it decides if an immutable version goes to JSR. The tests miss
47 of its 122 mutants. A short rewrite and four tests decrease this to 23 of 98.
Of the remaining 23, 13 are in the code that calls Git or starts the command.

| Metric, packages and tools          | `main` | With the four patches |
| ----------------------------------- | -----: | --------------------: |
| Lines of code                       | 13,838 |                13,803 |
| Branches                            |  2,821 |                 2,803 |
| Functions with a complexity over 15 |     20 |                    18 |
| Highest complexity                  |     32 |                    24 |
| Unit tests that pass                |    990 |                   998 |
| Browser tests that pass             |    227 |                   228 |

All four patches together passed each part of `deno task quality` in a copy of
`a1fcdfc`. I did not run the gate for each patch alone.

## 2. Baseline measurements

The definitions are those of the plan of 2026-12-29. Lines of code (LOC) are
lines that are not blank and not comments. Complexity is the cyclomatic
complexity of the largest function. A mutant is a copy of the code with one
condition forced to true or to false. A survivor is a mutant that no test finds.

| Module                       | LOC | Branches | Complexity |  Branch cov. |    Line cov. | Survivors |
| ---------------------------- | --: | -------: | ---------: | -----------: | -----------: | --------: |
| `tools/release_check.ts`     | 552 |      135 |         32 |        85.7% |        59.4% | 47 of 122 |
| `hsx/hsx-normalize.ts`       | 379 |       91 |         17 |        97.6% |        97.8% |  27 of 82 |
| `hsx/render.ts`              | 522 |      164 |         22 |        96.4% |        96.9% | 21 of 138 |
| `hsx/fields.ts`              | 429 |       80 |         16 |         100% |         100% |   6 of 76 |
| `hsx/regions.ts`             | 492 |       86 |         10 |        96.8% |        99.0% |   4 of 68 |
| `hsx/runtime/hsx-drag.js`    | 107 |       50 |          8 |       note 1 |       note 1 |   6 of 36 |
| `hsx/runtime/hsx-dev.js`     | 178 |       41 |          6 |       note 1 |       note 1 |   6 of 36 |
| `hsx/runtime/htmx-page.js`   |  54 |       18 |          4 |       note 1 |       note 1 |   2 of 16 |
| `genui/agent-loop.ts`        | 165 |       33 |         23 |        98.8% |        98.4% |   0 of 24 |
| `genui/components.tsx`       | 608 |      140 |         19 |        96.8% |        94.6% |   9 of 90 |
| `lens/manifest.ts`           | 475 |       63 |          6 |        97.3% |        99.7% |   4 of 54 |
| `lens/analysis.ts`           | 387 |       85 |          7 |         100% |         100% |   6 of 70 |
| `mcp/protocol.ts`            | 315 |       67 |         11 |        99.1% |        98.1% |   6 of 52 |
| `mcp/mcp-handler.ts`         | 200 |       70 |         18 |        97.3% |        98.4% |   2 of 44 |
| `examples/copy-desk`, server | 335 |       80 |         26 | not measured | not measured |  26 of 58 |

Note 1: the coverage task does not include Chrome, so it gives no useful value
for these scripts. Their mutants ran against the unit tests and the matching
Chrome tests.

The survivors of `hsx-normalize.ts` and `render.ts` refer to the unit tests.
Some Chrome tests also use these lines. I did not run them for these two files.

## 3. Findings, ranked by leverage

### Type-driven findings

#### T1. A handler can read a plan that nobody approved

**Problem.** TypeScript infers the type `Plan` from `preview` and also from the
third parameter of `handler`. Without `preview`, a handler with
`plan: { to: string }` compiles. At run time `plan` is `undefined`.

**Evidence.** A probe compiles on `main`. This was T1 of the plan of 2026-12-29,
which had no patch for it.

**Change.** In `hsx-component.ts:256`, write `plan: NoInfer<Plan>` in place of
`plan: Plan`. TypeScript then infers `Plan` only from `preview`.

**Result.** The compiler rejects the wrong handler and names `handler`. All
other code of the repository compiles without an edit. The branch count stays
the same. A `@ts-expect-error` line in `hsx-preview.test.tsx` protects it: this
line fails on `main`.

**Risk.** Low. An application that has this fault stops compiling. Its handler
gets `undefined` today. Patch: `1-plan-type.patch`.

### Mechanical findings

#### M1. The release check reads one import map with three parsers

**Problem.** `validateWorkspaceExports` has a complexity of 32, and
`validateReleaseManifests` has 24. `dependencyForAlias`, `canonicalAlias`, and
`internalSpecifier` each read an import in a different way. `validateReleaseTag`
mixes its rules with calls of Git, so no test can reach them.

**Evidence.** 47 of 122 mutants survive. Some of them remove a rule: the name of
a package, an export that is not a string, a tag that does not point at HEAD,
and a tag with another version than `@srdjan/hsx`.

**Change.**

1. `internalImports(manifest)` reads each import one time. It gives the alias,
   the entry that the alias names, and the JSR package, range, and subpath.
2. `exportFailures`, `subpathFailures`, and `rangeFailure` each have one rule
   set and return messages. The exported functions join these lists.
3. `validateReleaseTag` gets the two commits as arguments and is pure. The
   command part calls Git.

**Result.** 530 lines, 122 branches, and a highest complexity of 12. With four
new tests, 23 of 98 mutants survive. Branch coverage goes from 85.7% to 92.7%.

**Evidence that the behavior stays.** I sent 741,802 random inputs to both
versions. The decision was the same each time. In 18,697 calls the new version
did not repeat a message about a package whose exports were already reported. I
found no other difference. I also ran both commands in a clone with the real
tags, in six situations. The text was the same each time.

**Risk.** Low. No package contains this file. Patch: `2-release-check.patch`.

#### M2. The link rules check conditions that cannot be false

**Problem.** `normalizeAnchorProps` in `hsx-normalize.ts:474` copies the
properties up to two times, and then deletes and adds fields. It also asks if
`hx-boost` is already present. The renderer rejects a manual `hx-*` attribute
before this code, so the answer is always no. `normalizeStatus` has the same
check.

**Evidence.** 27 of 82 mutants survive, and 13 of them are in this function and
in `withPrefetch`. No unit test renders `behavior`.

**Change.** Calculate the address and the boost value first. Return the input if
neither changes it, or else one copy with both. Remove the two checks.

**Result.** The file goes from 379 to 359 lines and from 91 to 84 branches. The
complexity of the function goes from 15 to 9. With the gap tests, 10 of 74
mutants survive. A table with 200 rows of links and buttons renders in 0.24 ms
in place of 0.28 ms. Two lint counts go down, and none goes up.

**Evidence that the behavior stays.** I rendered 2,810,303 random elements with
both versions. The HTML or the error text was the same each time.

**Risk.** Low. Patch: `3-links.patch`.

## 4. Test-correctness findings

The new tests pass on the present code. Each one fails for at least one mutant
that the present tests miss. Patch: `0-gap-tests.patch`.

1. **A drag can leave each target marked.** If `hsx-drag.js:43` does not remove
   the mark, no test fails. The new Chrome test also covers the right mouse
   button and a move after Escape.
2. **The script options of `render()` on a page.** If `render.ts:526` or `529`
   ignores `injectHtmx: false` or `injectBus: false` of the caller, no test
   fails.
3. **`behavior="boost"`, `behavior="link"`, and `prefetch`** have no unit test.
4. **A button in a form with `delete`** must send nothing without JavaScript. No
   unit test checks `formmethod="dialog"`.

These gaps stay open, because their effect is small:

- `mcp/protocol.ts:251`, `259`, and `337`: no test sends a tool name, arguments,
  or a resource address of the wrong type.
- `htmx-page.js:49`: after a GET, no test checks that prefetched pages stay.
  Line 74: no test checks the focus after two requests at the same time.
- `hsx-dev.js`: six survivors, in a tool for development only.
- `copy-desk`: no test shows the two messages about an expired revision and
  about a text that changed again.

Most of the other survivors are fast paths and limits of a cache. They change
the speed and not the result. Do not write tests for them.

No test failed in an unstable way in these runs.

## 5. Architecture findings

I found no new defect in the packages. Their boundaries are those of the two
earlier plans: ports for the AI provider, the repository, and the tool invoker.

The release check is the one place where a decision and its effects are in one
function. M1 corrects this.

The agent and the generative UI handler still contain the same turn loop. This
is M2 of the plan of 2026-12-27, and it waits for the next breaking version of
`hsx-genui`. Its patch no longer applies to `app-agent.ts`, because that file
changed on 2026-12-28 and 2026-12-29. Use the design of that plan, not the
patch.

## 6. Documents to update

- `docs/plans/2026-12-29-rederivation.md`: T1 is done after phase 1.
- `docs/USER_GUIDE.md` and `AGENTS.md` need no change.

## 7. Additional tasks

- Phases 0, 1, and 3 change files in `packages/hsx`. The release check then
  requires a new version of `@srdjan/hsx` before the next release. The other
  packages accept it without a change.
- Delete `handoffs/2026-12-27-rederive/2-turn-projection.patch`, or write in the
  folder that it is old.

## 8. Phased plan

Each patch applies to `a1fcdfc` with `git apply <patch>`, and no patch needs
another one. Make one commit for each phase, after `deno task quality` ends with
exit code 0.

| Phase | Change                | Check after it                                       |
| ----- | --------------------- | ---------------------------------------------------- |
| 0     | The gap tests         | 994 unit tests and 228 browser tests pass            |
| 1     | T1: `NoInfer`         | `deno task check` passes, and fails without the word |
| 2     | M1: the release check | 998 unit tests; highest complexity of the file 12    |
| 3     | M2: the link rules    | 84 branches in `hsx-normalize.ts`; 10 of 74 survive  |

Decisions for the owner:

1. **Phases 0 to 3.** (a) Apply all four, recommended. (b) Apply only phases 0
   and 1. They have the most effect for the fewest lines. (c) Apply nothing.
2. **The version for T1.** (a) The next version of `hsx`, recommended, because
   only code with a fault stops compiling. (b) The next major version, as for D3
   (`describe` without `input`).

## 9. What not to touch

I wrote these units again and measured them. The new version was not better.

- **`propsToAttrs` in `render.ts`.** The branches go from 164 to 167. The
  complexity moves to other functions.
- **`runAgentLoop`.** The branches go from 33 to 30 and the complexity from 23
  to 16. The tests find each of its 24 mutants, so the present code is safe.
- **`save` in `copy-desk`.** The branches go from 80 to 75, but the file gets 22
  more lines. I did not compare the behavior of both versions.
- **The alias table in `hsx-normalize.ts`.** A table of functions removes 4 more
  branches, but three lint counts go up.

These units stay as they are for other reasons:

- **T2 of 2026-12-29**, `preview` without `methods: ["POST"]`. A type can reject
  it, but the compiler then reports `n: any` and does not name `methods`. The
  present error at the start of the application is clearer.
- **`renderElement` and `renderNode`.** Their branches are the rules of HTML. A
  split moves them and removes none.
- **The routers in `trace-explorer` and `message-wall`.** Their complexity is 25
  and 21, but each is a flat list of addresses.
- The lists in section 9 of the two earlier plans still apply.
