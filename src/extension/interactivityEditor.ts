// CustomReadonlyEditorProvider for viewType "gltfInteractivity.graphView".
// Registered with priority "option" (see package.json's contributes.
// customEditors) so it never hijacks the default 3D preview/text editor for
// .glb/.gltf - it only opens when the user explicitly picks it via "Reopen
// Editor With...". Read-only: openCustomDocument never mutates the asset,
// and the provider implements CustomReadonlyEditorProvider (no
// backup/edit/save surface at all).
//
// All semantic work happens here in the extension host (per the plan's
// "Extension design" section): parseContainer -> KHR_interactivity graphs ->
// mapGraph per graph. The webview receives only structured-clone-safe
// MappedGraph JSON over the typed protocol in src/common/protocol.ts.

import * as vscode from "vscode";
import { mapGraph, type InteractivityGraph, type MappedGraph } from "../common/mapGraph.js";
import type { ExtensionToWebviewMessage, WebviewToExtensionMessage } from "../common/protocol.js";
import type { AssetDiagnostic, AssetInfo } from "../common/protocol.js";
import { publishProblems } from "./problems.js";
import { parseInteractivityAsset } from "./gltfInteractivity.js";
import { extractScriptBeside } from "./extractScript.js";

export const VIEW_TYPE = "gltfInteractivity.graphView";

// Test-only diagnostic surface (see extension.ts's
// `gltfInteractivity._getRenderState` command, and test/e2e/extension.test.mjs):
// the webview posts a "rendered" message (src/common/protocol.ts) the first
// time it actually paints a graph, carrying which layout path it used
// ("elk" = the normal worker path; "fallback" = the worker path failed and
// GraphView.tsx recovered via main-thread ELK, OR the >2000-node
// NodeListFallback list was shown instead of the canvas). Recording just the
// single most-recent one (module-level, not per-document) is enough for the
// e2e smoke test's single-tab scenario and deliberately simple - this is not
// meant to be a real feature, only a way to assert from OUTSIDE the webview
// (which the extension host can't otherwise observe) that first paint
// actually happened, closing the gap that let the cross-origin Worker bug
// above ship with a fully green test suite: the old smoke test only checked
// that the custom-editor tab *opened*, never that anything inside it
// rendered.
export type RenderState = { nodeCount: number; layout: "elk" | "fallback"; uri: string; receivedAt: number };
let lastRenderState: RenderState | undefined;
export function getLastRenderState(): RenderState | undefined {
  return lastRenderState;
}

class InteractivityDocument implements vscode.CustomDocument {
  constructor(
    public readonly uri: vscode.Uri,
    public readonly graphs: InteractivityGraph[],
    public readonly selectedGraphIndex: number,
    public readonly parseError: string | undefined,
    public readonly info: AssetInfo,
    public readonly diagnostics: AssetDiagnostic[]
  ) {}

  dispose(): void {
    publishProblems(this.uri, []);
  }
}

export class InteractivityEditorProvider implements vscode.CustomReadonlyEditorProvider<InteractivityDocument> {
  constructor(private readonly context: vscode.ExtensionContext) {}

  static register(context: vscode.ExtensionContext): vscode.Disposable {
    return vscode.window.registerCustomEditorProvider(VIEW_TYPE, new InteractivityEditorProvider(context), {
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: true
    });
  }

  async openCustomDocument(
    uri: vscode.Uri,
    _openContext: vscode.CustomDocumentOpenContext,
    _token: vscode.CancellationToken
  ): Promise<InteractivityDocument> {
    const bytes = await vscode.workspace.fs.readFile(uri);
    const parsed = parseInteractivityAsset(bytes);
    publishProblems(uri, parsed.diagnostics);
    return new InteractivityDocument(uri, parsed.graphs, parsed.selectedGraphIndex, parsed.parseError, parsed.info, parsed.diagnostics);
  }

