import type { NavGraph, Support } from "./model";

export interface Scc {
  id: string;
  members: string[];
}

/** Iterative Tarjan; returns only non-trivial components (size > 1 or self-loop). */
export function computeSccs(g: NavGraph): Scc[] {
  const adj = new Map<string, string[]>();
  for (const n of g.nodes) adj.set(n.id, []);
  const selfLoop = new Set<string>();
  for (const e of g.edges) {
    adj.get(e.source)!.push(e.target);
    if (e.source === e.target) selfLoop.add(e.source);
  }
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const out: string[][] = [];
  let counter = 0;
  for (const root of g.nodes.map((n) => n.id)) {
    if (index.has(root)) continue;
    const work: { v: string; i: number }[] = [{ v: root, i: 0 }];
    index.set(root, counter);
    low.set(root, counter++);
    stack.push(root);
    onStack.add(root);
    while (work.length) {
      const f = work[work.length - 1];
      const nbrs = adj.get(f.v)!;
      if (f.i < nbrs.length) {
        const w = nbrs[f.i++];
        if (!index.has(w)) {
          index.set(w, counter);
          low.set(w, counter++);
          stack.push(w);
          onStack.add(w);
          work.push({ v: w, i: 0 });
        } else if (onStack.has(w)) {
          low.set(f.v, Math.min(low.get(f.v)!, index.get(w)!));
        }
      } else {
        if (low.get(f.v) === index.get(f.v)) {
          const comp: string[] = [];
          let w: string;
          do {
            w = stack.pop()!;
            onStack.delete(w);
            comp.push(w);
          } while (w !== f.v);
          if (comp.length > 1 || selfLoop.has(comp[0])) out.push(comp.sort());
        }
        work.pop();
        if (work.length) {
          const p = work[work.length - 1].v;
          low.set(p, Math.min(low.get(p)!, low.get(f.v)!));
        }
      }
    }
  }
  out.sort((a, b) => a[0].localeCompare(b[0]));
  return out.map((members, i) => ({ id: `scc-${i + 1}`, members }));
}

export type GroupId = "raw-input" | "reference-input" | "operational-output" | "intermediate";
export const GROUP_ORDER: GroupId[] = [
  "raw-input",
  "reference-input",
  "intermediate",
  "operational-output",
];
export const GROUP_LABEL: Record<GroupId, string> = {
  "raw-input": "Raw inputs",
  "reference-input": "Reference inputs",
  intermediate: "Intermediate",
  "operational-output": "Operational outputs",
};

export type VisibleKind = "group" | "scc" | "node";

export interface VisibleNode {
  id: string;
  kind: VisibleKind;
  label: string;
  group: GroupId;
  members: string[];
  /** Sorted labels of up to the first 3 members, for box captions. */
  preview: string[];
  side?: string;
}

export interface VisibleEdge {
  id: string;
  source: string;
  target: string;
  edgeCount: number;
  supportCount: number;
  /** underlying graph edges as `source>target` keys */
  underlying: string[];
}

export interface Projection {
  nodes: VisibleNode[];
  edges: VisibleEdge[];
  internalEdges: number;
}

export interface Expansion {
  groups: Set<string>;
  sccs: Set<string>;
}

export interface Procedure {
  name: string;
  /** Tables the procedure reads (edge sources), sorted by id. */
  reads: string[];
  /** Tables the procedure writes (edge targets), sorted by id. */
  writes: string[];
}

/** Procedure name is the 4th segment of a support id (`stitched|sql|<schema>|<proc>|<op>|<src>|<tgt>`). */
export const procedureOf = (supportId: string): string | undefined => supportId.split("|")[3] || undefined;

export interface Model {
  graph: NavGraph;
  labelOf: Map<string, string>;
  sccs: Scc[];
  sccOf: Map<string, Scc>;
  groupOf: Map<string, GroupId>;
  sideOf: Map<string, string>;
  out: Map<string, string[]>;
  inn: Map<string, string[]>;
  supportsByEdge: Map<string, Support[]>;
  procedures: Map<string, Procedure>;
}

export const edgeKey = (s: string, t: string) => `${s}>${t}`;

