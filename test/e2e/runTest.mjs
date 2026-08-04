#!/usr/bin/env node
// @vscode/test-electron entry point for the B5 "does the custom editor even
// resolve" smoke test (see test/e2e/extension.test.mjs for the assertions
// themselves). This script downloads a real VS Code build (cached under
// .vscode-test/ after the first run), launches it with this repo as
// --extensionDevelopmentPath, and runs extension.test.mjs *inside* the
// Extension Development Host's extension process.
//
// Kept out of `pnpm test` (vitest, Node-only, milliseconds) on purpose: this
// downloads/launches a full Electron build and takes tens of seconds, and
// needs a display server. Run directly with `pnpm test:e2e`, or under Xvfb
// on headless Linux (CI, or locally if `xvfb-run` is installed):
//
//   xvfb-run -a pnpm test:e2e
//
// Usage: node test/e2e/runTest.mjs

import path from "node:path";
import { fileURLToPath } from "node:url";
import { runTests } from "@vscode/test-electron";

const here = path.dirname(fileURLToPath(import.meta.url));
const extensionDevelopmentPath = path.resolve(here, "..", "..");
const extensionTestsPath = path.resolve(here, "extension.test.mjs");

async function main() {
  try {
    await runTests({
      extensionDevelopmentPath,
      extensionTestsPath,
      launchArgs: [
        // No workspace folder needed - the test opens the fixture .glb by
        // absolute path via the extension's own commands, not the Explorer.
        "--disable-extensions", // isolate from the runner's globally installed extensions
        "--disable-workspace-trust",
        "--skip-welcome",
        "--skip-release-notes"
      ]
    });
  } catch (err) {
    console.error("test:e2e: smoke test failed to run:", err);
    process.exitCode = 1;
  }
}

await main();
