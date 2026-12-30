# Semantik HTML checker

The tests use the unmodified checker and stylesheet from
[Semantik v0.14.0](https://github.com/srdjan/semantik/tree/820b6d8dfefa885fb0162de7baf3e40ecc0d606a).
The checker reads `../dist/alloy.css` relative to its own directory. Keep the
checker and both shipped stylesheets on the same release.

## SHA-256 by upstream path

The paths here match the source paths except for `LICENSE`, which is
`semantik-LICENSE` here.

```text
b4b0e491108cb8db2d915e1ec2dbe5d0abf9c80de4eb77ec967beefaf65e799c  bin/check.mjs
5f8c32e20618048dcb5525f0bffbf454104fcabf4eef0eb863f0edb849e6f486  bin/selectors.mjs
fbdd89e81926134c6c505631d0e3df9da5f46f5f9dd4a4e4aa4f8048f59a7d45  bin/vocabulary.mjs
202346d0348edf851bfc9d12b70eac81b274113f5d8159ea8970606a878fa28d  dist/alloy.css
24ea97f1653c07ccfebc867c6696c128eadcbb042198c4a8101f286d7064cb85  LICENSE
```

In `packages/hsx-styles/vendor/`, `semantik.css` and `semantik-dark.css`
match these two files, respectively.

```text
feec7f32437d98c86fe7de987e300648ca6f88514effecb61751076f93a960e7  dist/alloy.min.css
8d031c07da24e0d137551e9f4046facaf3b88a5cbcab6ab41d76bc12f9db3a19  dist/themes/dark.min.css
```
