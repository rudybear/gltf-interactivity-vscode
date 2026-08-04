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

// Workaround (bug-fix note, found while regression-testing the blank-panel
// fix in scripts/webview-repro.mjs - a REAL headless-browser Worker, unlike
// vitest's Node-only test/elkLayout.test.ts, is what surfaced this): elkjs's
// internal lib/elk-worker.js self-registers as its OWN standalone Worker's
// message handler whenever `typeof document === "undefined" && typeof self
// !== "undefined"` - the exact environment a real dedicated Worker global
// scope has. elk.bundled.js's ElkConstructor lazily `require()`s that same
// file (the first time `new ElkConstructor()` runs, below) to get a
// synchronous same-thread "FakeWorker" class - Node hits the SAME require()
// too, but Node has no global `self`, so it correctly takes the
// "export {Worker: FakeWorker} for require()" branch instead (that's why
// test/elkLayout.test.ts, which imports elk.bundled.js directly in Node,
// never saw this). Here, bundled together with the rest of this file into a
// script that's already running as its OWN dedicated Worker (see
// esbuild.mjs's `workerConfig`), elk-worker.js's self-registration branch
// wins by mistake: it never exports `{Worker: FakeWorker}`, so
// `new ElkConstructor()` throws "... is not a constructor". A dummy
// `document` global - elk-worker.js's ONLY signal for "am I a standalone
// worker script" - makes it take the correct branch instead, matching what
// Node already does implicitly. (Grepped elkjs's whole `lib/` tree for other
// `document` reads: the only other one is an IE-only `navigator.userAgent`
// branch that never evaluates on Chromium, so this stub is safe.)
(self as unknown as { document?: unknown }).document ??= {};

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
