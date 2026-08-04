// Collapsible details side panel (plan, Workstream B / B4 #6): selected
// node's op/category/config/input-literals/raw JSON, or - when nothing is
// selected - a graph summary (node/edge/variable/event counts).

import type { MappedGraph, MappedNode } from "../../common/mapGraph.js";
import { categoryColor } from "../graph/palette.js";

export type NodeDetailsProps = {
  graph: MappedGraph;
  selectedNode: MappedNode | null;
  collapsed: boolean;
  onToggleCollapsed: () => void;
};

function formatLiteral(value: Array<number | boolean | string>): string {
  return value.length === 1 ? String(value[0]) : `[${value.map(String).join(", ")}]`;
}

function ConfigRows({ node }: { node: MappedNode }) {
  const entries = Object.entries(node.raw.configuration ?? {});
  if (entries.length === 0) return null;
  return (
    <section className="gi-details-section">
      <h3>Configuration</h3>
      <table className="gi-details-table">
        <tbody>
          {entries.map(([key, cfg]) => (
            <tr key={key}>
              <td className="gi-details-key">{key}</td>
              <td className="gi-details-value">{Array.isArray(cfg?.value) ? cfg.value.map(String).join(", ") : String(cfg?.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function LiteralRows({ node }: { node: MappedNode }) {
  const entries = Object.entries(node.literals);
  if (entries.length === 0) return null;
  return (
    <section className="gi-details-section">
      <h3>Input literals</h3>
      <table className="gi-details-table">
        <tbody>
          {entries.map(([key, literal]) => (
            <tr key={key}>
              <td className="gi-details-key">{key}</td>
              <td className="gi-details-value">
                {formatLiteral(literal.value)}
                {literal.type ? <span className="gi-port-type"> : {literal.type}</span> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function GraphSummary({ graph }: { graph: MappedGraph }) {
  return (
    <div className="gi-details-summary">
      <h3>Graph {graph.graphIndex}</h3>
      <dl>
        <dt>Nodes</dt>
        <dd>{graph.nodeCount}</dd>
        <dt>Edges</dt>
        <dd>{graph.edgeCount}</dd>
        <dt>Variables</dt>
        <dd>{graph.variableCount}</dd>
        <dt>Events</dt>
        <dd>{graph.eventCount}</dd>
      </dl>
      {graph.warnings.length > 0 ? (
        <div className="gi-banner">
          {graph.warnings.length} warning(s):{"\n"}
          {graph.warnings.join("\n")}
        </div>
      ) : (
        <p className="gi-details-hint">Select a node to see its details.</p>
      )}
    </div>
  );
}

export function NodeDetails({ graph, selectedNode, collapsed, onToggleCollapsed }: NodeDetailsProps) {
  if (collapsed) {
    return (
      <button className="gi-details-collapsed" onClick={onToggleCollapsed} title="Show details panel" aria-label="Show details panel">
        {"‹"}
      </button>
    );
  }

  return (
    <aside className="gi-details-panel">
      <div className="gi-details-header">
        <span>Details</span>
        <button onClick={onToggleCollapsed} title="Collapse details panel" aria-label="Collapse details panel">
          {"›"}
        </button>
      </div>
      <div className="gi-details-body">
        {selectedNode ? (
          <>
            <div className="gi-details-title-row">
              <span className="gi-badge" style={{ background: categoryColor(selectedNode.category) }}>
                {selectedNode.category}
              </span>
              <span className="gi-node-label">{selectedNode.label}</span>
              <span className="gi-node-index">#{selectedNode.index}</span>
            </div>
            <div className="gi-node-op">{selectedNode.op}</div>
            {selectedNode.subtitle ? <div className="gi-subtitle">{selectedNode.subtitle}</div> : null}
            {!selectedNode.knownSpec ? <div className="gi-banner">Unregistered op - not in the kernel registry.</div> : null}
            <ConfigRows node={selectedNode} />
            <LiteralRows node={selectedNode} />
            <section className="gi-details-section">
              <h3>Raw node JSON</h3>
              <pre className="gi-details-raw">{JSON.stringify(selectedNode.raw, null, 2)}</pre>
            </section>
          </>
        ) : (
          <GraphSummary graph={graph} />
        )}
      </div>
    </aside>
  );
}
