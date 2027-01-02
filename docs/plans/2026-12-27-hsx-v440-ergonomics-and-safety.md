# HSX v4.4.0 Ergonomics & Safety Implementation Plan

Status: complete, released as `v4.4.0`. Do not execute it again.

> **For agentic workers:** REQUIRED SUB-SKILL: Use
> superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship six strictly additive improvements in `@srdjan/hsx@4.4.0`
surfaced by real production consumers (`blogo` and `stratum-wallet`): pure
`@srdjan/hsx/routes`, progressive-enhancement `href` synthesis on `<a get>`,
closing-tag breakout defense in `<script>`/`<style>`, symbol-branded
`unsafeHtml()`, optional `doctype` on `render()`/`renderHtml()`, and
parameterized `hsxPage<P>` with response `status`/`headers` options.

**Architecture:** All six additions live inside `packages/hsx` with zero new
dependencies and zero breaking changes to `v4.3.0`. Each task follows
Red-Green-Refactor TDD, keeps `tools/light_fp_baseline.json` non-increasing
(lowering counts if any existing finding is removed), maintains complete-source
package LCOV coverage (`>= 95%` lines, `>= 90%` branches), and culminates in
`HSX_RELEASE_TAG=v4.4.0 deno task release:check` plus a local `v4.4.0` tag
(never pushed).

**Tech Stack:** Deno 2, TypeScript (`strict: true`), `@srdjan/hsx` SSR JSX
runtime, `@b-fuze/deno-dom`, `light-fp-lint`.

**Spec:** Approved HSX `v4.4.0` design from user confirmation on 2026-12-27 (A1:
build & tag `v4.4.0` locally first, pause for JSR push before downstream app
adoption; A2: export symbol-branded `unsafeHtml(html: string)` from
`@srdjan/hsx/core`).

## Global Constraints

- **Strictly additive on `v4.3.0`:** Existing zero-arg `hsxPage(() => ...)`,
  `renderHtml()`, `render()`, `route()`, and `id()` calls remain source- and
  runtime-compatible.
- **Zero new dependencies:** No runtime packages added; `@srdjan/hsx/routes`
  must not import SSR, JSX runtime, HTTP, or SSE modules.
- **Exact Light FP baseline (`tools/light_fp_baseline.json`):** Never increase
  any file/rule count; lower counts if any existing finding is removed; new pure
  modules must produce 0 findings.
- **Complete-source coverage:** `deno task coverage` requires every source file
  under `packages/hsx/` to be loaded and `packages/hsx` to pass `>= 95%` line
  and `>= 90%` branch thresholds.
- **Release discipline:** Local commits and local `v4.4.0` tag on `main` only;
  never run `git push`.

## Review Focus

1. **Forged or non-string `unsafeHtml` & raw-text isolation:** Plain JSON
   objects `{ html: "<img onerror=1>" }` are escaped as text,
   `unsafeHtml(123 as unknown as string)` throws a `TypeError` immediately, and
   `unsafeHtml("</script><img onerror=1>")` placed inside `<script>` or
   `<style>` is ignored by `renderRawText` (cannot bypass closing-tag defense).
2. **JSON-LD & `<style>` closing-tag breakout without corrupting valid
   payloads:**
   `<script type="application/ld+json">{JSON.stringify({ x: "</script></SCRIPT><!-- <script>" })}</script>`
   parses via `DOMParser` as a single `<script>` element with zero sibling
   elements AND its text content round-trips through `JSON.parse()` losslessly;
   `<style>` containing `</style>` / `</STYLE>` escapes to `<\/style>` /
   `<\/STYLE>` while preserving normal CSS (`content: "</>"`, `a > b`).
3. **No duplicate doctype:**
   `renderHtml(jsx(Page.Component, {}), { doctype: true })` and
   `render(Page.Component({}), { doctype: true })` emit exactly one
   `<!DOCTYPE html>` prefix, never `<!DOCTYPE html><!DOCTYPE html>`.
