/** Geometry constants live in CSS custom properties (src/styles.css); this reads them as numbers. */
export interface Theme {
  arrowPerStroke: number;
  arrowWidthRatio: number;
  stubMin: number;
  cornerRadius: number;
  slotSpacing: number;
  strokeBase: number;
  strokeMax: number;
  strokeBack: number;
  nodeRadius: number;
  groupRadius: number;
  nodeHeight: number;
  nodeMinWidth: number;
  groupMinWidth: number;
  boxMaxWidth: number;
  boxMaxHeight: number;
  boxPadX: number;
  charWidth: number;
  groupHeaderHeight: number;
  groupLineHeight: number;
  groupPadBottom: number;
  countInset: number;
  journeyGap: number;
  journeyColGap: number;
  journeyRowGap: number;
  journeyNodeGap: number;
  journeyNodeWidth: number;
  journeyMinRowWidth: number;
  journeyPlayMs: number;
}

export const THEME_VARS: Record<keyof Theme, string> = {
  arrowPerStroke: "--arrow-per-stroke",
  arrowWidthRatio: "--arrow-width-ratio",
  stubMin: "--stub-min",
  cornerRadius: "--corner-radius",
  slotSpacing: "--slot-spacing",
  strokeBase: "--stroke-base",
  strokeMax: "--stroke-max",
  strokeBack: "--stroke-back",
  nodeRadius: "--node-radius",
  groupRadius: "--group-radius",
  nodeHeight: "--node-height",
  nodeMinWidth: "--node-min-width",
  groupMinWidth: "--group-min-width",
  boxMaxWidth: "--box-max-width",
  boxMaxHeight: "--box-max-height",
  boxPadX: "--box-pad-x",
  charWidth: "--char-width",
  groupHeaderHeight: "--group-header-height",
  groupLineHeight: "--group-line-height",
  groupPadBottom: "--group-pad-bottom",
  countInset: "--count-inset",
  journeyGap: "--journey-gap",
  journeyColGap: "--journey-col-gap",
  journeyRowGap: "--journey-row-gap",
  journeyNodeGap: "--journey-node-gap",
  journeyNodeWidth: "--journey-node-width",
  journeyMinRowWidth: "--journey-min-row-width",
  journeyPlayMs: "--journey-play-ms",
};

/** Used outside the browser (tests); a test keeps these equal to styles.css. */
export const DEFAULT_THEME: Theme = {
  arrowPerStroke: 3,
  arrowWidthRatio: 0.9,
  stubMin: 5,
  cornerRadius: 5,
  slotSpacing: 3,
  strokeBase: 1,
  strokeMax: 6,
  strokeBack: 1,
  nodeRadius: 3,
  groupRadius: 8,
  nodeHeight: 26,
  nodeMinWidth: 110,
  groupMinWidth: 170,
  boxMaxWidth: 300,
  boxMaxHeight: 120,
  boxPadX: 24,
  charWidth: 6.6,
  groupHeaderHeight: 14,
  groupLineHeight: 14,
  groupPadBottom: 6,
  countInset: 6,
  journeyGap: 70,
  journeyColGap: 48,
  journeyRowGap: 56,
  journeyNodeGap: 10,
  journeyNodeWidth: 170,
  journeyMinRowWidth: 900,
  journeyPlayMs: 700,
};

export function readTheme(): Theme {
  if (typeof document === "undefined") return DEFAULT_THEME;
  const cs = getComputedStyle(document.documentElement);
  const theme = { ...DEFAULT_THEME };
  for (const key of Object.keys(THEME_VARS) as (keyof Theme)[]) {
    const v = parseFloat(cs.getPropertyValue(THEME_VARS[key]));
    if (Number.isFinite(v)) theme[key] = v;
  }
  return theme;
}
