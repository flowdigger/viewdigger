import { edgeKey, type Model } from "./projection";

export interface JourneyPair {
  start: string;
  end: string;
  path: string[] | null;
}

export interface Journey {
  starts: string[];
  ends: string[];
  /** Underlying node ids, in first-visit order. */
  nodes: string[];
  /** Underlying edges as `source>target` keys (all real graph edges). */
  edges: string[];
  /** Edges closing a cycle inside the journey; drawn dashed and ignored for layering. */
  back: Set<string>;
  layer: Map<string, number>;
  layers: number;
  pairs: JourneyPair[];
  detours: { via: string; path: string[] | null }[];
}

const sortedAdj = new WeakMap<Model, { out: Map<string, string[]>; inn: Map<string, string[]> }>();

/** Neighbour lists ordered by edge support count (desc), then label: makes BFS ties deterministic. */
function adjacency(m: Model) {
  let a = sortedAdj.get(m);
  if (a) return a;
  const sup = (s: string, t: string) => m.supportsByEdge.get(edgeKey(s, t))?.length ?? 0;
  const lab = (x: string) => m.labelOf.get(x) ?? x;
  const sort = (from: string, list: string[], dir: "out" | "inn") =>
    [...new Set(list)].sort((x, y) => {
      const [sx, sy] = dir === "out" ? [sup(from, x), sup(from, y)] : [sup(x, from), sup(y, from)];
      return sy - sx || lab(x).localeCompare(lab(y)) || x.localeCompare(y);
    });
  a = {
    out: new Map([...m.out].map(([k, v]) => [k, sort(k, v, "out")])),
    inn: new Map([...m.inn].map(([k, v]) => [k, sort(k, v, "inn")])),
  };
  sortedAdj.set(m, a);
  return a;
}

/** BFS tree from `src`; `prev` maps each reached node to its parent (src → null). */
function bfs(adj: Map<string, string[]>, src: string) {
  const prev = new Map<string, string | null>([[src, null]]);
  const dist = new Map<string, number>([[src, 0]]);
  const q = [src];
  for (let i = 0; i < q.length; i++) {
    const v = q[i];
    for (const w of adj.get(v) ?? [])
      if (!prev.has(w)) (prev.set(w, v), dist.set(w, dist.get(v)! + 1), q.push(w));
  }
  return { prev, dist };
}

function unwind(prev: Map<string, string | null>, t: string): string[] {
  const p: string[] = [];
  for (let x: string | null = t; x !== null; x = prev.get(x)!) p.push(x);
  return p.reverse();
}

/** Shortest directed path (fewest hops) from s to t, or null when t is unreachable. */
export function shortestPath(m: Model, s: string, t: string): string[] | null {
  const { prev } = bfs(adjacency(m).out, s);
  return prev.has(t) ? unwind(prev, t) : null;
}

/** Shortest path from the nearest start through `via` to the nearest end, or null. */
export function detourPath(m: Model, starts: string[], ends: string[], via: string): string[] | null {
  const a = adjacency(m);
  const back = bfs(a.inn, via);
  const fwd = bfs(a.out, via);
  const pick = (cands: string[], dist: Map<string, number>) =>
    cands.filter((c) => dist.has(c)).sort((x, y) => dist.get(x)! - dist.get(y)! || x.localeCompare(y))[0];
  const s = pick(starts, back.dist);
  const e = pick(ends, fwd.dist);
  if (s === undefined || e === undefined) return null;
  const head = unwind(back.prev, s).reverse();
  const tail = unwind(fwd.prev, e);
  return [...head, ...tail.slice(1)];
}

