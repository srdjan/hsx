---
title: Follow the established prerelease track when updating vendored dependencies
date: 2026-08-02
category: tooling-decisions
module: HTMX vendoring
problem_type: tooling_decision
component: tooling
severity: medium
applies_when:
  - A repository is already built against a prerelease major version of a vendored dependency
  - The registry latest tag points to an older stable major while another tag tracks the active prerelease
  - Updating the dependency means copying official distribution files instead of changing a package manifest
resolution_type: dependency_update
related_components:
  - vendor/htmx/htmx.js
  - vendor/htmx/htmx.d.ts
  - docs/USER_GUIDE.md
  - examples/active-search
tags:
  - htmx
  - vendored-dependency
  - prerelease-track
  - npm-dist-tags
  - version-selection
  - artifact-integrity
  - browser-verification
---

# Follow the established prerelease track when updating vendored dependencies

> Superseded on 2026-08-30. htmx 4.0.0 shipped on 2026-08-28, so the `next` tag
> no longer decides this. `latest` now points at the stable v4, and the
> repository vendors `4.0.0`. The verification method below still applies; only
> the tag-selection reasoning is obsolete.

## Context

HSX serves HTMX from a checked-in browser asset. The renderer injects
`/static/htmx.js`, and applications serve `vendor/htmx/htmx.js` from that route
(`README.md:409-417`). The active-search example follows the same pattern
(`examples/active-search/server.tsx:271-278`). Updating HTMX therefore replaces
code that executes directly in users' browsers rather than changing a package
manifest used only during development.

The repository has deliberately adopted the HTMX 4 contract. Its public JSX
types and normalizer expose v4-specific mappings such as `disableElt` to
`hx-disable`, plus `indicator`, `sync`, `pushUrl`, and `swapOob`
(`packages/hsx/jsx-runtime.ts:79-92`, `packages/hsx/hsx-normalize.ts:38-44`).

On 2026-08-02, npm reported `htmx.org@2.0.10` under `latest` and
`htmx.org@4.0.0-beta6` under `next`. Those values are a time-sensitive
observation, not a permanent package property. Taking `latest` literally would
have moved this HTMX 4 codebase back to the v2 major line. The compatible update
was from 4.0.0-beta4 to 4.0.0-beta6 on the established v4 prerelease track.

## Guidance

### Resolve "latest" within the established release channel

Inspect the repository and the registry before selecting a version:

```sh
npm view htmx.org dist-tags --json
rg -n "this.version|HTMX 4|hx-disable|hx-sync|hx-swap-oob" \
  vendor/htmx packages docs
```

Treat registry tags as named release channels, not as one ordered stream. Start
from the channel established by the checked-in runtime and the repository's
version-specific contracts. Select the newest release on that channel unless the
task explicitly authorizes a major-line migration.

### Replace exact official distribution assets

Vendor the runtime and declarations together from the same official release. Do
not hand-edit generated distribution files or combine a new runtime with
declarations from another version.

Use a temporary extraction directory so package contents cannot pollute the
repository:

```sh
tmp_dir="$(mktemp -d)"
npm pack htmx.org@4.0.0-beta6 --pack-destination "$tmp_dir"
tar -xzf "$tmp_dir/htmx.org-4.0.0-beta6.tgz" -C "$tmp_dir"
cp "$tmp_dir/package/dist/htmx.js" vendor/htmx/htmx.js
cp "$tmp_dir/package/dist/htmx.d.ts" vendor/htmx/htmx.d.ts
cp "$tmp_dir/package/dist/htmx.min.js" packages/hsx/vendor/htmx.min.js
shasum -a 256 "$tmp_dir/package/dist/htmx.js" vendor/htmx/htmx.js
shasum -a 256 "$tmp_dir/package/dist/htmx.d.ts" vendor/htmx/htmx.d.ts
```

`packages/hsx/vendor/htmx.min.js` is the file that `serveAssets()` sends to the
browser. `vendor/htmx/` is the readable copy of the same version.

For the official 4.0.0-beta6 package used in this update, the extracted and
vendored files matched these SHA-256 values:

```text
9c426ecb1875182f9c7fa2bce782c41c4250ea9399d4f0fe0ace55654cbbbbc0  htmx.js
b4ef4882dc4d8fc2346eca4a9b0c0db2a67eddc05a35b82bb131e1f112b43f05  htmx.d.ts
```

### Inspect load-bearing contracts

Before relying on broad tests, inspect the new distribution at the exact seams
used by HSX:

- The runtime must report the selected version (`vendor/htmx/htmx.js:201`).
- Explicit inheritance must remain the v4 default (`vendor/htmx/htmx.js:220`).
- Without `hx-indicator`, the triggering element must still receive the request
  class (`vendor/htmx/htmx.js:1753-1767`).
- `hx-disable` must still resolve and disable selected elements during a request
  (`vendor/htmx/htmx.js:1780-1791`).

These contracts matter because HSX routes users through its aliases rather than
allowing raw `hx-*` props.

### Verify static gates and one real browser flow

Run the repository gates:

```sh
deno task check
deno task test
```

The task definitions cover package and example type checks, package tests, and
widget build tests (`deno.json:41-45`). Then start a browser-facing example:

```sh
deno task example:active-search
```

The example's search field issues a GET request and swaps the returned fragment
into `#search-results` (`examples/active-search/server.tsx:229-236`). Verify in
a real browser that typing a query sends the request, filters the rows, and
updates the target without a full-page reload. This crosses the boundary that
changed: asset serving, HTMX initialization, network behavior, response
handling, and the DOM swap.

## Why This Matters

Package registry tags represent release channels. A stable-channel tag can point
to an older major line while a prerelease-channel tag points to the major line a
repository already uses. Selecting a tag without first identifying that channel
can produce a nominally stable but architecturally incompatible update.

Vendoring also removes the usual dependency-solver signal. The checked-in
runtime and declarations are the effective lock. Copying exact official assets,
comparing hashes, and updating current version documentation keeps their
provenance auditable.

Static checks are necessary but insufficient for browser runtime code. The
browser smoke test proves the served asset can initialize and complete a real
user-visible interaction.

## When to Apply

- A dependency is checked into `vendor/` or otherwise copied into the repo.
- Upstream publishes stable and prerelease major lines under different tags.
- The repository has adopted version-specific APIs, aliases, or migrations.
- Runtime code and declarations are separate files that must stay in sync.
- The artifact runs in an environment not exercised by ordinary unit tests.

Do not silently change release channels as part of a routine dependency update.
Moving to another major line is a separate contract decision that requires
explicit migration analysis.

## Examples

### Channel-aware selection

```text
Repository runtime: 4.0.0-beta4
Repository contracts: HTMX 4 aliases and serialization rules
Observed npm latest tag on 2026-08-02: 2.0.10
Observed npm next tag on 2026-08-02: 4.0.0-beta6
Selected update: 4.0.0-beta6
```

### Verification ladder

```sh
rg -n "this.version = '4.0.0-beta6'" vendor/htmx/htmx.js
shasum -a 256 vendor/htmx/htmx.js vendor/htmx/htmx.d.ts
deno task check
deno task test
deno task example:active-search
```

Require provenance, version-specific contract checks, repository health, and a
user-visible browser flow before accepting the update.

## Related

- [HTMX v4 beta4 upgrade and indicator alias plan](../../plans/2026-06-08-htmx-v4-upgrade-and-indicator-alias.md)
- [User guide](../../USER_GUIDE.md)
