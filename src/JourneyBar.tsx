import { useMemo, useRef, useState } from "react";
import type { Journey } from "./journey";
import type { Model } from "./projection";

export interface JourneyPick {
  setStart(id: string): void;
  addStart(id: string): void;
  addEnd(id: string): void;
  /** Replaces the journey: starts = tables the procedure reads, ends = tables it writes. */
  setProcedure(name: string): void;
}

/** Start / end buttons for one underlying node. */
export function PickButtons({ id, pick }: { id: string; pick: JourneyPick }) {
  return (
    <span className="pick">
      <button title="Add as another start" onClick={() => pick.addStart(id)}>+Start</button>
      <button title="Add as journey end" onClick={() => pick.addEnd(id)}>+End</button>
    </span>
  );
}

export function NodeSearch({ model, pick, onFocus }: { model: Model; pick: JourneyPick; onFocus(id: string): void }) {
  const [q, setQ] = useState("");
  const shift = useRef(false);
  const done = () => { if (!shift.current) setQ(""); };
  const procHits = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (s.length < 2) return [];
    return [...model.procedures.values()]
      .filter((x) => x.name.toLowerCase().includes(s))
      .sort((a, b) => Number(!a.name.toLowerCase().startsWith(s)) - Number(!b.name.toLowerCase().startsWith(s)) || a.name.localeCompare(b.name))
      .slice(0, 10);
  }, [q, model]);
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (s.length < 2) return [];
    return model.graph.nodes
      .filter((n) => n.label.toLowerCase().includes(s) || n.qualifiedName.toLowerCase().includes(s))
      .sort((a, b) => Number(!a.label.toLowerCase().startsWith(s)) - Number(!b.label.toLowerCase().startsWith(s)) || a.label.localeCompare(b.label))
      .slice(0, 20);
  }, [q, model]);
  return (
    <div className="search">
      <input
        type="search"
        placeholder="Search node…"
        aria-label="Search node"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && setQ("")}
      />
      {(hits.length > 0 || procHits.length > 0) && (
        <ul role="listbox">
          {procHits.map((x) => (
            <li key={`proc:${x.name}`} className="proc">
              <span title={`${x.reads.length} read · ${x.writes.length} written`} onClick={() => (pick.setProcedure(x.name), setQ(""))}>
                <em>proc</em> {x.name} <small>{x.reads.length}→{x.writes.length}</small>
              </span>
              <button title="Start = tables read, End = tables written" onClick={() => (pick.setProcedure(x.name), setQ(""))}>Journey</button>
            </li>
          ))}
          {hits.map((n) => (
            <li key={n.id} onClickCapture={(e) => { shift.current = e.shiftKey; }}>
              <span title={n.qualifiedName} onClick={() => (onFocus(n.id), setQ(""))}>{n.label}</span>
              <PickButtons id={n.id} pick={{
                setStart: (x) => (pick.setStart(x), done()),
                addStart: (x) => (pick.addStart(x), done()),
                addEnd: (x) => (pick.addEnd(x), done()),
                setProcedure: pick.setProcedure,
              }} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export interface JourneyBarProps {
  model: Model;
  journey: Journey | null;
  starts: string[];
  ends: string[];
  detours: string[];
  playing: boolean;
  onRemove(kind: "start" | "end" | "via", id: string): void;
  onPlay(): void;
  onFit(): void;
  onClear(): void;
}

export function JourneyBar(p: JourneyBarProps) {
  if (!p.starts.length && !p.ends.length) return null;
  const lab = (id: string) => p.model.labelOf.get(id) ?? id;
  const chip = (kind: "start" | "end" | "via", id: string) => (
    <span key={`${kind}:${id}`} className={`chip ${kind}`}>
      {kind === "via" ? "via " : ""}{lab(id)}
      <button aria-label={`Remove ${kind} ${lab(id)}`} onClick={() => p.onRemove(kind, id)}>×</button>
    </span>
  );
  const j = p.journey;
  const missing = j?.pairs.filter((x) => !x.path) ?? [];
  const deadVias = j?.detours.filter((d) => !d.path) ?? [];
  return (
    <div className="journey-bar" aria-label="Journey">
      <strong>Journey</strong>
      {p.starts.map((s) => chip("start", s))}
      <span>→</span>
      {p.ends.length ? p.ends.map((e) => chip("end", e)) : <span className="muted">pick an end (+End)</span>}
      {p.detours.map((d) => chip("via", d))}
      {j && j.layers > 0 && p.ends.length > 0 && (
        <>
          <span className="muted">{j.nodes.length} nodes · {j.layers} steps</span>
          <button onClick={p.onPlay}>{p.playing ? "Pause" : "Play"}</button>
          <button onClick={p.onFit}>Fit journey</button>
        </>
      )}
      <button onClick={p.onClear}>Clear</button>
      {missing.length > 0 && (
        <span className="muted" role="status">
          unreachable: {missing.map((x) => `${lab(x.start)} → ${lab(x.end)}`).join(", ")}
        </span>
      )}
      {deadVias.length > 0 && <span className="muted">no route via {deadVias.map((d) => lab(d.via)).join(", ")}</span>}
    </div>
  );
}
