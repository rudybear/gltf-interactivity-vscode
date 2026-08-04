# glTF Interactivity Graph

A VS Code extension that opens `.glb`/`.gltf` files in a **read-only visual
viewer for their `KHR_interactivity` behavior graph** — the node graph that
drives glTF's [interactivity extension](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_interactivity).
No existing VS Code extension can open `.glb` natively *and* understand
`KHR_interactivity`; this one does both.

Status: **v0 (milestones B1–B4)** — the custom editor opens `.glb`/`.gltf`
files and renders the mapped graph as an interactive node-graph canvas
(React Flow + an ELK `layered` auto-layout, run off the UI thread in a web
worker). B5 (CI/packaging automation) is next.

## Features

- **Node-graph canvas**: every KHR_interactivity node renders as a card with
  a category-colored header, its op name, a variable/event/pointer subtitle
  when resolvable, and one row per port. Flow ports (square handles) sit on
  the left/right edges above value ports (round handles, colored by resolved
  type); inline literal values render right in the row, truncated when long.
  Flow edges are thicker/animated; value edges are colored by their resolved
  type signature. Layout is ELK `layered` (direction RIGHT, one ELK port per
  handle, `FIXED_ORDER` port constraints matching each node's declared
  flow-in/value-in (west) and flow-out/value-out (east) order), computed in
  a background worker so the UI thread never blocks on large graphs.
- **MiniMap, zoom/fit/lock controls, draggable nodes** — everything else
  (creating/deleting nodes or edges, rewiring connections) is disabled; this
  is a read-only viewer.
- **Details panel**: click a node to see its op, category, configuration,
  input literals, and pretty-printed raw KHR_interactivity node JSON in a
  collapsible side panel. With nothing selected, it shows a graph summary
  (node/edge/variable/event counts).
- **Multi-graph selector**: assets with more than one graph in
  `extensions.KHR_interactivity.graphs` get a dropdown in the toolbar to
  switch between them.
- **Large-graph fallback**: graphs over 2000 nodes render as a structured
  card list (the original B2 view) instead of a canvas, since ELK layout and
  a React Flow canvas both become impractical at that scale.
- **"glTF Interactivity: Show Graph"** / opening a `.glb`/`.gltf` and picking
  *Reopen Editor With… → glTF Interactivity Graph*: parses the asset's
  `KHR_interactivity` extension and opens the canvas above.
