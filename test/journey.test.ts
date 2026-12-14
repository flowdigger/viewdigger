import { existsSync, readFileSync } from "node:fs";
import ELK from "elkjs/lib/elk.bundled.js";
import { describe, expect, it } from "vitest";
import { alternatives, buildJourney, corridor, detourPath, shortestPath } from "../src/journey";
import { layoutJourney } from "../src/journeyLayout";
import { layoutProjection, type Layout } from "../src/layout";
import { parseNavigationGraph } from "../src/model";
import { buildModel, project } from "../src/projection";
import { DEFAULT_THEME } from "../src/theme";

const REAL =
  process.env.VIEWDIGGER_FIXTURE ??
  "/Users/cs79en/Developer/Projects/lineage/work/build/lineage-uniform/9.publish/publishers/business-preprocessor/navigation/json/business-preprocessor-facility.json";

const id = (x: string) => `urn:fd:table:vortex:dsa:${x}`;
const lab = (x: string) => x.split(":").pop()!;

/** Builds a navigation graph from `a>b` edge specs; `a>b*3` gives the edge 3 supports. */
function graph(specs: string[], roles: Record<string, string> = {}) {
  const names = new Set<string>();
  const edges = specs.map((s) => {
    const [ab, n] = s.split("*");
    const [a, b] = ab.split(">");
    names.add(a).add(b);
    const support = Array.from({ length: Number(n ?? 1) }, (_, i) => ({ id: `${ab}${i}`, evidence: [] }));
    return { source: id(a), target: id(b), support };
  });
  const nodes = [...names].map((n) => ({
    id: id(n),
    roles: roles[n] ? [{ name: roles[n], side: roles[n] === "raw-input" ? "left" : "right" }] : [],
  }));
  return buildModel(parseNavigationGraph({ version: 1, evidenceFormat: "sql-lines-v1", nodes, edges }));
}

const names = (p: string[] | null) => p?.map(lab) ?? null;

describe("journey", () => {
  it("shortest path prefers heavier edges on ties, deterministically", () => {
    const m = graph(["s>a", "s>b*4", "a>t", "b>t", "s>c", "c>d", "d>t"]);
    expect(names(shortestPath(m, id("s"), id("t")))).toEqual(["s", "b", "t"]);
    expect(shortestPath(m, id("t"), id("s"))).toBeNull();
  });

  it("merges shared prefixes and reports unreachable pairs", () => {
    const m = graph(["s>a", "a>b", "b>t1", "b>t2", "x>y"]);
    const j = buildJourney(m, [id("s")], [id("t1"), id("t2"), id("y")]);
    expect(j.nodes.map(lab).sort()).toEqual(["a", "b", "s", "t1", "t2", "y"]);
    expect(j.edges.length).toBe(4);
    expect(j.pairs.filter((p) => !p.path).map((p) => lab(p.end))).toEqual(["y"]);
    expect(j.layer.get(id("t1"))).toBe(3);
    expect(j.layer.get(id("t2"))).toBe(3);
  });

  it("detour goes from nearest start through via to nearest end", () => {
    const m = graph(["s>a", "a>t", "s>v", "v>w", "w>t"]);
    expect(names(detourPath(m, [id("s")], [id("t")], id("w")))).toEqual(["s", "v", "w", "t"]);
    const j = buildJourney(m, [id("s")], [id("t")], [id("w")]);
    expect(j.nodes.map(lab).sort()).toEqual(["a", "s", "t", "v", "w"]);
    expect(detourPath(m, [id("s")], [id("t")], id("zzz"))).toBeNull();
  });

  it("alternatives are off-journey neighbours still on a start → end route", () => {
    const m = graph(["s>a", "a>t", "s>v", "v>t", "s>dead", "u>a"]);
    const j = buildJourney(m, [id("s")], [id("t")]);
    const alt = alternatives(m, j, id("s"), corridor(m, [id("s")], [id("t")]));
    const onPath = j.nodes.map(lab);
    expect([...alt.next.map(lab), ...onPath]).toContain("v");
    expect(alt.next.map(lab)).not.toContain("dead");
    expect(alt.next.some((x) => j.nodes.includes(x))).toBe(false);
    const altA = alternatives(m, j, j.nodes[1], corridor(m, [id("s")], [id("t")]));
    expect(altA.prev.map(lab)).not.toContain("u"); // u is not downstream of the start
  });

  it("cycles inside the journey become back edges, layering stays finite", () => {
    const m = graph(["s>a", "a>b", "b>t", "b>a", "t>x", "x>a"]);
    const j = buildJourney(m, [id("s")], [id("t")], [id("x")]);
    expect(j.back.size).toBeGreaterThan(0);
    expect(Math.max(...j.layer.values())).toBeLessThan(j.nodes.length);
  });
});

const overview: Layout = {
  engine: "elk",
  width: 400,
  height: 100,
  nodes: [
    { id: "group:raw-input", x: 0, y: 0, w: 100, h: 40 },
    { id: "group:operational-output", x: 300, y: 0, w: 100, h: 40 },
  ],
  edges: [],
};

