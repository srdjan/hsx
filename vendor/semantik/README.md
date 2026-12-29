# Semantik HTML checker

The tests use the unmodified checker and stylesheet from
[Semantik v0.13.1](https://github.com/srdjan/semantik/tree/f1b2aa0a5e7be19bbc314e9184a830625acba6e4).
The checker reads `../dist/alloy.css` relative to its own directory. Keep the
checker and both shipped stylesheets on the same release.

## SHA-256 by upstream path

The paths here match the source paths except for `LICENSE`, which is
`semantik-LICENSE` here.

```text
b4b0e491108cb8db2d915e1ec2dbe5d0abf9c80de4eb77ec967beefaf65e799c  bin/check.mjs
5f8c32e20618048dcb5525f0bffbf454104fcabf4eef0eb863f0edb849e6f486  bin/selectors.mjs
fbdd89e81926134c6c505631d0e3df9da5f46f5f9dd4a4e4aa4f8048f59a7d45  bin/vocabulary.mjs
ee897875e9eb48d79f72f82a3be24633e55b2cb46ff83d20753a764093b83d03  dist/alloy.css
24ea97f1653c07ccfebc867c6696c128eadcbb042198c4a8101f286d7064cb85  LICENSE
```

In `packages/hsx-styles/vendor/`, `semantik.css` and `semantik-dark.css`
match these two files, respectively.

```text
81cc0490d6932cf0998413b828053c087c055a8e9041cb114a7602711f5eff4e  dist/alloy.min.css
8d031c07da24e0d137551e9f4046facaf3b88a5cbcab6ab41d76bc12f9db3a19  dist/themes/dark.min.css
```
