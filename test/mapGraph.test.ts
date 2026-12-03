import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mapGraph, type InteractivityGraph, type MappedGraph } from "../src/common/mapGraph.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.resolve(here, "..", "fixtures");

function loadFixture(name: string): InteractivityGraph {
  const text = readFileSync(path.join(fixturesDir, `${name}.json`), "utf8");
  return JSON.parse(text) as InteractivityGraph;
}

// Structural invariant every fixture (and every monorepo example, below)
// must satisfy: the edge count derived by mapGraph must equal an
// independent count of raw flow refs + raw value refs in the source JSON.
function expectedEdgeCount(graph: InteractivityGraph): number {
  let count = 0;
  for (const node of graph.nodes) {
    count += Object.keys(node.flows ?? {}).length;
    for (const v of Object.values(node.values ?? {})) {
      if (v && typeof v === "object" && "node" in v) count += 1;
    }
  }
  return count;
}

function findNode(mapped: MappedGraph, index: number) {
  const node = mapped.nodes.find((n) => n.index === index);
  if (!node) throw new Error(`node ${index} not found`);
  return node;
}

function findPort(node: ReturnType<typeof findNode>, kind: string, name: string) {
  const port = node.ports.find((p) => p.kind === kind && p.name === name);
  if (!port) throw new Error(`port ${kind}:${name} not found on node ${node.index} (${node.op})`);
  return port;
}

describe("mapGraph: flow/doN fixture", () => {
  const graph = loadFixture("flow-doN");
  const mapped = mapGraph(graph, 0);

  it("maps node/edge counts", () => {
    expect(mapped.nodeCount).toBe(85);
    expect(mapped.nodes).toHaveLength(85);
    expect(mapped.edgeCount).toBe(expectedEdgeCount(graph));
    expect(mapped.variableCount).toBe(graph.variables?.length ?? 0);
    expect(mapped.eventCount).toBe(3);
  });

  it("maps node 0 (flow/doN) with correct ports, literal, and resolved types", () => {
    const node = findNode(mapped, 0);
    expect(node.op).toBe("flow/doN");
    expect(node.category).toBe("flow");
    expect(node.label).toBe("doN");
    expect(node.knownSpec).toBe(true);

    findPort(node, "flow-in", "in");
    findPort(node, "flow-in", "reset");
    findPort(node, "flow-out", "out");
    expect(findPort(node, "value-in", "n").type).toBe("int");
    expect(findPort(node, "value-out", "currentCount").type).toBe("int");

    expect(node.literals.n).toEqual({ type: "int", value: [5] });
  });

  it("maps node 27 (math/eq) reading node 0's currentCount output", () => {
    const node = findNode(mapped, 27);
    expect(node.op).toBe("math/eq");
    expect(node.category).toBe("math");
    // "a" is a value ref onto node 0's currentCount (int); "b" is an inline
    // literal int. math/eq's generic F/int overload should resolve "a" via
    // propagation from node 0's already-concrete "currentCount" output.
    expect(findPort(node, "value-in", "a").type).toBe("int");
    expect(findPort(node, "value-in", "b").type).toBe("int");
    expect(findPort(node, "value-out", "value").type).toBe("bool");

    const edge = mapped.edges.find((e) => e.kind === "value" && e.sourceNode === 0 && e.targetNode === 27);
    expect(edge).toBeDefined();
    expect(edge?.sourcePort).toBe("value-out:currentCount");
    expect(edge?.targetPort).toBe("value-in:a");
    expect(edge?.type).toBe("int");
  });

  it("maps node 30 (debug/log) with dynamic message-parameter ports from presence", () => {
    const node = findNode(mapped, 30);
    expect(node.op).toBe("debug/log");
    // debug/log declares no fixed value sockets in the registry (configSockets:
    // "logMessage") - "0"/"1" only exist because mapGraph unions in presence.
    expect(findPort(node, "value-in", "0").type).toBe("int");
    expect(node.literals["1"]).toEqual({ type: "int", value: [5] });
  });

  it("maps node 33 (variable/set) with subtitle and config-resolved type", () => {
    const node = findNode(mapped, 33);
    expect(node.op).toBe("variable/set");
    expect(node.subtitle).toBe("TestResult_flow/doN_[currentCount]");
    expect(findPort(node, "value-in", "5").type).toBe("int");
  });

  it("produces no warnings for a well-formed corpus asset", () => {
    expect(mapped.warnings).toEqual([]);
  });
});

