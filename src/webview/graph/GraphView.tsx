// React Flow canvas for one MappedGraph (plan, Workstream B / B3 #4): ELK
// layout is computed off the UI thread in layout.worker.ts; positions come
// back keyed by node index and are applied to plain React Flow node
// objects. Read-only except for dragging (nodesDraggable) - no connect, no
// delete, no edge editing. Selection state is lifted to App.tsx.

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type NodeMouseHandler
} from "@xyflow/react";
import type { MappedGraph } from "../../common/mapGraph.js";
import { OpNode, type OpNodeData, type OpNodeType } from "./nodes/OpNode.js";
import { buildElkGraph, type LayoutPositions } from "./elkLayout.js";
import { categoryColor, typeColor } from "./palette.js";

const nodeTypes = { op: OpNode };

export type GraphViewProps = {
  graph: MappedGraph;
  workerUrl: string;
  selectedNodeIndex: number | null;
  onSelectNode: (index: number | null) => void;
};

type LayoutMessage = { graphIndex: number; positions: LayoutPositions } | { graphIndex: number; error: string };
type Positioned = { graphIndex: number; positions: LayoutPositions };

export function GraphView({ graph, workerUrl, selectedNodeIndex, onSelectNode }: GraphViewProps) {
  const workerRef = useRef<Worker | null>(null);
  const [positioned, setPositioned] = useState<Positioned | null>(null);
  const [layoutError, setLayoutError] = useState<string | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<OpNodeType>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  // One long-lived worker per mounted GraphView; re-created only if the
  // extension host somehow hands us a different worker URL (never happens
  // in practice - the URL is stable for the lifetime of the webview).
  useEffect(() => {
    const worker = new Worker(workerUrl);
    workerRef.current = worker;
    worker.onmessage = (event: MessageEvent<LayoutMessage>) => {
      const message = event.data;
      if ("error" in message) {
        setLayoutError(message.error);
        return;
      }
      setLayoutError(null);
      setPositioned({ graphIndex: message.graphIndex, positions: message.positions });
    };
    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, [workerUrl]);

  // Ask the worker to lay out whichever graph we're currently showing.
  useEffect(() => {
    setPositioned(null);
    setLayoutError(null);
    const elkGraph = buildElkGraph(graph);
    workerRef.current?.postMessage({ graphIndex: graph.graphIndex, elkGraph });
  }, [graph]);

  // Once positions for THIS graph arrive, materialize React Flow nodes/edges.
  useEffect(() => {
    if (!positioned || positioned.graphIndex !== graph.graphIndex) return;

    const rfNodes: OpNodeType[] = graph.nodes.map((node) => {
      const pos = positioned.positions[node.index] ?? { x: 0, y: 0, width: 180, height: 60 };
      return {
        id: String(node.index),
        type: "op",
        position: { x: pos.x, y: pos.y },
        // Explicit size (matching the box ELK laid out against, see
        // elkLayout.ts's estimateNodeSize) rather than letting React Flow
        // auto-measure post-render - keeps node boxes/spacing consistent
        // with what the layout pass actually reasoned about.
        style: { width: pos.width, height: pos.height },
        data: { node },
        deletable: false,
        connectable: false
      };
    });

    const rfEdges: Edge[] = graph.edges.map((edge) => ({
      id: edge.id,
      source: String(edge.sourceNode),
      sourceHandle: edge.sourcePort,
      target: String(edge.targetNode),
      targetHandle: edge.targetPort,
      deletable: false,
      focusable: false,
      selectable: false,
      animated: edge.kind === "flow",
      style: {
        stroke: edge.kind === "flow" ? "var(--gi-flow-color, #e0a458)" : typeColor(edge.type),
        strokeWidth: edge.kind === "flow" ? 2.5 : 1.5
      }
    }));

    setNodes(rfNodes);
    setEdges(rfEdges);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [positioned, graph]);

  const nodeColor = useMemo(
    () => (n: Node) => {
      const data = n.data as OpNodeData | undefined;
      return data ? categoryColor(data.node.category) : "#8a8a8a";
    },
    []
  );

  const handleNodeClick: NodeMouseHandler = (_event, node) => {
    onSelectNode(Number(node.id));
  };

  const selectedIdString = selectedNodeIndex === null ? undefined : String(selectedNodeIndex);
  const displayNodes = useMemo(
    () =>
      nodes.map((n) => {
        const shouldSelect = n.id === selectedIdString;
        return n.selected === shouldSelect ? n : { ...n, selected: shouldSelect };
      }),
    [nodes, selectedIdString]
  );

  if (layoutError) {
    return <div className="gi-layout-pending gi-layout-error">Layout failed: {layoutError}</div>;
  }
  if (!positioned || positioned.graphIndex !== graph.graphIndex) {
    return <div className="gi-layout-pending">Laying out {graph.nodeCount} nodes…</div>;
  }

  return (
    <ReactFlow
      nodes={displayNodes}
      edges={edges}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      nodeTypes={nodeTypes}
      onNodeClick={handleNodeClick}
      onPaneClick={() => onSelectNode(null)}
      nodesDraggable
      nodesConnectable={false}
      elementsSelectable
      fitView
      minZoom={0.05}
      proOptions={{ hideAttribution: true }}
    >
      <Background variant={BackgroundVariant.Dots} gap={16} size={1} />
      <MiniMap nodeColor={nodeColor} pannable zoomable />
      <Controls />
    </ReactFlow>
  );
}
