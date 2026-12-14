import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { boxLines } from "../src/boxText";
import { crossings, arrowLength, roundedPath, routeEdges, slotOffsets, strokeWidth } from "../src/route";
import { DEFAULT_THEME, THEME_VARS } from "../src/theme";
import { isBox, nodeName, nodeSize, type Layout } from "../src/layout";

describe("theme", () => {
  const css = readFileSync("src/styles.css", "utf8");
  it("every theme var exists in styles.css with the default value", () => {
    for (const [key, name] of Object.entries(THEME_VARS)) {
      const m = css.match(new RegExp(`${name}:\\s*([0-9.]+)`));
      expect(m, name).toBeTruthy();
      expect(parseFloat(m![1]), name).toBe((DEFAULT_THEME as unknown as Record<string, number>)[key]);
    }
  });
});

describe("boxLines", () => {
  it("shows all names for <= 3", () => expect(boxLines(["a", "b", "c"], 3)).toEqual(["a", "b", "c"]));
  it("appends ... to third when more", () => expect(boxLines(["a", "b", "c"], 9)).toEqual(["a", "b", "c..."]));
});

describe("route", () => {
  it("rounds corners with 5px radius, clamped by short segments", () => {
    expect(roundedPath([{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }], 5)).toBe("M0,0L15,0Q20,0 20,5L20,20");
    expect(roundedPath([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 20 }], 5)).toContain("L2,0Q4,0 4,2");
  });
  it("spreads slots evenly, ordered by other end", () => {
    expect(slotOffsets({ y: 0, h: 40 }, [30, 10, 20])).toEqual([30, 10, 20]);
  });
  it("edges leave/enter perpendicular with stub >= 5px and arrow tip on box edge", () => {
    const layout: Layout = {
      width: 400, height: 100,
      nodes: [{ id: "a", x: 0, y: 0, w: 100, h: 40 }, { id: "b", x: 300, y: 50, w: 100, h: 40 }],
      edges: [{ id: "a>b", points: [{ x: 100, y: 20 }, { x: 300, y: 70 }] }],
    } as Layout;
    const e = { id: "a>b", source: "a", target: "b", edgeCount: 1, supportCount: 8, underlying: [] };
    const r = routeEdges([e], layout).get("a>b")!;
    const w = strokeWidth(e, false);
    expect(w).toBe(4);
    expect(r.d.startsWith("M100,20L")).toBe(true);
    expect(r.d).toContain("Q105,20");
    expect(r.arrow.startsWith("M300,70L")).toBe(true);
    expect(arrowLength(w)).toBe(12);
    expect(r.d.endsWith("L294,70")).toBe(true);
    expect(r.d).toContain("Q276,70");
  });
});

describe("sides and single groups", () => {
  const layout = {
    width: 400, height: 100,
    nodes: [{ id: "a", x: 0, y: 0, w: 100, h: 40 }, { id: "b", x: 300, y: 0, w: 100, h: 40 }],
    edges: [{ id: "a>b", points: [] }, { id: "b>a", points: [] }, { id: "a>b2", points: [] }],
  } as unknown as Layout;
  const mk = (id: string, source: string, target: string) => ({ id, source, target, edgeCount: 1, supportCount: 1, underlying: [] });
  it("edge toward a node on the left leaves west and enters east, joining that side's spread", () => {
    const r = routeEdges([mk("a>b", "a", "b"), mk("b>a", "b", "a")], layout);
    expect(r.get("a>b")!.d.startsWith("M100,")).toBe(true);
    expect(r.get("b>a")!.d.startsWith("M300,")).toBe(true);
    expect(r.get("b>a")!.arrow.startsWith("M100,")).toBe(true);
    expect(r.get("a>b")!.arrow.startsWith("M300,")).toBe(true);
    const r2 = routeEdges([mk("a>b", "a", "b"), mk("b>a", "b", "a")], layout);
    // a east side carries a>b out and b>a in: two slots at 1/3 and 2/3 of height
    const ys = [r2.get("a>b")!.d.match(/^M100,([\d.]+)/)![1], r2.get("b>a")!.arrow.match(/^M100,([\d.]+)/)![1]].map(Number).sort((x, y) => x - y);
    expect(ys[0]).toBeCloseTo(40 / 3);
    expect(ys[1]).toBeCloseTo(80 / 3);
  });
  it("single-member group is a plain node", () => {
    const one = { id: "g", kind: "group" as const, label: "Raw inputs", group: "raw" as never, members: ["x"], preview: ["x"] };
    const many = { ...one, members: ["x", "y"], preview: ["x", "y"] };
    expect(isBox(one)).toBe(false);
    expect(nodeName(one)).toBe("x");
    expect(isBox(many)).toBe(true);
    expect(nodeSize(one).h).toBe(26);
    expect(nodeSize(many).h).toBeGreaterThan(26);
  });
});

describe("uncrossing", () => {
  it("counts proper crossings only", () => {
    expect(crossings([{ x: 0, y: 0 }, { x: 10, y: 10 }], [{ x: 0, y: 10 }, { x: 10, y: 0 }])).toBe(1);
    expect(crossings([{ x: 0, y: 0 }, { x: 10, y: 0 }], [{ x: 0, y: 5 }, { x: 10, y: 5 }])).toBe(0);
  });
  it("orders a node's east slots so up-going edge is above down-going one", () => {
    const layout = {
      width: 400, height: 300,
      nodes: [{ id: "a", x: 0, y: 100, w: 100, h: 40 }, { id: "up", x: 300, y: 0, w: 100, h: 40 }, { id: "dn", x: 300, y: 200, w: 100, h: 40 }],
      edges: [{ id: "a>dn", points: [] }, { id: "a>up", points: [] }],
    } as unknown as Layout;
    const mk = (id: string, target: string) => ({ id, source: "a", target, edgeCount: 1, supportCount: 1, underlying: [] });
    const r = routeEdges([mk("a>dn", "dn"), mk("a>up", "up")], layout);
    const y = (id: string) => Number(r.get(id)!.d.match(/^M100,([\d.]+)/)![1]);
    expect(y("a>up")).toBeLessThan(y("a>dn"));
  });
});
