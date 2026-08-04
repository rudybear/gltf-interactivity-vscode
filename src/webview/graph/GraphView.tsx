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
import { buildElkGraph } from "./elkLayout.js";
import { LayoutEngine, type LayoutEngineMode } from "./layoutEngine.js";
import { categoryColor, typeColor } from "./palette.js";
import type { LayoutPositions } from "./elkLayout.js";

const nodeTypes = { op: OpNode };

export type GraphViewProps = {
  graph: MappedGraph;
  workerUrl: string;
  selectedNodeIndex: number | null;
  onSelectNode: (index: number | null) => void;
  /** Fired once per graph, the moment it's actually materialized into React Flow nodes. */
  onRendered?: (info: { nodeCount: number; layout: LayoutEngineMode }) => void;
};

type Positioned = { graphIndex: number; positions: LayoutPositions };

export function GraphView({ graph, workerUrl, selectedNodeIndex, onSelectNode, onRendered }: GraphViewProps) {
  const engineRef = useRef<LayoutEngine | null>(null);
  const [positioned, setPositioned] = useState<Positioned | null>(null);
  const [layoutError, setLayoutError] = useState<string | null>(null);
  const [layoutMode, setLayoutMode] = useState<LayoutEngineMode>("elk");
  const [nodes, setNodes, onNodesChange] = useNodesState<OpNodeType>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  // One long-lived LayoutEngine per mounted GraphView; re-created only if
  // the extension host somehow hands us a different worker URL (never
  // happens in practice - the URL is stable for the lifetime of the
  // webview). See layoutEngine.ts's header comment for the worker vs.
  // main-thread-fallback split this owns - the graph must never render
  // blank just because the layout worker failed to start.
  useEffect(() => {
    setLayoutMode("elk");
    const engine = new LayoutEngine(workerUrl, {
      onResult: (graphIndex, positions) => {
        setLayoutError(null);
        setPositioned({ graphIndex, positions });
      },
      onError: (_graphIndex, message) => setLayoutError(message),
      onModeChange: (mode) => setLayoutMode(mode)
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [workerUrl]);

  // Ask the layout engine to lay out whichever graph we're currently showing.
  useEffect(() => {
    setPositioned(null);
    setLayoutError(null);
    const elkGraph = buildElkGraph(graph);
    engineRef.current?.requestLayout(graph.graphIndex, elkGraph);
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
    onRendered?.({ nodeCount: graph.nodeCount, layout: layoutMode });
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
    <div className="gi-canvas-inner">
      {layoutMode === "fallback" ? (
        <div className="gi-banner gi-banner-warning gi-canvas-overlay-banner">
          Layout worker unavailable - laid out on the main thread instead. The graph is fully usable; layout may be
          slower to update for very large graphs.
        </div>
      ) : null}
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
    </div>
  );
}
