#!/usr/bin/env node
// Two-target esbuild build (see plan, Workstream B, "Extension design"):
//   - extension host: CJS, Node platform, `vscode` external (VS Code injects
//     it into the extension host's module loader - it isn't resolvable/
//     bundlable), output dist/extension.cjs (package.json's "main").
//   - webview: IIFE, browser platform, fully self-contained (no externals -
//     the webview has no module loader beyond the plain <script> tag), output
//     dist/webview.js.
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
  entryPoints: ["src/webview/main.ts"],
  bundle: true,
  platform: "browser",
  target: "es2022",
  format: "iife",
  outfile: "dist/webview.js",
  sourcemap: true,
  logLevel: "info"
};

if (watch) {
  const [extCtx, webCtx] = await Promise.all([context(extensionConfig), context(webviewConfig)]);
  await Promise.all([extCtx.watch(), webCtx.watch()]);
  console.log("esbuild: watching extension + webview...");
} else {
  await Promise.all([build(extensionConfig), build(webviewConfig)]);
}
