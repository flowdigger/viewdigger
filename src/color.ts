import type { Model } from "./projection";
import { reachability } from "./projection";

export const ROLE_COLORS = {
  "raw-input": "#FF6200",
  "reference-input": "#4D0020",
  "operational-output": "#7724FF",
} as const;
export const NEUTRAL = "#8a8f98";

type Lab = [number, number, number];

const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

export function hexToOklab(hex: string): Lab {
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function oklabToHex([L, a, b]: Lab): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return (
    "#" +
    rgb
      .map((c) => Math.round(Math.min(1, Math.max(0, gam(Math.min(1, Math.max(0, c))))) * 255))
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("")
  );
}

/** Weighted blend in OKLab; weights need not be normalised. */
export function blend(colors: { color: string; weight: number }[]): string {
  const total = colors.reduce((a, c) => a + c.weight, 0);
  if (total <= 0) return NEUTRAL;
  const acc: Lab = [0, 0, 0];
  for (const c of colors) {
    const lab = hexToOklab(c.color);
    for (let i = 0; i < 3; i++) acc[i] += (lab[i] * c.weight) / total;
  }
  return oklabToHex(acc);
}

/** Per-node color: roles keep their palette; others blend by upstream inputs and downstream outputs. */
export function nodeColors(m: Model): Map<string, string> {
  const res = new Map<string, string>();
  for (const n of m.graph.nodes) {
    const g = m.groupOf.get(n.id)!;
    if (g !== "intermediate") {
      res.set(n.id, ROLE_COLORS[g]);
      continue;
    }
    const { upstream, downstream } = reachability(m, n.id);
    let raw = 0;
    let ref = 0;
    let outp = 0;
    for (const u of upstream) {
      const ug = m.groupOf.get(u);
      if (ug === "raw-input") raw++;
      else if (ug === "reference-input") ref++;
    }
    for (const d of downstream) if (m.groupOf.get(d) === "operational-output") outp++;
    res.set(
      n.id,
      blend([
        { color: ROLE_COLORS["raw-input"], weight: Math.min(1, raw) * (raw / (raw + ref || 1)) },
        { color: ROLE_COLORS["reference-input"], weight: Math.min(1, ref) * (ref / (raw + ref || 1)) },
        { color: ROLE_COLORS["operational-output"], weight: Math.min(1, outp) },
      ]),
    );
  }
  return res;
}

/** Color for a visible aggregate: blend of its members' colors. */
export function aggregateColor(members: string[], colors: Map<string, string>): string {
  const counts = new Map<string, number>();
  for (const id of members) {
    const c = colors.get(id) ?? NEUTRAL;
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return blend([...counts].map(([color, weight]) => ({ color, weight })));
}
