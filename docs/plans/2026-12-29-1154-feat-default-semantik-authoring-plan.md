---
title: Default Semantik authoring in HSX - Plan
type: feat
date: 2026-12-29
deepened: 2026-12-29
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Default Semantik authoring in HSX - Plan

Status: U1 to U6 are complete, part of the release `v5.0.0`.

## Goal Capsule

**Objective.** An HSX author can write a control, a vote result or a set of
server tabs without remembering the kit selectors or repeating the same value.
An application that uses another design system can keep its HTML.

**Means.** Give the standard JSX runtime typed attributes and two ordinary
server components. Provide a plain JSX runtime for applications that opt out
(KTD1 to KTD5).

**Authority.** This is the sole implementation plan for Semantik authoring in
HSX. The requirements below govern user-visible behavior. The pinned Semantik
release governs the HTML that the shortcuts emit. The
[stylesheet update](2026-12-29-semantik-0.13.md) records the CSS baseline.

**Delivery.** Complete U1 to U6 on local `main`. Give each unit its own reviewed
commit. Follow `AGENTS.md`. If a check fails, correct the unit before
continuing. If the kit and HSX cannot both honor a rule, report the conflict
before expanding the public API. The user owns publication and pushes.

---

## Product Contract

### Summary

Semantik authoring works with the usual HSX setup. A developer can use a
shortcut on one element and write ordinary HTML on the next. A project or file
can opt out. The application still chooses which stylesheet to serve.

### Problem Frame

HSX checks route and target names, but it accepts `data-variant="split"` on a
button. Semantik reserves that value for a statistics list. An author finds the
mistake only after inspecting the output or running the kit checker.

In `examples/votes/server.tsx`, a count supplies a CSS share, a machine-readable
value and visible text. The kit checker accepts a share of 9 beside a count of
7. In `examples/tabs-modal/server.tsx`, separate route and content maps must
agree with the navigation links. Both examples need the author to maintain
relationships that HSX can express once.

### Key Decisions

1. **Make Semantik available by default and keep an opt-out.** Governs R1, R2,
   R3. (session-settled: user-directed - chosen over opt-in alone so the
   standard HSX setup gives authors completion without extra configuration.)
2. **Keep native elements and derive repeated values.** Governs R4, R5, R6, R7.
   (session-settled: user-approved - chosen over a component for each tag so
   that authors can keep ordinary HTML.)

### Requirements

**Defaults and compatibility**

- R1. The existing HSX JSX import source gives authors completion and type
  checks for the supported attributes. The main HSX entry point exports the
  structural helpers.
- R2. A project or a single file can turn off the aliases for its own JSX. It
  keeps HSX routes, HTMX behavior, escaping and page policies.
- R3. Existing HTML, raw `data-*`, application classes and custom elements keep
  their meaning when no shortcut is used. Styling shortcuts add no CSS link,
  network request, script or browser dependency. An explicit HTMX interaction
  still uses the normal HSX script policy.

**Authoring and output**

- R4. Each supported shortcut emits the documented class or data attribute on
  its host. Native attributes such as numeric field `size` keep their meaning.
- R5. Reject an invalid shortcut value or conflicting sources for one output
  attribute. Report the element and the offending names before emitting that
  element.
- R6. A split statistic takes one label, one count and one tone per part. Its
  label, numeric value, visible count and share stay consistent after a live
  update.
- R7. Server tabs take one selected key. Exactly one link is current. Only its
  panel renders. Keep the application's navigation and swap behavior.
- R8. A given view produces the same kit markup on a page, in a fragment and in
  a stream. Test the rendered HTML against the matching Semantik release.

### Acceptance Examples

These sketches describe the proposed public API. They are not available in the
current release.

| Author input                                         | Observable result                                                                    |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `<button variant="danger" size="sm">Delete</button>` | `<button data-variant="danger" data-size="sm">Delete</button>`                       |
| `<button variant="split">`                           | Type error. A dynamic value that bypasses the type checker gets a render diagnostic. |
| `<input size={12}>`                                  | `<input size="12">` with no `data-size`.                                             |
| `<dl class="stack" stats="split">`                   | `<dl class="stack stats" data-variant="split">`                                      |
| `<button data-variant="brand">` in either runtime    | The original attribute passes through. The application owns its CSS.                 |
| `<button variant="danger">` in plain TSX             | The ordinary JSX type check rejects the undeclared prop.                             |

