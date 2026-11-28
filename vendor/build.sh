#!/usr/bin/env bash
# Rebuild the vendored browser dependencies from pinned npm packages.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
cd "$tmp"
npm init -y >/dev/null
npm i -s graphology@0.26.0 graphology-layout-forceatlas2@0.10.1 esbuild@0.24.2 @relate/relate-wasm@1.4.0
cat > entry.js <<'JS'
export { default as Graph } from "graphology";
export { default as forceAtlas2 } from "graphology-layout-forceatlas2";
JS
npx esbuild entry.js --bundle --format=esm --minify --platform=browser --outfile="$here/graph.js"
mkdir -p "$here/relate"
cp node_modules/@relate/relate-wasm/{relate.js,relate_bg.wasm,trap.js,opfs.js,package.json} "$here/relate/"
cp -r node_modules/@relate/relate-wasm/snippets "$here/relate/"