  async resolveCustomEditor(
    document: InteractivityDocument,
    webviewPanel: vscode.WebviewPanel,
    _token: vscode.CancellationToken
  ): Promise<void> {
    const webview = webviewPanel.webview;
    webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, "dist")]
    };
    webview.html = this.buildHtml(webview);

    const post = (message: ExtensionToWebviewMessage) => void webview.postMessage(message);

    const buildGraphMessage = (graphIndex: number): ExtensionToWebviewMessage => {
      const raw = document.graphs[graphIndex];
      if (!raw) {
        return {
          type: "init",
          fileName: uriBaseName(document.uri),
          graphCount: document.graphs.length,
          selectedGraphIndex: graphIndex,
          graph: null,
          info: document.info,
          diagnostics: document.diagnostics,
          error: document.parseError ?? `No KHR_interactivity graph at index ${graphIndex}.`
        };
      }
      let graph: MappedGraph;
      try {
        graph = mapGraph(raw, graphIndex);
      } catch (err) {
        return {
          type: "init",
          fileName: uriBaseName(document.uri),
          graphCount: document.graphs.length,
          selectedGraphIndex: graphIndex,
          graph: null,
          info: document.info,
          diagnostics: document.diagnostics,
          error: `mapGraph failed: ${err instanceof Error ? err.message : String(err)}`
        };
      }
      return {
        type: "init",
        fileName: uriBaseName(document.uri),
        graphCount: document.graphs.length,
        selectedGraphIndex: graphIndex,
        graph,
        info: document.info,
        diagnostics: document.diagnostics
      };
    };

    const subscription = webview.onDidReceiveMessage(async (message: WebviewToExtensionMessage) => {
      switch (message.type) {
        case "ready": {
          post(buildGraphMessage(document.selectedGraphIndex));
          break;
        }
        case "selectGraph": {
          const raw = document.graphs[message.graphIndex];
          if (!raw) {
            post({ type: "error", message: `No graph at index ${message.graphIndex}.` });
            break;
          }
          try {
            post({ type: "graph", graphIndex: message.graphIndex, graph: mapGraph(raw, message.graphIndex) });
          } catch (err) {
            post({ type: "error", message: `mapGraph failed: ${err instanceof Error ? err.message : String(err)}` });
          }
          break;
        }
        case "extractScript": {
          try {
            await extractScriptBeside(document.uri, message.graphIndex);
          } catch (err) {
            post({ type: "error", message: `Extract Script failed: ${err instanceof Error ? err.message : String(err)}` });
          }
          break;
        }
        case "rendered": {
          lastRenderState = {
            nodeCount: message.nodeCount,
            layout: message.layout,
            uri: document.uri.toString(),
            receivedAt: Date.now()
          };
          break;
        }
      }
    });
    webviewPanel.onDidDispose(() => subscription.dispose());
  }

  private buildHtml(webview: vscode.Webview): string {
    const nonce = createNonce();
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview.js"));
    // The ELK layout worker (src/webview/graph/layout.worker.ts) is its own
    // esbuild target (dist/layout.worker.js, see esbuild.mjs). We used to
    // hand GraphView.tsx a webview-local `dist/` resource URI and let it do
    // `new Worker(url)` directly - that's a real bug (confirmed against a
    // live installed VSIX, not just theorized): a classic Worker's script
    // fetch runs in request mode "same-origin", and this webview's document
    // origin (`vscode-webview://<uuid>`) is NEVER same-origin with the
    // `https://<uuid>.vscode-resource.vscode-cdn.net` origin `asWebviewUri`
    // hands out, even though CSP's `worker-src` was happy to allow it. The
    // browser throws a synchronous `SecurityError` out of the `Worker()`
    // constructor itself ("Failed to construct 'Worker': Script at '...'
    // cannot be accessed from origin 'vscode-webview://...'"), which - since
    // nothing caught it - aborted the whole webview bootstrap before React
    // ever mounted: a permanently blank panel with no visible error.
    //
    // Fix (GraphView.tsx / graph/layoutEngine.ts): `fetch()` the worker
    // source from its webview-local resource URI (a *plain* fetch, unlike
    // Worker()'s internal fetch, follows normal CORS rules - and VS Code's
    // vscode-resource host answers with a permissive
    // `Access-Control-Allow-Origin`, so this succeeds where `new
    // Worker(url)` never could), wrap the text in a same-origin `Blob`, and
    // construct the Worker from `URL.createObjectURL(blob)` instead. That
    // needs `connect-src` (for the fetch) and `worker-src blob:` (for the
    // blob-URL Worker) below. Belt-and-suspenders: if worker construction
    // (or anything else about it) still fails for any reason, layoutEngine.ts
    // falls back to running ELK synchronously on the main thread instead of
    // leaving the graph unrendered - see its header comment - and
    // main.tsx/ErrorBoundary.tsx make sure any *other* bootstrap failure
    // renders a visible message rather than a silent blank panel.
    const workerUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "dist", "layout.worker.js"));
    const csp = [
      "default-src 'none'",
      `img-src ${webview.cspSource} data:`,
      `style-src 'nonce-${nonce}'`,
      `script-src 'nonce-${nonce}'`,
      `connect-src ${webview.cspSource}`,
      "worker-src blob:"
    ].join("; ");

    return /* html */ `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>glTF Interactivity Graph</title>
</head>
<body>
  <div id="root">Loading graph...</div>
  <script nonce="${nonce}">window.__GLTFI_WORKER_URL__ = ${JSON.stringify(workerUri.toString())};</script>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}

function uriBaseName(uri: vscode.Uri): string {
  const parts = uri.path.split("/");
  return parts[parts.length - 1] ?? uri.toString();
}

function createNonce(): string {
  let text = "";
  const possible = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  for (let i = 0; i < 32; i += 1) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
}
