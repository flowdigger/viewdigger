import { useEffect, useMemo, useRef, useState } from "react";
import { DataFormatError, parseNavigationGraph } from "./model";
import { buildModel, GROUP_LABEL, GROUP_ORDER, project, reachability, type Expansion } from "./projection";
import { aggregateColor, nodeColors, ROLE_COLORS } from "./color";
import ELK from "elkjs/lib/elk-api";
import elkWorkerUrl from "elkjs/lib/elk-worker.min.js?url";
import { layoutProjection, type Layout } from "./layout";
import { GraphView, type ViewControls } from "./GraphView";
import { readTheme } from "./theme";
import { Details } from "./Details";
import { download, exportPdf, exportSvg } from "./export";

export function App() {
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<ReturnType<typeof buildModel> | null>(null);
  const [exp, setExp] = useState<Expansion>({ groups: new Set(), sccs: new Set() });
  const [layout, setLayout] = useState<Layout | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const controlsRef = useRef<ViewControls | null>(null);
  const elkRef = useRef<InstanceType<typeof ELK>>();
  const seq = useRef(0);

  const load = (text: string) => {
    try {
      const model = buildModel(parseNavigationGraph(JSON.parse(text)));
      setData(model);
      setExp({ groups: new Set(), sccs: new Set() });
      setSelected(null);
      setError(null);
    } catch (e) {
      setData(null);
      setError(e instanceof DataFormatError ? e.message : `Cannot read file: ${String(e)}`);
    }
  };

  useEffect(() => {
    const url = new URLSearchParams(location.search).get("data");
    if (url) fetch(url).then((r) => r.text()).then(load).catch((e) => setError(String(e)));
  }, []);

  const theme = useMemo(readTheme, []);
  const colors = useMemo(() => (data ? nodeColors(data) : new Map<string, string>()), [data]);
  const projection = useMemo(() => (data ? project(data, exp) : null), [data, exp]);

  useEffect(() => {
    if (!projection) return;
    if (!elkRef.current)
      elkRef.current = new ELK({ workerUrl: elkWorkerUrl });
    const mine = ++seq.current;
    setBusy(true);
    layoutProjection(projection, elkRef.current, theme)
      .then((l) => {
        if (mine !== seq.current) return;
        setLayout(l);
        setBusy(false);
      })
      .catch((e) => {
        if (mine !== seq.current) return;
        setBusy(false);
        setError(String(e));
      });
  }, [projection]);

  const repOf = useMemo(() => {
    const m = new Map<string, string>();
    projection?.nodes.forEach((n) => n.members.forEach((x) => m.set(x, n.id)));
    return m;
  }, [projection]);

  const highlight = useMemo(() => {
    if (!data || !projection || !selected) return null;
    const vn = projection.nodes.find((n) => n.id === selected);
    if (!vn) return null;
    const up = new Set<string>();
    const down = new Set<string>();
    for (const m of vn.members) {
      const r = reachability(data, m);
      r.upstream.forEach((x) => up.add(x));
      r.downstream.forEach((x) => down.add(x));
    }
    const nodes = new Set<string>();
    [...up, ...down].forEach((x) => nodes.add(repOf.get(x)!));
    const edges = new Set<string>();
    for (const e of projection.edges)
      if (e.underlying.some((k) => {
        const [s, t] = k.split(">");
        return (up.has(s) && up.has(t)) || (down.has(s) && down.has(t));
      })) edges.add(e.id);
    return { nodes, edges };
  }, [data, projection, selected, repOf]);

  const expand = (id: string) => {
    if (id.startsWith("group:")) setExp((e) => ({ ...e, groups: new Set(e.groups).add(id.slice(6)) }));
    else if (id.startsWith("scc:")) setExp((e) => ({ ...e, sccs: new Set(e.sccs).add(id.slice(4)) }));
  };
  const collapse = (group: string) =>
    setExp((e) => {
      const groups = new Set(e.groups);
      groups.delete(group);
      return { ...e, groups };
    });
  const allOpen = () =>
    data && setExp({ groups: new Set(GROUP_ORDER), sccs: new Set(data.sccs.map((s) => s.id)) });

  return (
    <div className="app" onDragOver={(e) => e.preventDefault()} onDrop={(e) => {
      e.preventDefault();
      e.dataTransfer.files[0]?.text().then(load);
    }}>
      <header>
        <strong>viewdigger</strong>
        <label className="file">Open navigation JSON
          <input type="file" accept=".json" onChange={(e) => e.target.files?.[0]?.text().then(load)} />
        </label>
        {data && (
          <>
            <button onClick={() => setExp({ groups: new Set(), sccs: new Set() })}>Collapse all</button>
            <button onClick={() => setExp((e) => ({ ...e, groups: new Set(GROUP_ORDER) }))}>Expand groups</button>
            <button onClick={allOpen}>Expand all</button>
            <button disabled={!layout} onClick={() => layout && download(`${data.graph.flow}.svg`, exportSvg(svgRef.current!, layout.width, layout.height), "image/svg+xml")}>Export SVG</button>
            <button disabled={!layout} onClick={() => layout && exportPdf(svgRef.current!, layout.width, layout.height).then((b) => download(`${data.graph.flow}.pdf`, b, "application/pdf")).catch((e) => setError(`PDF export failed: ${String(e)}`))}>Export PDF</button>
            <span className="muted">
              {data.graph.flow} · {data.graph.nodes.length} nodes · {data.graph.edges.length} edges · {data.sccs.length} SCCs
              {projection && ` · showing ${projection.nodes.length} / ${projection.edges.length}`}
              {layout && ` · ${layout.engine}`}{busy && " · layout…"}
            </span>
          </>
        )}
      </header>
      {error && <div className="error" role="alert">{error}</div>}
      <main>
        {data && projection && layout ? (
          <GraphView
            projection={projection}
            theme={theme}
            layout={layout}
            colors={colors}
            selected={selected}
            highlightNodes={highlight?.nodes ?? null}
            highlightEdges={highlight?.edges ?? null}
            onSelect={setSelected}
            onExpand={expand}
            svgRef={svgRef}
            controlsRef={controlsRef}
          />
        ) : (
          <div className="empty">{data ? "Laying out…" : "Drop or open a navigation JSON file (publishers/<name>/navigation/json)."}</div>
        )}
        {data && layout && (
          <div className="zoom" role="group" aria-label="Zoom">
            <button aria-label="Zoom in" onClick={() => controlsRef.current?.zoomIn()}>+</button>
            <button aria-label="Zoom out" onClick={() => controlsRef.current?.zoomOut()}>−</button>
            <button aria-label="Fit to view" onClick={() => controlsRef.current?.fit()}>Fit</button>
          </div>
        )}
        {data && projection && (
          <Details
            model={data}
            projection={projection}
            selected={selected}
            expanded={exp}
            onExpand={expand}
            onCollapse={collapse}
            onFocus={(id) => {
              const r = repOf.get(id);
              if (r) setSelected(r);
            }}
          />
        )}
      </main>
      <footer>
        {GROUP_ORDER.map((g) => (
          <span key={g}><i style={{ background: g === "intermediate" ? aggregateColor([], colors) : ROLE_COLORS[g] }} /> {GROUP_LABEL[g]}</span>
        ))}
        <span className="muted">Intermediate colour blends upstream raw/reference and downstream output roles (OKLab). Dashed = SCC.</span>
      </footer>
    </div>
  );
}
