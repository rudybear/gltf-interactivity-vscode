// Small host-side helpers over @gltfi/gltf's parseContainer for pulling the
// KHR_interactivity extension's graph list out of a parsed glTF/GLB
// document. Deliberately tiny (mirrors packages/cli/src/util.ts's
// extractGraph in the monorepo, which isn't part of @gltfi/gltf's public
// surface) - never throws, since a document that opens in this read-only
// viewer with zero or malformed graphs should still render as "no graphs"
// rather than fail the whole editor.

import { parseContainer, tryParseVersion, validateGltf21, type GltfJson } from "@gltfi/gltf";
import { validateGraphPointers } from "@gltfi/kernel";
import type { InteractivityGraph } from "../common/mapGraph.js";
import type { AssetDiagnostic, AssetInfo } from "../common/protocol.js";

export type ParsedInteractivityAsset = {
  json: GltfJson;
  graphs: InteractivityGraph[];
  /** `extensions.KHR_interactivity.graph` selector, defaulting to 0. */
  selectedGraphIndex: number;
  /** Set when the container failed to parse at all (invalid GLB/JSON). */
  parseError?: string;
  /** Version info for the asset (glTF 2.1 awareness). */
  info: AssetInfo;
  /** validateGltf21 + validateGraphPointers diagnostics (never throws). */
  diagnostics: AssetDiagnostic[];
};

export function parseInteractivityAsset(bytes: Uint8Array): ParsedInteractivityAsset {
  try {
    const container = parseContainer(bytes);
    const json = container.json as GltfJson;
    const ext = (json.extensions as { KHR_interactivity?: { graphs?: InteractivityGraph[]; graph?: number } } | undefined)
      ?.KHR_interactivity;
    const graphs = Array.isArray(ext?.graphs) ? ext.graphs : [];
    const selectedGraphIndex = typeof ext?.graph === "number" && ext.graph >= 0 && ext.graph < graphs.length ? ext.graph : 0;
    const info: AssetInfo = {
      assetVersion: typeof json.asset?.version === "string" ? json.asset.version : undefined,
      minVersion: typeof (json.asset as { minVersion?: unknown })?.minVersion === "string" ? (json.asset as unknown as { minVersion: string }).minVersion : undefined,
      containerKind: container.kind,
      glbVersion: container.kind === "glb" ? (container.glbVersion ?? 2) : undefined,
      is21: isGltf21(json)
    };
    return { json, graphs, selectedGraphIndex, info, diagnostics: collectDiagnostics(container, json, graphs) };
  } catch (err) {
    return {
      json: { asset: { version: "2.0" } },
      graphs: [],
      selectedGraphIndex: 0,
      info: { containerKind: "gltf", is21: false },
      diagnostics: [],
      parseError: err instanceof Error ? err.message : String(err)
    };
  }
}

function isGltf21(json: GltfJson): boolean {
  const a = json.asset as { version?: unknown; minVersion?: unknown } | undefined;
  for (const v of [a?.version, a?.minVersion]) {
    const parsed = tryParseVersion(v);
    if (parsed && (parsed.major > 2 || (parsed.major === 2 && parsed.minor >= 1))) return true;
  }
  return false;
}

function collectDiagnostics(container: Parameters<typeof validateGltf21>[1], json: GltfJson, graphs: InteractivityGraph[]): AssetDiagnostic[] {
  const out: AssetDiagnostic[] = [];
  try {
    for (const d of validateGltf21(json, container)) {
      out.push({ source: "gltf21", severity: d.severity, code: d.code, message: d.message, path: d.pointer });
    }
  } catch (err) {
    out.push({ source: "gltf21", severity: "warning", code: "VSC001", message: `glTF 2.1 validation failed: ${err instanceof Error ? err.message : String(err)}` });
  }
  graphs.forEach((graph, graphIndex) => {
    try {
      for (const d of validateGraphPointers(graph, json, graphIndex)) {
        out.push({
          source: "pointers",
          severity: d.severity === "error" ? "error" : "warning",
          code: d.code,
          message: d.message,
          graphIndex,
          nodeIndex: d.nodeIndex,
          path: d.path
        });
      }
    } catch {
      // Best-effort: a malformed graph must never break the viewer.
    }
  });
  return out;
}
