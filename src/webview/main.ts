// B2 webview: renders a MappedGraph as a plain, readable structured list
// (no React/@xyflow yet - that's B3). Wires the ready/selectGraph/
// extractScript <-> init/graph/error protocol from src/common/protocol.ts
// and styles with VS Code theme CSS variables so it matches light/dark/
// high-contrast themes automatically.

import type { ExtensionToWebviewMessage, WebviewToExtensionMessage } from "../common/protocol.js";
import type { MappedGraph, MappedNode, MappedPort } from "../common/mapGraph.js";
import { CATEGORY_TOKENS } from "../common/mapGraph.js";

declare function acquireVsCodeApi(): {
  postMessage(message: WebviewToExtensionMessage): void;
  setState(state: unknown): void;
  getState(): unknown;
};

const vscode = acquireVsCodeApi();

function post(message: WebviewToExtensionMessage): void {
  vscode.postMessage(message);
}

// Category -> a fixed accent color. Deliberately not theme-derived (VS Code
// exposes no "categorical palette" token) but chosen to read fine on both
// light and dark editor backgrounds; "unknown" (op missing from the kernel
// registry) always renders gray regardless of its (also "unknown") category.
const CATEGORY_COLORS: Record<string, string> = {
  math: "#4c956c",
  type: "#3c9dc9",
  ref: "#b5838d",
  flow: "#e0a458",
  variable: "#6c91bf",
  pointer: "#a66dd4",
  animation: "#d46a6a",
  event: "#e3b23c",
  debug: "#8a8a8a",
  unknown: "#8a8a8a"
};

function injectStyles(): void {
  const nonce = (document.currentScript as HTMLScriptElement | null)?.nonce;
  const style = document.createElement("style");
  if (nonce) style.nonce = nonce;
  style.textContent = CSS;
  document.head.appendChild(style);
}

const CSS = `
  :root { color-scheme: light dark; }
  body {
    font-family: var(--vscode-font-family, sans-serif);
    font-size: var(--vscode-font-size, 13px);
    color: var(--vscode-editor-foreground);
    background: var(--vscode-editor-background);
    margin: 0;
    padding: 0 12px 24px;
  }
  header {
    position: sticky;
    top: 0;
    background: var(--vscode-editor-background);
    padding: 10px 0;
    border-bottom: 1px solid var(--vscode-panel-border, #8883);
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
    z-index: 1;
  }
  header h1 { font-size: 1.05em; margin: 0; font-weight: 600; }
  header .counts { color: var(--vscode-descriptionForeground); font-size: 0.9em; }
  select, button {
    font-family: inherit;
    font-size: inherit;
    background: var(--vscode-button-secondaryBackground, #3333);
    color: var(--vscode-button-secondaryForeground, inherit);
    border: 1px solid var(--vscode-button-border, transparent);
    border-radius: 3px;
    padding: 3px 8px;
  }
  button.primary { background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; cursor: pointer; }
  button.primary:hover { background: var(--vscode-button-hoverBackground); }
  .banner {
    margin-top: 10px;
    padding: 8px 10px;
    border-radius: 4px;
    background: var(--vscode-inputValidation-warningBackground, #664d0333);
    border: 1px solid var(--vscode-inputValidation-warningBorder, #b89500);
    font-size: 0.9em;
    white-space: pre-wrap;
  }
  .banner.error {
    background: var(--vscode-inputValidation-errorBackground, #5a1d1d33);
    border-color: var(--vscode-inputValidation-errorBorder, #be1100);
  }
  .node-list {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 10px;
    margin-top: 14px;
  }
  .node-card {
    border: 1px solid var(--vscode-panel-border, #8883);
    border-left: 4px solid var(--cat-color, #888);
    border-radius: 4px;
    padding: 8px 10px;
    background: var(--vscode-editorWidget-background, transparent);
  }
  .node-card.unknown-spec { border-left-style: dashed; opacity: 0.85; }
  .badge-unknown { background: #8a8a8a !important; }
  .node-title-row { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; }
  .node-index { color: var(--vscode-descriptionForeground); font-size: 0.85em; }
  .node-label { font-weight: 600; }
  .node-op { color: var(--vscode-descriptionForeground); font-size: 0.85em; }
  .badge {
    display: inline-block;
    font-size: 0.72em;
    padding: 0 5px;
    border-radius: 8px;
    color: white;
    background: var(--cat-color, #888);
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }
  .subtitle { font-size: 0.85em; color: var(--vscode-descriptionForeground); margin-top: 2px; word-break: break-all; }
  .ports { margin-top: 6px; display: flex; flex-direction: column; gap: 2px; }
  .port-group-label { font-size: 0.72em; text-transform: uppercase; color: var(--vscode-descriptionForeground); margin-top: 4px; }
  .port { font-size: 0.85em; display: flex; justify-content: space-between; gap: 8px; }
  .port .port-name { font-family: var(--vscode-editor-font-family, monospace); }
  .port .port-type { color: var(--vscode-descriptionForeground); font-family: var(--vscode-editor-font-family, monospace); }
  .literal-tag { font-size: 0.72em; color: var(--vscode-charts-yellow, #cca700); margin-left: 4px; }
  #root.loading { padding: 20px 0; color: var(--vscode-descriptionForeground); }
`;

type State = { fileName: string; graphCount: number; selectedGraphIndex: number; graph: MappedGraph | null; error?: string };

