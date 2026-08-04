// Custom React Flow node for a mapped KHR_interactivity graph node (plan,
// Workstream B / B3 #3): header (op tail + category badge), subtitle row,
// one row per port with a named Handle (id === the mapGraph port id, so it
// matches MappedEdge.sourcePort/targetPort exactly - see GraphView.tsx),
// inline literal values in-row (truncated), flow ports visually distinct
// from value ports (square vs round handles; value handles colored by
// resolved type).

import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import type { MappedNode, MappedPort } from "../../../common/mapGraph.js";
import { categoryColor, typeColor } from "../palette.js";
import { NODE_METRICS, eastPorts, westPorts } from "../elkLayout.js";

export type OpNodeData = { node: MappedNode };
export type OpNodeType = Node<OpNodeData, "op">;

const MAX_LITERAL_CHARS = 16;

function formatLiteral(value: Array<number | boolean | string>): string {
  const text = value.length === 1 ? String(value[0]) : `[${value.map(String).join(", ")}]`;
  return text.length > MAX_LITERAL_CHARS ? `${text.slice(0, MAX_LITERAL_CHARS - 1)}…` : text;
}

function PortRow({ port, node, side }: { port: MappedPort; node: MappedNode; side: "west" | "east" }) {
  const isFlow = port.kind === "flow-in" || port.kind === "flow-out";
  const literal = port.kind === "value-in" ? node.literals[port.name] : undefined;
  const handleKind = port.kind === "flow-in" || port.kind === "value-in" ? "target" : "source";
  const position = side === "west" ? Position.Left : Position.Right;
  const dotColor = isFlow ? "var(--gi-flow-color, #e0a458)" : typeColor(port.type);

  const nameSpan = (
    <span className="gi-port-name" title={port.name}>
      {port.name}
    </span>
  );
  const literalSpan = literal ? (
    <span className="gi-port-literal" title={formatLiteral(literal.value)}>
      {`= ${formatLiteral(literal.value)}`}
    </span>
  ) : null;
  const typeSpan = port.type ? <span className="gi-port-type">{port.type}</span> : null;

  return (
    <div className={`gi-op-row gi-op-row-${side}`} style={{ height: NODE_METRICS.rowHeight }}>
      <Handle
        id={port.id}
        type={handleKind}
        position={position}
        className={`gi-handle ${isFlow ? "gi-handle-flow" : "gi-handle-value"}`}
        style={{ background: isFlow ? dotColor : "var(--vscode-editor-background, #1e1e1e)", borderColor: dotColor }}
      />
      {side === "west" ? (
        <>
          {nameSpan}
          {literalSpan}
          {typeSpan}
        </>
      ) : (
        <>
          {typeSpan}
          {literalSpan}
          {nameSpan}
        </>
      )}
    </div>
  );
}

export function OpNode({ data, selected }: NodeProps<OpNodeType>) {
  const { node } = data;
  const color = categoryColor(node.category);
  const west = westPorts(node);
  const east = eastPorts(node);

  return (
    <div
      className={`gi-op-node${selected ? " gi-op-node-selected" : ""}${node.knownSpec ? "" : " gi-op-node-unknown"}`}
      style={{ borderLeftColor: color }}
    >
      <div className="gi-op-header" style={{ height: NODE_METRICS.headerHeight }}>
        <span className="gi-op-badge" style={{ background: color }}>
          {node.category}
        </span>
        <span className="gi-op-label" title={node.op}>
          {node.label}
        </span>
        <span className="gi-op-index">#{node.index}</span>
      </div>
      {node.subtitle ? (
        <div className="gi-op-subtitle" style={{ height: NODE_METRICS.subtitleHeight }} title={node.subtitle}>
          {node.subtitle}
        </div>
      ) : null}
      <div className="gi-op-body">
        <div className="gi-op-col gi-op-col-west">
          {west.map((port) => (
            <PortRow key={port.id} port={port} node={node} side="west" />
          ))}
        </div>
        <div className="gi-op-col gi-op-col-east">
          {east.map((port) => (
            <PortRow key={port.id} port={port} node={node} side="east" />
          ))}
        </div>
      </div>
      {!node.knownSpec ? <div className="gi-op-unknown-badge">unregistered op</div> : null}
    </div>
  );
}