4. **Anchor `href` synthesis boundaries:** `<a get={bound}>` synthesizes
   `href={bound.path}`, `<a get="/partial" href="/fallback">` preserves
   `href="/fallback"`, and `<a post="/action">` does NOT synthesize `href`.
5. **Parameterized vs zero-arg `hsxPage` dispatch & per-render validation:**
   Parameterized `hsxPage((props: { status: string }) => ...)` called as
   `Page.render({ status: "ok" })` passes `{ status: "ok" }` as `props` (never
   misread as `HsxPageRenderOptions`), zero-arg `hsxPage(() => ...)` called as
   `Page.render({ status: 404, headers: { "x-csp": "1" } })` applies
   `status`/`headers`, `interface`-typed props compile cleanly, and default
   `validateOnce: false` re-validates dynamic `props.children` on every render.

---

### Task 1: Pure, renderer-free `@srdjan/hsx/routes` subpath

**Files:**

- Create: `packages/hsx/routes.ts`
- Create: `packages/hsx/routes.test.ts`
- Modify: `packages/hsx/deno.json:1-23`
- Modify: `deno.json:15-55`

**Interfaces:**

- Consumes: `./hsx-types.ts` (`route`, `id`, `idName`, `BoundRoute`,
  `BuildParamsFromPath`, `Id`, `MatchedParamsFromPath`, `Route`, `Urlish`)
- Produces: `@srdjan/hsx/routes` export re-exporting only route/ID values and
  types with zero SSR/HTTP/JSX imports.

- [ ] **Step 1: Write the failing test in `packages/hsx/routes.test.ts`**

```ts
import { assertEquals, assertThrows } from "@std/assert";
import {
  type BoundRoute,
  type Id,
  id,
  idName,
  type Route,
  route,
  type Urlish,
} from "@srdjan/hsx/routes";

Deno.test("@srdjan/hsx/routes binds, matches, and brands IDs without SSR imports", async () => {
  const post: Route<"/posts/:slug"> = route("/posts/:slug");
  const bound: BoundRoute<"/posts/:slug"> = post.bind({ slug: "hello world" });
  const url: Urlish = bound;
  assertEquals(url, bound);
  assertEquals(bound.path, "/posts/hello%20world");
  assertEquals(post.match(bound.path), { slug: "hello world" });

  const contentArea: Id<"content-area"> = id("content-area");
  assertEquals(contentArea, "#content-area");
  assertEquals(idName(contentArea), "content-area");

  assertThrows(() => post.bind({ slug: ".." }), TypeError, "must not be empty");

  const entrySource = await Deno.readTextFile(
    new URL("./routes.ts", import.meta.url),
  );
  for (
    const forbidden of [
      "./render.ts",
      "./jsx-runtime.ts",
      "./hsx-component.ts",
      "./hsx-page.ts",
      "./sse.ts",
      "./assets.ts",
    ]
  ) {
    assertEquals(
      entrySource.includes(forbidden),
      false,
      `routes.ts must not import ${forbidden}`,
    );
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `deno test --allow-read packages/hsx/routes.test.ts` Expected: FAIL
resolving `@srdjan/hsx/routes`.

- [ ] **Step 3: Create `packages/hsx/routes.ts` and wire package + root
      exports**

Create `packages/hsx/routes.ts` with
`// @light-fp adapter -- package entry point` re-exporting `id`, `idName`,
`route` and types `BoundRoute`, `BuildParamsFromPath`, `Id`,
`MatchedParamsFromPath`, `Route`, `Urlish` from `./hsx-types.ts`. Add
`"./routes": "./routes.ts"` to `packages/hsx/deno.json` `"exports"`,
`"@srdjan/hsx/routes": "./packages/hsx/routes.ts"` to root `deno.json`
`"imports"`, and `packages/hsx/routes.ts` to root `deno.json` `"check"` task.

- [ ] **Step 4: Run tests and Light FP check**

