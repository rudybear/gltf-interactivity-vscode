import * as vscode from "vscode";
import { InteractivityEditorProvider, VIEW_TYPE, getLastRenderState } from "./interactivityEditor.js";
import { extractScriptBeside } from "./extractScript.js";

const GLB_GLTF_PATTERN = /\.(glb|gltf)$/i;

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(InteractivityEditorProvider.register(context));

  context.subscriptions.push(
    vscode.commands.registerCommand("gltfInteractivity.showGraph", async (resource?: vscode.Uri) => {
      const uri = resource ?? resolveActiveAssetUri();
      if (!uri) {
        void vscode.window.showWarningMessage("glTF Interactivity: no .glb/.gltf file selected or active.");
        return;
      }
      await vscode.commands.executeCommand("vscode.openWith", uri, VIEW_TYPE);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("gltfInteractivity.extractScript", async (resource?: vscode.Uri) => {
      const uri = resource ?? resolveActiveAssetUri();
      if (!uri) {
        void vscode.window.showWarningMessage("glTF Interactivity: no .glb/.gltf file selected or active.");
        return;
      }
      try {
        await extractScriptBeside(uri, 0);
      } catch (err) {
        void vscode.window.showErrorMessage(`glTF Interactivity: Extract Script failed - ${err instanceof Error ? err.message : String(err)}`);
      }
    })
  );

  // Test-only diagnostic command (not declared in package.json's
  // contributes.commands, so it never shows in the command palette): lets
  // test/e2e/extension.test.mjs observe, from OUTSIDE the webview, whether
  // the webview actually painted a graph after opening - see
  // interactivityEditor.ts's getLastRenderState() for why this exists.
  context.subscriptions.push(
    vscode.commands.registerCommand("gltfInteractivity._getRenderState", () => getLastRenderState())
  );
}

export function deactivate(): void {
  // Nothing to clean up beyond context.subscriptions (VS Code disposes them).
}

// Best-effort resolution of "the .glb/.gltf the user is currently looking
// at" for command-palette invocations that supply no explorer-context
// argument: the active tab's input carries a `uri` on every input kind VS
// Code uses for files (text, custom, and notebook editors alike).
function resolveActiveAssetUri(): vscode.Uri | undefined {
  const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
  const input = tab?.input;
  if (input && typeof input === "object" && "uri" in input) {
    const uri = (input as { uri: unknown }).uri;
    if (uri instanceof vscode.Uri && GLB_GLTF_PATTERN.test(uri.path)) {
      return uri;
    }
  }
  return undefined;
}