describe("mapGraph: event/send_and_receive fixture", () => {
  const graph = loadFixture("event-send_and_receive");
  const mapped = mapGraph(graph, 0);

  it("maps node/edge counts", () => {
    expect(mapped.nodeCount).toBe(graph.nodes.length);
    expect(mapped.edgeCount).toBe(expectedEdgeCount(graph));
  });

  it("resolves event/send's subtitle from the event declaration table", () => {
    const node = findNode(mapped, 0);
    expect(node.op).toBe("event/send");
    expect(node.category).toBe("event");
    expect(node.subtitle).toBe("_eventWithoutParametersb6d646f8-2845-4396-bf78-97c3d53c1870");
  });

  it("gives event/send and event/receive nodes value ports derived from the event declaration (spec L5046-L5088)", () => {
    // The registry no longer hard-codes payload sockets; they come from
    // events[configuration.event].values.
    const withParams = mapped.nodes.find(
      (n) => n.op === "event/receive" && Object.keys(graph.events?.[n.raw.configuration?.event?.value[0] as number]?.values ?? {}).includes("boolParameter")
    );
    expect(withParams).toBeDefined();
    expect(findPort(withParams!, "value-out", "boolParameter").type).toBe("bool");
    expect(findPort(withParams!, "value-out", "intParameter").type).toBe("int");
    expect(findPort(withParams!, "value-out", "floatParameter").type).toBe("float");
    const send = mapped.nodes.find(
      (n) => n.op === "event/send" && Object.keys(graph.events?.[n.raw.configuration?.event?.value[0] as number]?.values ?? {}).includes("boolParameter")
    );
    expect(send).toBeDefined();
    expect(findPort(send!, "value-in", "intParameter").type).toBe("int");
    // A receive of an event without declared values has no payload ports.
    const bare = mapped.nodes.find((n) => n.op === "event/receive" && !n.ports.some((p) => p.name === "boolParameter"));
    expect(bare === undefined || !bare.ports.some((p) => p.name === "expectedDuration")).toBe(true);
  });
});

describe("mapGraph: pointer/set_and_get fixture", () => {
  const graph = loadFixture("pointer-set_and_get");
  const mapped = mapGraph(graph, 0);

  it("maps node/edge counts", () => {
    expect(mapped.nodeCount).toBe(graph.nodes.length);
    expect(mapped.edgeCount).toBe(expectedEdgeCount(graph));
  });

  it("resolves pointer/set's value type from config.type and subtitle from config.pointer", () => {
    const node = findNode(mapped, 1);
    expect(node.op).toBe("pointer/set");
    expect(node.category).toBe("pointer");
    expect(node.subtitle).toBe("/extensions/KHR_lights_punctual/lights/[lightIndex]/color");
    expect(findPort(node, "value-in", "value").type).toBe("float3");
    // pointer-template segment "[lightIndex]" -> dynamic int value-in port,
    // discovered both via presence and the template-segment parser.
    expect(findPort(node, "value-in", "lightIndex").type).toBe("int");
  });
});

describe("mapGraph: smoke test over every monorepo example", () => {
  const monorepoExamplesDir = path.resolve(here, "..", "..", "gltf-interactivity", "examples");

  it("never throws mapping any examples/*/graph.json (skipped if monorepo absent)", () => {
    if (!existsSync(monorepoExamplesDir)) {
      console.warn(`SKIP: ${monorepoExamplesDir} not found`);
      return;
    }
    const entries = readdirSync(monorepoExamplesDir, { withFileTypes: true }).filter((e) => e.isDirectory());
    expect(entries.length).toBeGreaterThan(0);

    let mappedCount = 0;
    for (const entry of entries) {
      const graphJsonPath = path.join(monorepoExamplesDir, entry.name, "graph.json");
      if (!existsSync(graphJsonPath)) continue;
      const extension = JSON.parse(readFileSync(graphJsonPath, "utf8")) as {
        graphs: InteractivityGraph[];
        graph?: number;
      };
      const graph = extension.graphs[extension.graph ?? 0];
      expect(graph).toBeDefined();
      expect(() => mapGraph(graph!, extension.graph ?? 0)).not.toThrow();
      const mapped = mapGraph(graph!, extension.graph ?? 0);
      expect(mapped.nodeCount).toBe(graph!.nodes.length);
      mappedCount += 1;
    }
    expect(mappedCount).toBe(9);
  });
});