Run:
`deno test --allow-read packages/hsx/routes.test.ts && deno check packages/hsx/routes.ts && deno task lint:light-fp`
Expected: PASS (0 failures, 0 Light FP diffs).

- [ ] **Step 5: Commit**

Commit `packages/hsx/routes.ts`, `packages/hsx/routes.test.ts`,
`packages/hsx/deno.json`, `deno.json` with a structured commit
(`feat(hsx): Add renderer-free @srdjan/hsx/routes subpath`).

---

### Task 2: Progressive-enhancement `href` synthesis in `normalizeAnchorProps`

**Files:**

- Modify: `packages/hsx/hsx-normalize.ts:416-455`
- Modify: `packages/hsx/render.test.ts:740-755,1145-1165` (update existing
  exact-string assertions and add dedicated tests)

**Interfaces:**

- Consumes: `baseNormalize` output (`next["hx-get"]`, `next.href`) in
  `packages/hsx/hsx-normalize.ts`
- Produces: `normalizeAnchorProps(props, ctx)` auto-setting
  `next.href = next["hx-get"]` whenever `next["hx-get"]` is a non-empty string
  and `next.href == null`.

- [ ] **Step 1: Write failing tests in `packages/hsx/render.test.ts`**

Add tests covering Review Focus #4:

- `jsx("a", { get: "/posts/hello", children: "Read" })` renders
  `<a hx-get="/posts/hello" href="/posts/hello">Read</a>`
- `jsx("a", { get: post.bind({ slug: "a b" }), children: "Read" })` renders
  `hx-get="/posts/a%20b"` and `href="/posts/a%20b"`
- `jsx("a", { get: "/partial", href: "/fallback", children: "Read" })` preserves
  `href="/fallback"` alongside `hx-get="/partial"`
- `jsx("a", { post: "/action", children: "Run" })` renders `hx-post="/action"`
  without `href=`

- [ ] **Step 2: Run test to verify it fails**

Run: `deno test --allow-read packages/hsx/render.test.ts` Expected: FAIL on
missing `href` in `<a get="...">`.

- [ ] **Step 3: Implement `href` synthesis in `normalizeAnchorProps`
      (`packages/hsx/hsx-normalize.ts`)**

In `normalizeAnchorProps`, after `let next = baseNormalize(props, ctx);`, check
whether `next.href == null` and
`typeof next["hx-get"] === "string" && next["hx-get"].length > 0`; if so, assign
`next.href = next["hx-get"]` (note `baseNormalize` already copied `props` when
`get` was present). Update the two existing exact-HTML assertions in
`packages/hsx/render.test.ts` (lines 745 and 1156) to include the synthesized
`href`.

- [ ] **Step 4: Run tests and Light FP check**

Run:
`deno test --allow-read packages/hsx/render.test.ts && deno task lint:light-fp`
Expected: PASS (0 failures, 0 Light FP diffs).

- [ ] **Step 5: Commit**

Commit `packages/hsx/hsx-normalize.ts`, `packages/hsx/render.test.ts`
(`feat(hsx): Synthesize href from get on anchor elements`).

---

### Task 3: Closing-tag breakout defense in `renderRawText`

**Files:**

- Modify: `packages/hsx/render.ts:266-322`
- Modify: `packages/hsx/render.test.ts`

**Interfaces:**

- Consumes: `RAW_TEXT_ELEMENTS` branch in `renderElement`
  (`packages/hsx/render.ts`)
- Produces: `escapeRawText(tag, text)` escaping `/<\/(script)/gi` -> `<\\/$1`
  and `/<!--/g` -> `\\u003c!--` inside `<script>`, and `/<\/(style)/gi` ->
  `<\\/$1` inside `<style>`.

- [ ] **Step 1: Write failing tests in `packages/hsx/render.test.ts`**

Add tests covering Review Focus #2:

