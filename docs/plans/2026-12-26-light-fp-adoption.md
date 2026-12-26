# Light FP lint adoption

Status: the layer headers and the baseline check are active on local `main`.

## Measured state

The plugin is `jsr:@srdjan/light-fp-lint@0.14.0`, on Deno 2.9.10. All 122 source
files in `packages/`, `examples/`, and `tools/` were measured.

| State                                           | Findings |
| ----------------------------------------------- | -------- |
| No layer headers                                | 2,793    |
| Adapter headers on 58 edge files                | 1,155    |
| Headers and the plugin autofix (does not build) | 840      |

The 1,155 findings are in 34 files. The five largest are `jsx-runtime.ts` (277),
`conversation.ts` (219), `render.ts` (105), `hsx-normalize.ts` (84), and
`manifest.ts` (66).

`packages/hsx-styles/mod.ts` has no header, although it is a package entry
point. A change to that file requires a new `hsx-styles` version. Add the header
in the next `hsx-styles` release, and remove its 3 findings from the baseline.

The autofix is not safe here. It marks the mutable state of the renderer and of
the conversation repository as `readonly`, and `deno check` then fails.

Zero findings need an API redesign. The renderer throws for a manual `hx-*`
attribute, `hsx-genui` exports error classes, and the option types are public.

## Design

One check compares the findings with a reviewed baseline, for each file and each
rule. The check is part of `deno task lint`. Thus it runs in
`deno task quality`, in `release:check`, and in the GitHub workflow.

- A new finding fails the check.
- A new file starts with no permitted findings.
- A removed finding fails the check until the baseline is lowered.
- An adapter header on a file with recorded findings fails the check, because
  the counts change.

The check counts suppressed findings, because `Deno.lint.runPlugin` ignores
`deno-lint-ignore` comments.

## Changes

1. In `deno.json`, add the import
   `"light-fp-lint": "jsr:@srdjan/light-fp-lint@0.14.0"`.
2. In `deno.json`, set `lint` to `deno lint && deno task lint:light-fp`. Set
   `lint:light-fp` to
   `deno test --quiet --allow-read tools/light_fp_baseline.ts`.
3. Add `tools/light_fp_baseline.ts`.
4. Add `tools/light_fp_baseline.json`: 34 files, 1,155 findings. Make it from
   the failure output of the check with an empty baseline.
5. Keep the three new `deno.lock` entries for the plugin.
6. Describe the check in `CLAUDE.md`.

## Test results in the clone

- The full gate passes with the check: seven steps, exit 0.
- `deno task lint` takes 3.4 to 3.8 seconds.
- The check fails for a new file that calls `Date.now()`.
- The check fails for a new `Set` at module scope in `bus.ts`.
- The check fails for an adapter header on `render.ts`.

## Commit hook

`.githooks/pre-commit` runs `deno task lint` on the working tree. Enable it once
per clone with `git config core.hooksPath .githooks`. The hook passes on a clean
tree and fails for a new file that calls `Date.now()`.
