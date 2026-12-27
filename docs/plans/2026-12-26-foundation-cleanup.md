# Foundation Cleanup Proposal

Status: done and released as `v3.1.0` on 2026-12-26 (`bb0368c` to `f4c9830`).
Base: `9c72358`. Finding labels refer to `2026-12-26-repository-audit.md`. All
its findings are now fixed.

## Position

Keep the seven packages, the workspace, and the folder layout. The structure is
sound: imports go in one direction, and no package imports another package by a
relative path. The weak points are code that nobody uses, no test in a real
browser, and open defects in the parts that new features will use.

## Step 1: remove

Remove code before you fix it. Each item is one commit.

1. **Embed path in `hsx-widgets`.** `embed/` and `build/` have 863 source lines
   and 631 test lines. That is 46% of the package source. No published export
   reaches them. Removal closes W1, W2, W9, and the CSP part of W10. It also
   removes `esbuild`, its Deno loader, `preact`, and the build tasks. Server
   rendering, Shadow DOM, and the generative UI catalog stay.
2. **Unused tasks.** Seven `publish:*` tasks skip the release check. `test:e2e`,
   `test:hsx-widgets`, and `check:hsx-widgets` repeat parts of `test` and
   `check`.
3. **Unused files.** Four `ids.ts` files (`active-search`, `lazy-loading`,
   `polling`, `todos`), and the local folders `examples/shared/` and `dist/`.
4. **Repeated documentation.** `README.md` (1,134 lines), `USER_GUIDE.md`
   (1,426), `HTMX_INTEGRATION.md` (331), and `hsx-mini-book.html` (1,947)
   explain the same features. The last update had to add the missing form
   fallback to all four. Target: the README has the introduction, the
   installation, one quick start, and links. `USER_GUIDE.md` is the only
   reference. Delete the mini-book.

## Step 2: add a browser gate

Add one Chromium test for each example to `deno task quality`. Each test starts
the server, does the main user action, and checks the visible result and the
console. The audit found W3 to W6 in this way, and the present gate passes with
them. Fix W3 to W6 in this step, because their tests fail until then.

Acceptance: each test fails against the present defect and passes after the fix.

## Step 3: fix the defects that new features depend on

1. **Conversation safety:** A5 (no turn deadline), A8 (no body limit), and A9
   (no owner).
2. **Claude adapter:** A1 (thinking and error events), A2 (empty tool input),
   and A3 (empty reply). A1 blocks the 5-series models.
3. **Streaming:** A7 (each delta sends the whole reply), K11 (blank shadow
   widgets), K12 (lost out-of-band frames), and K17 (open connections).
4. **Core:** K7 (204 and 304), K8 (dot segments), K10 (`hsxPage` rejects project
   components), K13 (Promise child), and K14 (non-ASCII routes).

Fix the other findings when a feature touches their file.

## Step 4: make releases smaller

1. **Dependency ranges.** Five packages pin the exact `hsx` version, so a core
   patch needs six releases. Two copies of the core now accept each other's
   elements (tested), so `^3.0.0` is possible. The release check must then
   accept this range.
2. **One version source.** `tools/release_check.ts` repeats each version from
   `deno.json`. Read the manifests instead.
3. **Smaller MCP graph.** `hsx-mcp` needs only the registry, but it loads
   `hsx-agent`, `hsx-genui`, and `hsx-widgets`. Add a `./registry` entry point
   to `hsx-agent`, and import from it.

## Do not do

- Do not split or merge packages, or move the repository.
- Do not rewrite files only to lower the 1,155 Light FP findings. Lower the
  count when you change a file for another reason.
- Do not split `conversation.ts` (673 lines) before a second storage adapter
  exists.

## First features after the cleanup

1. Exported browser assets, so that a JSR user does not copy `htmx.js` and
   `hsx-bus.js` by hand. Done in `eb0d1bf`.
2. An MCP start without an API key (W7). Done in `0ac73cb`: `mcp-todos`.
3. One durable conversation adapter, after A9.