- `<script type="application/ld+json">` with
  `JSON.stringify({ payload: "</script></SCRIPT><!-- <script>alert(1)</script>" })`:
  - `DOMParser` parses exactly 1 `<script>` element and 0 `<img>` / extra
    elements.
  - `JSON.parse(scriptEl.textContent)` equals
    `{ payload: "</script></SCRIPT><!-- <script>alert(1)</script>" }`
    losslessly.
  - Rendered HTML does not contain raw `</script>`, `</SCRIPT>`, or `<!--`
    inside the script body.
- `<style>` with `content: "</style></STYLE></>"; a > b { color: red; }`:
  - Renders
    `<style>content: "<\/style><\/STYLE></>"; a > b { color: red; }</style>`
    (closes breakout while leaving `</>` and `>` intact).

- [ ] **Step 2: Run test to verify it fails**

Run: `deno test --allow-read packages/hsx/render.test.ts` Expected: FAIL because
raw `</script>` and `</style>` break out unescaped.

- [ ] **Step 3: Implement raw-text closing-tag defense in
      `packages/hsx/render.ts`**

Add two small module-level regexes and a pure helper
`escapeRawText(tag: string, text: string): string` called on
`renderRawText(children)` inside `renderElement`:

- For `tag === "script"`: replace `/<\/(script)/gi` with `<\\/$1` and `/<!--/g`
  with `\\u003c!--`.
- For `tag === "style"`: replace `/<\/(style)/gi` with `<\\/$1`.

- [ ] **Step 4: Run tests and Light FP check**

Run:
`deno test --allow-read packages/hsx/render.test.ts && deno task lint:light-fp`
Expected: PASS (0 failures, 0 Light FP diffs).

- [ ] **Step 5: Commit**

Commit `packages/hsx/render.ts`, `packages/hsx/render.test.ts`
(`fix(hsx): Escape script and style closing tags in raw text`).

---

### Task 4: Symbol-branded `unsafeHtml(html: string)` primitive

**Files:**

- Modify: `packages/hsx/jsx-runtime.ts:44-85`
- Modify: `packages/hsx/render.ts:1-15,380-415`
- Modify: `packages/hsx/core.ts:30-55`
- Modify: `packages/hsx/render.test.ts`

**Interfaces:**

- Produces:
  - `UNSAFE_HTML: unique symbol` (`Symbol.for("hsx.unsafeHtml")`),
    `type UnsafeHtml = { readonly [UNSAFE_HTML]: true; readonly html: string }`,
    `isUnsafeHtml(value: unknown): value is UnsafeHtml` in
    `packages/hsx/jsx-runtime.ts` (included in `Renderable`)
  - `unsafeHtml(html: string): UnsafeHtml` in `packages/hsx/render.ts`,
    re-exported by `packages/hsx/core.ts` and `packages/hsx/mod.ts` (alongside
    `type UnsafeHtml` and `isUnsafeHtml`).

- [ ] **Step 1: Write failing tests in `packages/hsx/render.test.ts`**

Add tests covering Review Focus #1:

- `renderHtml(jsx("section", { children: [unsafeHtml("<p><strong>safe</strong></p>"), "<unsafe>"] }))`
  equals `<section><p><strong>safe</strong></p>&lt;unsafe&gt;</section>`.
- Plain JSON object `{ html: "<img onerror=1>" }` passed as a child is NOT
  treated as `UnsafeHtml` and renders escaped (`[object Object]`).
- `unsafeHtml(123 as unknown as string)` throws
  `TypeError("unsafeHtml requires a string")`.
- An object carrying `[UNSAFE_HTML]: true` with a non-string `html` fails closed
  in `renderHtml` (does not emit raw markup).
- `unsafeHtml("</script><img onerror=1>")` inside
  `jsx("script", { children: ... })` renders `<script></script>` (ignored by
  `renderRawText`).
- `unsafeHtml("<p>ok</p>")` works inside `hsxPage` body without violating
  element rules.

