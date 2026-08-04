// Small host-side helpers over @gltfi/gltf's parseContainer for pulling the
// KHR_interactivity extension's graph list out of a parsed glTF/GLB
// document. Deliberately tiny (mirrors packages/cli/src/util.ts's
// extractGraph in the monorepo, which isn't part of @gltfi/gltf's public
// surface) - never throws, since a document that opens in this read-only
// viewer with zero or malformed graphs should still render as "no graphs"
// rather than fail the whole editor.

import { parseContainer, type GltfJson } from "@gltfi/gltf";
import type { InteractivityGraph } from "../common/mapGraph.js";

export type ParsedInteractivityAsset = {
  json: GltfJson;
  graphs: InteractivityGraph[];
  /** `extensions.KHR_interactivity.graph` selector, defaulting to 0. */
  selectedGraphIndex: number;
  /** Set when the container failed to parse at all (invalid GLB/JSON). */
  parseError?: string;
};

export function parseInteractivityAsset(bytes: Uint8Array): ParsedInteractivityAsset {
  try {
    const container = parseContainer(bytes);
    const json = container.json as GltfJson;
    const ext = (json.extensions as { KHR_interactivity?: { graphs?: InteractivityGraph[]; graph?: number } } | undefined)
      ?.KHR_interactivity;
    const graphs = Array.isArray(ext?.graphs) ? ext.graphs : [];
    const selectedGraphIndex = typeof ext?.graph === "number" && ext.graph >= 0 && ext.graph < graphs.length ? ext.graph : 0;
    return { json, graphs, selectedGraphIndex };
  } catch (err) {
    return {
      json: { asset: { version: "2.0" } },
      graphs: [],
      selectedGraphIndex: 0,
      parseError: err instanceof Error ? err.message : String(err)
    };
  }
}
