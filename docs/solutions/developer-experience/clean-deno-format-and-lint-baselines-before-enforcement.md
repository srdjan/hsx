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
JavaScript remain checked (`fmt.exclude` and `lint.exclude` in `deno.json`).
Every first-party diagnostic was resolved while preserving declared public types
and promise-rejection behavior.

## Guidance

Exclude code by ownership. Third-party artifacts under `vendor/` are outside the
repository's lint responsibility. Authored runtime files are not. The browser
event bus stays in scope and explains its type-checking exception at the source
boundary (the `@ts-nocheck` line in `packages/hsx/runtime/hsx-bus.js`). Do not
exclude a package, test tree, example tree, or browser file merely because its
diagnostics are inconvenient.

Put pinned dependencies behind root import-map aliases. The `imports` map in the
root `deno.json` holds the versions. Call sites use bare imports such as
`@std/assert`, `@std/path`, `ajv`, and `playwright`. This clears
`no-import-prefix` while keeping version policy in one place.

Treat `require-await` as a contract question. A callback that only constructs a
literal result should return it directly when its interface allows that. Use
`Promise.resolve(value)` when contextual typing requires a promise. Keep `async`
when the wrapper must convert synchronous failures into rejected promises, and
add a narrow lint suppression with the reason. The widget adapter preserves that
rejection behavior (`resolveProps` in `packages/hsx-widgets/ssr-adapter.ts`).

Apply JSX lint fixes according to browser behavior. Action-only buttons receive
`type="button"`, preventing accidental form submission if their surrounding
markup changes (`examples/event-bus/server.tsx`). Mapped children receive stable
keys from domain identity when available (`examples/active-search/server.tsx`,
`examples/auras-showcase/server.tsx`).

Remove unused imports instead of preserving speculative dependencies. Use
`globalThis` for browser globals when the API is shared across supported web
contexts.

Let Deno maintain generated dependency state. After import-map changes, run the
publish dry-run rather than editing `deno.lock` by hand.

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
import * as path from "https://deno.land/std@0.208.0/path/mod.ts";

// After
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