- **"glTF Interactivity: Extract Script (beside)"** (command palette or the
  webview toolbar button): decompiles the graph to a readable TypeScript
  preview, opened as an untitled document beside the asset. This is a
  read-only *preview* (nothing is written back to the asset) — for a real
  round-trippable edit workflow use the `gltfi` CLI in the
  [gltf-interactivity](https://github.com/rudybear/gltf-interactivity)
  monorepo.
- Registered with `priority: "option"` — it never hijacks VS Code's default
  handling of `.glb`/`.gltf` files; you opt into it explicitly.

> **Screenshot TODO**: a capture of the node-graph canvas with the details
> panel open on a multi-node asset (e.g. `Models/WhackAMole` or
> `Tests/Interactivity/flow/doN`) belongs here — pending an F5 run, since
> there's no headless way to render the webview (see "Dev setup" below).

## Dev setup

```sh
pnpm install
pnpm build      # esbuild: dist/extension.cjs + dist/webview.js
pnpm test       # vitest: mapGraph unit tests over committed fixtures
```

Then press **F5** (or Run → Start Debugging) — this launches an Extension
Development Host window with the extension loaded (see `.vscode/launch.json`).
Open any `.glb`/`.gltf` with a `KHR_interactivity` extension in that window
and run **"glTF Interactivity: Show Graph"** from the command palette.

`pnpm watch` runs esbuild in watch mode; reload the Extension Development
Host window (`Cmd/Ctrl+R` in that window, or the "Developer: Reload Window"
command) to pick up changes.

There is no headless way to exercise the actual editor UI (`@vscode/test-electron`
smoke tests land in B5) — see `MANUAL-TEST.md` for a manual verification
checklist to run in the Extension Development Host.

## Vendored `@gltfi/*` dependencies

This extension depends on four packages from the
[gltf-interactivity](https://github.com/rudybear/gltf-interactivity) monorepo
(`@gltfi/kernel`, `@gltfi/ir`, `@gltfi/gltf`, `@gltfi/emit-ts`). They are
**not published to npm** (publishing is a separate, blocked step — see the
project's plan). Instead this repo vendors them as prebuilt tarballs under
`vendor/*.tgz`, depended on via `file:vendor/<name>.tgz` in `package.json`.

Two pnpm-specific details make this work:

1. **`pnpm pack` rewrites `workspace:*` at pack time.** Building the
   tarballs from a workspace checkout of the monorepo produces package.json
   files with a concrete version (e.g. `@gltfi/ir`'s `dependencies` says
   `"@gltfi/kernel": "0.0.1"`, not `"workspace:*"`), so the tarball is
   self-describing.
2. **`file:` dependencies of `file:` dependencies don't resolve
   transitively.** `@gltfi/ir`'s own `package.json` depends on
   `"@gltfi/kernel": "0.0.1"` — a bare version pnpm will try (and fail) to
   fetch from the npm registry, since `@gltfi/kernel` was never published
   there. `pnpm-workspace.yaml`'s `overrides` block redirects all four
   `@gltfi/*` package names to their vendored tarballs *everywhere* they
   appear in the dependency graph, not just at the root — that's what makes
   `@gltfi/ir`'s internal dependency on `@gltfi/kernel` resolve locally
   instead of hitting the registry.

### Refreshing the vendored tarballs

When the monorepo's `@gltfi/kernel`/`ir`/`gltf`/`emit-ts` packages change:

```sh
cd ../gltf-interactivity
pnpm build
for pkg in kernel ir gltf emit-ts; do
  (cd packages/$pkg && pnpm pack --pack-destination /path/to/gltf-interactivity-vscode/vendor)
done
cd ../gltf-interactivity-vscode
# delete the old tarballs, keep the new ones, then:
pnpm install
node scripts/smoke-vendor.mjs   # confirms all four packages import cleanly
```

If a package's version number changes, update both the `vendor/*.tgz`
filename references in `package.json`'s `dependencies` **and** in
`pnpm-workspace.yaml`'s `overrides`.

None of the four monorepo packages currently declare a `"files"` allowlist,
so their tarballs also contain `src/` and `test/` alongside `dist/` — larger
than necessary, but harmless for a vendored dependency (only `dist/` is
actually imported, per each package's `main`/`types` fields). This repo does
not modify the monorepo to add `"files": ["dist"]`.

## Testing

`pnpm test` runs two suites:

- `test/mapGraph.test.ts`: `mapGraph` (the pure KHR_interactivity-graph-JSON
  → display model mapper, `src/common/mapGraph.ts`) against three fixture
  graphs extracted from the Khronos `glTF-Test-Assets-Interactivity` corpus
  (`fixtures/*.json`, committed — tests never need the monorepo/corpus
  present) plus a smoke pass over all nine of the monorepo's own
  `examples/*/graph.json` files (skipped, not failed, if the monorepo isn't
  checked out as a sibling directory).
- `test/elkLayout.test.ts`: `buildElkGraph`/`extractPositions`
  (`src/webview/graph/elkLayout.ts`) — asserts the ELK input graph has the
  right `elk.port.side`/`elk.port.index` for every port (WEST: flow-in then
  value-in; EAST: flow-out then value-out, per the layout contract) and that
  a real `elkjs` layout run (imported directly, no worker) returns a
  position for every node across all three fixtures.

To regenerate the fixtures from the monorepo's corpus checkout:

```sh
node scripts/make-fixtures.mjs
```

`pnpm smoke` (`scripts/render-smoke.mjs`) is a CSP-hygiene check over the
*built* `dist/webview.js` and `dist/layout.worker.js`: it fails if either
bundle references a live-network API (`fetch`, `XMLHttpRequest`,
`<script src="http...">`, ...) or an unexpected `http(s)://` literal -
everything the webview needs (React, `@xyflow/react`, `elkjs`) is bundled
in, matching the extension's strict `default-src 'none'` CSP. Run `pnpm
build` first.

## Packaging

```sh
npx @vscode/vsce package --no-dependencies
```

`--no-dependencies` skips vsce's npm-dependency-tree bundling step (the
extension is fully self-contained via esbuild — `dist/extension.cjs` has no
runtime `node_modules` dependencies beyond the VS Code API itself, which
`external: ["vscode"]` leaves for the host to inject). `.vscodeignore` keeps
`src/`, `test/`, `vendor/`, and `node_modules/` out of the packaged `.vsix`.

## License

MIT © 2026 rudybear. See `LICENSE`.
