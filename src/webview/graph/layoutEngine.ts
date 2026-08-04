// Owns the ELK layout worker's lifecycle for one mounted GraphView (bug-fix
// note, see interactivityEditor.ts's buildHtml() and elkFallback.ts):
//   - primary path: fetch the worker source from its webview-local resource
//     URI, wrap it in a same-origin Blob, and run it as a classic Worker
//     constructed from `URL.createObjectURL(blob)`. A plain `new
//     Worker(asWebviewUri(...))` throws a synchronous SecurityError in real
//     VS Code webviews - confirmed against a live installed VSIX - because a
//     classic worker's script fetch runs in CORS mode "same-origin" and the
//     webview document's origin is never same-origin with the
//     `vscode-resource.vscode-cdn.net` origin `asWebviewUri` hands out, even
//     though CSP's worker-src was perfectly happy to allow it. A plain
//     fetch() (unlike Worker()'s internal fetch) follows normal CORS rules
//     instead, and VS Code's vscode-resource host answers with a permissive
//     Access-Control-Allow-Origin, so it succeeds where the direct
//     `new Worker(url)` never could.
//   - fallback path: if the fetch/Blob/Worker construction fails for ANY
//     reason (older webview host, CSP misconfigured some other way, worker
//     script fails to parse, etc.) - or the worker throws at runtime after
//     construction - fall back to running elkFallback.ts's synchronous
//     main-thread ELK solver instead of leaving the graph permanently
//     unrendered. The graph must never render blank.
//
// One LayoutEngine per mounted GraphView (see GraphView.tsx); disposed on
// unmount/re-mount.

import type { ElkGraph, LayoutPositions } from "./elkLayout.js";

export type LayoutEngineMode = "elk" | "fallback";

type LayoutResponse = { graphIndex: number; positions: LayoutPositions } | { graphIndex: number; error: string };

export type LayoutEngineCallbacks = {
  onResult: (graphIndex: number, positions: LayoutPositions) => void;
  onError: (graphIndex: number, message: string) => void;
  /** Fired once, the moment the engine downgrades from "elk" (worker) to "fallback" (main thread). */
  onModeChange?: (mode: LayoutEngineMode) => void;
};

export class LayoutEngine {
  private mode: LayoutEngineMode = "elk";
  private worker: Worker | null = null;
  private blobUrl: string | null = null;
  private disposed = false;
  private lastRequest: { graphIndex: number; elkGraph: ElkGraph } | null = null;
  private readonly starting: Promise<void>;

  constructor(
    private readonly workerUrl: string,
    private readonly callbacks: LayoutEngineCallbacks
  ) {
    this.starting = this.startWorker();
  }

  private async startWorker(): Promise<void> {
    try {
      const response = await fetch(this.workerUrl);
      if (!response.ok) {
        throw new Error(`fetch ${this.workerUrl} -> HTTP ${response.status}`);
      }
      const source = await response.text();
      const blobUrl = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
      this.blobUrl = blobUrl;
      const worker = new Worker(blobUrl);
      worker.onmessage = (event: MessageEvent<LayoutResponse>) => this.handleWorkerMessage(event.data);
      worker.onerror = (event: ErrorEvent) => this.downgradeToFallback(event.message || "layout worker runtime error");
      if (this.disposed) {
        worker.terminate();
        return;
      }
      this.worker = worker;
    } catch (err) {
      this.downgradeToFallback(err instanceof Error ? err.message : String(err));
    }
  }

  private handleWorkerMessage(message: LayoutResponse): void {
    if (this.disposed) return;
    if ("error" in message) {
      this.callbacks.onError(message.graphIndex, message.error);
      return;
    }
    this.callbacks.onResult(message.graphIndex, message.positions);
  }

  private downgradeToFallback(reason: string): void {
    if (this.disposed || this.mode === "fallback") return;
    // eslint-disable-next-line no-console
    console.warn(
      `glTF Interactivity Graph: ELK layout worker unavailable (${reason}); falling back to main-thread layout.`
    );
    this.mode = "fallback";
    this.worker?.terminate();
    this.worker = null;
    this.callbacks.onModeChange?.("fallback");
    if (this.lastRequest) {
      const { graphIndex, elkGraph } = this.lastRequest;
      void this.runFallback(graphIndex, elkGraph);
    }
  }

  private async runFallback(graphIndex: number, elkGraph: ElkGraph): Promise<void> {
    try {
      // Dynamic import so elkjs's solver only ever lands in a loaded chunk
      // when the worker path has actually failed - see elkFallback.ts.
      const { layoutOnMainThread } = await import("./elkFallback.js");
      const positions = await layoutOnMainThread(elkGraph);
      if (this.disposed) return;
      this.callbacks.onResult(graphIndex, positions);
    } catch (err) {
      if (this.disposed) return;
      this.callbacks.onError(graphIndex, err instanceof Error ? err.message : String(err));
    }
  }

  /** Requests layout for one graph. Safe to call before the worker has finished starting. */
  requestLayout(graphIndex: number, elkGraph: ElkGraph): void {
    this.lastRequest = { graphIndex, elkGraph };
    if (this.mode === "fallback") {
      void this.runFallback(graphIndex, elkGraph);
      return;
    }
    if (this.worker) {
      this.worker.postMessage({ graphIndex, elkGraph });
      return;
    }
    void this.starting.then(() => {
      if (this.disposed) return;
      if (this.mode === "fallback") {
        void this.runFallback(graphIndex, elkGraph);
        return;
      }
      this.worker?.postMessage({ graphIndex, elkGraph });
    });
  }

  getMode(): LayoutEngineMode {
    return this.mode;
  }

  dispose(): void {
    this.disposed = true;
    this.worker?.terminate();
    this.worker = null;
    if (this.blobUrl) {
      URL.revokeObjectURL(this.blobUrl);
      this.blobUrl = null;
    }
  }
}
