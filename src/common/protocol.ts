// Typed message protocol between the extension host and the webview. Kept
// tiny and structured-clone-safe: every payload is plain JSON (no functions,
// no class instances) so it survives `postMessage` unchanged in both
// directions. See docs/design note in the plan (Workstream B, "Extension
// design"): `ready/selectGraph/extractScript` <-> `init/graph/error`.

import type { MappedGraph } from "./mapGraph.js";

/** Version/container info shown as an info line for glTF 2.1 assets. */
export type AssetInfo = {
  assetVersion?: string;
  minVersion?: string;
  containerKind: "glb" | "gltf";
  /** GLB container version (2 or 3); undefined for .gltf JSON. */
  glbVersion?: 2 | 3;
  /** True when asset.version or asset.minVersion is >= 2.1. */
  is21: boolean;
};

export type AssetDiagnostic = {
  source: "gltf21" | "pointers";
  severity: "error" | "warning";
  code: string;
  message: string;
  graphIndex?: number;
  nodeIndex?: number;
  /** JSON pointer (gltf21) or graph-relative path (pointers). */
  path?: string;
};

/** Messages sent from the webview to the extension host. */
export type WebviewToExtensionMessage =
  | { type: "ready" }
  | { type: "selectGraph"; graphIndex: number }
  | { type: "extractScript"; graphIndex: number }
  // Posted once, the first time the webview actually paints a graph (either
  // the React Flow canvas once ELK positions are in, or the >2000-node
  // NodeListFallback list). Lets the extension host - and, via
  // gltfInteractivity._getRenderState, an e2e test - observe first paint
  // from outside the webview. "elk" = laid out via the normal
  // layout.worker.ts path; "fallback" = the worker path failed and
  // GraphView.tsx recovered via main-thread ELK, or NodeListFallback was
  // shown instead of the canvas. See interactivityEditor.ts's
  // getLastRenderState().
  | { type: "rendered"; nodeCount: number; layout: "elk" | "fallback" };

/** Messages sent from the extension host to the webview. */
export type ExtensionToWebviewMessage =
  | {
      type: "init";
      fileName: string;
      graphCount: number;
      selectedGraphIndex: number;
      graph: MappedGraph | null;
      info?: AssetInfo;
      diagnostics?: AssetDiagnostic[];
      /** Set when mapping the KHR_interactivity extension itself failed. */
      error?: string;
    }
  | { type: "graph"; graphIndex: number; graph: MappedGraph }
  | { type: "error"; message: string };
