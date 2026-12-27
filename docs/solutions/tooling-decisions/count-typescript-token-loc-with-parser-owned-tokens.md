---
title: Count TypeScript token LOC with parser-owned tokens
date: 2026-08-02
category: tooling-decisions
module: TypeScript source metrics
problem_type: tooling_decision
component: tooling
severity: high
applies_when:
  - Measuring physical token lines in TypeScript or TSX source
  - Source contains templates, JSX, regular expressions, or other context-sensitive tokens
  - A metric uses TypeScript scanner tokens without parser rescan context
  - Calibrating a repository metric before using it for refactoring decisions
resolution_type: measurement_correction
related_components:
  - docs/plans/2026-08-02-hsx-rederivation.md
  - packages/hsx-styles/mod.ts
  - packages/hsx/render.ts
tags:
  - typescript
  - source-metrics
  - token-loc
  - compiler-api
  - parser-context
  - calibration
---

# Count TypeScript token LOC with parser-owned tokens

## Context

The HSX rederivation needed a repeatable token LOC metric for first-party
TypeScript and TSX. The first counter used `ts.createScanner` directly and
excluded trivia tokens. It returned the expected eight lines for
`packages/hsx-styles/mod.ts`, so the pipeline initially looked sound.

That calibration was too weak. The styles module contains ordinary TypeScript
but does not exercise the contextual lexical transitions found in template
literals and TSX. A raw scanner loop does not automatically receive the parser's
context or perform the parser's rescans. It therefore miscounted template-heavy
source even though the simple file looked correct. The affected LOC totals were
retracted while the independently parsed AST branch and complexity results
remained valid. In the renderer calibration, the raw scanner reported 436 LOC
while parser-token membership reported 275. All 161 mismatched lines were raw
scanner overcounts.

The corrected metric defines token LOC as the number of physical lines where a
non-whitespace character belongs to a parser-owned token. It excludes comments,
JSDoc, blank lines, and EOF. The definition and the baseline are in
`docs/plans/2026-08-02-hsx-rederivation.md` at commit `529f5b3`.

## Guidance

Parse each file with the appropriate `ts.ScriptKind`, then use the parsed source
file as the authority for token membership. For every physical line, inspect its
non-whitespace character positions. Count the line when one position falls
inside the range of a real parser-owned token returned by
`ts.getTokenAtPosition`.

The reference implementation used for the rederivation baseline follows this
shape:

```ts
function tokenLoc(source: ts.SourceFile): number {
  const text = source.text;
  const starts = source.getLineStarts();
  const isJSDoc = (node: ts.Node): boolean =>
    node.kind >= ts.SyntaxKind.FirstJSDocNode &&
    node.kind <= ts.SyntaxKind.LastJSDocNode;

  let count = 0;
  for (let line = 0; line < starts.length; line++) {
    const start = starts[line];
    const end = line + 1 < starts.length ? starts[line + 1] : text.length;
    let hasToken = false;

    for (let position = start; position < end; position++) {
      if (/\s/.test(text[position] ?? "")) continue;

      const token = ts.getTokenAtPosition(source, position);
      let isJSDocToken = isJSDoc(token);
      for (
        let parent = token.parent;
        !isJSDocToken && parent && parent !== source;
        parent = parent.parent
      ) {
        isJSDocToken = isJSDoc(parent);
      }

      if (
        !isJSDocToken &&
        token.kind !== ts.SyntaxKind.EndOfFileToken &&
        token.getStart(source, false) <= position &&
        position < token.getEnd()
      ) {
        hasToken = true;
        break;
      }
    }

    if (hasToken) count++;
  }

  return count;
}
```

The range check is essential. `ts.getTokenAtPosition` can return a neighboring
syntax token for a comment position. A line counts only when the inspected
character lies within the returned token's own parser-owned range. Walking the
token's ancestors prevents a JSDoc child token from being treated as executable
source.

Keep two calibration fixtures. Later commits changed both files, so measure them
at commit `529f5b3`:

- `packages/hsx-styles/mod.ts` must report 8 token LOC, 0 AST branches, and
  `readStylesheet` at cyclomatic complexity 1. Manual inspection identifies the
  token-bearing lines as 32, 34-36, and 39-42.