- [ ] **Step 2: Run test to verify it fails**

Run: `deno test --allow-read packages/hsx/render.test.ts` Expected: FAIL
(`unsafeHtml` not exported).

- [ ] **Step 3: Implement `UnsafeHtml`, `isUnsafeHtml`, and `unsafeHtml`**

- In `packages/hsx/jsx-runtime.ts`: declare
  `UNSAFE_HTML = Symbol.for("hsx.unsafeHtml")`,
  `export type UnsafeHtml = { readonly [UNSAFE_HTML]: true; readonly html: string }`,
  add `UnsafeHtml` to `Renderable`, and export
  `isUnsafeHtml(value: unknown): value is UnsafeHtml` (checking
  `typeof value === "object" && value !== null && UNSAFE_HTML in value && value[UNSAFE_HTML] === true && "html" in value && typeof value.html === "string"`
  with zero casts).
- In `packages/hsx/render.ts`: import `isUnsafeHtml`, `UNSAFE_HTML`,
  `type UnsafeHtml` from `./jsx-runtime.ts`; export
  `unsafeHtml(html: string): UnsafeHtml` using
  `fail("unsafeHtml requires a string")` when `typeof html !== "string"` and
  returning `Object.freeze({ [UNSAFE_HTML]: true, html })`; handle
  `if (isUnsafeHtml(node)) return node.html;` in `renderNode` before `isVNode`.
- In `packages/hsx/core.ts`: re-export `unsafeHtml` from `./render.ts` and
  `isUnsafeHtml`, `type UnsafeHtml` from `./jsx-runtime.ts`.

- [ ] **Step 4: Run tests and Light FP check**

Run:
`deno test --allow-read packages/hsx/render.test.ts packages/hsx/hsx-page.test.ts && deno task lint:light-fp`
Expected: PASS (0 failures, 0 Light FP diffs).

- [ ] **Step 5: Commit**

Commit `packages/hsx/jsx-runtime.ts`, `packages/hsx/render.ts`,
`packages/hsx/core.ts`, `packages/hsx/render.test.ts`
(`feat(hsx): Add symbol-branded unsafeHtml raw HTML primitive`).

---

### Task 5: Optional `doctype?: boolean` on `render()` and `renderHtml()`

**Files:**

- Modify: `packages/hsx/render.ts:415-563`
- Modify: `packages/hsx/render.test.ts`

**Interfaces:**

- Produces: `RenderHtmlOptions.doctype?: boolean` (default `false`);
  `renderHtml(node, { doctype: true })` and
  `render(node, { doctype: true, status, headers })` prepend `<!DOCTYPE html>`
  once unless output already starts with `<!DOCTYPE html>`.

- [ ] **Step 1: Write failing tests in `packages/hsx/render.test.ts`**

Add tests covering Review Focus #3:

- `renderHtml(jsx("html", { children: jsx("body", { children: "hi" }) }), { doctype: true })`
  equals `<!DOCTYPE html><html><body>hi</body></html>`.
- Default
  `renderHtml(jsx("html", { children: jsx("body", { children: "hi" }) }))` still
  omits `<!DOCTYPE html>`.
- `render(jsx("html", { children: jsx("body", { children: "hi" }) }), { doctype: true, status: 201, headers: { "x-csp": "strict" } })`
  returns status 201, header `x-csp: strict`, and body
  `<!DOCTYPE html><html><body>hi</body></html>`.
- `renderHtml(jsx(Page.Component, {}), { doctype: true })` (for an `hsxPage`)
  starts with a single `<!DOCTYPE html>` and does NOT contain
  `<!DOCTYPE html><!DOCTYPE html>`.

- [ ] **Step 2: Run test to verify it fails**

Run: `deno test --allow-read packages/hsx/render.test.ts` Expected: FAIL
(`doctype` option unrecognized / missing prefix).

- [ ] **Step 3: Implement `doctype?: boolean` in `packages/hsx/render.ts`**

