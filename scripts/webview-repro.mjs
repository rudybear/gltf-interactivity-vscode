#!/usr/bin/env node
// Headless regression harness for the "blank panel" bug: opening a
// KHR_interactivity .glb via "Open With -> glTF Interactivity Graph" showed
// a completely blank webview.
//
// CONFIRMED root cause (from the real installed VSIX's webview devtools
// console, not just theorized): src/webview/graph/GraphView.tsx used to
// construct the ELK layout worker as `new Worker(workerUrl)` where
// `workerUrl` is a webview-local `asWebviewUri(dist/layout.worker.js)`
// resource URI. A classic Worker's script fetch runs in CORS mode
// "same-origin", and a VS Code webview's document origin
// (`vscode-webview://<uuid>`) is NEVER same-origin with the
// `https://<uuid>.vscode-resource.vscode-cdn.net` origin `asWebviewUri`
// hands out - so the browser threw a synchronous SecurityError out of the
// `Worker()` constructor itself:
//
//   Uncaught SecurityError: Failed to construct 'Worker': Script at
//   'https://file+.vscode-resource.vscode-cdn.net/.../dist/layout.worker.js'
//   cannot be accessed from origin 'vscode-webview://<uuid>'.
//
// That threw synchronously inside GraphView's mount effect, uncaught ->
// React's render tree aborted before first paint -> permanently blank
// panel, with nothing about it visible to the user. The existing
// electron smoke test (test/e2e/extension.test.mjs) only asserted the
// custom-editor TAB opened - it never checked that the webview painted
// anything - so this shipped fully green.
//
// This script has two parts:
//
//   1. `demonstrateCrossOriginWorkerSecurityError()` - an isolated,
//      dist-independent reproduction of the *exact* browser mechanism
//      above (two localhost origins, `new Worker(<other-origin-url>)`),
//      confirming the SecurityError signature without needing to resurrect
//      the pre-fix bundle.
//   2. `runRegressionScenario()` (run twice: same-origin and cross-origin
//      page/worker topologies) - loads the REAL, currently-built
//      dist/webview.js + dist/layout.worker.js in a stub VS Code webview
//      harness page (stubbed acquireVsCodeApi, a real MappedGraph built via
//      src/common/mapGraph.ts from fixtures/flow-doN.json - the same shape
//      as a real KHR_interactivity GLB's graph, just already extracted to
//      JSON so this harness doesn't need a glTF parser or a copy of the
//      corpus) and asserts the webview actually renders: no console errors,
//      and a "rendered" protocol message (src/common/protocol.ts) with
//      nodeCount > 0 arrives. This is the same signal
//      test/e2e/extension.test.mjs now polls for via
//      "gltfInteractivity._getRenderState" - this script is the fast,
//      Electron-free way to exercise it, and doubles as regression coverage
//      if the worker-loading fix ever regresses.
//
// Usage: node scripts/webview-repro.mjs

import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import puppeteer from "puppeteer-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST_DIR = path.join(ROOT, "dist");

function resolveChrome() {
  const candidates = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"].filter(
    Boolean
  );
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(`No Chrome/Chromium binary found. Tried: ${candidates.join(", ")}. Set CHROME_PATH to an existing browser executable.`);
}

const MIME = { ".html": "text/html", ".js": "application/javascript", ".map": "application/json", ".json": "application/json" };

