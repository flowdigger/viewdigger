import { useEffect, useMemo, useRef } from "react";
import * as d3 from "d3";
import type { Layout } from "./layout";
import type { Projection } from "./projection";
import { aggregateColor } from "./color";
import { boxLines } from "./boxText";
import { routeEdges } from "./route";
import type { Theme } from "./theme";

export interface GraphViewProps {
  projection: Projection;
  theme: Theme;
  layout: Layout;
  colors: Map<string, string>;
  selected: string | null;
  highlightNodes: Set<string> | null;
  highlightEdges: Set<string> | null;
  onSelect(id: string | null): void;
  onExpand(id: string): void;
  svgRef: React.RefObject<SVGSVGElement>;
  controlsRef?: React.MutableRefObject<ViewControls | null>;
}

export interface ViewControls {
  zoomIn(): void;
  zoomOut(): void;
  fit(): void;
}

function textColor(bg: string) {
  const c = d3.color(bg)!.rgb();
  return c.r * 0.299 + c.g * 0.587 + c.b * 0.114 > 150 ? "#111" : "#fff";
}

export function GraphView(p: GraphViewProps) {
  const gRef = useRef<SVGGElement>(null);
  const zoomRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown>>();
  const placed = useMemo(() => new Map(p.layout.nodes.map((n) => [n.id, n])), [p.layout]);

  useEffect(() => {
    const svg = d3.select(p.svgRef.current!);
    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.02, 8])
      .on("zoom", (ev) => d3.select(gRef.current).attr("transform", ev.transform.toString()));
    zoomRef.current = zoom;
    svg.call(zoom);
    svg.on("dblclick.zoom", null);
    return () => {
      svg.on(".zoom", null);
    };
  }, [p.svgRef]);

  const fit = useMemo(
    () => () => {
      const svgEl = p.svgRef.current;
      if (!svgEl || !zoomRef.current) return;
      const { width, height } = svgEl.getBoundingClientRect();
      const lw = Math.max(1, p.layout.width);
      const lh = Math.max(1, p.layout.height);
      const k = Math.min(1, 0.9 * Math.min(width / lw, height / lh));
      d3.select(svgEl)
        .transition()
        .duration(window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 250)
        .call(zoomRef.current.transform, d3.zoomIdentity.translate((width - lw * k) / 2, (height - lh * k) / 2).scale(k));
    },
    [p.layout, p.svgRef],
  );

  useEffect(() => {
    fit();
  }, [fit]);

  useEffect(() => {
    if (!p.controlsRef) return;
    const by = (f: number) => () =>
      zoomRef.current && d3.select(p.svgRef.current!).transition().duration(150).call(zoomRef.current.scaleBy, f);
    p.controlsRef.current = { zoomIn: by(1.5), zoomOut: by(1 / 1.5), fit };
  }, [fit, p.controlsRef, p.svgRef]);

  const dim = p.highlightNodes !== null;
  const label = new Map(p.projection.nodes.map((n) => [n.id, n.label]));
  const routes = useMemo(() => routeEdges(p.projection.edges, p.layout, p.theme), [p.projection, p.layout, p.theme]);
  const isOn = (id: string) => p.selected === id || !!p.highlightEdges?.has(id);
  const edges = [...p.projection.edges].sort((x, y) => Number(isOn(x.id)) - Number(isOn(y.id)));

  return (
    <svg ref={p.svgRef} className="graph" role="img" aria-label="Lineage graph" onClick={() => p.onSelect(null)}>
      <g ref={gRef}>
        <g className="edges">
          {edges.map((e) => {
            const r = routes.get(e.id);
            if (!r) return null;
            const hi = !!p.highlightEdges?.has(e.id);
            const sel = p.selected === e.id;
            const cls = ["edge", r.back && "back", hi && "hi", sel && "selected", dim && !hi && !sel && "dim"];
            return (
              <g key={e.id} className={cls.filter(Boolean).join(" ")}>
                <path className="edge-line" d={r.d} strokeWidth={r.width} />
                <path className="edge-arrow" d={r.arrow} />
                <path
                  className="edge-hit"
                  d={r.d}
                  tabIndex={0}
                  role="button"
                  aria-label={`${label.get(e.source)} to ${label.get(e.target)}, ${e.edgeCount} edges, ${e.supportCount} supports`}
                  onClick={(ev) => (ev.stopPropagation(), p.onSelect(e.id))}
                  onKeyDown={(ev) => ev.key === "Enter" && p.onSelect(e.id)}
                />
              </g>
            );
          })}
        </g>
        <g className="nodes">
          {p.projection.nodes.map((n) => {
            const pl = placed.get(n.id);
            if (!pl) return null;
            const fill = aggregateColor(n.members, p.colors);
            const sel = p.selected === n.id;
            const hi = p.highlightNodes?.has(n.id);
            const isBox = n.kind !== "node";
            const name = isBox ? `${n.label} (${n.members.length})` : n.label;
            const maxChars = Math.floor((pl.w - p.theme.boxPadX) / p.theme.charWidth);
            const lines = isBox ? boxLines(n.preview, n.members.length, maxChars) : [];
            const ink = textColor(fill);
            return (
              <g
                key={n.id}
                className={["node", `kind-${n.kind}`, sel && "selected", dim && !hi && !sel && "dim"].filter(Boolean).join(" ")}
                transform={`translate(${pl.x},${pl.y})`}
                tabIndex={0}
                role="button"
                aria-label={`${n.kind} ${name}`}
                onClick={(ev) => (ev.stopPropagation(), p.onSelect(n.id))}
                onDoubleClick={(ev) => (ev.stopPropagation(), p.onExpand(n.id))}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter") p.onSelect(n.id);
                  if (ev.key === "e") p.onExpand(n.id);
                }}
              >
                <title>{name}</title>
                <rect width={pl.w} height={pl.h} rx={isBox ? p.theme.groupRadius : p.theme.nodeRadius} fill={fill} />
                {isBox ? (
                  <>
                    <text className="count" x={p.theme.countInset} y={p.theme.groupHeaderHeight / 2 + 2} dominantBaseline="central" fill={ink}>
                      {n.members.length}
                    </text>
                    {lines.map((ln, i) => (
                      <text
                        key={i}
                        x={pl.w / 2}
                        y={p.theme.groupHeaderHeight + (pl.h - p.theme.groupHeaderHeight) / 2 + (i - (lines.length - 1) / 2) * p.theme.groupLineHeight}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill={ink}
                      >
                        {ln}
                      </text>
                    ))}
                  </>
                ) : (
                  <text x={pl.w / 2} y={pl.h / 2} textAnchor="middle" dominantBaseline="central" fill={ink}>
                    {name.length > 44 ? name.slice(0, 43) + "…" : name}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </g>
    </svg>
  );
}
