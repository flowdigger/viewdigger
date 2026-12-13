import { existsSync, readFileSync } from "node:fs";
import ELK from "elkjs/lib/elk.bundled.js";
import { describe, expect, it } from "vitest";
import { blend, hexToOklab, oklabToHex, ROLE_COLORS } from "../src/color";
import { forceLayout, layoutProjection, orderAndBackEdges } from "../src/layout";
import { parseNavigationGraph } from "../src/model";
import { buildModel, project } from "../src/projection";

const REAL =
  process.env.VIEWDIGGER_FIXTURE ??
  "/Users/cs79en/Developer/Projects/lineage/work/build/lineage-uniform/9.publish/publishers/business-preprocessor/navigation/json/business-preprocessor-facility.json";

describe("color", () => {
  it("round-trips OKLab", () => {
    for (const c of Object.values(ROLE_COLORS)) expect(oklabToHex(hexToOklab(c)).toLowerCase()).toBe(c.toLowerCase());
  });
  it("blend of single color is itself, none is neutral", () => {
    expect(blend([{ color: "#FF6200", weight: 3 }]).toLowerCase()).toBe("#ff6200");
    expect(blend([])).toBe("#8a8f98");
  });
});

describe.skipIf(!existsSync(REAL))("layout on real data", () => {
  const m = buildModel(parseNavigationGraph(JSON.parse(readFileSync(REAL, "utf8"))));
  const elk = new ELK();
  const open = { groups: new Set(["raw-input", "reference-input", "intermediate", "operational-output"]), sccs: new Set<string>() };

  it("places every visible node, deterministically, with inputs left of outputs on average", async () => {
    const p = project(m, open);
    const a = await layoutProjection(p, elk);
    expect(a.engine).toBe("elk");
    expect(a.nodes.length).toBe(p.nodes.length);
    const x = (g: string) => p.nodes.filter((n) => n.group === g).map((n) => a.nodes.find((l) => l.id === n.id)!.x);
    const mean = (v: number[]) => v.reduce((q, r) => q + r, 0) / v.length;
    expect(mean(x("raw-input"))).toBeLessThan(mean(x("operational-output")));
    const b = await layoutProjection(p, elk);
    expect(b).toBe(a);
  }, 120000);

  it("marks cycle-closing edges as back edges and none in a DAG", async () => {
    const p = project(m, { groups: open.groups, sccs: new Set(m.sccs.map((c) => c.id)) });
    const { order, back } = orderAndBackEdges(p);
    expect(order.length).toBe(p.nodes.length);
    expect(back.size).toBeGreaterThan(0);
    const pos = new Map(order.map((id, i) => [id, i]));
    const fwd = p.edges.filter((e) => !back.has(e.id));
    expect(fwd.every((e) => pos.get(e.source)! < pos.get(e.target)!)).toBe(true);
    const l = await layoutProjection(p, elk);
    expect(l.edges.filter((e) => e.back).length).toBe(back.size);
    expect(orderAndBackEdges(project(m, open)).back.size).toBe(0);
  }, 120000);

  it("fallback layout places all nodes", () => {
    const p = project(m, open);
    expect(forceLayout(p).nodes.length).toBe(p.nodes.length);
  });
});
