import type { Journey } from "./journey";
import type { Layout } from "./layout";
import { edgeKey, type Model } from "./projection";
import { arrowLength, roundedPath, slotOffsets, strokeWidth, type Pt } from "./route";
import { DEFAULT_THEME, type Theme } from "./theme";

export interface JNode {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  layer: number;
  row: number;
  col: number;
}

export interface JEdge {
  key: string;
  source: string;
  target: string;
  back: boolean;
  /** Edge continues on a later row (snake wrap) or skips columns via a channel. */
  kind: "adjacent" | "skip" | "wrap" | "back";
  points: Pt[];
  d: string;
  arrow: string;
  width: number;
}

export interface JArc {
  id: string;
  kind: "start" | "end";
  node: string;
  rep: string;
  d: string;
  arrow: string;
}

export interface JRow {
  y: number;
  h: number;
  firstLayer: number;
  lastLayer: number;
}

export interface JourneyLayout {
  starts: string[];
  ends: string[];
  nodes: JNode[];
  edges: JEdge[];
  arcs: JArc[];
  rows: JRow[];
  columns: number;
  /** Strip size; the overview is drawn below it at y = offsetY. */
  width: number;
  height: number;
  offsetY: number;
  totalWidth: number;
  totalHeight: number;
}

const arrowHead = (tip: Pt, from: Pt, L: number, ratio: number) => {
  const len = Math.hypot(tip.x - from.x, tip.y - from.y) || 1;
  const ux = (tip.x - from.x) / len;
  const uy = (tip.y - from.y) / len;
  const hw = (L * ratio) / 2;
  const bx = tip.x - ux * L;
  const by = tip.y - uy * L;
  return `M${tip.x},${tip.y}L${bx - uy * hw},${by + ux * hw}L${bx + uy * hw},${by - ux * hw}Z`;
};

/**
 * Snake layout: journey layers become columns, left to right; when a row's width is full the
 * next layers continue on a new row, again from the left. Edges into a later row run through the
 * channel under their row and drop down the gutter left of the target.
 */
