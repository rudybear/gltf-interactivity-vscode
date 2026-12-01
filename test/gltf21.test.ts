import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseInteractivityAsset } from "../src/extension/gltfInteractivity.js";
import { extractScriptText } from "../src/extension/extractCore.js";
import { mapGraph } from "../src/common/mapGraph.js";

const dir = path.resolve(__dirname, "..", "fixtures", "gltf-2.1");
const load = (f: string) => new Uint8Array(readFileSync(path.join(dir, f)));

describe("glTF 2.1 assets", () => {
  it("GLBv3 container with a KHR_interactivity graph: graph view + extract", () => {
    const parsed = parseInteractivityAsset(load("animation_visible.v3.glb"));
    expect(parsed.parseError).toBeUndefined();
    expect(parsed.info.glbVersion).toBe(3);
    expect(parsed.info.containerKind).toBe("glb");
    expect(parsed.info.is21).toBe(true);
    expect(parsed.graphs.length).toBeGreaterThan(0);
    const mapped = mapGraph(parsed.graphs[0]!, 0);
    expect(mapped.nodeCount).toBeGreaterThan(0);
    const text = extractScriptText(load("animation_visible.v3.glb"), "file:///x.glb", 0);
    expect(text).toContain("Extracted from");
    expect(text.length).toBeGreaterThan(200);
    // Identical graph to the GLBv2 original.
    expect(parsed.graphs).toEqual(parseInteractivityAsset(load("animation_visible.glb")).graphs);
  });

  it("GLBv2 with 2.1 JSON reports container v2 + 2.1 info", () => {
    const parsed = parseInteractivityAsset(load("animation_visible.glb"));
    expect(parsed.info).toMatchObject({ glbVersion: 2, is21: true, minVersion: "2.1" });
  });

  it("2.1 .gltf opens and extracts, uses node visible pointer", () => {
    const parsed = parseInteractivityAsset(load("animation_visible.gltf"));
    expect(parsed.parseError).toBeUndefined();
    expect(parsed.info).toMatchObject({ containerKind: "gltf", is21: true });
    expect(parsed.info.glbVersion).toBeUndefined();
    expect(JSON.stringify(parsed.graphs)).toContain("/nodes/[nodeIndex]/visible");
    expect(() => extractScriptText(load("animation_visible.gltf"), "file:///x.gltf", 0)).not.toThrow();
    // No pointer diagnostics for a correctly gated asset. (The monorepo's
    // conformance asset itself carries G21031/G21038 validateGltf21 errors for
    // `files` entries lacking mimeType; those are surfaced, not asserted away.)
    expect(parsed.diagnostics.filter((d) => d.source === "pointers")).toEqual([]);
  });

  it("surfaces GV170 for gated pointers when minVersion < 2.1", () => {
    const gated = parseInteractivityAsset(load("animation_visible_gated.glb"));
    expect(gated.diagnostics.some((d) => d.code === "GV170" && d.source === "pointers")).toBe(true);
    const ok = parseInteractivityAsset(load("animation_visible.glb"));
    expect(ok.diagnostics.some((d) => d.code === "GV170")).toBe(false);
  });

  it("surfaces validateGltf21 diagnostics", () => {
    const parsed = parseInteractivityAsset(load("visible-no-minversion.gltf"));
    expect(parsed.diagnostics.some((d) => d.source === "gltf21")).toBe(true);
  });

  it("plain GLBv3 without interactivity yields no graphs and no error", () => {
    const parsed = parseInteractivityAsset(load("glbv3-basic.glb"));
    expect(parsed.parseError).toBeUndefined();
    expect(parsed.graphs).toEqual([]);
    expect(parsed.info.glbVersion).toBe(3);
  });

  it("garbage input reports parseError", () => {
    expect(parseInteractivityAsset(new Uint8Array([1, 2, 3])).parseError).toBeTruthy();
  });

  it("fixtures exist", () => {
    expect(existsSync(path.join(dir, "manifest.json"))).toBe(true);
  });
});
