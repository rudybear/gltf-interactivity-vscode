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
import { parseInteractivityAsset } from "./gltfInteractivity.js";
import { extractScriptBeside } from "./extractScript.js";

export const VIEW_TYPE = "gltfInteractivity.graphView";

class InteractivityDocument implements vscode.CustomDocument {
  constructor(
    public readonly uri: vscode.Uri,
    public readonly graphs: InteractivityGraph[],
    public readonly selectedGraphIndex: number,
    public readonly parseError: string | undefined
  ) {}

  dispose(): void {
    // No resources held beyond the parsed JSON (GC'd with the document).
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
    return new InteractivityDocument(uri, parsed.graphs, parsed.selectedGraphIndex, parsed.parseError);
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
          error: `mapGraph failed: ${err instanceof Error ? err.message : String(err)}`
        };
      }
      return {
        type: "init",
        fileName: uriBaseName(document.uri),
        graphCount: document.graphs.length,
        selectedGraphIndex: graphIndex,
        graph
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
      }
    });
    webviewPanel.onDidDispose(() => subscription.dispose());
  }

  private buildHtml(webview: vscode.Webview): string {
    const nonce = createNonce();
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview.js"));
    // The ELK layout worker (src/webview/graph/layout.worker.ts) is its own
    // esbuild target (dist/layout.worker.js, see esbuild.mjs) instantiated
    // by GraphView.tsx via `new Worker(url)`. Handing it a webview-local
    // `dist/` resource URI - rather than inlining the worker as a Blob - is
    // the "local-resource equivalent" of `worker-src blob:` the plan calls
    // for: it keeps worker-src scoped to this webview's own origin instead
    // of the broader `blob:` scheme, and needs no `unsafe-inline`-adjacent
    // relaxation of script-src.
    const workerUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "dist", "layout.worker.js"));
    const csp = [
      "default-src 'none'",
      `img-src ${webview.cspSource} data:`,
      `style-src 'nonce-${nonce}'`,
      `script-src 'nonce-${nonce}'`,
      `worker-src ${webview.cspSource}`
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
