# Semantik HTML checker

The tests use the unmodified checker and stylesheet from
[Semantik v0.13.0](https://github.com/srdjan/semantik/tree/f20ce8efbee8a42c0bb81254d4b46b34821e426e).
The checker reads `../dist/alloy.css` relative to its own directory. Keep the
checker and both shipped stylesheets on the same release.

## SHA-256 by upstream path

The paths here match the source paths except for `LICENSE`, which is
`semantik-LICENSE` here.

```text
694c2cc15fb706c3f5d8d32fce9b318dbb86a55e46acdaddc969378130f5c0cc  bin/check.mjs
5f8c32e20618048dcb5525f0bffbf454104fcabf4eef0eb863f0edb849e6f486  bin/selectors.mjs
fbdd89e81926134c6c505631d0e3df9da5f46f5f9dd4a4e4aa4f8048f59a7d45  bin/vocabulary.mjs
29d1917f129a5a0f052dbda1591d04c2c761100b66fab9126b39752f0195f4e5  dist/alloy.css
24ea97f1653c07ccfebc867c6696c128eadcbb042198c4a8101f286d7064cb85  LICENSE
```

In `packages/hsx-styles/vendor/`, `semantik.css` and `semantik-dark.css`
match these two files, respectively.

```text
82fa8329f10ab82cb4905b924ad25ecb9177036a8d2df0e586a32901336dd780  dist/alloy.min.css
8d031c07da24e0d137551e9f4046facaf3b88a5cbcab6ab41d76bc12f9db3a19  dist/themes/dark.min.css
```
