Vendored browser dependencies, so the site needs no build step or CDN:

- `relate/`: `@relate/relate-wasm` 1.4.0 (Apache-2.0), copied unchanged from npm.
- `graph.js`: one minified ESM bundle (esbuild 0.24.2) of `graphology` 0.26.0 (MIT) and
  `graphology-layout-forceatlas2` 0.10.1 (MIT).

Rebuild both with `vendor/build.sh` (needs Node and npm).
