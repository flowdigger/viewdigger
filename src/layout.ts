import type { Projection } from "./projection";

export interface PlacedNode {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface PlacedEdge {
  id: string;
  points: { x: number; y: number }[];
}
export interface Layout {
  nodes: PlacedNode[];
  edges: PlacedEdge[];
  width: number;
  height: number;
  engine: "elk" | "force";
}

export interface ElkLike {
  layout(graph: any): Promise<any>;
}

export function nodeSize(label: string, kind: string) {
  const w = Math.max(kind === "node" ? 110 : 170, Math.min(300, label.length * 6.6 + 24));
  return { w, h: kind === "node" ? 26 : 44 };
}

export function signature(p: Projection): string {
  return (
    p.nodes.map((n) => n.id).join("\u0001") + "\u0002" + p.edges.map((e) => e.id).join("\u0001")
  );
}

const cache = new Map<string, Layout>();

/** Hard layer constraints are only valid for nodes without incoming (FIRST) / outgoing (LAST) edges. */
function constraintFor(group: string, hasIn: boolean, hasOut: boolean): string | undefined {
  if ((group === "raw-input" || group === "reference-input") && !hasIn) return "FIRST";
  if (group === "operational-output" && !hasOut) return "LAST";
  return undefined;
}

/** ELK layered layout on the (already condensed) projection. Deterministic and cached. */
export async function layoutProjection(p: Projection, elk: ElkLike): Promise<Layout> {
  const key = signature(p);
  const hit = cache.get(key);
  if (hit) return hit;
  let result: Layout;
  try {
    result = await elkLayout(p, elk);
  } catch {
    result = forceLayout(p);
  }
  cache.set(key, result);
  return result;
}

export async function elkLayout(p: Projection, elk: ElkLike): Promise<Layout> {
  const hasIn = new Set(p.edges.map((e) => e.target));
  const hasOut = new Set(p.edges.map((e) => e.source));
  const children = p.nodes.map((n) => {
    const { w, h } = nodeSize(n.label, n.kind);
    const c = constraintFor(n.group, hasIn.has(n.id), hasOut.has(n.id));
    return {
      id: n.id,
      width: w,
      height: h,
      layoutOptions: c ? { "org.eclipse.elk.layered.layering.layerConstraint": c } : {},
    };
  });
  const g = await elk.layout({
    id: "root",
    layoutOptions: {
      "org.eclipse.elk.algorithm": "layered",
      "org.eclipse.elk.direction": "RIGHT",
      "org.eclipse.elk.randomSeed": "1",
      "org.eclipse.elk.spacing.nodeNode": "12",
      "org.eclipse.elk.layered.spacing.nodeNodeBetweenLayers": "80",
      "org.eclipse.elk.layered.cycleBreaking.strategy": "GREEDY",
      "org.eclipse.elk.edgeRouting": "POLYLINE",
    },
    children,
    edges: p.edges.map((e) => ({ id: e.id, sources: [e.source], targets: [e.target] })),
  });
  return {
    engine: "elk",
    width: g.width ?? 0,
    height: g.height ?? 0,
    nodes: (g.children ?? []).map((c: any) => ({ id: c.id, x: c.x, y: c.y, w: c.width, h: c.height })),
    edges: (g.edges ?? []).map((e: any) => {
      const s = e.sections?.[0];
      const pts = s ? [s.startPoint, ...(s.bendPoints ?? []), s.endPoint] : [];
      return { id: e.id, points: pts };
    }),
  };
}

/** Deterministic fallback: columns by BFS-free role/group, evenly stacked. */
export function forceLayout(p: Projection): Layout {
  const col: Record<string, number> = {
    "raw-input": 0,
    "reference-input": 0,
    intermediate: 1,
    "operational-output": 2,
  };
  const rows = [0, 0, 0];
  const nodes: PlacedNode[] = [];
  for (const n of p.nodes) {
    const { w, h } = nodeSize(n.label, n.kind);
    const c = col[n.group] ?? 1;
    nodes.push({ id: n.id, x: c * 360, y: rows[c], w, h });
    rows[c] += h + 12;
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges = p.edges.map((e) => {
    const s = byId.get(e.source)!;
    const t = byId.get(e.target)!;
    return {
      id: e.id,
      points: [
        { x: s.x + s.w, y: s.y + s.h / 2 },
        { x: t.x, y: t.y + t.h / 2 },
      ],
    };
  });
  return {
    engine: "force",
    nodes,
    edges,
    width: 3 * 360,
    height: Math.max(...rows),
  };
}