export function layoutJourney(
  j: Journey,
  m: Model,
  overview: Layout,
  repOf: Map<string, string>,
  t: Theme = DEFAULT_THEME,
): JourneyLayout {
  const w = t.journeyNodeWidth;
  const h = t.nodeHeight;
  const pitch = w + t.journeyColGap;
  const pad = t.journeyColGap / 2;
  const rowWidth = Math.max(overview.width, t.journeyMinRowWidth);
  const K = Math.max(1, Math.floor((rowWidth - 2 * pad + t.journeyColGap) / pitch));

  // Column membership, ordered by predecessor barycenter (first-visit order breaks ties).
  const cols: string[][] = Array.from({ length: j.layers }, () => []);
  const visit = new Map(j.nodes.map((n, i) => [n, i]));
  for (const n of j.nodes) cols[j.layer.get(n)!].push(n);
  const preds = new Map<string, string[]>(j.nodes.map((n) => [n, []]));
  for (const k of j.edges) {
    if (j.back.has(k)) continue;
    const [s, tg] = k.split(">");
    preds.get(tg)!.push(s);
  }
  const index = new Map<string, number>();
  // Tie-break that untangles context arcs: upper start nodes get the group further west, upper end nodes further east.
  const groupX = (n: string) => {
    const r = repOf.get(n);
    const b = r && overview.nodes.find((o) => o.id === r);
    return b ? b.x + b.w / 2 : 0;
  };
  const startSet = new Set(j.starts);
  const endSet = new Set(j.ends);
  const arcKey = (n: string) => (startSet.has(n) ? groupX(n) : endSet.has(n) ? -groupX(n) : 0);
  for (const col of cols) {
    const key = (n: string) => {
      const ps = preds.get(n)!.filter((p) => index.has(p));
      return ps.length ? ps.reduce((a, p) => a + index.get(p)!, 0) / ps.length : Infinity;
    };
    col.sort((a, b) => key(a) - key(b) || arcKey(a) - arcKey(b) || visit.get(a)! - visit.get(b)!);
    col.forEach((n, i) => index.set(n, i));
  }

  const rows: JRow[] = [];
  let y = t.journeyRowGap / 2;
  for (let first = 0; first < j.layers; first += K) {
    const last = Math.min(j.layers, first + K) - 1;
    const tallest = Math.max(1, ...cols.slice(first, last + 1).map((c) => c.length));
    const rh = tallest * (h + t.journeyNodeGap) - t.journeyNodeGap;
    rows.push({ y, h: rh, firstLayer: first, lastLayer: last });
    y += rh + t.journeyRowGap;
  }
  const height = rows.length ? y - t.journeyRowGap / 2 : 0;
  const usedCols = Math.min(K, Math.max(1, j.layers));
  const width = 2 * pad + usedCols * pitch - t.journeyColGap;

  const nodes: JNode[] = [];
  cols.forEach((col, layer) => {
    const row = Math.floor(layer / K);
    const r = rows[row];
    const colH = col.length * (h + t.journeyNodeGap) - t.journeyNodeGap;
    col.forEach((id, i) =>
      nodes.push({
        id,
        layer,
        row,
        col: layer % K,
        w,
        h,
        x: pad + (layer % K) * pitch,
        y: r.y + (r.h - colH) / 2 + i * (h + t.journeyNodeGap),
      }),
    );
  });
  const at = new Map(nodes.map((n) => [n.id, n]));

  // Edge ends spread over the east (out) and west (in) sides, ordered by the other end's y.
  const pairs = j.edges.map((k) => {
    const [s, tg] = k.split(">");
    return { k, s, tg };
  });
  const slot = new Map<string, number>();
  const spread = (side: "out" | "in") => {
    const by = new Map<string, { k: string; key: number }[]>();
    for (const e of pairs) {
      const self = side === "out" ? e.s : e.tg;
      const other = at.get(side === "out" ? e.tg : e.s)!;
      (by.get(self) ?? by.set(self, []).get(self)!).push({ k: e.k, key: other.y + other.row * 1e6 });
    }
    for (const [id, list] of by) {
      list.sort((a, b) => a.key - b.key || a.k.localeCompare(b.k));
      const ys = slotOffsets(at.get(id)!, list.map((_, i) => i));
      list.forEach((v, i) => slot.set(`${v.k}|${side}`, ys[i]));
    }
  };
  spread("out");
  spread("in");

  const edges: JEdge[] = pairs.map(({ k, s, tg }) => {
    const a = at.get(s)!;
    const b = at.get(tg)!;
    const back = j.back.has(k);
    const sup = m.supportsByEdge.get(edgeKey(s, tg))?.length ?? 0;
    const width = strokeWidth({ supportCount: sup }, back, t);
    const L = arrowLength(width, t);
    const sx = a.x + a.w;
    const sy = slot.get(`${k}|out`)!;
    const tx = b.x;
    const ty = slot.get(`${k}|in`)!;
    const g1 = sx + t.journeyColGap / 2;
    const g2 = tx - t.journeyColGap / 2;
    const srcRow = rows[a.row];
    let kind: JEdge["kind"];
    let mid: Pt[];
    if (back) {
      kind = "back";
      const cy = srcRow.y + srcRow.h + t.journeyRowGap * 0.25;
      mid = [{ x: g1, y: sy }, { x: g1, y: cy }, { x: g2, y: cy }, { x: g2, y: ty }];
    } else if (a.row === b.row && b.col === a.col + 1) {
      kind = "adjacent";
      mid = [{ x: g1, y: sy }, { x: g1, y: ty }];
    } else if (a.row === b.row) {
      kind = "skip";
      const cy = srcRow.y - t.journeyRowGap * 0.3;
      mid = [{ x: g1, y: sy }, { x: g1, y: cy }, { x: g2, y: cy }, { x: g2, y: ty }];
    } else {
      kind = "wrap";
      const cy = srcRow.y + srcRow.h + t.journeyRowGap * 0.5;
      mid = [{ x: g1, y: sy }, { x: g1, y: cy }, { x: g2, y: cy }, { x: g2, y: ty }];
    }
    const points = [{ x: sx, y: sy }, ...mid, { x: tx - L / 2, y: ty }];
    const hw = (L * t.arrowWidthRatio) / 2;
    return {
      key: k,
      source: s,
      target: tg,
      back,
      kind,
      points,
      d: roundedPath(points, t.cornerRadius),
      arrow: `M${tx},${ty}L${tx - L},${ty - hw}L${tx - L},${ty + hw}Z`,
      width,
    };
  });

  const offsetY = height + t.journeyGap;
  const placed = new Map(overview.nodes.map((n) => [n.id, n]));
  const arcs: JArc[] = [];
  const L = arrowLength(t.strokeBase + 1, t);
  /**
   * Context arcs stay out of the rows: they leave the node sideways (start: west, end: east) into the
   * column gutter, run down the gutter to the strip bottom, then curve to the overview box below.
   */
  const MARGIN = t.journeyColGap / 2 + 8; // clear of the black gutter lines at colGap/2
  const LANE = t.slotSpacing * 2;
  const split = Math.min(t.journeyGap / 3, 24);
  // Within a column the upper node takes the outermost lane, so lanes never cross lower nodes' stubs.
  const laneOf = new Map<string, number>();
  for (const [kind, ids] of [["start", j.starts], ["end", j.ends]] as const) {
    const byLayer = new Map<number, string[]>();
    for (const id of ids) {
      const n = at.get(id);
      if (n) (byLayer.get(n.layer) ?? byLayer.set(n.layer, []).get(n.layer)!).push(id);
    }
    for (const list of byLayer.values()) {
      list.sort((x, y) => at.get(y)!.y - at.get(x)!.y);
      list.forEach((id, i) => laneOf.set(`${kind}|${id}`, i));
    }
  }
  const arc = (kind: "start" | "end", id: string) => {
    const n = at.get(id);
    const rep = repOf.get(id);
    const r = rep && placed.get(rep);
    if (!n || !r) return;
    const k = laneOf.get(`${kind}|${id}`) ?? 0;
    const dir = kind === "start" ? -1 : 1;
    const sideX = kind === "start" ? n.x : n.x + n.w;
    const gx = sideX + dir * (MARGIN + k * LANE);
    const cy = n.y + n.h / 2;
    const top = { x: r.x + r.w / 2, y: r.y + offsetY };
    const splitY = height + split;
    const m = split / 2;
    const leg: Pt[] = [{ x: sideX, y: cy }, { x: gx, y: cy }, { x: gx, y: height }];
    if (kind === "end") {
      // Merge into the shared trunk right below the strip.
      const end = { x: top.x, y: top.y - L / 2 };
      arcs.push({
        id: `end:${id}`,
        kind,
        node: id,
        rep: rep!,
        d: `${roundedPath(leg, t.cornerRadius)}C${gx},${height + m} ${top.x},${splitY - m} ${top.x},${splitY}L${end.x},${end.y}`,
        arrow: arrowHead(top, { x: top.x, y: top.y - 10 }, L, t.arrowWidthRatio),
      });
    } else {
      // Shared trunk leaves the group and only fans out just below the strip.
      const rev = [...leg].reverse();
      rev[rev.length - 1] = { x: sideX - L / 2, y: cy };
      arcs.push({
        id: `start:${id}`,
        kind,
        node: id,
        rep: rep!,
        d: `M${top.x},${top.y}L${top.x},${splitY}C${top.x},${splitY - m} ${gx},${height + m} ${gx},${height}${roundedPath(rev, t.cornerRadius).replace(/^M[^LQ]+/, "")}`,
        arrow: arrowHead({ x: sideX, y: cy }, { x: gx, y: cy }, L, t.arrowWidthRatio),
      });
    }
  };
  j.starts.forEach((s) => arc("start", s));
  j.ends.forEach((e) => arc("end", e));

  return {
    starts: j.starts,
    ends: j.ends,
    nodes,
    edges,
    arcs,
    rows,
    columns: K,
    width,
    height,
    offsetY,
    totalWidth: Math.max(width, overview.width),
    totalHeight: offsetY + overview.height,
  };
}
