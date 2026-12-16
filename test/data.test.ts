import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DataFormatError, deriveFromUrn, expandEvidence, parseNavigationGraph } from "../src/model";
import { buildModel, project, reachability, type Expansion } from "../src/projection";

const REAL =
  process.env.VIEWDIGGER_FIXTURE ??
  "/Users/cs79en/Developer/Projects/lineage/work/build/lineage-uniform/9.publish/publishers/business-preprocessor/navigation/json/business-preprocessor-facility.json";

describe("model", () => {
  it("derives labels from urn", () => {
    expect(deriveFromUrn("urn:fd:table:vortex:dsa:raw_facility")).toEqual({
      kind: "table",
      schema: "dsa",
      label: "raw_facility",
      qualifiedName: "dsa.raw_facility",
    });
  });
  it("expands grouped evidence keeping duplicates", () => {
    expect(expandEvidence("a.sql#x|insert|L89,128,128")).toEqual([
      "a.sql#x|insert|L89",
      "a.sql#x|insert|L128",
      "a.sql#x|insert|L128",
    ]);
    expect(expandEvidence("plain")).toEqual(["plain"]);
  });
  it("rejects wrong formats", () => {
    expect(() => parseNavigationGraph({ version: 1, nodes: [], edges: [] })).toThrow(DataFormatError);
    expect(() => parseNavigationGraph({ version: 2 })).toThrow(DataFormatError);
  });
});

describe.skipIf(!existsSync(REAL))("real navigation json", () => {
  const raw = JSON.parse(readFileSync(REAL, "utf8"));
  const g = parseNavigationGraph(raw);
  const m = buildModel(g);

  it("matches acceptance counts", () => {
    expect(g.nodes.length).toBe(959);
    expect(g.edges.length).toBe(2883);
    expect(g.edges.reduce((a, e) => a + e.support.length, 0)).toBe(3412);
    expect(g.nodes.filter((n) => n.roles.some((r) => r.name === "operational-output")).length).toBe(60);
  });
  it("computes SCCs equal to published cycles", () => {
    expect(m.sccs.length).toBe(16);
    expect(Math.max(...m.sccs.map((s) => s.members.length))).toBe(532);
    const pub = raw.cycles.map((c: { nodes: string[] }) => [...c.nodes].sort().join("|")).sort();
    expect(m.sccs.map((s) => s.members.join("|")).sort()).toEqual(pub);
  });
  const cases: [string, Expansion][] = [
    ["collapsed", { groups: new Set(), sccs: new Set() }],
    ["groups open", { groups: new Set(["raw-input", "reference-input", "intermediate", "operational-output"]), sccs: new Set() }],
    ["all open", { groups: new Set(["raw-input", "reference-input", "intermediate", "operational-output"]), sccs: new Set(["scc-1", "scc-2", "scc-3", "scc-4", "scc-5", "scc-6", "scc-7", "scc-8", "scc-9", "scc-10", "scc-11", "scc-12", "scc-13", "scc-14", "scc-15", "scc-16"]) }],
  ];
  for (const [name, exp] of cases) {
    it(`conserves edges and members when ${name}`, () => {
      const p = project(m, exp);
      expect(p.nodes.reduce((a, n) => a + n.members.length, 0)).toBe(959);
      expect(p.edges.reduce((a, e) => a + e.edgeCount, 0) + p.internalEdges).toBe(2883);
      const ids = new Set(p.nodes.map((n) => n.id));
      for (const e of p.edges) expect(ids.has(e.source) && ids.has(e.target)).toBe(true);
    });
  }
  it("fully expanded equals original graph", () => {
    const p = project(m, cases[2][1]);
    expect(p.nodes.length).toBe(959 - 0);
    expect(p.edges.length).toBe(2883);
  });
  it("reaches outputs downstream of a raw input", () => {
    const raw1 = g.nodes.find((n) => n.roles.some((r) => r.name === "raw-input"))!;
    const r = reachability(m, raw1.id);
    expect(r.downstream.size).toBeGreaterThan(1);
  });
});

describe("procedures", () => {
  it("derives reads and writes from support ids", () => {
    const sup = (id: string) => ({ id, kind: "dataflow", status: "PROVEN", operation: "insert", derived: false, source: "", target: "", evidence: [] });
    const t = (n: string) => `urn:fd:table:vortex:dsa:${n}`;
    const g = parseNavigationGraph({
      version: 1, flow: "f", snapshotId: "s", evidenceFormat: "sql-lines-v1", cyclePolicy: "x", cycles: [],
      nodes: ["a", "b", "c"].map((n) => ({ id: t(n) })),
      edges: [
        { source: t("a"), target: t("b"), support: [sup("stitched|sql|dsa|p1|insert|a|b")] },
        { source: t("b"), target: t("c"), support: [sup("stitched|sql|dsa|p1|insert|b|c"), sup("stitched|sql|dsa|p2|insert|b|c")] },
      ],
    });
    const p = buildModel(g).procedures;
    expect([...p.keys()]).toEqual(["p1", "p2"]);
    expect(p.get("p1")).toEqual({ name: "p1", reads: [t("a"), t("b")], writes: [t("b"), t("c")] });
    expect(p.get("p2")!.reads).toEqual([t("b")]);
  });
});
