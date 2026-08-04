// Smoke test: verify the four vendored @gltfi/* tarball dependencies import
// cleanly and their headline exports are present. Run with:
//   node scripts/smoke-vendor.mjs
import * as kernel from "@gltfi/kernel";
import * as ir from "@gltfi/ir";
import * as gltf from "@gltfi/gltf";
import * as emitTs from "@gltfi/emit-ts";

const checks = [
  ["@gltfi/kernel", "getOpSpec", typeof kernel.getOpSpec === "function"],
  ["@gltfi/kernel", "OP_REGISTRY", kernel.OP_REGISTRY instanceof Map && kernel.OP_REGISTRY.size > 0],
  ["@gltfi/ir", "importGraph", typeof ir.importGraph === "function"],
  ["@gltfi/gltf", "loadGltf", typeof gltf.loadGltf === "function"],
  ["@gltfi/gltf", "parseContainer", typeof gltf.parseContainer === "function"],
  ["@gltfi/emit-ts", "emitModule", typeof emitTs.emitModule === "function"]
];

let ok = true;
for (const [pkg, name, pass] of checks) {
  console.log(`${pass ? "OK  " : "FAIL"} ${pkg}.${name}`);
  if (!pass) ok = false;
}

console.log(`OP_REGISTRY size: ${kernel.OP_REGISTRY.size}`);
const spec = kernel.getOpSpec("flow/doN");
console.log("getOpSpec('flow/doN'):", JSON.stringify(spec));

if (!ok) {
  console.error("SMOKE TEST FAILED");
  process.exit(1);
}
console.log("SMOKE TEST PASSED");
