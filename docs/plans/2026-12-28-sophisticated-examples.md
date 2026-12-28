# Sophisticated examples: implementation plan

Status: built. Date: 2026-12-28.

## Goal

Fable, Astra, and Carbon each add one example that solves a hard problem of a
real application. An example can need a new HSX feature. The feature must be the
smallest typed addition that closes a gap in the code, and it must break no
existing use.

## Units

| Unit             | Model  | Hard problem                                                        | HSX feature                                                |
| ---------------- | ------ | ------------------------------------------------------------------- | ---------------------------------------------------------- |
| `board`          | Fable  | Text and focus stay while another person changes the live page      | `place(region, fallback, "morph")`                         |
| `copy-desk`      | Astra  | Two edits of one article: merge other fields, show a conflict       | `status` of `hsxComponent` accepts a function              |
| `trace-explorer` | Carbon | 10,000 rows stay fast and stable while the person types and scrolls | The SVG element `desc` in the types and in the page policy |

### `board`

The gap: the client bus maps `innerMorph` to `innerHTML`, and `place()` always
sends `swap: "innerHTML"`. Each frame of a live region thus replaces all its
nodes, and an input in the region loses its text and its focus.

The feature: the third parameter of `place()` is `live?: boolean | "morph"`.
With `"morph"`, each frame changes the present nodes with the morph of HTMX. An
element with `sseConnect` and `swap="innerMorph"` does the same.

### `copy-desk`

The gap: `status` of `hsxComponent` is one fixed number. A handler that must
show a conflict with a 409 cannot use its `render` function.

The feature: `status?: number | ((props: Props) => number)`.

### `trace-explorer`

The gap: a chart needs a text alternative, and HSX had no type for the SVG
element `desc`. `hsxPage` also refused it.

## Order of work for each unit

1. Write a test for the feature that fails for the reason of the gap.
2. Build the feature, and run the test again.
3. Build the example, its Chrome test, and its gallery entry.
4. The lead reviews the diff, breaks the code on purpose to test the tests, and
   runs the full gate. Each unit gets its own commits on local `main`.

No unit changes a package version. The next release does that.

## Proposals that are not built

- `import` (Fable): a long import whose log continues after a lost connection.
  It needs a new API, because `renderSSE` cannot send an event ID.
- `desk` (Fable), `radio-room` (Astra), and `dispatch-copilot` (Carbon): a
  person and an agent change the same data.
- `manifest-rescue` (Astra): a job that stops at a fault and waits for a person.
- `incident-desk` (Carbon): the same problem as `board`.
