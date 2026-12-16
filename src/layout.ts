import { boxLines } from "./boxText";
import type { Projection, VisibleNode } from "./projection";
import { DEFAULT_THEME, type Theme } from "./theme";

export interface PlacedNode {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface PlacedEdge {
  id: string;
  back?: boolean;
  points: { x: number; y: number }[];
}
export interface Layout {
  nodes: PlacedNode[];
  edges: PlacedEdge[];
  width: number;
  height: number;
  engine: "elk" | "force";
}

const ELK_TIMEOUT_MS = 20000;

export interface ElkLike {
  layout(graph: any): Promise<any>;
}

/** A group or SCC with a single member renders as a plain node. */
export const isBox = (n: VisibleNode) => n.kind !== "node" && n.members.length > 1;
export const nodeName = (n: VisibleNode) => (n.kind !== "node" && n.members.length === 1 ? n.preview[0] : n.label);

/** Box size from caption lines and the number of edge attachment slots (largest side). */
export function nodeSize(n: VisibleNode, t: Theme = DEFAULT_THEME, degree = 0) {
  const slots = Math.min(t.boxMaxHeight, (degree + 1) * t.slotSpacing);
  if (!isBox(n)) {
    const w = Math.max(t.nodeMinWidth, Math.min(t.boxMaxWidth, nodeName(n).length * t.charWidth + t.boxPadX));
    return { w, h: Math.max(t.nodeHeight, slots) };
  }
  const lines = boxLines(n.preview, n.members.length);
  const longest = Math.max(0, ...lines.map((x) => x.length));
  const w = Math.max(t.groupMinWidth, Math.min(t.boxMaxWidth, longest * t.charWidth + t.boxPadX));
  return { w, h: Math.max(lines.length * t.groupLineHeight + 2 * t.groupPadBottom, slots) };
}

function degrees(p: Projection) {
  const deg = new Map<string, number>();
  const inn = new Map<string, number>();
  const out = new Map<string, number>();
  for (const e of p.edges) {
    inn.set(e.target, (inn.get(e.target) ?? 0) + 1);
    out.set(e.source, (out.get(e.source) ?? 0) + 1);
  }
  for (const n of p.nodes) deg.set(n.id, Math.max(inn.get(n.id) ?? 0, out.get(n.id) ?? 0));
  return deg;
}

export function signature(p: Projection): string {
  return (
    p.nodes.map((n) => n.id).join("\u0001") + "\u0002" + p.edges.map((e) => e.id).join("\u0001")
  );
}

/**
 * Weighted feedback-arc-set heuristic (Eades-Lin-Smyth): returns a node order whose
 * backward edges (the cycle-closing "back" edges) carry as little flow (supportCount)
 * as possible, so the dominant direction of a cycle stays forward.
 */
export function orderAndBackEdges(p: Projection) {
  const outE = new Map<string, { to: string; w: number }[]>();
  const inE = new Map<string, { from: string; w: number }[]>();
  for (const n of p.nodes) (outE.set(n.id, []), inE.set(n.id, []));
  for (const e of p.edges) {
    const w = Math.max(1, e.supportCount);
    outE.get(e.source)!.push({ to: e.target, w });
    inE.get(e.target)!.push({ from: e.source, w });
  }
  const outW = new Map<string, number>();
  const inW = new Map<string, number>();
  for (const n of p.nodes) {
    outW.set(n.id, outE.get(n.id)!.reduce((a, x) => a + x.w, 0));
    inW.set(n.id, inE.get(n.id)!.reduce((a, x) => a + x.w, 0));
  }
  const rank = (g: string) => (g === "reference-input" ? 0 : g === "raw-input" ? 1 : g === "intermediate" ? 2 : 3);
  const nodes = [...p.nodes].sort((a, b) => rank(a.group) - rank(b.group) || a.id.localeCompare(b.id));
  const remaining = new Set(nodes.map((n) => n.id));
  const head: string[] = [];
  const tail: string[] = [];
  const remove = (id: string) => {
    remaining.delete(id);
    for (const x of outE.get(id)!) inW.set(x.to, inW.get(x.to)! - x.w);
    for (const x of inE.get(id)!) outW.set(x.from, outW.get(x.from)! - x.w);
  };
  while (remaining.size) {
    let moved = true;
    while (moved) {
      moved = false;
      for (const n of nodes) {
        if (!remaining.has(n.id)) continue;
        if (outW.get(n.id) === 0) (tail.push(n.id), remove(n.id), (moved = true));
        else if (inW.get(n.id) === 0) (head.push(n.id), remove(n.id), (moved = true));
      }
    }
    let best: string | undefined;
    let bestDelta = -Infinity;
    for (const n of nodes) {
      if (!remaining.has(n.id)) continue;
      const d = outW.get(n.id)! - inW.get(n.id)!;
      if (d > bestDelta) (best = n.id, (bestDelta = d));
    }
    if (best !== undefined) (head.push(best), remove(best));
  }
  const order = [...head, ...tail.reverse()];
  // Adjacent-swap refinement: swap neighbours when the edge between them is heavier backwards.
  const weight = new Map<string, number>();
  for (const e of p.edges) weight.set(`${e.source}>${e.target}`, Math.max(1, e.supportCount));
  for (let pass = 0, changed = true; changed && pass < 100; pass++) {
    changed = false;
    for (let i = 0; i + 1 < order.length; i++) {
      const u = order[i];
      const v = order[i + 1];
      if ((weight.get(`${v}>${u}`) ?? 0) > (weight.get(`${u}>${v}`) ?? 0)) {
        order[i] = v;
        order[i + 1] = u;
        changed = true;
      }
    }
  }
  const pos = new Map(order.map((id, i) => [id, i]));
  const back = new Set(p.edges.filter((e) => pos.get(e.source)! >= pos.get(e.target)!).map((e) => e.id));
  return { order, back };
}

const cache = new Map<string, Layout>();

/** Hard layer constraints are only valid for nodes without incoming (FIRST) / outgoing (LAST) edges. */
function constraintFor(group: string, hasIn: boolean, hasOut: boolean): string | undefined {
  if ((group === "raw-input" || group === "reference-input") && !hasIn) return "FIRST";
  if (group === "operational-output" && !hasOut) return "LAST";
  return undefined;
}

/** ELK layered layout on the (already condensed) projection. Deterministic and cached. */
export async function layoutProjection(p: Projection, elk: ElkLike, theme: Theme = DEFAULT_THEME): Promise<Layout> {
  const key = signature(p);
  const hit = cache.get(key);
  if (hit) return hit;
  let result: Layout;
  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, rej) => {
      timer = setTimeout(() => rej(new Error("ELK layout timed out")), ELK_TIMEOUT_MS);
    });
    try {
      result = await Promise.race([elkLayout(p, elk, theme), timeout]);
    } finally {
      clearTimeout(timer);
    }
  } catch {
    result = forceLayout(p, theme);
  }
  cache.set(key, result);
  return result;
}