- `packages/hsx/render.ts` must report 275 token LOC, 77 AST branches, and
  `propsToAttrs` at cyclomatic complexity 18 over a 48-line physical span. Its
  attribute serialization exercises interpolated templates.

Fail the measurement pipeline when either calibration changes unexpectedly. A
simple-file calibration checks representative ordinary tokens and trivia
exclusion. The renderer calibration guards the contextual syntax that the raw
scanner missed.

Keep the measurements independent:

- Token LOC uses parser-token membership by physical line.
- AST branches use a syntax-tree walk and an explicit decision-point contract.
- Function cyclomatic complexity starts at 1 and counts decisions owned by that
  function, excluding nested functions.

If one metric's calibration fails, retract that metric. Do not discard other
measurements that still pass their own independent checks.

## Why This Matters

Rederivation uses measurements to judge whether a proposed rewrite is actually
simpler. A context-blind LOC counter can mismeasure template-heavy modules for
lexical reasons unrelated to maintainability. In the reproduced HSX case, it
made the renderer appear larger. That distorts package comparisons and
before-and-after claims.

Parser-token membership aligns LOC classification with the syntax tree used by
the other metrics while preserving a physical-line interpretation. With the
corrected method, the baseline at `529f5b3` is 5,251 token LOC and 698 AST
branches for published packages plus the widget build shell. Including examples
brings the totals to 10,206 token LOC and 1,116 branches.

Metric separation also localizes failures. A changed LOC result points to line
or token classification. A changed branch total points to decision-node
traversal. A changed function complexity points to function ownership or its
decision definition.

## When to Apply

Apply this method when measuring TypeScript or TSX source that can contain
template literals, tagged templates, regular expressions, JSX, or TSX. It is
especially important for repository baselines, refactor comparisons, and quality
gates that treat LOC as evidence.

Run both calibrations whenever TypeScript changes, the counter changes, parsing
options change, or the repository adopts a new syntax class. Add another
representative calibration when existing fixtures do not exercise that syntax.

Do not treat a plain `ts.createScanner(...).scan()` loop as parser-equivalent.
Such a scanner is parser-equivalent only if the caller deliberately supplies
every required contextual rescan and verifies those transitions. Do not accept a
calibration suite made only from syntax-simple files.

## Examples

### Failure: raw scanner with a weak calibration

```ts
const scanner = ts.createScanner(
  ts.ScriptTarget.Latest,
  false,
  ts.LanguageVariant.Standard,
  source,
);

for (
  let kind = scanner.scan();
  kind !== ts.SyntaxKind.EndOfFileToken;
  kind = scanner.scan()
) {
  if (!isTrivia(kind)) {
    markSpannedLines(scanner.getTokenPos(), scanner.getTextPos());
  }
}
```

This loop can return eight lines for `packages/hsx-styles/mod.ts` and still be
wrong for HSX renderer source. The scanner advances without parser-driven
contextual rescans. After a template interpolation closes, failing to call
`reScanTemplateToken` leaves later template boundaries out of sync. A token can
then span ordinary code, comments, JSDoc, and blank lines that the line counter
wrongly marks as source. The styles fixture does not challenge that assumption.

### Guardrail: calibrate simple and contextual syntax

```ts
// Both files at commit 529f5b3.
assertEquals(measure("packages/hsx-styles/mod.ts"), {
  tokenLoc: 8,
  branches: 0,
  maxComplexity: 1,
});

assertEquals(measure("packages/hsx/render.ts"), {
  tokenLoc: 275,
  branches: 77,
  maxComplexity: 18,
});
```

The pair catches the ordinary styles case and the reproduced template-context
drift.

### Reporting: preserve metric independence

If token LOC calibration fails but the AST traversal still matches its fixtures,
report LOC as invalid or pending correction. Continue reporting branches and
complexity only when their own checks remain valid. Never fill the failed LOC
column with an unverified raw-scanner value.

## Related

- [HSX rederivation plan](../../plans/2026-08-02-hsx-rederivation.md)
- [Clean Deno format and lint baselines before enforcement](../developer-experience/clean-deno-format-and-lint-baselines-before-enforcement.md)
