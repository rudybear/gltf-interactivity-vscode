#!/usr/bin/env node
// Three-target esbuild build (see plan, Workstream B, "Extension design"):
//   - extension host: CJS, Node platform, `vscode` external (VS Code injects
//     it into the extension host's module loader - it isn't resolvable/
//     bundlable), output dist/extension.cjs (package.json's "main").
//   - webview: IIFE, browser platform, fully self-contained (no externals -
//     the webview has no module loader beyond the plain <script> tag), React
//     + @xyflow/react (JSX via the automatic runtime), output dist/webview.js.
//     `.css` imports are loaded as raw text (not esbuild's own CSS bundling)
//     so they can be injected into a single nonce'd <style> tag at runtime
//     (see src/webview/main.tsx) - the strict CSP has no `style-src`
//     resource directive, only `'nonce-...'`.
//   - layout worker: IIFE, browser platform, its own bundle (dist/layout.worker.js)
//     since it's the only place elkjs's bundled solver is imported (see
//     src/webview/graph/layout.worker.ts) - keeping it out of dist/webview.js
//     keeps the main bundle light. Instantiated via `new Worker(uri)` from a
//     webview-local `dist/` resource URI (not a blob: URL), so CSP only needs
//     `worker-src ${webview.cspSource}`, not `worker-src blob:`.
//
// Usage: node esbuild.mjs [--watch]

import { build, context } from "esbuild";
import { rmSync } from "node:fs";

const watch = process.argv.includes("--watch");

rmSync(new URL("./dist", import.meta.url), { recursive: true, force: true });

const extensionConfig = {
  entryPoints: ["src/extension/extension.ts"],
  bundle: true,
  platform: "node",
  target: "node20",
  format: "cjs",
  outfile: "dist/extension.cjs",
  external: ["vscode"],
  sourcemap: true,
  logLevel: "info"
};

const webviewConfig = {
  entryPoints: ["src/webview/main.tsx"],
  bundle: true,
  platform: "browser",
  target: "es2022",
  format: "iife",
  outfile: "dist/webview.js",
  jsx: "automatic",
  loader: { ".css": "text" },
  sourcemap: true,
  minify: true,
  logLevel: "info"
};

const workerConfig = {
  entryPoints: ["src/webview/graph/layout.worker.ts"],
  bundle: true,
  platform: "browser",
  target: "es2022",
  format: "iife",
  outfile: "dist/layout.worker.js",
  sourcemap: true,
  minify: true,
  logLevel: "info"
};

if (watch) {
  const [extCtx, webCtx, workerCtx] = await Promise.all([context(extensionConfig), context(webviewConfig), context(workerConfig)]);
  await Promise.all([extCtx.watch(), webCtx.watch(), workerCtx.watch()]);
  console.log("esbuild: watching extension + webview + layout worker...");
} else {
  await Promise.all([build(extensionConfig), build(webviewConfig), build(workerConfig)]);
}
