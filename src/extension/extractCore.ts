// vscode-free core of "Extract Script (beside)": asset bytes -> TypeScript
// preview text. Split out of extractScript.ts so it is unit-testable in vitest.

import { checkModule, importGraph, type Diagnostic } from "@gltfi/ir";
import { emitModule } from "@gltfi/emit-ts";
import { parseInteractivityAsset } from "./gltfInteractivity.js";

export function extractScriptText(bytes: Uint8Array, uriLabel: string, graphIndex = 0): string {
  const parsed = parseInteractivityAsset(bytes);
  if (parsed.parseError) {
    throw new Error(parsed.parseError);
  }
  const graph = parsed.graphs[graphIndex];
  if (!graph) {
    throw new Error(`No KHR_interactivity graph at index ${graphIndex} (asset has ${parsed.graphs.length}).`);
  }
  // importGraph's `Graph` type (from @gltfi/ir) is structurally identical to
  // our InteractivityGraph (see src/common/mapGraph.ts's header comment).
  const { module, diagnostics: importDiagnostics } = importGraph(graph as Parameters<typeof importGraph>[0]);
  const allDiagnostics = [...importDiagnostics, ...checkModule(module)];
  const { code } = emitModule(module, { flavor: "ts" });
  return diagnosticsHeader(allDiagnostics, uriLabel, graphIndex) + code;
}

function diagnosticsHeader(diagnostics: Diagnostic[], uriLabel: string, graphIndex: number): string {
  const lines = [`// Extracted from ${uriLabel} (graph ${graphIndex}) by glTF Interactivity Graph.`, "// Read-only preview - not written back to the asset."];
  const errors = diagnostics.filter((d) => d.severity === "error");
  const warnings = diagnostics.filter((d) => d.severity === "warning");
  if (errors.length > 0) {
    lines.push(`// ${errors.length} import/check ERROR(s):`);
    for (const d of errors) lines.push(`//   [${d.code}] ${d.message}${d.nodeIndex !== undefined ? ` (node ${d.nodeIndex})` : ""}`);
  }
  if (warnings.length > 0) {
    lines.push(`// ${warnings.length} import/check warning(s):`);
    for (const d of warnings) lines.push(`//   [${d.code}] ${d.message}${d.nodeIndex !== undefined ? ` (node ${d.nodeIndex})` : ""}`);
  }
  lines.push("");
  return lines.join("\n");
}
