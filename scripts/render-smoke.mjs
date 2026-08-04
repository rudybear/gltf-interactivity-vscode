// CSP-hygiene smoke test for the built webview bundles. Loads dist/webview.js
// (and dist/layout.worker.js) source text and asserts they never trigger
// live (i.e. reaching beyond this webview's own local `dist/` resources)
// network activity: no XMLHttpRequest/WebSocket/importScripts/
// dynamically-inserted <script src="http...">, etc. Everything the webview
// needs (React, @xyflow/react, elkjs) is esbuild-bundled in, matching the
// strict all-local CSP in src/extension/interactivityEditor.ts
// (`default-src 'none'`, nonce'd script/style, `connect-src`/`worker-src`
// scoped to the webview's own local resource origin / `blob:`).
//
// `fetch(` is deliberately NOT in the banned-pattern list below (it used to
// be): GraphView's layout engine (src/webview/graph/layoutEngine.ts)
// legitimately `fetch()`s dist/layout.worker.js's own source text from its
// webview-local resource URI, as part of the bug fix that loads the ELK
// layout worker via a same-origin Blob instead of `new Worker(asWebviewUri
// (...))` directly (the latter throws a cross-origin SecurityError in real
// VS Code webviews - see interactivityEditor.ts's buildHtml()). The CSP's
// `connect-src ${webview.cspSource}` is the actual enforcement boundary for
// that fetch staying local now, not this bundle-source grep - a `fetch(` to
// some *other*, non-local URL would still be caught by the http(s):// scan
// below, since it'd need a literal URL string this bundle doesn't otherwise
// contain.
//
// A plain "must contain zero http(s):// substrings" check is NOT what this
// asserts: React's minified error-decoder link
// (https://reactjs.org/docs/error-decoder.html, shown only inside thrown
// Error messages, never fetched), @xyflow/react's attribution/doc links, and
// the SVG/XML/XLink W3C namespace URIs (http://www.w3.org/2000/svg etc. -
// required by createElementNS/setAttributeNS for every <svg>/<path> React
// Flow renders; these are inert string constants, not URLs ever
// dereferenced) are unavoidable, harmless string literals baked into any
// React+SVG bundle. Those are allow-listed below; anything else matching
// http(s):// - and any occurrence of a live-network-capable API - fails the
// smoke test.
//
// Run with: node scripts/render-smoke.mjs

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(here, "..", "dist");

const NETWORK_API_PATTERNS = [
  /\bXMLHttpRequest\b/,
  /\bWebSocket\s*\(/,
  /\bEventSource\s*\(/,
  /\bimportScripts\s*\(/,
  /navigator\.sendBeacon/,
  /<\s*script[^>]*\ssrc\s*=/i,
  /<\s*link[^>]*\shref\s*=\s*["']https?:/i
];

// Inert string constants that legitimately contain "http(s)://" but are
// never used to fetch/load a resource - see header comment.
const ALLOWED_URL_PREFIXES = [
  "http://www.w3.org/", // SVG/XML/XLink/MathML namespace URIs (createElementNS/setAttributeNS)
  "https://reactjs.org/", // React's error-decoder link, embedded in thrown Error text only
  "https://reactflow.dev", // @xyflow/react doc/attribution links (rendered as plain text/removed via .react-flow__attribution{display:none})
  "http://www.eclipse.org/elk/", // elkjs: EMF Ecore metamodel namespace URIs for its internal ELK Graph model, never fetched
  "http:///org/eclipse/emf/", // elkjs: same (Ecore's own "extended metadata" annotation namespace, note the malformed triple-slash - it's a literal id string, not a real URL)
  "http://www.eclipse.org/emf/" // elkjs: Ecore/XMLType core metamodel namespace URIs
];

function checkFile(fileName) {
  const filePath = path.join(distDir, fileName);
  const source = readFileSync(filePath, "utf8");
  const problems = [];

  for (const pattern of NETWORK_API_PATTERNS) {
    if (pattern.test(source)) {
      problems.push(`live-network API pattern found: ${pattern}`);
    }
  }

  const urls = source.match(/https?:\/\/[a-zA-Z0-9./_-]+/g) ?? [];
  const unexpected = [...new Set(urls)].filter((url) => !ALLOWED_URL_PREFIXES.some((prefix) => url.startsWith(prefix)));
  if (unexpected.length > 0) {
    problems.push(`unexpected http(s):// reference(s): ${unexpected.join(", ")}`);
  }

  return { fileName, size: source.length, urlCount: urls.length, problems };
}

const targets = ["webview.js", "layout.worker.js"];
let ok = true;
for (const fileName of targets) {
  const result = checkFile(fileName);
  if (result.problems.length === 0) {
    console.log(`OK   ${fileName} (${result.size} bytes, ${result.urlCount} allow-listed http(s) literal(s), no live-network APIs)`);
  } else {
    ok = false;
    console.log(`FAIL ${fileName}`);
    for (const problem of result.problems) console.log(`       - ${problem}`);
  }
}

if (!ok) {
  console.error("\nrender-smoke: FAILED");
  process.exit(1);
}
console.log("\nrender-smoke: all bundles are CSP-hygienic (no live network references).");
