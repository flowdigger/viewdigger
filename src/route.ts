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
  const cx = (id: string) => nodes.get(id)!.x + nodes.get(id)!.w / 2;
  const cy = (id: string) => nodes.get(id)!.y + nodes.get(id)!.h / 2;
  /** Edges toward a node on their left leave the west side and enter the east side; others east to west. */
  const forward = (e: VisibleEdge) => cx(e.target) >= cx(e.source);

  // Attachment slots per (node, side), shared by outgoing and incoming edges using that side.
  type End = { key: number; id: string; end: "out" | "in" };
  const bySide = new Map<string, End[]>();
  const push = (node: string, side: "E" | "W", v: End) => {
    const k = `${node}|${side}`;
    (bySide.get(k) ?? bySide.set(k, []).get(k)!).push(v);
  };
  /** Slope of the first leg leaving the side: up-going edges sort first so legs fan out without crossing. */
  const slope = (node: string, side: "E" | "W", p: Pt) => {
    const n = nodes.get(node)!;
    const sx = side === "E" ? n.x + n.w : n.x;
    return (p.y - (n.y + n.h / 2)) / (Math.abs(p.x - sx) + 1);
  };
  for (const e of usable) {
    const f = forward(e);
    const pts = placed.get(e.id)!.points;
    const bends = f ? pts.slice(1, -1) : [];
    const first = bends[0] ?? { x: cx(e.target), y: cy(e.target) };
    const last = bends[bends.length - 1] ?? { x: cx(e.source), y: cy(e.source) };
    const so = f ? "E" : "W";
    const ti = f ? "W" : "E";
    push(e.source, so, { key: slope(e.source, so, first), id: e.id, end: "out" });
    push(e.target, ti, { key: slope(e.target, ti, last), id: e.id, end: "in" });
  }
  const slot = new Map<string, number>();
  const assign = (k: string, list: End[]) => {
    const ys = slotOffsets({ y: nodes.get(k.split("|")[0])!.y, h: nodes.get(k.split("|")[0])!.h }, list.map((_, i) => i));
    list.forEach((v, i) => slot.set(`${v.id}|${v.end}`, ys[i]));
  };
  for (const [k, list] of bySide) {
    list.sort((p, q) => p.key - q.key || (p.id < q.id ? -1 : 1));
    assign(k, list);
  }
  const maxArrowIn = new Map<string, number>();
  for (const e of usable)
    maxArrowIn.set(e.target, Math.max(maxArrowIn.get(e.target) ?? 0, arrowLength(width.get(e.id)!, t)));

  const polyline = (e: VisibleEdge) => {
    const l = placed.get(e.id)!;
    const s = nodes.get(e.source)!;
    const tg = nodes.get(e.target)!;
    const L = arrowLength(width.get(e.id)!, t);
    const f = forward(e);
    const dir = f ? 1 : -1;
    const stubIn = Math.max(t.stubMin, 2 * maxArrowIn.get(e.target)!);
    const sx = f ? s.x + s.w : s.x;
    const sy = slot.get(`${e.id}|out`)!;
    const tx = f ? tg.x : tg.x + tg.w;
    const ty = slot.get(`${e.id}|in`)!;
    const a = { x: sx + dir * t.stubMin, y: sy };
    const b = { x: tx - dir * stubIn, y: ty };
    const bends = f ? l.points.slice(1, -1) : [];
    const mx = (a.x + b.x) / 2;
    const mid = bends.length ? bends : [{ x: mx, y: a.y }, { x: mx, y: b.y }];
    return { pts: [{ x: sx, y: sy }, a, ...mid, b, { x: tx - (dir * L) / 2, y: ty }], tx, ty, dir, L };
  };

  // Refinement: swap adjacent slots on a side while that removes crossings between the two edges.
  const pl = (e: VisibleEdge) => polyline(e).pts;
  const byId = new Map(usable.map((e) => [e.id, e]));
  for (let pass = 0, changed = true; changed && pass < 5; pass++) {
    changed = false;
    for (const list of bySide.values()) {
      for (let i = 0; i + 1 < list.length; i++) {
        const [p, q] = [list[i], list[i + 1]];
        const before = crossings(pl(byId.get(p.id)!), pl(byId.get(q.id)!));
        if (before === 0) continue;
        const ka = `${p.id}|${p.end}`;
        const kb = `${q.id}|${q.end}`;
        [list[i], list[i + 1]] = [q, p];
        const sa = slot.get(ka)!;
        slot.set(ka, slot.get(kb)!);
        slot.set(kb, sa);
        if (crossings(pl(byId.get(p.id)!), pl(byId.get(q.id)!)) < before) changed = true;
        else {
          [list[i], list[i + 1]] = [p, q];
          slot.set(kb, slot.get(ka)!);
          slot.set(ka, sa);
        }
      }
    }
  }

  const result = new Map<string, RoutedEdge>();
  for (const e of usable) {
    const { pts, tx, ty, dir, L } = polyline(e);
    const hw = (L * t.arrowWidthRatio) / 2;
    result.set(e.id, {
      id: e.id,
      back: !!placed.get(e.id)!.back,
      d: roundedPath(pts, t.cornerRadius),
      arrow: `M${tx},${ty}L${tx - dir * L},${ty - hw}L${tx - dir * L},${ty + hw}Z`,
      width: width.get(e.id)!,
    });
  }
  return result;
}

function ccw(a: Pt, b: Pt, c: Pt) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

/** Number of proper segment intersections between two polylines. */
export function crossings(p: Pt[], q: Pt[]): number {
  let n = 0;
  for (let i = 0; i + 1 < p.length; i++)
    for (let j = 0; j + 1 < q.length; j++) {
      const d1 = ccw(p[i], p[i + 1], q[j]);
      const d2 = ccw(p[i], p[i + 1], q[j + 1]);
      const d3 = ccw(q[j], q[j + 1], p[i]);
      const d4 = ccw(q[j], q[j + 1], p[i + 1]);
      if (d1 * d2 < 0 && d3 * d4 < 0) n++;
    }
  return n;
}
