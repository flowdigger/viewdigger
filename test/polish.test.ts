import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { boxLines } from "../src/boxText";
import { arrowLength, roundedPath, routeEdges, slotOffsets, strokeWidth } from "../src/route";
import { DEFAULT_THEME, THEME_VARS } from "../src/theme";
import type { Layout } from "../src/layout";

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