export async function elkLayout(p: Projection, elk: ElkLike, theme: Theme = DEFAULT_THEME): Promise<Layout> {
  const deg = degrees(p);
  const hasIn = new Set(p.edges.map((e) => e.target));
  const hasOut = new Set(p.edges.map((e) => e.source));
  const { order, back } = orderAndBackEdges(p);
  const byId = new Map(p.nodes.map((n) => [n.id, n]));
  const children = order.map((id) => byId.get(id)!).map((n) => {
    const { w, h } = nodeSize(n, theme, deg.get(n.id));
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
      "org.eclipse.elk.separateConnectedComponents": "true",
      "org.eclipse.elk.spacing.componentComponent": "30",
      "org.eclipse.elk.spacing.nodeNode": "12",
      "org.eclipse.elk.layered.spacing.nodeNodeBetweenLayers": "80",
      "org.eclipse.elk.layered.cycleBreaking.strategy": "MODEL_ORDER",
      "org.eclipse.elk.edgeRouting": "POLYLINE",
    },
    children,
    edges: p.edges.map((e) => {
      const w = back.has(e.id) ? "0" : "1";
      return {
        id: e.id,
        sources: [e.source],
        targets: [e.target],
        layoutOptions: {
          "org.eclipse.elk.layered.priority.direction": w,
          "org.eclipse.elk.layered.priority.shortness": w,
          "org.eclipse.elk.layered.priority.straightness": w,
        },
      };
    }),
  });
  return stackComponents(p, {
    engine: "elk",
    width: g.width ?? 0,
    height: g.height ?? 0,
    nodes: (g.children ?? []).map((c: any) => ({ id: c.id, x: c.x, y: c.y, w: c.width, h: c.height })),
    edges: (g.edges ?? []).map((e: any) => {
      const s = e.sections?.[0];
      const pts = s ? [s.startPoint, ...(s.bendPoints ?? []), s.endPoint] : [];
      return { id: e.id, points: pts, back: back.has(e.id) };
    }),
  });
}

/** Re-places disjoint (weakly connected) components in one column, largest first. */
export function stackComponents(p: Projection, l: Layout, gap = 40): Layout {
  const parent = new Map(p.nodes.map((n) => [n.id, n.id]));
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    parent.set(x, r);
    return r;
  };
  for (const e of p.edges) parent.set(find(e.source), find(e.target));
  const comps = new Map<string, { nodes: PlacedNode[]; minX: number; minY: number; maxX: number; maxY: number }>();
  for (const n of l.nodes) {
    const r = find(n.id);
    const c = comps.get(r) ?? { nodes: [], minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    c.nodes.push(n);
    c.minX = Math.min(c.minX, n.x);
    c.minY = Math.min(c.minY, n.y);
    c.maxX = Math.max(c.maxX, n.x + n.w);
    c.maxY = Math.max(c.maxY, n.y + n.h);
    comps.set(r, c);
  }
  if (comps.size <= 1) return l;
  const shift = new Map<string, { dx: number; dy: number }>();
  const ordered = [...comps.entries()].sort(
    (a, b) => b[1].nodes.length - a[1].nodes.length || a[0].localeCompare(b[0]),
  );
  let y = 0;
  let width = 0;
  for (const [r, c] of ordered) {
    shift.set(r, { dx: -c.minX, dy: y - c.minY });
    y += c.maxY - c.minY + gap;
    width = Math.max(width, c.maxX - c.minX);
  }
  const src = new Map(p.edges.map((e) => [e.id, e.source]));
  const nodes = l.nodes.map((n) => {
    const s = shift.get(find(n.id))!;
    return { ...n, x: n.x + s.dx, y: n.y + s.dy };
  });
  const edges = l.edges.map((e) => {
    const s = shift.get(find(src.get(e.id)!))!;
    return { ...e, points: e.points.map((q) => ({ x: q.x + s.dx, y: q.y + s.dy })) };
  });
  return { ...l, nodes, edges, width, height: y - gap };
}

/** Deterministic fallback: columns by BFS-free role/group, evenly stacked. */
export function forceLayout(p: Projection, theme: Theme = DEFAULT_THEME): Layout {
  const deg = degrees(p);
  const col: Record<string, number> = {
    "raw-input": 0,
    "reference-input": 0,
    intermediate: 1,
    "operational-output": 2,
  };
  const rows = [0, 0, 0];
  const nodes: PlacedNode[] = [];
  for (const n of p.nodes) {
    const { w, h } = nodeSize(n, theme, deg.get(n.id));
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