let state: State = { fileName: "", graphCount: 0, selectedGraphIndex: 0, graph: null };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, children: (Node | string)[] = []): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  Object.assign(node, props);
  for (const child of children) node.append(child);
  return node;
}

function portGroup(label: string, ports: MappedPort[]): HTMLElement | null {
  if (ports.length === 0) return null;
  const rows = ports.map((p) =>
    el("div", { className: "port" }, [
      el("span", { className: "port-name" }, [p.name]),
      p.type ? el("span", { className: "port-type" }, [p.type]) : ""
    ])
  );
  return el("div", {}, [el("div", { className: "port-group-label" }, [label]), ...rows]);
}

function renderNodeCard(node: MappedNode): HTMLElement {
  const category = node.category;
  const color = CATEGORY_COLORS[category] ?? CATEGORY_COLORS.unknown!;
  const flowIn = node.ports.filter((p) => p.kind === "flow-in");
  const flowOut = node.ports.filter((p) => p.kind === "flow-out");
  const valueIn = node.ports.filter((p) => p.kind === "value-in");
  const valueOut = node.ports.filter((p) => p.kind === "value-out");

  const card = el("div", { className: `node-card${node.knownSpec ? "" : " unknown-spec"}` });
  card.style.setProperty("--cat-color", color);

  card.append(
    el("div", { className: "node-title-row" }, [
      el("span", { className: "node-index" }, [`#${node.index}`]),
      el("span", { className: "node-label" }, [node.label]),
      el("span", { className: `badge gi-cat-${CATEGORY_TOKENS[category]}` }, [category]),
      ...(node.knownSpec ? [] : [el("span", { className: "badge badge-unknown" }, ["unregistered op"])])
    ]),
    el("div", { className: "node-op" }, [node.op]),
    ...(node.subtitle ? [el("div", { className: "subtitle" }, [node.subtitle])] : []),
    el("div", { className: "ports" }, [
      portGroup("flow in", flowIn),
      portGroup("flow out", flowOut),
      portGroupWithLiterals("value in", valueIn, node),
      portGroup("value out", valueOut)
    ].filter((x): x is HTMLElement => x !== null))
  );
  return card;
}

function portGroupWithLiterals(label: string, ports: MappedPort[], node: MappedNode): HTMLElement | null {
  if (ports.length === 0) return null;
  const rows = ports.map((p) => {
    const literal = node.literals[p.name];
    return el("div", { className: "port" }, [
      el("span", { className: "port-name" }, [p.name, literal ? el("span", { className: "literal-tag" }, [`= ${formatLiteral(literal.value)}`]) : ""]),
      p.type ? el("span", { className: "port-type" }, [p.type]) : ""
    ]);
  });
  return el("div", {}, [el("div", { className: "port-group-label" }, [label]), ...rows]);
}

function formatLiteral(value: Array<number | boolean | string>): string {
  if (value.length === 1) return String(value[0]);
  return `[${value.map(String).join(", ")}]`;
}

function render(): void {
  const root = document.getElementById("root");
  if (!root) return;
  root.classList.remove("loading");
  root.replaceChildren();

  const header = el("header", {}, [
    el("h1", {}, [state.fileName || "glTF Interactivity Graph"]),
    ...(state.graphCount > 1 ? [graphSelector()] : []),
    state.graph
      ? el("span", { className: "counts" }, [`${state.graph.nodeCount} nodes / ${state.graph.edgeCount} edges`])
      : el("span", { className: "counts" }, [`${state.graphCount} graph(s)`]),
    el("button", { className: "primary", onclick: () => post({ type: "extractScript", graphIndex: state.selectedGraphIndex }) }, ["Extract Script"])
  ]);
  root.append(header);

  if (state.error) {
    root.append(el("div", { className: "banner error" }, [state.error]));
  }
  if (!state.graph) {
    if (!state.error) {
      root.append(el("div", { className: "banner" }, ["No KHR_interactivity graph to display."]));
    }
    return;
  }
  if (state.graph.warnings.length > 0) {
    root.append(el("div", { className: "banner" }, [`${state.graph.warnings.length} warning(s):\n${state.graph.warnings.join("\n")}`]));
  }

  const list = el("div", { className: "node-list" }, state.graph.nodes.map(renderNodeCard));
  root.append(list);
}

function graphSelector(): HTMLElement {
  const select = el(
    "select",
    {
      onchange: (e: Event) => {
        const index = Number((e.target as HTMLSelectElement).value);
        post({ type: "selectGraph", graphIndex: index });
      }
    },
    Array.from({ length: state.graphCount }, (_, i) => el("option", { value: String(i), selected: i === state.selectedGraphIndex }, [`Graph ${i}`]))
  );
  return select;
}

window.addEventListener("message", (event: MessageEvent<ExtensionToWebviewMessage>) => {
  const message = event.data;
  switch (message.type) {
    case "init":
      state = {
        fileName: message.fileName,
        graphCount: message.graphCount,
        selectedGraphIndex: message.selectedGraphIndex,
        graph: message.graph,
        error: message.error
      };
      render();
      break;
    case "graph":
      state = { ...state, selectedGraphIndex: message.graphIndex, graph: message.graph, error: undefined };
      render();
      break;
    case "error":
      state = { ...state, error: message.message };
      render();
      break;
  }
});

injectStyles();
post({ type: "ready" });
