// Web Worker entry: runs ELK layout off the UI thread. Built as its own
// esbuild target (dist/layout.worker.js, see esbuild.mjs) and instantiated
// by GraphView.tsx via `new Worker(workerUrl)`, where `workerUrl` is a
// webview-local `dist/layout.worker.js` resource URI handed down from the
// extension host (see src/extension/interactivityEditor.ts) - this keeps
// the strict CSP intact via `worker-src ${webview.cspSource}` instead of
// requiring `worker-src blob:`.
//
// This is the ONLY module that imports elkjs (the bundled, worker-free
// build - `elk.bundled.js` runs the layout algorithm synchronously in
// whatever JS context loads it, so no nested Worker/workerFactory is
// needed here). elkLayout.ts (imported for its pure, elkjs-free
// buildElkGraph/extractPositions helpers) is shared with the main bundle
// and the vitest test, but this file - and only this file - pulls in the
// actual solver.
//
// Message contract (plan, Workstream B / B3 #2): {graphIndex, elkGraph} -> {positions}.

import ElkConstructor from "elkjs/lib/elk.bundled.js";
import { extractPositions, type ElkGraph, type LayoutPositions } from "./elkLayout.js";

type LayoutRequest = { graphIndex: number; elkGraph: ElkGraph };
type LayoutResponse = { graphIndex: number; positions: LayoutPositions } | { graphIndex: number; error: string };

// Minimal ambient shape for the classic-Worker global scope this file
// bundles into (dist/layout.worker.js is a plain <script>-loaded worker,
// not a module worker). Declared locally rather than adding the "webworker"
// lib to tsconfig, which would collide with the "DOM" lib the rest of the
// webview source needs (Window/WorkerGlobalScope declare overlapping but
// incompatible globals - see e.g. microsoft/TypeScript#20595).
declare const self: {
  postMessage(message: LayoutResponse): void;
  addEventListener(type: "message", listener: (event: MessageEvent<LayoutRequest>) => void): void;
};

const elk = new ElkConstructor();

self.addEventListener("message", (event: MessageEvent<LayoutRequest>) => {
  const { graphIndex, elkGraph } = event.data;
  elk
    .layout(elkGraph)
    .then((result) => {
      self.postMessage({ graphIndex, positions: extractPositions(result) });
    })
    .catch((err: unknown) => {
      self.postMessage({ graphIndex, error: err instanceof Error ? err.message : String(err) });
    });
});
