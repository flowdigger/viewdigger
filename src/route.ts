import type { Layout, PlacedNode } from "./layout";
import type { VisibleEdge } from "./projection";
import { DEFAULT_THEME, type Theme } from "./theme";

export interface Pt {
  x: number;
  y: number;
}

export interface RoutedEdge {
  id: string;
  back: boolean;
  /** SVG path data, ending where the arrowhead starts. */
  d: string;
  /** Arrowhead triangle, tip on the target box edge. */
  arrow: string;
  width: number;
}

export function strokeWidth(e: { supportCount: number }, back: boolean, t: Theme = DEFAULT_THEME) {
  if (back) return t.strokeBack;
  return Math.min(t.strokeMax, t.strokeBase + Math.log2(Math.max(1, e.supportCount)));
}

export const arrowLength = (width: number, t: Theme = DEFAULT_THEME) => width * t.arrowPerStroke;

/** Polyline with every interior corner rounded by radius r (clamped to half of the adjacent segments). */
export function roundedPath(pts: Pt[], r: number): string {
  const p = pts.filter((q, i) => i === 0 || q.x !== pts[i - 1].x || q.y !== pts[i - 1].y);
  if (p.length < 2) return "";
  let d = `M${p[0].x},${p[0].y}`;
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i - 1];
    const b = p[i];
    const c = p[i + 1];
    const l1 = Math.hypot(b.x - a.x, b.y - a.y);
    const l2 = Math.hypot(c.x - b.x, c.y - b.y);
    const k = Math.min(r, l1 / 2, l2 / 2);
    const p1 = { x: b.x + ((a.x - b.x) / l1) * k, y: b.y + ((a.y - b.y) / l1) * k };
    const p2 = { x: b.x + ((c.x - b.x) / l2) * k, y: b.y + ((c.y - b.y) / l2) * k };
    d += `L${p1.x},${p1.y}Q${b.x},${b.y} ${p2.x},${p2.y}`;
  }
  const z = p[p.length - 1];
  return d + `L${z.x},${z.y}`;
}

/** Evenly spaced slot y positions along a box side, ordered by `keys` (the y of the other end). */
export function slotOffsets(node: { y: number; h: number }, keys: number[]): number[] {
  const order = keys.map((k, i) => [k, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out = new Array<number>(keys.length);
  order.forEach(([, i], rank) => {
    out[i] = node.y + (node.h * (rank + 1)) / (keys.length + 1);
  });
  return out;
}

/**
 * Orthogonal-style routes: edges leave a box's east side and enter the west side perpendicular,
 * spread evenly over that side, with rounded corners and an arrowhead sized from the stroke width.
 * Entry stub = max(stubMin, 2 x the largest arrow entering the box), so an arrow always fits straight.
 */
export function routeEdges(edges: VisibleEdge[], layout: Layout, t: Theme = DEFAULT_THEME): Map<string, RoutedEdge> {
  const nodes = new Map<string, PlacedNode>(layout.nodes.map((n) => [n.id, n]));
  const placed = new Map(layout.edges.map((e) => [e.id, e]));
  const usable = edges.filter((e) => nodes.has(e.source) && nodes.has(e.target) && placed.has(e.id));

  const width = new Map(usable.map((e) => [e.id, strokeWidth(e, !!placed.get(e.id)!.back, t)]));
  const outs = new Map<string, VisibleEdge[]>();
  const ins = new Map<string, VisibleEdge[]>();
  for (const e of usable) {
    (outs.get(e.source) ?? outs.set(e.source, []).get(e.source)!).push(e);
    (ins.get(e.target) ?? ins.set(e.target, []).get(e.target)!).push(e);
  }
  const otherY = (id: string) => {
    const n = nodes.get(id)!;
    return n.y + n.h / 2;
  };
  const srcY = new Map<string, number>();
  const tgtY = new Map<string, number>();
  for (const [id, list] of outs) {
    const ys = slotOffsets(nodes.get(id)!, list.map((e) => otherY(e.target)));
    list.forEach((e, i) => srcY.set(e.id, ys[i]));
  }
  for (const [id, list] of ins) {
    const ys = slotOffsets(nodes.get(id)!, list.map((e) => otherY(e.source)));
    list.forEach((e, i) => tgtY.set(e.id, ys[i]));
  }

  const result = new Map<string, RoutedEdge>();
  for (const e of usable) {
    const l = placed.get(e.id)!;
    const s = nodes.get(e.source)!;
    const tg = nodes.get(e.target)!;
    const w = width.get(e.id)!;
    const L = arrowLength(w, t);
    const maxArrowIn = Math.max(...ins.get(e.target)!.map((x) => arrowLength(width.get(x.id)!, t)));
    const stubIn = Math.max(t.stubMin, 2 * maxArrowIn);
    const stubOut = t.stubMin;

    const sx = s.x + s.w;
    const sy = srcY.get(e.id)!;
    const tx = tg.x;
    const ty = tgtY.get(e.id)!;
    const a = { x: sx + stubOut, y: sy };
    const b = { x: tx - stubIn, y: ty };
    const bends = l.points.slice(1, -1);
    const mid = bends.length ? bends : [{ x: (a.x + b.x) / 2, y: a.y }, { x: (a.x + b.x) / 2, y: b.y }];
    const pts = [{ x: sx, y: sy }, a, ...mid, b, { x: tx - L / 2, y: ty }];
    result.set(e.id, {
      id: e.id,
      back: !!l.back,
      d: roundedPath(pts, t.cornerRadius),
      arrow: `M${tx},${ty}L${tx - L},${ty - (L * t.arrowWidthRatio) / 2}L${tx - L},${ty + (L * t.arrowWidthRatio) / 2}Z`,
      width: w,
    });
  }
  return result;
}
