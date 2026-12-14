import { useEffect, useMemo, useRef } from "react";
import * as d3 from "d3";
import type { Layout } from "./layout";
import type { Projection } from "./projection";
import { aggregateColor } from "./color";

export interface GraphViewProps {
  projection: Projection;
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
  const edgeLayout = useMemo(() => new Map(p.layout.edges.map((e) => [e.id, e])), [p.layout]);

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

  const line = d3
    .line<{ x: number; y: number }>()
    .x((d) => d.x)
    .y((d) => d.y);
  const dim = p.highlightNodes !== null;
  const ids = new Set(p.projection.edges.map((e) => e.id));
  const label = new Map(p.projection.nodes.map((n) => [n.id, n.label]));
  /** Antiparallel pairs are shifted apart perpendicular to their direction so both stay visible. */
  const shifted = (e: { id: string; source: string; target: string }, pts: { x: number; y: number }[]) => {
    if (!ids.has(`${e.target}>${e.source}`)) return pts;
    const a = pts[0];
    const b = pts[pts.length - 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const k = 5;
    const dx = (-(b.y - a.y) / len) * k;
    const dy = ((b.x - a.x) / len) * k;
    return pts.map((q) => ({ x: q.x + dx, y: q.y + dy }));
  };

  return (
    <svg ref={p.svgRef} className="graph" role="img" aria-label="Lineage graph" onClick={() => p.onSelect(null)}>
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M0,0L10,5L0,10z" fill="#667" />
        </marker>
      </defs>
      <g ref={gRef}>
        <g className="edges">
          {p.projection.edges.map((e) => {
            const l = edgeLayout.get(e.id);
            if (!l || l.points.length < 2) return null;
            const pts = shifted(e, l.points);
            const hi = p.highlightEdges?.has(e.id);
            const sel = p.selected === e.id;
            const back = l.back;
            return (
              <g key={e.id} opacity={dim && !hi && !sel ? 0.08 : 1}>
                <path
                  d={line(pts) ?? ""}
                  fill="none"
                  stroke={sel ? "#000" : hi ? "#222" : "#99a"}
                  strokeWidth={(back ? 1 : Math.min(6, 1 + Math.log2(e.supportCount))) * (sel ? 1.5 : 1)}
                  strokeDasharray={back ? "4 3" : undefined}
                  markerEnd="url(#arrow)"
                />
                <path
                  d={line(pts) ?? ""}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={10}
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
            const label = n.kind === "node" ? n.label : `${n.label}${n.kind === "group" ? ` (${n.members.length})` : ""}`;
            return (
              <g
                key={n.id}
                transform={`translate(${pl.x},${pl.y})`}
                opacity={dim && !hi && !sel ? 0.15 : 1}
                tabIndex={0}
                role="button"
                aria-label={`${n.kind} ${label}`}
                onClick={(ev) => (ev.stopPropagation(), p.onSelect(n.id))}
                onDoubleClick={(ev) => (ev.stopPropagation(), p.onExpand(n.id))}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter") p.onSelect(n.id);
                  if (ev.key === "e") p.onExpand(n.id);
                }}
              >
                <rect
                  width={pl.w}
                  height={pl.h}
                  rx={n.kind === "node" ? 3 : 8}
                  fill={fill}
                  stroke={sel ? "#000" : "#fff"}
                  strokeWidth={sel ? 3 : 1}
                  strokeDasharray={n.kind === "scc" ? "5 3" : undefined}
                />
                <text x={pl.w / 2} y={pl.h / 2} textAnchor="middle" dominantBaseline="central" fontSize={11} fill={textColor(fill)}>
                  {label.length > 44 ? label.slice(0, 43) + "…" : label}
                </text>
              </g>
            );
          })}
        </g>
      </g>
    </svg>
  );
}
