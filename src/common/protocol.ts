// Typed message protocol between the extension host and the webview. Kept
// tiny and structured-clone-safe: every payload is plain JSON (no functions,
// no class instances) so it survives `postMessage` unchanged in both
// directions. See docs/design note in the plan (Workstream B, "Extension
// design"): `ready/selectGraph/extractScript` <-> `init/graph/error`.

import type { MappedGraph } from "./mapGraph.js";

/** Messages sent from the webview to the extension host. */
export type WebviewToExtensionMessage =
  | { type: "ready" }
  | { type: "selectGraph"; graphIndex: number }
  | { type: "extractScript"; graphIndex: number };

/** Messages sent from the extension host to the webview. */
export type ExtensionToWebviewMessage =
  | {
      type: "init";
      fileName: string;
      graphCount: number;
      selectedGraphIndex: number;
      graph: MappedGraph | null;
      /** Set when mapping the KHR_interactivity extension itself failed. */
      error?: string;
    }
  | { type: "graph"; graphIndex: number; graph: MappedGraph }
  | { type: "error"; message: string };
