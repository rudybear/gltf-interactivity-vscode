// Top-level webview component: owns the ready/selectGraph/extractScript <->
// init/graph/error protocol (src/common/protocol.ts), and lifts selection
// state (which node is selected, whether the details panel is collapsed) so
// GraphView and NodeDetails can share it (plan, Workstream B / B3 #4, B4 #6).

import { useCallback, useEffect, useState } from "react";
import type { AssetDiagnostic, AssetInfo, ExtensionToWebviewMessage, WebviewToExtensionMessage } from "../common/protocol.js";
import type { MappedGraph } from "../common/mapGraph.js";
import { GraphView } from "./graph/GraphView.js";
import { NODE_LIST_FALLBACK_THRESHOLD, NodeListFallback } from "./graph/NodeListFallback.js";
import { NodeDetails } from "./panel/NodeDetails.js";

export type AppProps = {
  postMessage: (message: WebviewToExtensionMessage) => void;
  workerUrl: string;
};

type State = {
  fileName: string;
  graphCount: number;
  selectedGraphIndex: number;
  graph: MappedGraph | null;
  info?: AssetInfo;
  diagnostics?: AssetDiagnostic[];
  error?: string;
};

const initialState: State = { fileName: "", graphCount: 0, selectedGraphIndex: 0, graph: null };

export function App({ postMessage, workerUrl }: AppProps) {
  const [state, setState] = useState<State>(initialState);
  const [selectedNodeIndex, setSelectedNodeIndex] = useState<number | null>(null);
  const [detailsCollapsed, setDetailsCollapsed] = useState(false);

  useEffect(() => {
    function handleMessage(event: MessageEvent<ExtensionToWebviewMessage>) {
      const message = event.data;
      switch (message.type) {
        case "init":
          setState({
            fileName: message.fileName,
            graphCount: message.graphCount,
            selectedGraphIndex: message.selectedGraphIndex,
            graph: message.graph,
            info: message.info,
            diagnostics: message.diagnostics,
            error: message.error
          });
          setSelectedNodeIndex(null);
          break;
        case "graph":
          setState((s) => ({ ...s, selectedGraphIndex: message.graphIndex, graph: message.graph, error: undefined }));
          setSelectedNodeIndex(null);
          break;
        case "error":
          setState((s) => ({ ...s, error: message.message }));
          break;
      }
    }
    window.addEventListener("message", handleMessage);
    postMessage({ type: "ready" });
    return () => window.removeEventListener("message", handleMessage);
  }, [postMessage]);

  const handleSelectGraph = useCallback(
    (index: number) => {
      setState((s) => ({ ...s, selectedGraphIndex: index }));
      setSelectedNodeIndex(null);
      postMessage({ type: "selectGraph", graphIndex: index });
    },
    [postMessage]
  );

  const handleExtract = useCallback(() => {
    postMessage({ type: "extractScript", graphIndex: state.selectedGraphIndex });
  }, [postMessage, state.selectedGraphIndex]);

  const handleGraphRendered = useCallback(
    (info: { nodeCount: number; layout: "elk" | "fallback" }) => {
      postMessage({ type: "rendered", nodeCount: info.nodeCount, layout: info.layout });
    },
    [postMessage]
  );

  const useNodeListFallback = (state.graph?.nodeCount ?? 0) > NODE_LIST_FALLBACK_THRESHOLD;

  // NodeListFallback (>2000 nodes) never runs the ELK layout engine at all,
  // so it can't call GraphView's onRendered - report first paint for it here
  // instead. See interactivityEditor.ts's getLastRenderState() for why this
  // "rendered" signal exists at all (the B5 blank-panel bug fix's smoke gate).
  useEffect(() => {
    if (state.graph && useNodeListFallback) {
      postMessage({ type: "rendered", nodeCount: state.graph.nodeCount, layout: "fallback" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.graph, useNodeListFallback]);

  const selectedNode = state.graph?.nodes.find((n) => n.index === selectedNodeIndex) ?? null;

  return (
    <div className="gi-app">
      <header className="gi-toolbar">
        <h1>{state.fileName || "glTF Interactivity Graph"}</h1>
        {state.graphCount > 1 ? (
          <select
            aria-label="Select graph"
            value={state.selectedGraphIndex}
            onChange={(e) => handleSelectGraph(Number(e.target.value))}
          >
            {Array.from({ length: state.graphCount }, (_, i) => (
              <option value={i} key={i}>
                Graph {i}
              </option>
            ))}
          </select>
        ) : null}
        {state.graph ? (
          <span className="gi-counts">
            {state.graph.nodeCount} nodes / {state.graph.edgeCount} edges
          </span>
        ) : (
          <span className="gi-counts">{state.graphCount} graph(s)</span>
        )}
        <button className="gi-primary" onClick={handleExtract}>
          Extract Script (beside)
        </button>
      </header>
      {state.info?.is21 ? (
        <div className="gi-banner gi-info-21" data-testid="gltf21-info">
          {describeInfo(state.info)}
        </div>
      ) : null}
      {state.diagnostics && state.diagnostics.length > 0 ? (
        <details className="gi-banner gi-diagnostics" data-testid="asset-diagnostics" open={state.diagnostics.some((d) => d.severity === "error")}>
          <summary>{summarizeDiagnostics(state.diagnostics)}</summary>
          <ul>
            {state.diagnostics.map((d, i) => (
              <li key={i} className={`gi-diag-${d.severity}`}>
                <code>{d.code}</code> {d.message}
                {d.nodeIndex !== undefined ? ` (graph ${d.graphIndex ?? 0}, node ${d.nodeIndex})` : d.path ? ` (${d.path})` : ""}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {state.error ? <div className="gi-banner gi-banner-error">{state.error}</div> : null}
      <main className="gi-main">
        {state.graph ? (
          <>
            <div className="gi-canvas">
              {useNodeListFallback ? (
                <NodeListFallback graph={state.graph} />
              ) : (
                <GraphView
                  graph={state.graph}
                  workerUrl={workerUrl}
                  selectedNodeIndex={selectedNodeIndex}
                  onSelectNode={setSelectedNodeIndex}
                  onRendered={handleGraphRendered}
                />
              )}
            </div>
            <NodeDetails
              graph={state.graph}
              selectedNode={selectedNode}
              collapsed={detailsCollapsed}
              onToggleCollapsed={() => setDetailsCollapsed((c) => !c)}
            />
          </>
        ) : !state.error ? (
          <div className="gi-banner">No KHR_interactivity graph to display.</div>
        ) : null}
      </main>
    </div>
  );
}

function describeInfo(info: AssetInfo): string {
  const parts = [`glTF 2.1 asset`, `version ${info.assetVersion ?? "?"}`];
  if (info.minVersion) parts.push(`minVersion ${info.minVersion}`);
  parts.push(info.glbVersion ? `GLB container v${info.glbVersion}` : "JSON (.gltf)");
  return parts.join(" \u00b7 ");
}

function summarizeDiagnostics(diagnostics: AssetDiagnostic[]): string {
  const errors = diagnostics.filter((d) => d.severity === "error").length;
  const warnings = diagnostics.length - errors;
  return `${errors} error(s), ${warnings} warning(s)`;
}
