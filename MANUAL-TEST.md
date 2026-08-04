# Manual test checklist

F5-driven verification in the Extension Development Host — there is no
headless way to exercise the actual webview/editor UI yet
(`@vscode/test-electron` smoke tests are a B5 item). Run through this list
after any change to `src/extension/` or `src/webview/`.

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
- [ ] **Single-graph asset renders** (`Models/WhackAMole/glTF-Binary/WhackAMole.glb`
      or `Tests/Interactivity/flow/doN/glTF-Binary/doN.glb`): node cards
      appear, each showing op name, category badge, and ports; node/edge
      counts in the header look plausible (compare against
      `../gltf-interactivity/examples/doN/graph.json`'s node count for `doN.glb`).
- [ ] **Multi-flow ops render correctly**: `flow/doN`'s node card shows
      `in`/`reset` flow-in ports and `out` flow-out port, plus `n` (value-in,
      type `int`) and `currentCount` (value-out, type `int`).
- [ ] **Switch/config sockets**: find a `flow/switch` or `math/switch` node
      (e.g. in `Models/Calculator/glTF-Binary/Calculator.glb`) and confirm
      its dynamic case ports (`000`, `001`, ... or similar) appear.
- [ ] **Events**: open `Tests/Interactivity/event/send_and_receive/glTF-Binary/send_and_receive.glb`;
      `event/send`/`event/receive` node cards should show a subtitle with the
      event's declared id (not a bare `event#N`), and the fixed
      `boolParameter`/`intParameter`/`floatParameter`/`expectedDuration`
      ports with resolved types.
- [ ] **Pointers**: open `Tests/Interactivity/pointer/set_and_get/glTF-Binary/set_and_get.glb`;
      `pointer/get`/`pointer/set` node cards should show the pointer template
      string as their subtitle and a resolved value-port type (e.g.
      `float3` for a color pointer), plus dynamic index ports (e.g.
      `lightIndex`) typed `int`.
- [ ] **No-interactivity asset**: open a `.glb`/`.gltf` with no
      `KHR_interactivity` extension — the viewer should show "No
      KHR_interactivity graph to display." rather than erroring or hanging.
- [ ] **Malformed/unknown ops don't crash the viewer**: if available, open an
      asset with a vendor/extension op not in the kernel registry — its node
      card should render with a dashed border and "unregistered op" badge
      instead of the whole webview failing.
- [ ] **Theme responsiveness**: toggle VS Code between a light and a dark
      theme (`Ctrl/Cmd+K Ctrl/Cmd+T`) while the graph viewer is open; text
      and backgrounds should stay legible in both (VS Code theme CSS
      variables, not hardcoded colors).
- [ ] **Extract Script command**: with a graph open, run
      `glTF Interactivity: Extract Script (beside)` (from the command palette
      or the webview's "Extract Script" button) — an untitled `.ts` document
      should open beside the viewer with readable TypeScript and a header
      comment naming the source asset/graph.
- [ ] **Extract Script on an asset with import/check diagnostics**: if one is
      available, confirm the extracted script's header comment lists the
      diagnostics instead of silently dropping them.
- [ ] **No console errors**: open the Extension Development Host's
      `Help > Toggle Developer Tools` console and confirm no uncaught
      exceptions appear while opening/switching between the assets above.
- [ ] **CSP holds**: the same DevTools console should show no
      Content-Security-Policy violation reports for the webview.
