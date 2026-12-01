// Surfaces asset diagnostics (validateGltf21 + validateGraphPointers) in the
// VS Code Problems panel. Positions are file-start only: a .glb has no text
// to map into, and JSON-pointer -> offset mapping is out of scope here.

import * as vscode from "vscode";
import type { AssetDiagnostic } from "../common/protocol.js";

let collection: vscode.DiagnosticCollection | undefined;

export function publishProblems(uri: vscode.Uri, diagnostics: AssetDiagnostic[]): void {
  collection ??= vscode.languages.createDiagnosticCollection("gltfInteractivity");
  const range = new vscode.Range(0, 0, 0, 0);
  collection.set(
    uri,
    diagnostics.map((d) => {
      const where = d.nodeIndex !== undefined ? ` (graph ${d.graphIndex ?? 0}, node ${d.nodeIndex})` : d.path ? ` (${d.path})` : "";
      const diag = new vscode.Diagnostic(
        range,
        `${d.message}${where}`,
        d.severity === "error" ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning
      );
      diag.code = d.code;
      diag.source = "glTF Interactivity";
      return diag;
    })
  );
}
