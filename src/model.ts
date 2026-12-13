export type RoleName = "raw-input" | "reference-input" | "operational-output";
export type RoleSide = "left" | "top" | "right";

export interface Role {
  name: RoleName | string;
  side: RoleSide | string;
}

export interface NavNode {
  id: string;
  roles: Role[];
  components: string[];
  label: string;
  schema: string;
  qualifiedName: string;
  kind: string;
}

export interface Support {
  id: string;
  kind: string;
  status: string;
  operation: string;
  derived: boolean;
  source: string;
  target: string;
  evidence: string[];
}

export interface NavEdge {
  source: string;
  target: string;
  support: Support[];
}

export interface NavGraph {
  version: number;
  flow: string;
  snapshotId: string;
  evidenceFormat: string;
  cyclePolicy: string;
  report?: string;
  nodes: NavNode[];
  edges: NavEdge[];
  cycles: { id: string; nodes: string[] }[];
}

export class DataFormatError extends Error {}

const URN = /^urn:fd:([^:]+):([^:]+):([^:]+):(.+)$/;

export function deriveFromUrn(id: string) {
  const m = URN.exec(id);
  if (!m) return { kind: "unknown", schema: "", label: id, qualifiedName: id };
  const [, kind, , schema, name] = m;
  const qualifiedName = `${schema}.${name}`;
  return { kind, schema, label: schema === "dsa" ? name : qualifiedName, qualifiedName };
}

/** Expands `prefix|L1,2,2` into one reference per line number; duplicates kept. */
export function expandEvidence(ref: string): string[] {
  const i = ref.lastIndexOf("|L");
  if (i < 0) return [ref];
  const nums = ref.slice(i + 2).split(",");
  if (!nums.every((n) => /^\d+$/.test(n))) return [ref];
  const prefix = ref.slice(0, i);
  return nums.map((n) => `${prefix}|L${n}`);
}

export function parseNavigationGraph(input: unknown): NavGraph {
  const d = input as Record<string, unknown> | null;
  if (!d || typeof d !== "object") throw new DataFormatError("Not a JSON object");
  if (Array.isArray(d.nodes) && Array.isArray(d.edges) && d.version === 1 && !d.evidenceFormat) {
    throw new DataFormatError(
      "This looks like table-lineage v1 JSON. Load the file from publishers/<name>/navigation/json instead.",
    );
  }
  if (d.version !== 1) throw new DataFormatError(`Unsupported version: ${String(d.version)}`);
  if (d.evidenceFormat !== "sql-lines-v1")
    throw new DataFormatError(`Unsupported evidenceFormat: ${String(d.evidenceFormat)}`);
  if (!Array.isArray(d.nodes) || !Array.isArray(d.edges))
    throw new DataFormatError("Missing nodes or edges");

  const nodes: NavNode[] = (d.nodes as Record<string, any>[]).map((n) => {
    const dv = deriveFromUrn(n.id);
    return {
      id: n.id,
      roles: n.roles ?? [],
      components: n.components ?? [],
      kind: dv.kind,
      schema: n.schema ?? dv.schema,
      qualifiedName: n.qualifiedName ?? dv.qualifiedName,
      label: n.label ?? dv.label,
    };
  });
  const ids = new Set(nodes.map((n) => n.id));
  const edges: NavEdge[] = (d.edges as Record<string, any>[]).map((e) => {
    if (!ids.has(e.source) || !ids.has(e.target))
      throw new DataFormatError(`Edge references unknown node: ${e.source} -> ${e.target}`);
    return {
      source: e.source,
      target: e.target,
      support: (e.support ?? []).map((s: Record<string, any>) => ({
        id: s.id ?? "",
        kind: s.kind ?? "",
        status: s.status ?? "",
        operation: s.operation ?? "",
        derived: !!s.derived,
        source: s.source ?? "",
        target: s.target ?? "",
        evidence: (s.evidence ?? []).flatMap(expandEvidence),
      })),
    };
  });
  return {
    version: 1,
    flow: String(d.flow ?? ""),
    snapshotId: String(d.snapshotId ?? ""),
    evidenceFormat: d.evidenceFormat,
    cyclePolicy: String(d.cyclePolicy ?? ""),
    report: d.report as string | undefined,
    nodes,
    edges,
    cycles: ((d.cycles as { id: string; nodes: string[] }[]) ?? []).map((c) => ({
      id: c.id,
      nodes: c.nodes,
    })),
  };
}
