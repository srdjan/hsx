---
title: Clean Deno format and lint baselines before enforcement
date: 2026-08-02
category: developer-experience
module: Repository-wide Deno quality baseline
problem_type: developer_experience
component: development_workflow
severity: medium
applies_when:
  - A Deno repository cannot run format and lint checks with a clean first-party baseline
  - Vendored source overwhelms lint output and hides actionable repository-owned diagnostics
  - Direct URL and package-prefixed imports prevent consistent dependency management
  - Lint cleanup must preserve existing runtime behavior and public contracts
symptoms:
  - Deno format checking fails on repository-owned Markdown and CSS files
  - Deno lint reports hundreds of diagnostics when vendored code is included
  - First-party TypeScript and JavaScript retain diagnostics after vendor files are excluded
root_cause: missing_workflow_step
resolution_type: workflow_improvement
related_components:
  - deno.json
  - deno.lock
  - packages/hsx
  - packages/hsx-widgets
  - packages/hsx-genui
  - examples
  - docs
tags:
  - deno
  - typescript
  - formatting
  - linting
  - quality-gates
  - import-map
  - vendor-exclusion
  - behavior-preservation
---

# Clean Deno format and lint baselines before enforcement

## Context

The repository passed its type checks and tests, but its default static checks
were noisy. `deno fmt --check` found three first-party formatting failures. An
unconfigured `deno lint` found 396 diagnostics because it scanned vendored HTMX
artifacts. Excluding `vendor/` left 66 repository-owned diagnostics. The earlier
inventory reported 65 because it did not include the authored browser runtime at
`packages/hsx/runtime/hsx-bus.js:1`.

The fix established an ownership boundary. Format and lint skip vendored trees,
while packages, examples, tests, documentation, CSS, and authored browser
JavaScript remain checked (`deno.json:42-46`). Every first-party diagnostic was
resolved while preserving declared public types and promise-rejection behavior.

## Guidance

Exclude code by ownership. Third-party artifacts under `vendor/` are outside the
repository's lint responsibility. Authored runtime files are not. The browser
event bus stays in scope and explains its type-checking exception at the source
boundary (`packages/hsx/runtime/hsx-bus.js:1`). Do not exclude a package, test
tree, example tree, or browser file merely because its diagnostics are
inconvenient.

Put pinned dependencies behind root import-map aliases. The root map keeps the
existing versions for Deno Standard Library assertions and paths, the Deno
esbuild loader, esbuild, and Preact (`deno.json:30-34`). Call sites use bare
imports such as `@std/assert`, `@std/path`, `@luca/esbuild-deno-loader`,
`esbuild`, and `preact` (`packages/hsx-widgets/build/embed-build.ts:13-15`).
This clears `no-import-prefix` while keeping version policy in one place.

Treat `require-await` as a contract question. A callback that only constructs a
literal result should return it directly when its interface allows that. Use
`Promise.resolve(value)` when contextual typing requires a promise. Keep `async`
when the wrapper must convert synchronous failures into rejected promises, and
add a narrow lint suppression with the reason. The GenUI stream route and widget
adapter preserve that rejection behavior
(`packages/hsx-genui/components.tsx:239-270`,
`packages/hsx-widgets/ssr-adapter.ts:50-71`).

Apply JSX lint fixes according to browser behavior. Action-only buttons receive
`type="button"`, preventing accidental form submission if their surrounding
markup changes (`examples/event-bus/server.tsx:72-132`). Mapped children receive
stable keys from domain identity when available
(`examples/todos/components.tsx:108`,
`examples/auras-showcase/server.tsx:1320`).

Remove unused imports instead of preserving speculative dependencies. Use
`globalThis` for browser globals when the API is shared across supported web
contexts (`packages/hsx-widgets/embed/snippet.ts:64`).

