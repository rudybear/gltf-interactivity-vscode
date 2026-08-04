// Webview entry point (B3 replaces the plain-DOM B2 list with React Flow -
// see App.tsx/graph/GraphView.tsx). Injects @xyflow/react's base stylesheet
// plus our own CSS as a single nonce'd <style> tag (both imported as raw
// text via esbuild's `.css` -> "text" loader, see esbuild.mjs) rather than a
// <link>, keeping the strict CSP's `style-src 'nonce-...'` directive
// sufficient without adding a resource-fetch directive just for CSS.

import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { ErrorBoundary } from "./ErrorBoundary.js";
import type { WebviewToExtensionMessage } from "../common/protocol.js";
import xyflowStyles from "@xyflow/react/dist/style.css";
import appStyles from "./app.css";
import graphStyles from "./graph/graph.css";

declare function acquireVsCodeApi(): {
  postMessage(message: WebviewToExtensionMessage): void;
  setState(state: unknown): void;
  getState(): unknown;
};

declare global {
  interface Window {
    /** Webview-local `dist/layout.worker.js` resource URI, injected by interactivityEditor.ts's buildHtml(). */
    __GLTFI_WORKER_URL__?: string;
  }
}

function injectStyles(): void {
  const nonce = (document.currentScript as HTMLScriptElement | null)?.nonce;
  const style = document.createElement("style");
  if (nonce) style.nonce = nonce;
  style.textContent = `${xyflowStyles}\n${appStyles}\n${graphStyles}`;
  document.head.appendChild(style);
}

// Renders a plain-DOM fatal-error banner, bypassing React entirely - the
// outermost belt-and-suspenders layer (bug-fix note, see
// interactivityEditor.ts's buildHtml() and ErrorBoundary.tsx): for anything
// that fails BEFORE React can even start (acquireVsCodeApi() throwing, no
// "#root" element, createRoot()/render() itself throwing synchronously),
// <ErrorBoundary> can't help since it only catches errors inside the React
// tree it wraps. The panel must never be silently blank.
function renderFatalError(message: string): void {
  const rootEl = document.getElementById("root") ?? document.body;
  rootEl.textContent = "";
  const banner = document.createElement("div");
  banner.style.cssText =
    "margin:16px;padding:10px;border-radius:4px;background:#5a1d1d33;border:1px solid #be1100;" +
    "font-family:sans-serif;font-size:13px;white-space:pre-wrap;color:inherit;";
  banner.textContent = `glTF Interactivity Graph failed to start: ${message}`;
  rootEl.appendChild(banner);
}

function bootstrap(): void {
  injectStyles();
  const vscode = acquireVsCodeApi();
  const rootEl = document.getElementById("root");
  if (!rootEl) {
    throw new Error('missing "#root" element');
  }
  const root = createRoot(rootEl);
  root.render(
    <ErrorBoundary>
      <App postMessage={(message) => vscode.postMessage(message)} workerUrl={window.__GLTFI_WORKER_URL__ ?? ""} />
    </ErrorBoundary>
  );
}

try {
  bootstrap();
} catch (err) {
  renderFatalError(err instanceof Error ? err.message : String(err));
  // eslint-disable-next-line no-console
  console.error("glTF Interactivity Graph: fatal bootstrap error", err);
}