/** Minimal static file server. `corsAllowAll` mirrors VS Code's permissive vscode-resource host (see comment above). */
function serveDir(dir, { corsAllowAll = false, extraRoutes = {} } = {}) {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (corsAllowAll) res.setHeader("Access-Control-Allow-Origin", "*");
    if (url.pathname === "/favicon.ico") {
      // Harmless browser auto-request, unrelated to the bug under test -
      // avoid it polluting the console-error assertions below.
      res.statusCode = 204;
      res.end();
      return;
    }
    if (url.pathname in extraRoutes) {
      res.setHeader("Content-Type", "text/html");
      res.end(extraRoutes[url.pathname]);
      return;
    }
    const filePath = path.join(dir, decodeURIComponent(url.pathname));
    if (!filePath.startsWith(dir) || !existsSync(filePath)) {
      res.statusCode = 404;
      res.end("not found");
      return;
    }
    res.setHeader("Content-Type", MIME[path.extname(filePath)] ?? "application/octet-stream");
    res.end(readFileSync(filePath));
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

function closeServer(server) {
  return new Promise((resolve) => server.close(resolve));
}

/** Builds a real MappedGraph (src/common/mapGraph.ts) from fixtures/flow-doN.json - a real KHR_interactivity graph, structurally identical to what interactivityEditor.ts sends for any real .glb (e.g. the Ghost corpus asset). */
async function buildMappedGraph() {
  const outfile = path.join(mkdtempSync(path.join(tmpdir(), "gltfi-repro-")), "mapGraph.mjs");
  await build({
    entryPoints: [path.join(ROOT, "src/common/mapGraph.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile,
    logLevel: "silent"
  });
  const mod = await import(`file://${outfile}`);
  rmSync(path.dirname(outfile), { recursive: true, force: true });
  const fixture = JSON.parse(readFileSync(path.join(ROOT, "fixtures/flow-doN.json"), "utf8"));
  const graph = mod.mapGraph(fixture, 0);
  console.log(`  MappedGraph built from fixtures/flow-doN.json: ${graph.nodeCount} nodes, ${graph.edgeCount} edges.`);
  return graph;
}

/** Part 1: isolated confirmation of the exact browser mechanism, independent of our bundle. */
async function demonstrateCrossOriginWorkerSecurityError(browser) {
  console.log("\n=== 1. Isolated repro: new Worker(<cross-origin-url>) ===");
  const workerSrc = "self.onmessage = () => self.postMessage('ok');";
  const { server: pageServer, port: pagePort } = await serveDir(ROOT, {
    extraRoutes: { "/": "<!doctype html><html><body>repro page</body></html>" }
  });
  const { server: workerServer, port: workerPort } = await serveDir(ROOT, {
    corsAllowAll: true,
    extraRoutes: { "/w.js": workerSrc }
  });

  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${pagePort}/`, { waitUntil: "domcontentloaded" });
  const result = await page.evaluate(async (workerUrl) => {
    try {
      // eslint-disable-next-line no-new
      new Worker(workerUrl);
      return { threw: false };
    } catch (err) {
      return { threw: true, name: err.name, message: String(err.message ?? err) };
    }
  }, `http://127.0.0.1:${workerPort}/w.js`);
  await page.close();
  await closeServer(pageServer);
  await closeServer(workerServer);

  const ok = result.threw && result.name === "SecurityError" && /cannot be accessed from origin/.test(result.message);
  console.log(ok ? "  CONFIRMED:" : "  UNEXPECTED:", JSON.stringify(result));
  console.log(
    "  (this is the exact class of error the real installed VSIX threw for `new Worker(asWebviewUri(...))`;\n" +
      "   the fix - layoutEngine.ts - avoids it by fetching the worker source and constructing the Worker from a\n" +
      "   same-origin Blob URL instead.)"
  );
  return ok;
}

function harnessHtml(graph, workerUrl) {
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>webview-repro harness</title></head>
<body>
<div id="root">Loading graph...</div>
<script>
  window.__testMessages = [];
  window.__GLTFI_WORKER_URL__ = ${JSON.stringify(workerUrl)};
  function acquireVsCodeApi() {
    return {
      postMessage(message) {
        window.__testMessages.push(message);
        if (message && message.type === "ready") {
          // Emulate interactivityEditor.ts's "ready" -> init handler.
          window.postMessage({
            type: "init",
            fileName: "flow-doN.glb",
            graphCount: 1,
            selectedGraphIndex: 0,
            graph: ${JSON.stringify(graph)}
          }, "*");
        }
      },
      setState() {},
      getState() { return undefined; }
    };
  }
</script>
<script src="webview.js"></script>
</body></html>`;
}

/** Part 2: the real dist/webview.js + dist/layout.worker.js, in same-origin or cross-origin topology. */
async function runRegressionScenario(browser, graph, { crossOrigin }) {
  const label = crossOrigin ? "cross-origin (page vs. worker on different localhost ports)" : "same-origin";
  console.log(`\n=== 2. Regression scenario: ${label} ===`);

  const { server: pageServer, port: pagePort } = await serveDir(DIST_DIR, { corsAllowAll: true });
  let workerServer, workerPort;
  if (crossOrigin) {
    ({ server: workerServer, port: workerPort } = await serveDir(DIST_DIR, { corsAllowAll: true }));
  } else {
    workerServer = pageServer;
    workerPort = pagePort;
  }
  const workerOrigin = crossOrigin ? `http://127.0.0.1:${workerPort}` : "";
  const workerUrl = `${workerOrigin}/layout.worker.js`;

  // Serve the harness index.html from the SAME server as webview.js
  // (same-origin script tag, matching how VS Code always loads webview.js
  // and the page from the same buildHtml() document) - only the worker URL
  // varies between scenarios, matching the real bug's actual axis.
  const html = harnessHtml(graph, workerUrl);
  const { server: indexServer, port: indexPort } = await serveDir(DIST_DIR, {
    corsAllowAll: true,
    extraRoutes: { "/__harness__": html }
  });

  const page = await browser.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text().slice(0, 400));
  });
  page.on("pageerror", (err) => pageErrors.push(String(err).slice(0, 400)));

  await page.goto(`http://127.0.0.1:${indexPort}/__harness__`, { waitUntil: "domcontentloaded" });

  let renderedMessage = null;
  let rootIsBlank = true;
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    renderedMessage = await page.evaluate(
      () => (window.__testMessages || []).find((m) => m && m.type === "rendered") ?? null
    );
    if (renderedMessage) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  const rootHtml = await page.evaluate(() => document.getElementById("root")?.innerHTML ?? "");
  rootIsBlank = !rootHtml || rootHtml.trim() === "Loading graph..." || rootHtml.trim() === "";

  await page.close();
  await closeServer(indexServer);
  if (indexServer !== pageServer) await closeServer(pageServer);
  if (workerServer !== pageServer && workerServer !== indexServer) await closeServer(workerServer);

  const ok = Boolean(renderedMessage) && renderedMessage.nodeCount > 0 && consoleErrors.length === 0 && pageErrors.length === 0 && !rootIsBlank;
  console.log(`  rendered message: ${renderedMessage ? JSON.stringify(renderedMessage) : "(none received within 8s)"}`);
  console.log(`  root blank: ${rootIsBlank}`);
  console.log(`  console errors (${consoleErrors.length}): ${consoleErrors.slice(0, 3).join(" | ")}`);
  console.log(`  page errors (${pageErrors.length}): ${pageErrors.slice(0, 3).join(" | ")}`);
  console.log(ok ? "  PASS" : "  FAIL");
  return ok;
}

async function main() {
  console.log("webview-repro: rebuilding dist/ so the regression scenarios exercise the current source...");
  const built = spawnSync(process.execPath, ["esbuild.mjs"], { cwd: ROOT, stdio: "inherit" });
  if (built.status !== 0) throw new Error("node esbuild.mjs failed");

  const graph = await buildMappedGraph();

  const chrome = resolveChrome();
  console.log(`Using Chrome: ${chrome}`);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--window-size=1024,768"] });

  const results = [];
  results.push(["isolated cross-origin Worker() SecurityError", await demonstrateCrossOriginWorkerSecurityError(browser)]);
  results.push(["regression: same-origin", await runRegressionScenario(browser, graph, { crossOrigin: false })]);
  results.push(["regression: cross-origin", await runRegressionScenario(browser, graph, { crossOrigin: true })]);

  await browser.close();

  console.log("\n=== summary ===");
  let allOk = true;
  for (const [name, ok] of results) {
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
    if (!ok) allOk = false;
  }
  if (!allOk) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