/** Union of shortest paths for every (start, end) pair plus detours; shared prefixes merge naturally. */
export function buildJourney(m: Model, starts: string[], ends: string[], vias: string[] = []): Journey {
  const a = adjacency(m);
  const nodes: string[] = [];
  const seen = new Set<string>();
  const edges = new Set<string>();
  const addPath = (p: string[]) => {
    p.forEach((x, i) => {
      if (!seen.has(x)) (seen.add(x), nodes.push(x));
      if (i > 0) edges.add(edgeKey(p[i - 1], x));
    });
  };
  const pairs: JourneyPair[] = [];
  for (const s of starts) {
    const { prev } = bfs(a.out, s);
    for (const t of ends) {
      const path = prev.has(t) ? unwind(prev, t) : null;
      pairs.push({ start: s, end: t, path });
      if (path) addPath(path);
    }
  }
  const detours = vias.map((via) => ({ via, path: detourPath(m, starts, ends, via) }));
  for (const d of detours) if (d.path) addPath(d.path);
  // Bare endpoints still shown so the user sees what was picked.
  for (const x of [...starts, ...ends]) if (!seen.has(x)) (seen.add(x), nodes.push(x));

  const jOut = new Map<string, string[]>(nodes.map((n) => [n, []]));
  for (const k of edges) {
    const [s, t] = k.split(">");
    jOut.get(s)!.push(t);
  }
  const back = backEdges(nodes, starts, jOut);
  const layer = longestPathLayers(nodes, edges, back);
  const layers = nodes.length ? Math.max(...layer.values()) + 1 : 0;
  return { starts, ends, nodes, edges: [...edges], back, layer, layers, pairs, detours };
}

/** Iterative DFS from starts first (then remaining nodes); edges to a node on the stack are back edges. */
function backEdges(nodes: string[], starts: string[], out: Map<string, string[]>): Set<string> {
  const state = new Map<string, 1 | 2>();
  const back = new Set<string>();
  for (const root of [...starts, ...nodes]) {
    if (!out.has(root) || state.has(root)) continue;
    const stack: { v: string; i: number }[] = [{ v: root, i: 0 }];
    state.set(root, 1);
    while (stack.length) {
      const f = stack[stack.length - 1];
      const nb = out.get(f.v)!;
      if (f.i < nb.length) {
        const w = nb[f.i++];
        const st = state.get(w);
        if (st === 1) back.add(edgeKey(f.v, w));
        else if (st === undefined) (state.set(w, 1), stack.push({ v: w, i: 0 }));
      } else {
        state.set(f.v, 2);
        stack.pop();
      }
    }
  }
  return back;
}

function longestPathLayers(nodes: string[], edges: Set<string>, back: Set<string>): Map<string, number> {
  const indeg = new Map(nodes.map((n) => [n, 0]));
  const out = new Map<string, string[]>(nodes.map((n) => [n, []]));
  for (const k of edges) {
    if (back.has(k)) continue;
    const [s, t] = k.split(">");
    out.get(s)!.push(t);
    indeg.set(t, indeg.get(t)! + 1);
  }
  const layer = new Map(nodes.map((n) => [n, 0]));
  const q = nodes.filter((n) => indeg.get(n) === 0);
  for (let i = 0; i < q.length; i++) {
    const v = q[i];
    for (const w of out.get(v)!) {
      layer.set(w, Math.max(layer.get(w)!, layer.get(v)! + 1));
      indeg.set(w, indeg.get(w)! - 1);
      if (indeg.get(w) === 0) q.push(w);
    }
  }
  return layer;
}

/** Nodes downstream of any start and upstream of any end: candidates that keep a detour on-route. */
export function corridor(m: Model, starts: string[], ends: string[]) {
  const a = adjacency(m);
  const walk = (adj: Map<string, string[]>, roots: string[]) => {
    const seen = new Set(roots);
    const q = [...roots];
    while (q.length) for (const w of adj.get(q.pop()!) ?? []) if (!seen.has(w)) (seen.add(w), q.push(w));
    return seen;
  };
  return { fromStarts: walk(a.out, starts), toEnds: walk(a.inn, ends) };
}

/** Off-journey neighbours of `node` that still lie on some start → end route. */
export function alternatives(
  m: Model,
  j: Journey,
  node: string,
  c: { fromStarts: Set<string>; toEnds: Set<string> },
) {
  const a = adjacency(m);
  const inJ = new Set(j.nodes);
  const ok = (x: string) => !inJ.has(x) && c.fromStarts.has(x) && c.toEnds.has(x);
  return {
    next: (a.out.get(node) ?? []).filter(ok),
    prev: (a.inn.get(node) ?? []).filter(ok),
  };
}
