// Webview entry point (B3 replaces the plain-DOM B2 list with React Flow -
// see App.tsx/graph/GraphView.tsx). Injects @xyflow/react's base stylesheet
// plus our own CSS as a single nonce'd <style> tag (both imported as raw
// text via esbuild's `.css` -> "text" loader, see esbuild.mjs) rather than a
// <link>, keeping the strict CSP's `style-src 'nonce-...'` directive
// sufficient without adding a resource-fetch directive just for CSS.

import { createRoot } from "react-dom/client";
import { App } from "./App.js";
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

injectStyles();

const vscode = acquireVsCodeApi();
const rootEl = document.getElementById("root");
if (rootEl) {
  const root = createRoot(rootEl);
  root.render(<App postMessage={(message) => vscode.postMessage(message)} workerUrl={window.__GLTFI_WORKER_URL__ ?? ""} />);
}