Add `readonly doctype?: boolean;` to `RenderHtmlOptions` and update
`renderHtml`: compute `const html = renderNode(node, ctx);` and return
`options.doctype && !html.startsWith("<!DOCTYPE html>") ? \`<!DOCTYPE html>\${html}\`
: html;`.

- [ ] **Step 4: Run tests and Light FP check**

Run:
`deno test --allow-read packages/hsx/render.test.ts && deno task lint:light-fp`
Expected: PASS (0 failures, 0 Light FP diffs).

- [ ] **Step 5: Commit**

Commit `packages/hsx/render.ts`, `packages/hsx/render.test.ts`
(`feat(hsx): Add doctype option to renderHtml and render`).

---

### Task 6: Parameterized `hsxPage<P>` and response options on `Page.render`

**Files:**

- Modify: `packages/hsx/hsx-page.ts:330-402`
- Modify: `packages/hsx/components.ts:28-46`
- Modify: `packages/hsx/hsx-page.test.ts`
- Modify: `packages/hsx/hsx-types-jsx.test.tsx` (JSX usage of
  `<Page.Component {...props}>...</Page.Component>`)
- Modify (only if baseline counts decrease): `tools/light_fp_baseline.json`

**Interfaces:**

- Produces:
  - `export type HsxPageRenderOptions = { readonly status?: number; readonly headers?: HeadersInit; };`
  - `export interface HsxPage { Component: ComponentType<Record<string, never>>; render(options?: HsxPageRenderOptions): Response; }`
  - `export type ParameterizedHsxPage<P extends object> = { readonly Component: ComponentType<P>; render(props: ComponentProps<P>, options?: HsxPageRenderOptions): Response; };`
  - Overloaded `hsxPage`:
    - `hsxPage(renderFn: () => Renderable, options?: HsxPageOptions): HsxPage`
    - `hsxPage<P extends object>(renderFn: (props: ComponentProps<P>) => Renderable, options?: HsxPageOptions): ParameterizedHsxPage<P>`
  - Exported from `packages/hsx/hsx-page.ts`, `packages/hsx/components.ts`, and
    `packages/hsx/mod.ts`.

- [ ] **Step 1: Write failing tests in `packages/hsx/hsx-page.test.ts` and
      `packages/hsx/hsx-types-jsx.test.tsx`**

Add tests covering Review Focus #5:

- Zero-arg
  `Page.render({ status: 404, headers: { "content-security-policy": "default-src 'self'", "cache-control": "no-store" } })`
  returns status 404, preserves both headers plus
  `content-type: text/html; charset=utf-8`, and prepends `<!DOCTYPE html>`.
- Parameterized
  `hsxPage((props: { readonly title: string; readonly children?: Renderable }) => ...)`
  works with BOTH
  `Page.render({ title: "Admin", children: ... }, { status: 200, headers: { "x-frame-options": "DENY" } })`
  AND JSX `<Page.Component title="Admin"><p>Body</p></Page.Component>` (in
  `hsx-types-jsx.test.tsx`).
- `interface LayoutProps { readonly title: string; readonly children?: Renderable }`
  compiles cleanly with `hsxPage<LayoutProps>`.
- Parameterized `hsxPage((props: { readonly status: string }) => ...)` called as
  `Page.render({ status: "healthy" })` passes `{ status: "healthy" }` as `props`
  (status remains 200, body contains `"healthy"`).
- Default `validateOnce: false` re-validates dynamic `props.children` on the
  second render (first render valid, second render with
  `<section style="color:red">` throws `"cannot have inline style"`).
- `validateOnce: true` skips validation after the first successful render.

- [ ] **Step 2: Run tests to verify they fail**

Run:
`deno test --allow-read packages/hsx/hsx-page.test.ts packages/hsx/hsx-types-jsx.test.tsx`
Expected: FAIL (type errors on parameterized `hsxPage` and `render(options)`).