Let Deno maintain generated dependency state. After import-map changes, run the
publish dry-run rather than editing `deno.lock` by hand. Deno records the root
workspace dependencies for the pinned loader, esbuild, and Preact versions in
`deno.lock:311-315`.

## Why This Matters

A clean root command turns lint and format from a backlog report into a useful
regression gate. A new diagnostic is visible immediately, and CI does not need
an allowlist for old debt.

The vendor exclusion also documents responsibility. Rewriting third-party
distribution files would break their provenance, while hiding first-party
JavaScript, tests, or examples would leave repository-owned behavior unchecked.

Central aliases separate dependency versions from call-site syntax. Dependency
upgrades become small configuration changes instead of repository-wide import
rewrites.

Contract-aware `require-await` fixes make asynchronous boundaries honest.
Blindly removing `async` can change both a required `Promise<T>` signature and
how synchronous exceptions reach callers. A targeted suppression documents
intentional rejection semantics. `Promise.resolve` remains appropriate when a
contextually narrowed callback requires a promise.

## When to Apply

- When enabling or tightening root `deno fmt` and `deno lint` checks in a mixed
  TypeScript, TSX, JavaScript, CSS, Markdown, test, and example tree.
- When `no-import-prefix` reports pinned URL, JSR, or npm imports that should be
  governed by a workspace import map.
- When `require-await` identifies a synchronous implementation of an interface
  that still requires a promise return.
- When authored browser code sits near vendored runtime files and ownership must
  determine the lint boundary.
- Before publishing after import-map changes, so Deno can refresh and validate
  lockfile workspace dependencies.

## Examples

Move repeated versioned imports behind the root map:

```ts
// Before
import * as esbuild from "npm:esbuild@0.24.2";
import { denoPlugins } from "jsr:@luca/esbuild-deno-loader@0.11.1";
import * as path from "https://deno.land/std@0.208.0/path/mod.ts";

// After
import * as esbuild from "esbuild";
import { denoPlugins } from "@luca/esbuild-deno-loader";
import * as path from "@std/path";
```

Use a resolved promise when contextual typing requires one:

```ts
// Before
build.onResolve({ filter }, async () => ({ path: shimPath }));

// After
build.onResolve(
  { filter },
  () => Promise.resolve({ path: shimPath }),
);
```

Keep `async` when it provides rejection semantics that callers rely on:

```ts
// Keep async so synchronous provider failures become promise rejections.
// deno-lint-ignore require-await
async function handle(): Promise<Response> {
  return provider.handleMessage();
}
```

One attempted cleanup failed in the inline plugins used by `tasks.ts` and the
dual-compile test:

```ts
build.onResolve({ filter }, () => ({ path: shimPath }));
```

`deno check` rejected the synchronous results with `TS2739` because these plugin
arrays are contextually typed alongside the Deno loader plugins, whose callback
expects `Promise<OnResolveResult | undefined>`. Restoring `async` would satisfy
that type and recreate `require-await`. Return a resolved promise instead:

```ts
build.onResolve(
  { filter },
  () => Promise.resolve({ path: shimPath }),
);
```

The contextually typed CLI build path and dual-compile fixture use this form
(`packages/hsx-widgets/build/tasks.ts:155-166`,
`packages/hsx-widgets/build/dual-compile.test.ts:49-62`). The reusable
`hsxRedirectPlugin` declares its `esbuild.Plugin` type explicitly, so its
callbacks return literals directly
(`packages/hsx-widgets/build/embed-build.ts:49-65`).

Run the complete gate stack after the cleanup:

```sh
deno fmt --check
deno lint
deno task check
deno task test
deno publish --dry-run --allow-dirty
git diff --check
```

The final run checked 130 formatted files and 104 linted files, passed all
package and example type checks, passed all 308 tests, completed the publish
dry-run, and found no whitespace errors.

## Related

- [Follow the established prerelease track when updating vendored dependencies](../tooling-decisions/follow-established-prerelease-track-for-vendored-dependencies.md)
