// Fallback renderer for graphs too large to lay out/render as a React Flow
// canvas (plan, Workstream B / B3 #5: >2000 nodes). Ports the B2 webview's
// plain node-card list (src/webview/main.ts, pre-B3) to React; ELK/dagre
// layout of a graph this size would be slow and the resulting canvas
// wouldn't be legible anyway, so we fall back to the same structured list
// used before React Flow existed, with a banner explaining why.

import type { MappedGraph, MappedNode, MappedPort } from "../../common/mapGraph.js";
import { categoryColor } from "./palette.js";

export const NODE_LIST_FALLBACK_THRESHOLD = 2000;

function formatLiteral(value: Array<number | boolean | string>): string {
  return value.length === 1 ? String(value[0]) : `[${value.map(String).join(", ")}]`;
}

function PortGroup({ label, ports, node }: { label: string; ports: MappedPort[]; node: MappedNode }) {
  if (ports.length === 0) return null;
  return (
    <div>
      <div className="gi-port-group-label">{label}</div>
      {ports.map((p) => {
        const literal = p.kind === "value-in" ? node.literals[p.name] : undefined;
        return (
          <div className="gi-fallback-port" key={p.id}>
            <span className="gi-port-name">
              {p.name}
              {literal ? <span className="gi-port-literal">{` = ${formatLiteral(literal.value)}`}</span> : null}
            </span>
            {p.type ? <span className="gi-port-type">{p.type}</span> : null}
          </div>
        );
      })}
    </div>
  );
}

function NodeCard({ node }: { node: MappedNode }) {
  const color = categoryColor(node.category);
  const flowIn = node.ports.filter((p) => p.kind === "flow-in");
  const flowOut = node.ports.filter((p) => p.kind === "flow-out");
  const valueIn = node.ports.filter((p) => p.kind === "value-in");
  const valueOut = node.ports.filter((p) => p.kind === "value-out");

  return (
    <div className={`gi-fallback-card${node.knownSpec ? "" : " gi-fallback-card-unknown"}`} style={{ borderLeftColor: color }}>
      <div className="gi-fallback-title-row">
        <span className="gi-node-index">#{node.index}</span>
        <span className="gi-node-label">{node.label}</span>
        <span className="gi-badge" style={{ background: color }}>
          {node.category}
        </span>
        {!node.knownSpec ? <span className="gi-badge gi-badge-unknown">unregistered op</span> : null}
      </div>
      <div className="gi-node-op">{node.op}</div>
      {node.subtitle ? <div className="gi-subtitle">{node.subtitle}</div> : null}
      <div className="gi-fallback-ports">
        <PortGroup label="flow in" ports={flowIn} node={node} />
        <PortGroup label="flow out" ports={flowOut} node={node} />
        <PortGroup label="value in" ports={valueIn} node={node} />
        <PortGroup label="value out" ports={valueOut} node={node} />
      </div>
    </div>
  );
}

export function NodeListFallback({ graph }: { graph: MappedGraph }) {
  return (
    <div className="gi-fallback">
      <div className="gi-banner">
        {graph.nodeCount} nodes exceeds the {NODE_LIST_FALLBACK_THRESHOLD}-node graph-canvas limit - showing a
        structured list instead of the node graph.
      </div>
      <div className="gi-fallback-list">
        {graph.nodes.map((node) => (
          <NodeCard node={node} key={node.index} />
        ))}
      </div>
    </div>
  );
}
