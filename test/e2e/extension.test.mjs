// Runs *inside* the Extension Development Host launched by runTest.mjs (via
// @vscode/test-electron's `extensionTestsPath`). Not a Mocha suite - just a
// single async `run()` export, per the documented @vscode/test-electron
// contract: the extension host awaits this promise and fails the whole
// process (non-zero exit) if it rejects or throws.
//
// What this proves (the B5 gate): the custom editor registered for
// `gltfInteractivity.graphView` actually *resolves* end-to-end against a
// real corpus asset inside a real VS Code/Electron process - something the
// Node-only vitest unit tests (mapGraph/elkLayout) can't exercise, since
// they never touch vscode.window.registerCustomEditorProvider,
// webview HTML/CSP wiring, or command registration.
//
// `vscode` itself is not a real npm package - it only resolves via the
// extension host's module loader. Using `createRequire` here (rather than
// `import "vscode"`) sidesteps any question of whether that loader hook
// also covers the ESM `import` graph for a `.mjs` test entry point; `require`
// is the one loading path VS Code has shimmed since long before ESM
// extensions existed, so this is the most compatible way to reach it from
// this file's otherwise-ESM syntax (top-level `export`, `import.meta.url`).
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const vscode = require("vscode");

// Must match package.json's contributes.customEditors[0].viewType.
const VIEW_TYPE = "gltfInteractivity.graphView";
// Must match package.json's publisher + name.
const EXTENSION_ID = "rudybear.gltf-interactivity-vscode";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(here, "..", "..", "fixtures", "doN.glb");

export async function run() {
  const extension = vscode.extensions.getExtension(EXTENSION_ID);
  assert.ok(extension, `expected extension "${EXTENSION_ID}" to be discoverable via --extensionDevelopmentPath`);

  // onCustomEditor:gltfInteractivity.graphView / onCommand:... activation
  // events normally activate the extension lazily; activate explicitly first
  // so an activation failure surfaces as its own clear assertion rather than
  // being buried inside the openWith call below.
  await extension.activate();
  assert.ok(extension.isActive, "extension failed to activate");

  const fixtureUri = vscode.Uri.file(fixturePath);

  // This is the actual "resolves without error" gate: gltfInteractivity.showGraph
  // -> vscode.openWith(uri, VIEW_TYPE) -> InteractivityEditorProvider.openCustomDocument
  // + resolveCustomEditor. If parsing the fixture, mapGraph, or webview HTML/CSP
  // construction throws, this command rejects and the smoke test fails.
  await vscode.commands.executeCommand("gltfInteractivity.showGraph", fixtureUri);

  // Give the editor a moment to finish opening (webview panel creation and
  // the tab-group update are not synchronous with the command's resolution).
  await new Promise((resolve) => setTimeout(resolve, 1500));

  const tabs = vscode.window.tabGroups.all.flatMap((group) => group.tabs);
  const graphTab = tabs.find(
    (tab) =>
      tab.input instanceof vscode.TabInputCustom &&
      tab.input.viewType === VIEW_TYPE &&
      tab.input.uri.fsPath === fixtureUri.fsPath
  );
  assert.ok(graphTab, `expected an open "${VIEW_TYPE}" tab for ${fixturePath}, found tabs: ${tabs.map((t) => t.label).join(", ")}`);

  console.log("test:e2e: gltfInteractivity.graphView resolved doN.glb without error.");

  // The tab resolving proves the extension host side (openCustomDocument +
  // resolveCustomEditor) didn't throw - it does NOT prove the webview
  // actually painted anything. That gap is exactly how the cross-origin
  // `new Worker(asWebviewUri(...))` SecurityError bug shipped: it threw
  // synchronously inside the webview, before React ever mounted, leaving a
  // permanently blank panel while this test (as it stood before this fix)
  // stayed green. Close the gap by polling the webview's own first-paint
  // signal (App.tsx/GraphView.tsx post a "rendered" message - see
  // src/common/protocol.ts - which interactivityEditor.ts records and
  // exposes via the test-only "gltfInteractivity._getRenderState" command)
  // until it reports a real render, or time out and fail loudly.
  const deadline = Date.now() + 15000;
  let renderState;
  while (Date.now() < deadline) {
    renderState = await vscode.commands.executeCommand("gltfInteractivity._getRenderState");
    if (renderState) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  assert.ok(
    renderState,
    "expected the webview to post a \"rendered\" message (via gltfInteractivity._getRenderState) within 15s - " +
      "the panel opened but nothing painted (this is the class of bug the blank-panel fix closes)."
  );
  assert.equal(renderState.uri, fixtureUri.toString(), `expected render state for ${fixtureUri.toString()}, got ${renderState.uri}`);
  assert.ok(renderState.nodeCount > 0, `expected nodeCount > 0, got ${renderState.nodeCount}`);
  assert.equal(
    renderState.layout,
    "elk",
    `expected the normal ELK-worker layout path ("elk"), got "${renderState.layout}" - the layout worker failed to ` +
      "start and the webview fell back to main-thread layout (still a passing/visible render, but investigate why " +
      "the worker path failed)."
  );

  console.log(
    `test:e2e: webview rendered graph (nodeCount=${renderState.nodeCount}, layout=${renderState.layout}).`
  );

  // glTF 2.1: a GLBv3 container with a KHR_interactivity graph must open,
  // paint, and (for the gated asset) publish GV170 to the Problems panel.
  const v3Path = path.resolve(here, "..", "..", "fixtures", "gltf-2.1", "animation_visible.v3.glb");
  const v3Uri = vscode.Uri.file(v3Path);
  await vscode.commands.executeCommand("gltfInteractivity.showGraph", v3Uri);
  const v3Deadline = Date.now() + 15000;
  let v3State;
  while (Date.now() < v3Deadline) {
    v3State = await vscode.commands.executeCommand("gltfInteractivity._getRenderState");
    if (v3State && v3State.uri === v3Uri.toString()) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.ok(v3State && v3State.uri === v3Uri.toString() && v3State.nodeCount > 0, "GLBv3 asset did not render");
  console.log(`test:e2e: GLBv3 asset rendered (nodeCount=${v3State.nodeCount}).`);

  const gatedUri = vscode.Uri.file(path.resolve(here, "..", "..", "fixtures", "gltf-2.1", "animation_visible_gated.glb"));
  await vscode.commands.executeCommand("gltfInteractivity.showGraph", gatedUri);
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const problems = vscode.languages.getDiagnostics(gatedUri);
  assert.ok(problems.some((d) => d.code === "GV170"), `expected GV170 in Problems, got ${problems.map((d) => d.code).join(",")}`);
  console.log("test:e2e: GV170 surfaced in the Problems panel.");
}
