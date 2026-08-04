# Manual test checklist

F5-driven verification in the Extension Development Host — there is still no
headless way to exercise the actual *rendered webview UI* (pixels, layout,
interactions). `pnpm test:e2e` (`@vscode/test-electron`, added in B5) covers
one thing headlessly — that the `gltfInteractivity.graphView` custom editor
resolves without error against a real corpus asset — but asserts nothing
about what's on screen. Run through this list after any change to
`src/extension/` or `src/webview/`.

Corpus assets referenced below live in the monorepo at
`../gltf-interactivity/external/glTF-Test-Assets-Interactivity/{Models,Tests}/`
(a sibling checkout of https://github.com/rudybear/gltf-interactivity).

## Setup

1. `pnpm install && pnpm build` in this repo.
2. Press **F5** (Run Extension). A new "Extension Development Host" window
   opens.
3. In that window, `File > Open Folder...` the monorepo's `external/glTF-Test-Assets-Interactivity`
   directory (or any folder containing `.glb`/`.gltf` files with
   `KHR_interactivity`).

## Checks

- [ ] **Command registration**: open the Command Palette (`Ctrl/Cmd+Shift+P`)
      and confirm both `glTF Interactivity: Show Graph` and
      `glTF Interactivity: Extract Script (beside)` are listed.
- [ ] **Doesn't hijack the default editor**: double-click a `.glb` file in
      the Explorer — it should open in VS Code's normal handling (binary/3D
      preview if another extension provides one, or a "binary file" notice),
      *not* automatically in this extension's viewer.
- [ ] **Opt-in via Reopen Editor With…**: right-click a `.glb`/`.gltf` file →
      *Reopen Editor With…* → *glTF Interactivity Graph* should be listed and
      selectable.
- [ ] **Single-graph asset renders as a node graph** (`Models/WhackAMole/glTF-Binary/WhackAMole.glb`
      or `Tests/Interactivity/flow/doN/glTF-Binary/doN.glb`): a React Flow
      canvas appears (not a plain list) with nodes laid out left-to-right,
      minimap in the corner, zoom/fit/lock controls bottom-left, and a
      dotted background; node/edge counts in the header look plausible
      (compare against `../gltf-interactivity/examples/doN/graph.json`'s
      node count for `doN.glb`).
- [ ] **Multi-flow ops render correctly**: `flow/doN`'s node shows `in`/`reset`
      flow-in ports (left side, square handles) and `out` flow-out port
      (right side), plus `n` (value-in, type `int`) and `currentCount`
      (value-out, type `int`) as round, type-colored handles.
- [ ] **Port side/order matches the ELK contract**: on any node with both
      flow and value ports, flow-in ports appear above value-in ports on the
      *left* edge, and flow-out ports appear above value-out ports on the
      *right* edge (declaration order within each group).
- [ ] **Flow vs. value edges are visually distinct**: flow edges (thicker,
      animated/dashed motion) are easy to tell apart from value edges (typed
      color per the resolved signature, e.g. floats vs. bools vs. ints
      rendering as different colors).
- [ ] **Switch/config sockets**: find a `flow/switch` or `math/switch` node
      (e.g. in `Models/Calculator/glTF-Binary/Calculator.glb`) and confirm
      its dynamic case ports (`000`, `001`, ... or similar) appear.
- [ ] **Events**: open `Tests/Interactivity/event/send_and_receive/glTF-Binary/send_and_receive.glb`;
      `event/send`/`event/receive` nodes should show a subtitle with the
      event's declared id (not a bare `event#N`), and the fixed
      `boolParameter`/`intParameter`/`floatParameter`/`expectedDuration`
      ports with resolved types.
- [ ] **Pointers**: open `Tests/Interactivity/pointer/set_and_get/glTF-Binary/set_and_get.glb`;
      `pointer/get`/`pointer/set` nodes should show the pointer template
      string as their subtitle and a resolved value-port type (e.g.
      `float3` for a color pointer), plus dynamic index ports (e.g.
      `lightIndex`) typed `int`.
- [ ] **No-interactivity asset**: open a `.glb`/`.gltf` with no
      `KHR_interactivity` extension — the viewer should show "No
      KHR_interactivity graph to display." rather than erroring or hanging.
- [ ] **Malformed/unknown ops don't crash the viewer**: if available, open an
      asset with a vendor/extension op not in the kernel registry — its node
      should render with a dashed left border and "unregistered op" badge
      instead of the whole webview failing.
- [ ] **Node dragging works, nothing else is editable**: drag a node — it
      should move and stay put; there is no way to create/delete a node or
      edge, and pressing Delete/Backspace with a node selected does nothing.
- [ ] **Node selection drives the details panel**: click a node — it gets a
      focus outline and the right-hand details panel shows its op, category,
      subtitle, configuration rows, input literals, and pretty-printed raw
      node JSON. Click empty canvas — selection clears and the panel falls
      back to the graph summary (node/edge/variable/event counts).
- [ ] **Details panel collapse/expand**: the `›`/`‹` toggle in the details
      panel's header collapses it to a thin strip and restores it.
- [ ] **Multi-graph selector round-trips**: on a multi-graph asset (if one is
      available in the corpus; most test assets have exactly one graph),
      the graph dropdown appears, and switching it re-lays-out and re-renders
      the newly selected graph (title/counts/canvas all update).
- [ ] **Large-graph fallback**: not expected to occur in the corpus (all
      assets are far under 2000 nodes) — skip unless a synthetic oversized
      asset is available. If tested, a graph over 2000 nodes should render
      as the structured card list (with a banner explaining why) instead of
      a React Flow canvas.
- [ ] **Theme responsiveness**: toggle VS Code between a light and a dark
      theme (`Ctrl/Cmd+K Ctrl/Cmd+T`) while the graph viewer is open; text,
      node chrome, and the minimap should stay legible in both (VS Code
      theme CSS variables, not hardcoded colors — only the category/type
      accent colors are fixed).
- [ ] **Extract Script command**: with a graph open, run
      `glTF Interactivity: Extract Script (beside)` (from the command palette
      or the webview toolbar's "Extract Script (beside)" button) — an
      untitled `.ts` document should open beside the viewer with readable
      TypeScript and a header comment naming the source asset/graph.
- [ ] **Extract Script on an asset with import/check diagnostics**: if one is
      available, confirm the extracted script's header comment lists the
      diagnostics instead of silently dropping them.
- [ ] **No console errors**: open the Extension Development Host's
      `Help > Toggle Developer Tools` console and confirm no uncaught
      exceptions appear while opening/switching between the assets above,
      dragging nodes, or switching themes.
- [ ] **CSP holds, including the layout worker**: the same DevTools console
      should show no Content-Security-Policy violation reports for the
      webview - in particular no `worker-src` violation when the ELK layout
      worker (`dist/layout.worker.js`) starts up on first graph load.