export function buildModel(graph: NavGraph): Model {
  const sccs = computeSccs(graph);
  const sccOf = new Map<string, Scc>();
  for (const s of sccs) for (const m of s.members) sccOf.set(m, s);
  const groupOf = new Map<string, GroupId>();
  const sideOf = new Map<string, string>();
  for (const n of graph.nodes) {
    const role =
      n.roles.find((r) => r.name === "operational-output") ??
      n.roles.find((r) => r.name === "raw-input") ??
      n.roles.find((r) => r.name === "reference-input");
    groupOf.set(n.id, (role?.name as GroupId) ?? "intermediate");
    if (role) sideOf.set(n.id, role.side);
  }
  const out = new Map<string, string[]>();
  const inn = new Map<string, string[]>();
  const supportsByEdge = new Map<string, Support[]>();
  for (const n of graph.nodes) {
    out.set(n.id, []);
    inn.set(n.id, []);
  }
  for (const e of graph.edges) {
    out.get(e.source)!.push(e.target);
    inn.get(e.target)!.push(e.source);
    supportsByEdge.set(edgeKey(e.source, e.target), e.support);
  }
  const labelOf = new Map(graph.nodes.map((n) => [n.id, n.label]));
  const reads = new Map<string, Set<string>>();
  const writes = new Map<string, Set<string>>();
  for (const e of graph.edges)
    for (const s of e.support) {
      const p = procedureOf(s.id);
      if (!p) continue;
      if (!reads.has(p)) (reads.set(p, new Set()), writes.set(p, new Set()));
      reads.get(p)!.add(e.source);
      writes.get(p)!.add(e.target);
    }
  const procedures = new Map<string, Procedure>(
    [...reads.keys()].sort().map((name) => [name, { name, reads: [...reads.get(name)!].sort(), writes: [...writes.get(name)!].sort() }]),
  );
  return { graph, labelOf, sccs, sccOf, groupOf, sideOf, out, inn, supportsByEdge, procedures };
}

export function project(m: Model, exp: Expansion): Projection {
  const rep = new Map<string, string>();
  const nodes = new Map<string, VisibleNode>();
  const add = (id: string, v: Omit<VisibleNode, "id" | "members" | "preview">, member: string) => {
    let n = nodes.get(id);
    if (!n) nodes.set(id, (n = { id, ...v, members: [], preview: [] }));
    n.members.push(member);
    rep.set(member, id);
  };
  for (const n of m.graph.nodes) {
    const group = m.groupOf.get(n.id)!;
    if (!exp.groups.has(group)) {
      add(`group:${group}`, { kind: "group", label: GROUP_LABEL[group], group }, n.id);
      continue;
    }
    const scc = m.sccOf.get(n.id);
    if (scc && !exp.sccs.has(scc.id)) {
      add(
        `scc:${scc.id}`,
        {
          kind: "scc",
          label: `${scc.id} (${scc.members.length} nodes)`,
          group: scc.members.every((x) => m.groupOf.get(x) === group) ? group : "intermediate",
        },
        n.id,
      );
      continue;
    }
    add(n.id, { kind: "node", label: n.label, group, side: m.sideOf.get(n.id) }, n.id);
  }
  for (const n of nodes.values())
    n.preview = n.members.map((x) => m.labelOf.get(x)!).sort().slice(0, 3);
  const agg = new Map<string, VisibleEdge>();
  let internalEdges = 0;
  for (const e of m.graph.edges) {
    const s = rep.get(e.source)!;
    const t = rep.get(e.target)!;
    if (s === t) {
      internalEdges++;
      continue;
    }
    const id = `${s}>${t}`;
    let a = agg.get(id);
    if (!a) agg.set(id, (a = { id, source: s, target: t, edgeCount: 0, supportCount: 0, underlying: [] }));
    a.edgeCount++;
    a.supportCount += e.support.length;
    a.underlying.push(edgeKey(e.source, e.target));
  }
  return { nodes: [...nodes.values()], edges: [...agg.values()], internalEdges };
}

/** Underlying nodes reachable forward and backward (directed walks) from a node. */
export function reachability(m: Model, start: string) {
  const walk = (adj: Map<string, string[]>) => {
    const seen = new Set<string>([start]);
    const q = [start];
    while (q.length) {
      const v = q.pop()!;
      for (const w of adj.get(v) ?? []) if (!seen.has(w)) (seen.add(w), q.push(w));
    }
    return seen;
  };
  return { downstream: walk(m.out), upstream: walk(m.inn) };
}
