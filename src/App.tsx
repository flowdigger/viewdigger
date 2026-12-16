import { useEffect, useMemo, useRef, useState } from "react";
import { DataFormatError, parseNavigationGraph } from "./model";
import { buildModel, GROUP_LABEL, GROUP_ORDER, project, reachability, type Expansion } from "./projection";
import { aggregateColor, nodeColors, ROLE_COLORS } from "./color";
import ELK from "elkjs/lib/elk.bundled.js";
import { layoutProjection, type Layout } from "./layout";
import { GraphView, type ViewControls } from "./GraphView";
import { readTheme } from "./theme";
import { Details } from "./Details";
import { download, exportPdf, exportSvg } from "./export";
import { alternatives, buildJourney, corridor } from "./journey";
import { layoutJourney } from "./journeyLayout";
import { JourneyBar, NodeSearch, type JourneyPick } from "./JourneyBar";
import { JOURNEY_PREFIX } from "./GraphView";

export function App() {
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<ReturnType<typeof buildModel> | null>(null);
  const [exp, setExp] = useState<Expansion>({ groups: new Set(), sccs: new Set() });
  const [layout, setLayout] = useState<Layout | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [starts, setStarts] = useState<string[]>([]);
  const [ends, setEnds] = useState<string[]>([]);
  const [detours, setDetours] = useState<string[]>([]);
  const [step, setStep] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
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
      setStarts([]);
      setEnds([]);
      setDetours([]);
      setStep(null);
      setPlaying(false);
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
      elkRef.current = new ELK();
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

  const journey = useMemo(
    () => (data && starts.length ? buildJourney(data, starts, ends, detours) : null),
    [data, starts, ends, detours],
  );
  const jLayout = useMemo(
    () => (data && journey && layout ? layoutJourney(journey, data, layout, repOf, theme) : null),
    [data, journey, layout, repOf, theme],
  );
  const route = useMemo(() => (data && journey ? corridor(data, starts, ends) : null), [data, journey, starts, ends]);
  const totalW = jLayout ? jLayout.totalWidth : layout?.width ?? 0;
  const totalH = jLayout ? jLayout.totalHeight : layout?.height ?? 0;

  useEffect(() => {
    if (!playing || !jLayout || !journey) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const id = window.setTimeout(() => {
      const next = step === null || step >= journey.layers - 1 ? 0 : step + 1;
      setStep(next);
      const row = jLayout.rows.find((r) => next >= r.firstLayer && next <= r.lastLayer);
      if (row) controlsRef.current?.focus({ x: 0, y: row.y - theme.journeyRowGap / 2, w: jLayout.width, h: row.h + theme.journeyRowGap });
      if (next >= journey.layers - 1) setPlaying(false);
    }, step === null || reduce ? 0 : theme.journeyPlayMs);
    return () => window.clearTimeout(id);
  }, [playing, step, jLayout, journey, theme]);

  const resetPlay = () => (setStep(null), setPlaying(false));
  const uniq = (xs: string[], x: string) => (xs.includes(x) ? xs : [...xs, x]);
  const pick: JourneyPick = {
    setStart: (id) => (setStarts([id]), setDetours([]), resetPlay()),
    addStart: (id) => (setStarts((xs) => uniq(xs, id)), resetPlay()),
    setProcedure: (name) => {
      const proc = data?.procedures.get(name);
      if (!proc) return;
      setStarts(proc.reads);
      setEnds(proc.writes);
      setDetours([]);
      setError(null);
      resetPlay();
    },
    addEnd: (id) => {
      if (!starts.length) return setError("Pick a start first (Start), then add ends.");
      setEnds((xs) => uniq(xs, id));
      resetPlay();
    },
  };
  const removeFromJourney = (kind: "start" | "end" | "via", id: string) => {
    const drop = (xs: string[]) => xs.filter((x) => x !== id);
    if (kind === "start") setStarts(drop);
    else if (kind === "end") setEnds(drop);
    else setDetours(drop);
    if (selected === JOURNEY_PREFIX + id) setSelected(null);
    resetPlay();
  };
  const clearJourney = () => {
    setStarts([]);
    setEnds([]);
    setDetours([]);
    resetPlay();
    if (selected?.startsWith(JOURNEY_PREFIX)) setSelected(null);
  };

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
            <NodeSearch model={data} pick={pick} onFocus={(id) => {
              const r = repOf.get(id);
              if (r) setSelected(r);
            }} />
            <button disabled={!layout} onClick={() => layout && download(`${data.graph.flow}.svg`, exportSvg(svgRef.current!, totalW, totalH), "image/svg+xml")}>Export SVG</button>
            <button disabled={!layout} onClick={() => layout && exportPdf(svgRef.current!, totalW, totalH).then((b) => download(`${data.graph.flow}.pdf`, b, "application/pdf")).catch((e) => setError(`PDF export failed: ${String(e)}`))}>Export PDF</button>
            <span className="muted">
              {data.graph.flow} · {data.graph.nodes.length} nodes · {data.graph.edges.length} edges · {data.sccs.length} SCCs
              {projection && ` · showing ${projection.nodes.length} / ${projection.edges.length}`}
              {layout && ` · ${layout.engine}`}{busy && " · layout…"}
            </span>
          </>
        )}
      </header>
      {error && <div className="error" role="alert" onClick={() => setError(null)}>{error}</div>}
      {data && (
        <JourneyBar
          model={data}
          journey={journey}
          starts={starts}
          ends={ends}
          detours={detours}
          playing={playing}
          onRemove={removeFromJourney}
          onPlay={() => {
            if (playing) return setPlaying(false);
            if (step !== null && journey && step >= journey.layers - 1) setStep(null);
            setPlaying(true);
          }}
          onFit={() => (resetPlay(), controlsRef.current?.fitJourney())}
          onClear={clearJourney}
        />
      )}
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
            journey={ends.length ? jLayout : null}
            journeyStep={step}
            labelOf={data.labelOf}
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
              if (journey?.nodes.includes(id) && ends.length) return setSelected(JOURNEY_PREFIX + id);
              const r = repOf.get(id);
              if (r) setSelected(r);
            }}
            pick={pick}
            alternatives={journey && route && ends.length ? (id) => alternatives(data, journey, id, route) : undefined}
            onDetour={(id) => {
              setDetours((xs) => uniq(xs, id));
              setSelected(JOURNEY_PREFIX + id);
              resetPlay();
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
