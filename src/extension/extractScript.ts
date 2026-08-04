// "Extract Script (beside)": importGraph -> emitModule -> untitled TS
// document opened in ViewColumn.Beside. Uses @gltfi/ir's importGraph +
// checkModule (diagnostics surfaced as a non-fatal warning header comment -
// this is a read-only *preview* of the extracted script, not the gltfi CLI's
// `extract` command, so we favor always showing something over hard-failing)
// and @gltfi/emit-ts's emitModule.

import * as vscode from "vscode";
import { checkModule, importGraph, type Diagnostic } from "@gltfi/ir";
import { emitModule } from "@gltfi/emit-ts";
import { parseInteractivityAsset } from "./gltfInteractivity.js";

export async function extractScriptBeside(uri: vscode.Uri, graphIndex = 0): Promise<void> {
  const bytes = await vscode.workspace.fs.readFile(uri);
  const parsed = parseInteractivityAsset(bytes);
  if (parsed.parseError) {
    throw new Error(parsed.parseError);
  }
  const graph = parsed.graphs[graphIndex];
  if (!graph) {
    throw new Error(`No KHR_interactivity graph at index ${graphIndex} (asset has ${parsed.graphs.length}).`);
  }

  // importGraph's `Graph` type (from @gltfi/ir) is structurally identical to
  // our own InteractivityGraph (see src/common/mapGraph.ts's header comment)
  // - both mirror the same KHR_interactivity JSON shape.
  const { module, diagnostics: importDiagnostics } = importGraph(graph as Parameters<typeof importGraph>[0]);
  const checkDiagnostics = checkModule(module);
  const allDiagnostics = [...importDiagnostics, ...checkDiagnostics];

  const { code } = emitModule(module, { flavor: "ts" });
  const header = diagnosticsHeader(allDiagnostics, uri, graphIndex);

  const doc = await vscode.workspace.openTextDocument({ language: "typescript", content: header + code });
  await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.Beside, preview: false });
}

function diagnosticsHeader(diagnostics: Diagnostic[], uri: vscode.Uri, graphIndex: number): string {
  const lines = [`// Extracted from ${uri.toString()} (graph ${graphIndex}) by glTF Interactivity Graph.`, "// Read-only preview - not written back to the asset."];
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