- [ ] **Step 3: Implement parameterized `hsxPage` in `packages/hsx/hsx-page.ts`
      and export types from `packages/hsx/components.ts`**

- Keep `export interface HsxPage` (updating
  `render(options?: HsxPageRenderOptions): Response`) and add
  `export type HsxPageRenderOptions` and
  `export type ParameterizedHsxPage<P extends object>`.
- Implement `hsxPage` with the two overloads above and a single implementation
  body calling `render(Component(resolvedProps), responseOptions)` directly (no
  `as` casts).
- Dispatch `render(first?, second?)`: if
  `second !== undefined || renderFn.length > 0`, treat `first` as props and
  `second` as `responseOptions`; otherwise if `isObject(first)` and all keys of
  `first` are in `["status", "headers"]`, treat `first` as `responseOptions` and
  `{}` as props; otherwise treat `first` (when object) as props and `undefined`
  as `responseOptions`.
- Re-export `type HsxPageRenderOptions` and `type ParameterizedHsxPage` from
  `packages/hsx/components.ts`.

- [ ] **Step 4: Run tests, type checks, and Light FP check**

Run:
`deno test --allow-read packages/hsx/hsx-page.test.ts packages/hsx/hsx-types-jsx.test.tsx && deno task check && deno task lint:light-fp`
Expected: PASS (0 failures; if `light_fp_baseline.json` reports lowered counts
only, lower those counts in `tools/light_fp_baseline.json`; never raise any
count).

- [ ] **Step 5: Commit**

Commit `packages/hsx/hsx-page.ts`, `packages/hsx/components.ts`,
`packages/hsx/hsx-page.test.ts`, `packages/hsx/hsx-types-jsx.test.tsx` (and
`tools/light_fp_baseline.json` if lowered)
(`feat(hsx): Support typed props and response options in hsxPage`).

---

### Task 7: Documentation parity, `v4.4.0` release manifest, full release gate, and local tag

**Files:**

- Modify: `docs/USER_GUIDE.md`
- Modify: `CLAUDE.md`
- Modify: `packages/hsx/deno.json` (`"version": "4.4.0"`)
- Modify: `deno.lock` (if updated by `deno cache` / `deno install`)

**Interfaces:**

- Consumes: All features and exports from Tasks 1–6
- Produces: Release-verified `@srdjan/hsx@4.4.0` on local `main` with
  annotated/lightweight local tag `v4.4.0` ready for the user to push.

- [ ] **Step 1: Document the six `v4.4.0` additions in `docs/USER_GUIDE.md` and
      `CLAUDE.md`**

Update entry-point tables (adding `@srdjan/hsx/routes`), `hsxPage<P>` +
`render(props, { status, headers })`, `unsafeHtml()`, `<a get>` `href`
synthesis, raw-text closing-tag defense, and `doctype` option on
`render()`/`renderHtml()`.

- [ ] **Step 2: Bump `packages/hsx/deno.json` to `"version": "4.4.0"`**

Update `"version": "4.3.0"` -> `"version": "4.4.0"` in `packages/hsx/deno.json`.
Leave unchanged sibling packages at their current versions (their `"^4.3.0"`
ranges already accept `4.4.0`).

- [ ] **Step 3: Run the full release verification gate**

Run: `HSX_RELEASE_TAG=v4.4.0 deno task release:check` Expected: PASS with exit
code 0 (`fmt`, `lint`, `lint:light-fp`, `check`, `test`, `test:examples`,
`test:styles:no-read`, `coverage`, `audit`, `release_check.ts`,
`deno publish --dry-run`).

- [ ] **Step 4: Commit release prep and create local `v4.4.0` tag (never push)**

Commit `docs/USER_GUIDE.md`, `CLAUDE.md`, `packages/hsx/deno.json` (and
`deno.lock` if changed) on local `main`, create local tag `v4.4.0`, and
re-verify `HSX_RELEASE_TAG=v4.4.0 deno task release:check` + `git status -sb`.
