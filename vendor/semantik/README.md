# Semantik HTML checker

The tests use the unmodified checker and stylesheet from
[Semantik v0.15.0](https://github.com/srdjan/semantik/tree/e21d979b330b705f70550ec3e5443fb7d242baae).
The checker reads `../dist/alloy.css` relative to its own directory. Keep the
checker and both shipped stylesheets on the same release.

## SHA-256 by upstream path

The paths here match the source paths except for `LICENSE`, which is
`semantik-LICENSE` here.

```text
e0ba8a2ea3ab141b6452c1d830fab54f87861c6b676ab34b93a55de98bb7e3c8  bin/check.mjs
26d6d9798b488914de589bb13352674ad03d86a817b40b1e40acc4aa80f71377  bin/rules.mjs
5f8c32e20618048dcb5525f0bffbf454104fcabf4eef0eb863f0edb849e6f486  bin/selectors.mjs
fbdd89e81926134c6c505631d0e3df9da5f46f5f9dd4a4e4aa4f8048f59a7d45  bin/vocabulary.mjs
8197bef772e15745cfd19dd1fbee0f1b589542eb280721c1a9214a5d2cd4afbc  dist/alloy.css
24ea97f1653c07ccfebc867c6696c128eadcbb042198c4a8101f286d7064cb85  LICENSE
```

In `packages/hsx-styles/vendor/`, `semantik.css` and `semantik-dark.css`
match these two files, respectively.

```text
d8f489c33f62fd126b591b5eb43c3e19dbf68c62e34731a11c7d4d999b67bf15  dist/alloy.min.css
8d031c07da24e0d137551e9f4046facaf3b88a5cbcab6ab41d76bc12f9db3a19  dist/themes/dark.min.css
```
