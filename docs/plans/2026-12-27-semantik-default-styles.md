# Semantik as the default styles

Status: implemented on local `main`, ready for the release `v4.2.1`. The owner
chose option A for each decision in section 5. The vendored files are from the
Semantik tag `v0.9.0`, which has the same CSS as the measured commit `55b83a1`.

Semantik can replace Auras in `@srdjan/hsx-styles`, but only as a breaking
version with migrated markup. The two kits share almost no vocabulary, so a
change of the CSS file alone removes the layout of the examples.

## 1. Method

The prototype used `main` at `9c3bcd5` and Semantik at `55b83a1` (version
0.8.0), in Chrome. Six examples ran in three variants, at 1100px in light and
dark, and at 375px in light:

- `auras`: the current stylesheet.
- `swap`: the Semantik kit with its dark theme, and no other change.
- `alias`: `swap`, with the Auras token names set from Semantik tokens.

Then `todos` was migrated to the Semantik vocabulary. The screenshots, scripts,
logs, and patch are in `handoffs/2026-12-27-semantik-styles/`, which Git
ignores.

## 2. Results

| Check                                  | Result                                          |
| -------------------------------------- | ----------------------------------------------- |
| Example tests, `alias` variant         | 17 of 18 pass                                   |
| Layout, `swap` and `alias` variants    | Page margin, cards, rows, primary button absent |
| `todos` after migration, test          | Pass                                            |
| `todos` after migration, kit checker   | No problems                                     |
| `todos` after migration, diff          | 26 insertions, 32 deletions                     |
| Contrast of five pairs, light and dark | 4.51:1 or more                                  |

The failing test is the dark-mode test of `auras-showcase`. It requires a
surface luminance below 0.05, and the Semantik surface has 0.0519. The contrast
is sufficient, so the limit is specific to Auras.

| Stylesheet                          | Bytes  | gzip   |
| ----------------------------------- | ------ | ------ |
| Current `hsxStyles`                 | 27,101 | 5,855  |
| Semantik minified                   | 70,951 | 11,457 |
| Semantik minified, dark theme twice | 85,017 | 12,513 |

The dark theme occurs twice, once for `data-theme="dark"` and once for the
device preference. HSX Lens writes the full stylesheet into its page.

## 3. Conflicts

**Vocabulary.** Auras uses `data-layout`, `data-gap`, `data-surface`, and
`data-variant="solid|soft"`. Semantik uses classes such as `.stack` and `.card`,
and `data-variant="primary|secondary|ghost|danger"`. Only `ghost` is common.

**`hsxPage`.** It rejects `class` and `style` on semantic elements. It rejected
12 of the 20 Semantik idioms in the test:

- Ten have a class on a semantic element, for example `<section class="card">`,
  `<main class="center">`, `<dl class="stats">`, and `<ol class="steps">`.
- Two use the elements `<menu>` and `<search>`, which are not in the tag list.

A `div` wrapper avoids the class error for `.card`, `.stack`, `.cluster`, and
`.center`. It does not help `.stats` and `.steps`, which need a `dl` and an
`ol`.

**Class names.** Three examples that use the kit have their own classes with a
kit name: `.stats` in `lazy-loading` and `polling`, `.avatar` in `lazy-loading`,
and `.tabs` in `tabs-modal`. The kit drew a panel around the tabs.

**Dark mode.** Semantik has separate theme files and no `data-theme`. Its dark
theme uses only `:root`, so `mod.ts` can scope it to the current contract.
`data-contrast` and `data-motion` have no equivalent. The kit follows the device
for motion.

**Package tokens.** `hsx-genui` and `Loading` read `--primary`, `--text-muted`,
`--border`, and `--color-error`, with light fallbacks. Without these names,
their colors do not follow the dark theme.

**AI guidelines.** The defaults in `hsx-widgets/design-guidelines.ts` name the
Auras tokens and attributes. They must change with the kit.

## 4. Proposed change

1. `hsx-styles` 2.0.0: vendor the minified kit and `dark.css` from a tagged
   Semantik commit, with its MIT notice. Scope the dark theme in `mod.ts`. Keep
   a layer with the four package tokens. Delete the Auras file and the brand
   layer. `HSX_STYLES_PATH`, `hsxStyles`, and `data-theme` stay.
2. `hsx`: apply decision 2.
3. `hsx-widgets`: write the default guidelines for Semantik.
4. `hsx-lens`: depend on `hsx-styles` 2.
5. Examples: migrate ten, and apply decision 3 to `auras-showcase`. Run the
   Semantik checker on each rendered page.
6. Documents: the Styles chapter of `docs/USER_GUIDE.md` with a migration table,
   `README.md`, `CLAUDE.md`, and `examples/README.md`.

The next release already needs new versions of `hsx`, `hsx-widgets`, and
`hsx-lens`. Only `hsx-styles` is an additional package.

**Prerequisite.** The vendored source must be public and stable. Semantik has no
tag, 24 commits are not pushed, and 25 commits changed `dist/` in seven days.

**Not measured:** Firefox and Safari, `active-search`, `lazy-loading`,
`hsx-components`, `hsx-widget`, and `auras-showcase` in screenshots, and the
effect on an application outside this repository.

## 5. Decisions

1. **Adoption.** A: replace Auras in `hsx-styles` 2.0.0 (recommended). B: add
   Semantik as a second export and keep Auras as the default. C: keep Auras. B
   keeps two vocabularies in the documents, the examples, and the AI guidelines.
2. **`hsxPage` rule.** A: permit `class` on semantic elements, continue to
   reject `style`, and add `menu` and `search` (recommended). B: add only `menu`
   and `search`, and use `div` wrappers. With B, markup from the Semantik
   reference throws an error at render.
3. **`auras-showcase`.** A: delete it, and move its dark-mode contrast test to
   `todos` (recommended). B: rewrite its 1,503 lines for Semantik.

## 6. Separate defect

In the current release, HSX Lens in dark mode shows its code labels as dark text
on a black box. Auras gives `code` a dark background, but the Lens page is
always light. Semantik gives `code` no background, so proposal step 4 removes
the defect. If decision 1 is C, HSX Lens needs its own fix.