describe("journey layout", () => {
  const chain = Array.from({ length: 14 }, (_, i) => `n${i}>n${i + 1}`);
  const m = graph(chain, { n0: "raw-input", n14: "operational-output" });
  const repOf = new Map(m.graph.nodes.map((n) => [n.id, `group:${m.groupOf.get(n.id)}`]));
  const j = buildJourney(m, [id("n0")], [id("n14")]);
  const L = layoutJourney(j, m, overview, repOf, DEFAULT_THEME);

  it("snakes: rows wrap at the row width, every row starts left", () => {
    const t = DEFAULT_THEME;
    const K = Math.floor((t.journeyMinRowWidth - t.journeyColGap + t.journeyColGap) / (t.journeyNodeWidth + t.journeyColGap));
    expect(L.columns).toBe(K);
    expect(L.rows.length).toBe(Math.ceil(15 / K));
    for (const n of L.nodes) expect(n.x + n.w).toBeLessThanOrEqual(L.width);
    for (const r of L.rows) {
      const first = L.nodes.find((n) => n.layer === r.firstLayer)!;
      expect(first.col).toBe(0);
    }
  });

  it("no two journey nodes overlap", () => {
    for (const a of L.nodes)
      for (const b of L.nodes)
        if (a !== b)
          expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
  });

  it("wrap edges leave the row end and enter the next row start, via the channel between rows", () => {
    const wraps = L.edges.filter((e) => e.kind === "wrap");
    expect(wraps.length).toBe(L.rows.length - 1);
    for (const e of wraps) {
      const s = L.nodes.find((n) => n.id === e.source)!;
      const t = L.nodes.find((n) => n.id === e.target)!;
      expect(s.col).toBe(L.columns - 1);
      expect(t.col).toBe(0);
      expect(t.row).toBe(s.row + 1);
      const channel = e.points[2].y;
      const r = L.rows[s.row];
      expect(channel).toBeGreaterThan(r.y + r.h);
      expect(channel).toBeLessThan(L.rows[t.row].y);
      expect(e.points[0].x).toBe(s.x + s.w);
    }
  });

  it("context arcs connect start/end nodes with their overview groups below the strip", () => {
    expect(L.offsetY).toBe(L.height + DEFAULT_THEME.journeyGap);
    const start = L.arcs.find((a) => a.kind === "start")!;
    const end = L.arcs.find((a) => a.kind === "end")!;
    expect(start.rep).toBe("group:raw-input");
    expect(end.rep).toBe("group:operational-output");
    expect(start.d.startsWith(`M50,${L.offsetY}`)).toBe(true);
    expect(L.totalHeight).toBe(L.offsetY + overview.height);
  });

  it("start arcs sit west of the black gutter lines and share a trunk below the strip", () => {
    const start = L.arcs.find((a) => a.kind === "start")!;
    const n = L.nodes.find((x) => x.id === start.node)!;
    const gutter = n.x - DEFAULT_THEME.journeyColGap / 2;
    const xs = [...start.d.matchAll(/(-?\d+(?:\.\d+)?),/g)].map((x) => Number(x[1]));
    expect(Math.min(...xs)).toBeLessThan(gutter);
    expect(start.d).toMatch(/^M[\d.]+,[\d.]+L/);
  });
});

describe.skipIf(!existsSync(REAL))("journey on real data", () => {
  const m = buildModel(parseNavigationGraph(JSON.parse(readFileSync(REAL, "utf8"))));
  const byLabel = (x: string) => m.graph.nodes.find((n) => n.label === x)!.id;
  const raw = byLabel("raw_facility");
  const outs = ["v_facility_dsa", "v_facility_event_dsa", "v_facility_fact_dsa", "v_facility_amount_org_dsa"].map(byLabel);

  it("raw_facility → v_facility_dsa is a 5-node shortest path", () => {
    const p = shortestPath(m, raw, outs[0])!;
    expect(p.length).toBe(5);
    expect(lab(p[0])).toBe("raw_facility");
    expect(lab(p[4])).toBe("v_facility_dsa");
    for (let i = 1; i < p.length; i++) expect(m.out.get(p[i - 1])).toContain(p[i]);
    expect(shortestPath(m, raw, outs[0])).toEqual(p);
  });

  it("four outputs merge on their shared prefix", async () => {
    const j = buildJourney(m, [raw], outs);
    expect(j.pairs.every((p) => p.path)).toBe(true);
    expect(j.nodes.length).toBeLessThanOrEqual(9);
    expect(j.nodes.filter((x) => lab(x) === "valid_facility").length).toBe(1);
    const p = project(m, { groups: new Set(), sccs: new Set() });
    const l = await layoutProjection(p, new ELK());
    const repOf = new Map<string, string>();
    p.nodes.forEach((n) => n.members.forEach((x) => repOf.set(x, n.id)));
    const L = layoutJourney(j, m, l, repOf);
    expect(L.nodes.length).toBe(j.nodes.length);
    expect(L.arcs.filter((a) => a.kind === "end").length).toBe(4);
    expect(L.arcs.find((a) => a.kind === "start")!.rep).toBe("group:raw-input");
  }, 120000);
});
