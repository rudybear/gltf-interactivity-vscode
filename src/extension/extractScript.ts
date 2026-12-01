// "Extract Script (beside)": extractScriptText (extractCore.ts) -> untitled TS
// document opened in ViewColumn.Beside. Read-only preview; diagnostics are
// surfaced as a header comment rather than hard-failing.

import * as vscode from "vscode";
import { extractScriptText } from "./extractCore.js";

export async function extractScriptBeside(uri: vscode.Uri, graphIndex = 0): Promise<void> {
  const bytes = await vscode.workspace.fs.readFile(uri);
  const content = extractScriptText(bytes, uri.toString(), graphIndex);
  const doc = await vscode.workspace.openTextDocument({ language: "typescript", content });
  await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.Beside, preview: false });
}
