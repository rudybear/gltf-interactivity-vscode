#!/usr/bin/env node
// Derives the glTF 2.1 + KHR_interactivity fixtures that aren't copied
// verbatim from the monorepo (conformance/gltf21 and fixtures/gltf-2.1):
//   fixtures/gltf-2.1/animation_visible.v3.glb   GLBv3 container of animation_visible.glb
//   fixtures/gltf-2.1/animation_visible.gltf     the same asset as JSON with a base64 buffer
// Usage: node scripts/make-gltf21-fixtures.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { parseContainer, writeContainer, getBufferBytes } from "@gltfi/gltf";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "gltf-2.1");
const src = readFileSync(path.join(dir, "animation_visible.glb"));
const c = parseContainer(new Uint8Array(src));

// GLBv3: same chunks, header version 3 (plain encoding, padding preserved).
c.glbVersion = 3;
writeFileSync(path.join(dir, "animation_visible.v3.glb"), writeContainer(c));

// .gltf: inline the BIN chunk as a data URI.
const c2 = parseContainer(new Uint8Array(src));
const json = structuredClone(c2.json);
const bin = getBufferBytes(c2, 0);
if (bin) json.buffers[0] = { ...json.buffers[0], uri: "data:application/octet-stream;base64," + Buffer.from(bin).toString("base64") };
writeFileSync(path.join(dir, "animation_visible.gltf"), JSON.stringify(json, null, 2));