### Scope Boundaries

Keep Deno's TSX transform, HSX rendering, HTMX integration and CSS delivery. Do
not add a JSX compiler, a CSS parser, a global mode switch, or a second DOM
pass. No change to Semantik, the browser bus, the Lens protocol, widget
vocabularies or agent tools is required.

The first release covers the table in KTD3 and the two helpers. Keep other kit
recipes as HTML until a real caller shows a repeated relationship or a recurring
mistake. Do not relax the inline style policy. The split bar uses the existing
permitted `div`. The separate policy question for semantic elements stays in the
stylesheet plan.

---

## Planning Contract

### Assumptions

The default applies to authoring. The application still opts into the visual
theme by serving and linking `@srdjan/hsx-styles`. A project that uses its own
stylesheet can also use the new attributes. The opt-out, helper signatures and
initial attribute set below are design recommendations.

### High-Level Technical Design

```mermaid
flowchart TD
  A[Standard TSX] --> B[HSX JSX runtime]
  C[Plain TSX] --> D[Plain JSX runtime]
  B --> V[Shared VNode and Fragment]
  D --> V
  V --> O[Existing raw onElement hook]
  O --> Q{Eligible HTML alias on a standard node?}
  Q -->|yes| K[Check and expand Semantik props]
  Q -->|no| H[Existing HSX normalization]
  K --> H
  H --> E[Escape and serialize once]
  E --> F[Page, fragment or stream]
  F -. test only .-> T[Pinned Semantik checker]
```

The runtime that creates an intrinsic element owns its mode. Component
boundaries, a later render call and the HTTP request do not change it.

### Key Technical Decisions

