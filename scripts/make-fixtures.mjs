#!/usr/bin/env node
// Regenerates fixtures/*.json from the monorepo's vendored KHR_interactivity
// test-asset corpus (glTF-Test-Assets-Interactivity, checked out as a git
// submodule under ../gltf-interactivity/external). Each fixture is the raw
// `graphs[0]` object of one GLB's KHR_interactivity extension - exactly the
// shape mapGraph() consumes. The JSON files are committed so `pnpm test`
// never needs the monorepo/corpus present.
//
// Usage: node scripts/make-fixtures.mjs

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");
const monorepoRoot = path.resolve(repoRoot, "..", "gltf-interactivity");
const corpusRoot = path.join(monorepoRoot, "external", "glTF-Test-Assets-Interactivity", "Tests", "Interactivity");

const SOURCES = [
  { name: "flow-doN", glb: path.join(corpusRoot, "flow", "doN", "glTF-Binary", "doN.glb") },
  {
    name: "event-send_and_receive",
    glb: path.join(corpusRoot, "event", "send_and_receive", "glTF-Binary", "send_and_receive.glb")
  },
  {
    name: "pointer-set_and_get",
    glb: path.join(corpusRoot, "pointer", "set_and_get", "glTF-Binary", "set_and_get.glb")
  }
];

const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;

function extractGltfJson(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC) {
    throw new Error("not a GLB file");
  }
  let offset = 12;
  while (offset < bytes.byteLength) {
    const chunkLength = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    const chunkStart = offset + 8;
    if (chunkType === CHUNK_JSON) {
      const text = new TextDecoder().decode(bytes.subarray(chunkStart, chunkStart + chunkLength));
      return JSON.parse(text);
    }
    offset = chunkStart + chunkLength;
  }
  throw new Error("no JSON chunk found");
}

let wrote = 0;
let skipped = 0;
for (const source of SOURCES) {
  if (!existsSync(source.glb)) {
    console.warn(`SKIP ${source.name}: ${source.glb} not found (corpus not checked out)`);
    skipped += 1;
    continue;
  }
  const bytes = new Uint8Array(readFileSync(source.glb));
  const json = extractGltfJson(bytes);
  const extension = json.extensions?.KHR_interactivity;
  if (!extension) {
    console.warn(`SKIP ${source.name}: no KHR_interactivity extension`);
    skipped += 1;
    continue;
  }
  const graphIndex = extension.graph ?? 0;
  const graph = extension.graphs[graphIndex];
  const outPath = path.join(repoRoot, "fixtures", `${source.name}.json`);
  writeFileSync(outPath, JSON.stringify(graph, null, 2) + "\n");
  console.log(`wrote fixtures/${source.name}.json (${graph.nodes.length} nodes)`);
  wrote += 1;
}

console.log(`done: ${wrote} written, ${skipped} skipped`);
if (wrote === 0) {
  process.exitCode = 1;
}
