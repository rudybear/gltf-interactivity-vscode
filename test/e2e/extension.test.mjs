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
}
