// Main-thread ELK layout fallback. Normally ALL layout work happens off the
// UI thread in layout.worker.ts (see its header comment for the message
// contract and why elkjs's solver lives only there). This module is the
// graceful-degradation path (bug-fix note, see interactivityEditor.ts's
// buildHtml()): if graph/layoutEngine.ts can't get the worker running at
// all - historically because `new Worker(asWebviewUri(...))` threw a
// synchronous SecurityError (cross-origin classic-worker fetch), now fixed,
// but this covers any *other* reason a webview host might fail to construct
// or load the worker too - we run the exact same elkjs solver synchronously
// on the main thread instead of leaving the graph unrendered.
//
// Dynamically imported by layoutEngine.ts ONLY on that failure path (kept
// out of a static import here on purpose), so the common case - the worker
// path working, as it does in any reasonably current VS Code - never pays
// for bundling elkjs's solver into dist/webview.js on top of
// dist/layout.worker.js already having it.

import ElkConstructor from "elkjs/lib/elk.bundled.js";
import { extractPositions, type ElkGraph, type LayoutPositions } from "./elkLayout.js";

let elk: InstanceType<typeof ElkConstructor> | null = null;

/** Runs elkjs's `layout()` synchronously in this JS context (main thread) and returns extracted positions. */
export async function layoutOnMainThread(elkGraph: ElkGraph): Promise<LayoutPositions> {
  elk ??= new ElkConstructor();
  const result = await elk.layout(elkGraph);
  return extractPositions(result);
}