- KTD1. **Choose the mode at the JSX source.** Keep `@srdjan/hsx` as the
  default. Set `jsxImportSource` to `@srdjan/hsx/plain` for an entire project or
  use `/** @jsxImportSource @srdjan/hsx/plain */` for one file. Deno
  [appends `/jsx-runtime`](https://docs.deno.com/runtime/reference/jsx/). Export
  `./plain/jsx-runtime` with the shared JSX base types, `Fragment` and
  factories. Keep each `JSX.IntrinsicElements` interface open to declaration
  merging. Give intrinsic nodes from the current standard factory a positive
  mode marker outside their props. Use a shared `Symbol.for` key, following the
  `VNODE` convention. Only marked nodes can expand aliases. Plain and earlier
  runtimes produce unmarked nodes. A newer renderer therefore keeps their
  literal props, even when a dependency loads a separate copy of HSX. This
  avoids a render option that callers of `hsxComponent` and `serveRegion` would
  have to propagate (R1, R2).
- KTD2. **Expand only eligible intrinsic props.** In `render.ts`, keep
  `onElement` on the original props. Then expand aliases before
  `normalizeProps`. Check for a supported host and an alias before calling
  `isForeignContent`. Skip unmarked nodes, foreign content, components and raw
  HTML. Keep `HSX_ATTRIBUTES` solely for interactions. A kit-only page must not
  activate HTMX or produce a Lens action. Put the check outside `hsxPage`
  validation so `validateOnce` cannot suppress it. Do not allocate a new props
  object on the ordinary path (R3, R8).
- KTD3. **Keep one small, closed vocabulary for the supported subset.** Derive
  literal types and runtime membership tests from the same read-only values.
  Extend the existing tag types, including both branches of the anchor rules.
  Keep the broad `data-*` escape in both modes. TypeScript
  [treats dashed names differently](https://www.typescriptlang.org/docs/handbook/jsx.html).
  An untyped data attribute cannot offer the same guarantees as an alias (R4,
  R5).

| Host                                                                   | Prop      | Accepted values                                  | Output                                                      |
| ---------------------------------------------------------------------- | --------- | ------------------------------------------------ | ----------------------------------------------------------- |
| `button`, `a`                                                          | `variant` | `primary`, `secondary`, `ghost`, `danger`        | `data-variant`                                              |
| `button`                                                               | `size`    | `sm`, `lg`                                       | `data-size`                                                 |
| `p`, `small`, `span`, `strong`, `output`, `data`, `div`, `meter`, `td` | `tone`    | `accent`, `info`, `success`, `danger`, `neutral` | `data-tone`                                                 |
| `dl`                                                                   | `stats`   | `true`, `false`                                  | Add `stats` once for `true`. Omit the shortcut for `false`. |
| `dl`                                                                   | `stats`   | `"split"`, `"timeline"`                          | Add `stats` and set `data-variant` to the given value       |

At `9f6ca13`, the example TSX files contain 53 `data-variant`, 41 `data-tone`
and 14 `data-size` assignments. These are source occurrences. The table covers a
subset. For instance, link sizing depends on a variant. Keep that pair in raw
HTML when needed. Keep the application-specific tones of
`packages/hsx-widgets/examples/status-widget.tsx` intact.

**Collision rules for KTD3**

1. Ignore an absent or `undefined` alias. Treat `stats={false}` as absent. Do
   not infer an alias from a class, an ancestor or a raw attribute.
2. Reject an alias with an explicit, defined `data-*` destination even if the
   values agree. Match destination names without regard to ASCII case. Reversing
   the spread order must give the same result. Class composition follows the
   next rule.
3. For `stats`, keep existing class tokens in order. Append `stats` only if
   absent. Merge one defined source, either `class` or `className`. Count case
   variants of the HTML name, such as `CLASS`, as the same destination. Reject
   two sources. A bare `stats` owns only the class.
4. A prop is reserved only on its listed HTML hosts. A raw dynamic prop on
   another tag retains the previous behavior. Check dynamic values on the listed
   hosts even when TSX checks are bypassed. Reuse `result.ts` for validation
   failures and handle each error tag at the rendering boundary. Treat malformed
   JSX there as an author error under the existing render diagnostic convention.
   Keep request and business errors in their existing `Result` paths.

- KTD4. **Generate the structure from data.** Export `SplitStats` and
  `ServerTabs` from `@srdjan/hsx`. They return ordinary HSX elements. Keep the
  helpers out of `@srdjan/hsx/routes` and the stylesheet package. Prefer typed
  records to inspecting nested `<Stat>` children. TypeScript
  [does not retain the element type in `JSX.Element`](https://www.typescriptlang.org/docs/handbook/jsx.html).
  An array supports an ordinary `map` and checks each part before rendering. The
  low-level `stats` alias only sets attributes. The helper owns the child
  structure. Raw children remain the author's responsibility (R6, R7).
- KTD5. **Use the actual kit as the independent check.** Pin the checker and its
  CSS input to the same release as `packages/hsx-styles/vendor/`. The kit has no
  complete typed host map. Rely on its
  [reference](https://github.com/srdjan/semantik/blob/v0.13.0/docs/reference.md)
  and [checker](https://github.com/srdjan/semantik/blob/v0.13.0/bin/check.mjs)
  for supported output. Test cross-value relationships directly. Keep this check
  in development. Production rendering must work without file access to the
  checker or a sibling checkout (R8).

### Proposed helper calls

These examples show the inputs that the author supplies once.

```tsx
<SplitStats
  parts={[
    { label: "Tea", value: 7, tone: "accent" },
    { label: "Coffee", value: 3, tone: "success" },
  ]}
/>;
```

For Tea, the result is a direct child of
`<dl class="stats" data-variant="split">`. The number 7 supplies all three
numeric positions.

```html
<div data-tone="accent" style="--share:7;">
  <dt>Tea</dt>
  <dd><data value="7">7</data></dd>
</div>
```

```tsx
<ServerTabs
  label="Dashboard"
  current={current}
  replace={ids.tabs}
  panel={{ class: "stack", "data-page-panel": true }}
  items={[
    {
      key: "overview",
      id: "tab-overview",
      label: "Overview",
      url: TabOverview.bind(),
      render: OverviewContent,
    },
    {
      key: "details",
      id: "tab-details",
      label: "Details",
      url: TabDetails.bind(),
      render: DetailsContent,
    },
    {
      key: "settings",
      id: "tab-settings",
      label: "Settings",
      url: TabSettings.bind(),
      render: SettingsContent,
    },
  ]}
/>;
```

Without `replace`, each URL is an ordinary `href`. With `replace`, a single
branded ID supplies the wrapper ID and the HTMX target. Each item's URL supplies
`get`. HSX already derives `href` from it. The application decides whether that
URL returns a complete page for a native request.

### Compatibility and rollout

The user guide permits nonstandard names in spreads. Capturing a previously
literal `variant`, `size`, `tone` or `stats` on a listed host changes that
output when recompiled with the new default. Treat this as a breaking change for
release planning. Document the plain source before changing the default for
downstream projects. Check direct `jsx` calls and custom module augmentations as
well as TSX. Use the plain factory for a literal existing prop. The plain mode
does not disable explicitly imported helpers or rewrite a library compiled in
another mode.

Keep the stylesheet URL, content hash, script hashes and style policy intact. If
a future kit release changes a supported rule, update the pinned CSS, checker,
subset, examples and contract cases together. A mismatch blocks the upgrade.
Never change the kit to make a shortcut pass.

---

## Implementation Units

Each turn budget limits the assigned implementer's work on one unit. At the
limit, return the changed files, checks and open issues. The next unit starts
only after the previous change passes review and the verification contract.

### U1. Pin a development check for the actual kit

**Goal.** Check rendered kit markup from a clean HSX checkout. Covers R8 and
KTD5. No prerequisite. Budget of 12 turns.

**Files.** Add `vendor/semantik/bin/check.mjs`,
`vendor/semantik/bin/selectors.mjs`, `vendor/semantik/bin/vocabulary.mjs`,
`vendor/semantik/dist/alloy.css`, `vendor/semantik/semantik-LICENSE` and
`vendor/semantik/README.md`. Add `tools/semantik.test.tsx`. Use the existing
`tools/` test discovery.

**Approach.** Take the unmodified sources and MIT notice from Semantik `v0.13.0`
at `f20ce8efbee8a42c0bb81254d4b46b34821e426e`. Record the source paths and
checksums in the vendor note. Verify both shipped CSS files against that tag.
The checker reads `../dist/alloy.css` from its own directory. Its input is the
unminified sheet. Keep these files outside all published packages. Use its
`checkHtml` export directly on HSX output.

**Test scenarios**

1. Render a complete page with the existing raw `data-variant="danger"` on a
   button. Expect no kit findings. Temporarily emit `split` in its place. Expect
   the checker to identify the button and value.
2. Check the page first. Then check the replacement fragment with that page and
   a bare target ID, such as `tabs`. An invalid variant in the fragment must
   produce a new finding. The fragment check can omit existing page findings.
3. Verify the same checks without a Semantik checkout. Keep the integration
   check on actual rendered HTML. Remove the temporary negative control.

**Acceptance.** The kit check runs in `deno task test` with existing
permissions. Production entry points import no checker code. The checker cannot
prove focus, live swaps or arithmetic consistency.

### U2. Deliver the default and plain paths with one button attribute

**Goal.** Make one complete authoring choice usable from TSX to HTML. Covers R1
to R5, R8 and KTD1 to KTD3. Depends on U1. Budget of 24 turns.

**Files.** Change `packages/hsx/jsx-runtime.ts`, `packages/hsx/render.ts`,
`packages/hsx/deno.json` and `deno.json`. Add
`packages/hsx/plain-jsx-runtime.ts` and `packages/hsx/semantik-attrs.ts`. Check
`tools/release_check.ts` and `tools/bun_preload.ts`. Adjust only the mappings
they need. Test in `packages/hsx/hsx-types-jsx.test.tsx`, new
`packages/hsx/plain-jsx.test.tsx`, `packages/hsx/render.test.ts`,
`tools/semantik.test.tsx` and `tools/release_check.test.ts`.

**Approach.** First characterize the old spread and custom element behavior.
Share the intrinsic base and the existing VNode identity. Extend only the
standard button with `variant`. Pass the mode through `renderNode` to
`renderElement`. Map the plain runtime in the package exports and the root
imports under `@srdjan/hsx/plain/jsx-runtime`. Preserve `hsx/jsx-runtime`. Check
the development factory used by Bun's test preload. Do not add a second
renderer. Verify the actual JSX imports that Deno and Bun generate for both
sources. Exercise the production helpers in both runtimes after U4 and U5.

**Test scenarios**

1. The four button variants type-check and emit their literal `data-variant`. A
   misspelling fails type checking. A dynamic `split` fails with the host, prop
   and bad value in the diagnostic. Replace the raw button from U1 with a typed
   one. Change `danger` to `split` in the expansion as a temporary fault.
   Confirm the integration check fails.
2. In plain TSX, the same direct alias is a type error. A legacy spread emits
   the literal `variant`. Render a plain button inside a default component and
   the reverse. Each keeps its own output. Render nodes from independently
   loaded default, plain and pre-change factories with the new renderer. For
   `variant="danger"`, only the current default produces `data-variant`. Use the
   last release as an upgrade check outside the normal offline tests.
3. A raw `data-variant` and an alias together fail in either order. Test equal
   values, mixed-case raw names and an absent alias.
4. A plain and a default link with a bound `get` both retain `hx-get` and
   `href`. Escaped text, custom elements, fragments and declaration merging
   still work. A button with only a variant injects no scripts.
5. A consumer outside the workspace resolves the two JSX sources against the
   proposed package exports. Build its local import map from the package's
   actual export entries. Exclude the workspace map. Check both type diagnostics
   and rendered output. Do not publish a package for this test.

**Acceptance.** The default needs no setup change. A single JSX source change
opts out. Both Deno and the Bun test adapter exercise the shared renderer.

### U3. Complete the typed attributes and check every render path

**Goal.** Apply the rest of KTD3 without changing existing controls or requests.
Covers R2 to R5 and R8. Depends on U2. Budget of 20 turns.

**Files.** Extend `packages/hsx/semantik-attrs.ts` and
`packages/hsx/jsx-runtime.ts`. Use `packages/hsx/render.ts` only for the shared
call site. Test in `packages/hsx/hsx-types-jsx.test.tsx`,
`packages/hsx/render.test.ts`, `packages/hsx/hsx-page.test.ts`,
`packages/hsx/hsx-component.test.ts`, `packages/hsx/regions.test.ts`,
`packages/hsx/stream.test.tsx`, `packages/hsx-lens/manifest.test.ts` and
`tools/semantik.test.tsx`. Reuse existing coverage when it proves the result.

**Approach.** Extend host types individually. Keep the anchor prefetch union,
form rules and drag properties. Use the same class handling for both spellings
of the class prop. Compare one view across the render entry points. If one path
differs, fix the common cause before adding a special case.

**Test scenarios**

1. Cover each supported host and each value with literal cases. Check exact HTML
   and use the pinned checker on the rendered samples. A button with no variant
   stays bare. `warning` is not a kit tone. Raw `data-tone="warning"` remains
   available to an application.
2. Numeric input and select sizes still work. Text field size `"sm"` fails type
   checking. The anchor variant keeps synthesized `href`, bound routes and
   existing invalid prefetch combinations.
3. Test existing `stats` tokens, extra classes, `className`, a spread with
   `CLASS`, two sources of classes and `stats="split"` with `data-variant`.
   Check the class order and the exact diagnostic on conflicts. Check
   `stats="timeline"` with the row-level `--span`, `--start` and `--end` from
   `examples/trace-explorer/server.tsx`. Leave the style policy intact.
4. In a component, a prop named `tone` reaches the component unchanged. SVG
   links retain literal props. HTML inside SVG `foreignObject` uses shortcuts
   again. A plain sibling keeps its original attributes.
5. Compare the button's markup in `renderHtml`, a page, `Page.Component`, a
   subsequent `validateOnce` render, a component response, a live region and a
   deferred stream. Compare the element, excluding transport framing. A late
   render error follows the existing stream failure path.
6. An `onElement` consumer sees the source props. Lens records zero actions for
   static shortcuts and one real request for the same control with `get`. No
   page policy or manual `hx-*` prohibition changes.

**Acceptance.** A kit-only page has no injected script. A real interaction still
works. The public type tests fail if the aliases widen to `string`. The output
tests fail if any alias leaks into HTML.

### U4. Derive the vote bar and its labels from one value

**Goal.** Remove the three independent uses of each count in the votes view.
Covers R1, R5, R6, R8 and KTD4. Depends on U3. Budget of 16 turns.

**Files.** Add `packages/hsx/split-stats.tsx` and
`packages/hsx/split-stats.test.tsx`. Update `packages/hsx/mod.ts`,
`examples/votes/server.tsx`, `tools/semantik.test.tsx` and
`examples/examples.test.ts`.

**Approach.** Accept read-only parts with a text label, numeric value and kit
tone. Preserve input order. Require one unit of measure across the list. The
author chooses the unit. HSX can check the numbers but cannot infer units.
Validate each part while building the list. Return the complete tree only if
every part passes. Reuse the tone vocabulary. Keep the view pure. Keep the
region key, shared source, sample interval, submit action and recovery behavior
as they are.

**Test scenarios**

1. For Tea 7 and Coffee 3, assert the exact list and direct-child structure from
   the sketch. The label `Tea & milk` escapes once. Changing the count updates
   the share, value and text together.
2. Preserve each zero in an all-zero poll. Do not divide by the total. An empty
   list renders nothing. The caller supplies an empty state if needed.
3. Reject duplicate tones, unknown tones, negative values, fractions, non-finite
   values and integers outside the safe range. Identify the offending part. Do
   not clamp or round counts.
4. Check the page and the live fragment. In the existing multi-window votes
   test, vote once. Verify the updated count and share in each window on that
   question. The other question stays unchanged.

**Acceptance.** The caller supplies each count once. The HTML contract test
detects a mismatched share even if the checker accepts it. The browser test
proves that live replacements keep the same structure.

### U5. Derive server tabs from the selected key

**Goal.** Replace the duplicated tab maps with one list of destinations and
panels. Covers R1, R5, R7, R8 and KTD4. Depends on U4. Budget of 20 turns.

**Files.** Add `packages/hsx/server-tabs.tsx` and
`packages/hsx/server-tabs.test.tsx`. Update `packages/hsx/mod.ts`,
`examples/tabs-modal/server.tsx`, `examples/votes/server.tsx`,
`tools/semantik.test.tsx` and `examples/examples.test.ts`.

**Approach.** Use the existing `Urlish`, `Id` and `idName` types and helpers.
Infer the allowed current keys from the items when they are literals. Check
dynamic keys at render time. Each item has a URL, label, key and a synchronous
panel view. In native mode the link ID is optional. With `replace`, keep an
explicit ID or derive one from the bare wrapper ID, a hyphen and the item key.
For example, `tabs` and `details` give `tabs-details`. HTMX needs a stable ID to
restore focus after a swap. Preserve the existing explicit `tab-details` and
other IDs in the example. Let the caller give the section its existing
attributes. Reserve its children for the selected view. Keep URL parsing and
fallback selection in the route.

Render `div.tabs` with a named `nav` first. Place the links directly in it.
Follow it with one `section`. Use ordinary links and `aria-current="page"`. Do
not add a radio group, a client tab controller or ARIA tab-widget roles. For
`tabs-modal`, keep `#tabs`, `outerHTML`, the link IDs, the panel marker and the
modal outside the replacement. Keep its GET routes as fragments. Do not add
history changes or claim full-page fallback on those routes.

In `votes`, replace the handwritten question navigation and panel with
`ServerTabs` without `replace`. Preserve `/?question=...`, the `Questions`
label, the section attributes, the vote form and the live region. Resolve a
missing or unknown question to `drink` before passing the key to the helper.

**Test scenarios**

1. Select `details`. Exactly one link has `aria-current="page"`. The section
   contains Details only. An inactive panel that cannot render does not prevent
   the selected panel from rendering.
2. Reject duplicate keys. Treat an empty list as a missing current key. Require
   a navigation label. Check an unknown literal key at type-check time and
   dynamic input at render time. In replacement mode reject empty link IDs, IDs
   with whitespace, duplicate IDs and a link ID equal to the wrapper ID. Check
   both explicit and derived IDs.
3. In `votes`, open an unknown question with scripting disabled. Confirm that
   the drink question is current. Follow `Which season?` to `/?question=season`.
   Expect that heading and only that current link after navigation.
4. With `replace`, check the literal link URL, request URL, target and swap.
   Check the new fragment in the base page. Activate Details with Enter. Focus
   returns to the same link ID and one link stays current. Return to Overview.
   Open and close the modal. Repeat the keyboard swap in a sample that omits the
   link IDs. Focus must return to `tabs-details`.
5. Confirm that selecting a new tab does not add a history entry in
   `tabs-modal`. Do not infer navigation behavior from a checker result.

**Acceptance.** The two navigation modes preserve their respective browser
behavior. A mutation that marks two links current or renders a second panel
fails an HSX test even when the kit checker accepts it.

### U6. Document adoption and prove the package boundary

**Goal.** Let a new project use the default. Give an existing project a tested
migration and opt-out. Covers R1 to R8. Depends on U4 and U5. Budget of 12
turns.

**Files.** Update `README.md` and `docs/USER_GUIDE.md`. Check the two entries in
`examples/README.md` for consistency. Extend `tools/release_check.test.ts` only
for a package contract that U2 does not yet exercise.

**Approach.** Show the standard setup first. Pair each shortcut with its HTML.
Document the supported subset, diagnostic examples, mixed trees, plain file and
project settings, explicit helpers and raw markup. Separate authoring from
serving `HSX_STYLES_HREF`. Cover spread collisions, per-runtime declaration
merging and the existing page style rule. Retain the current guide to low-level
HTML. Keep generated UI instructions about the emitted HTML, since a model that
supplies HTML does not use the TSX runtime.

**Test scenarios**

1. Type-check and render the documented default and plain examples in a clean
   consumer using the local package export map. Neither requires the stylesheet
   package. A missing plain runtime export fails that check.
2. Serve the stylesheet in the same sample. Verify one requested link and the
   expected button, list and tab styling. Remove the link. The generated
   controls and navigation must still work.
3. Compare a legacy raw-markup sample and a custom-element augmentation before
   and after the switch. Show the intentional name collision and the exact
   plain-mode recovery.

**Acceptance.** The guide gives a working path for each mode. The package checks
distinguish a working local import alias from a missing public export. The
migration note identifies the compatibility change. Leave versions, tags and
publication for a separate release decision.

---

## Verification Contract

Start each unit with its smallest public example. Show the failure on the old
behavior or a deliberate defect before keeping a test. For behavior that must
stay unchanged, record the baseline first. Use exact output, diagnostics, status
or browser state. Do not assert private markers or the order of internal calls.

| Check                                                                            | When                         | Evidence required                                                                           |
| -------------------------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------- |
| `deno check packages/hsx/hsx-types-jsx.test.tsx packages/hsx/plain-jsx.test.tsx` | From U2                      | Positive cases compile. Negative cases still consume their expected diagnostic.             |
| `deno test --allow-read tools/semantik.test.tsx`                                 | From U1                      | Rendered pages and replacements pass the pinned checker. No sibling checkout is needed.     |
| `deno task test`                                                                 | Renderer or helper changes   | Exact public output, invalid input and Lens checks pass.                                    |
| `deno task test:bun`                                                             | Core changes and final check | The separate Bun suite passes. Record Deno-only exclusions.                                 |
| `deno task test:examples`                                                        | Example migrations           | The votes, tab selection, focus and modal flows pass in Chrome.                             |
| `deno task test:styles:no-read`                                                  | Package boundary             | Styles still load with file reads denied.                                                   |
| `deno task quality`                                                              | Before each local commit     | Format, lint, types, package tests, examples, stylesheet test, coverage and audit all pass. |

Use Playwright MCP on the running examples at 375 pixels and at desktop width.
Check the first render and the replacement. Include a keyboard tab change, a
native navigation and a live vote. Check that the labels remain readable and the
page has no horizontal overflow. Close only the sessions opened for
verification. A static HTML check cannot establish any of these results.

For each feature, make one targeted temporary change that breaks its contract.
Examples include consuming a plain prop, changing a native field size, omitting
a share or selecting two panels. Confirm the relevant test fails. Restore the
correct behavior. Record any surviving mutation and its reason. Keep the Light
FP baseline at or below the existing counts.

---

## Definition of Done

Each unit meets its acceptance conditions. An independent review checks the
changed callers. The final evidence covers default and plain consumers, kit
validation, exact output and both browser examples. Each documented shortcut has
a passing case and a failing counterexample.

The implementation contains no alternate parser, browser dependency, temporary
consumer, abandoned experiment or unrelated cleanup. Report the local commits,
verified commands and any evidence limits. Do not publish.
