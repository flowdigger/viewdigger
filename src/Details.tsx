import type { Model, Projection } from "./projection";
import { edgeKey, GROUP_LABEL, type GroupId } from "./projection";
import { PickButtons, type JourneyPick } from "./JourneyBar";
import { JOURNEY_PREFIX } from "./GraphView";

const MAX = 150;

export interface DetailsProps {
  model: Model;
  projection: Projection;
  selected: string | null;
  expanded: { groups: Set<string>; sccs: Set<string> };
  onExpand(id: string): void;
  onCollapse(id: string): void;
  onFocus(id: string): void;
  pick: JourneyPick;
  /** Present while a journey is shown: off-journey neighbours that stay on a start → end route. */
  alternatives?: (id: string) => { next: string[]; prev: string[] };
  onDetour?(id: string): void;
}

function Supports({ model, a, b }: { model: Model; a: string; b: string }) {
  const sup = model.supportsByEdge.get(edgeKey(a, b)) ?? [];
  return (
    <ul className="supports">
      {sup.map((s, i) => (
        <li key={i}>
          <b>{s.operation || s.kind}</b> <span className="muted">{s.status}{s.derived ? " · derived" : ""}</span>
          <ul>
            {s.evidence.slice(0, 40).map((ev, j) => (
              <li key={j}><code>{ev}</code></li>
            ))}
            {s.evidence.length > 40 && <li className="muted">… {s.evidence.length - 40} more</li>}
          </ul>
        </li>
      ))}
    </ul>
  );
}

export function Details(p: DetailsProps) {
  const { model, projection, selected } = p;
  if (!selected) return <aside className="details"><p className="muted">Select a node or edge. Double-click (or press e) to expand.</p></aside>;

  const edge = projection.edges.find((e) => e.id === selected);
  if (edge) {
    return (
      <aside className="details">
        <h3>Edge</h3>
        <p>{projection.nodes.find((n) => n.id === edge.source)?.label} → {projection.nodes.find((n) => n.id === edge.target)?.label}</p>
        <p>{edge.edgeCount} underlying edges · {edge.supportCount} supports</p>
        {edge.underlying.slice(0, MAX).map((k) => {
          const [s, t] = k.split(">");
          return (
            <details key={k}>
              <summary>{model.graph.nodes.find((n) => n.id === s)?.label} → {model.graph.nodes.find((n) => n.id === t)?.label}</summary>
              <Supports model={model} a={s} b={t} />
            </details>
          );
        })}
        {edge.underlying.length > MAX && <p className="muted">… {edge.underlying.length - MAX} more</p>}
      </aside>
    );
  }

  const byId = new Map(model.graph.nodes.map((n) => [n.id, n]));
  const journeyId = selected.startsWith(JOURNEY_PREFIX) ? selected.slice(JOURNEY_PREFIX.length) : null;
  const node = journeyId ? null : projection.nodes.find((n) => n.id === selected);
  if (journeyId || node?.kind === "node") {
    const id = journeyId ?? node!.id;
    const n = byId.get(id)!;
    const alt = journeyId && p.alternatives?.(id);
    const group = model.groupOf.get(n.id)!;
    return (
      <aside className="details">
        <h3>{n.label}</h3>
        <p className="muted">{n.id}</p>
        <p>{GROUP_LABEL[group]} · {n.kind}{n.components.length ? ` · ${n.components.join(", ")}` : ""}</p>
        <div className="row">
          <span>{n.label}</span>
          <PickButtons id={n.id} pick={p.pick} />
        </div>
        {!journeyId && <p><button onClick={() => p.onCollapse(group)}>Collapse {GROUP_LABEL[group]}</button></p>}
        {alt && (
          <div className="alternatives">
            <h4>Alternatives</h4>
            {!alt.next.length && !alt.prev.length && <p className="muted">No other on-route neighbours.</p>}
            {(["prev", "next"] as const).map((dir) =>
              alt[dir].length ? (
                <div key={dir}>
                  <p className="muted">{dir === "next" ? "Other next hops" : "Other inputs"} ({alt[dir].length})</p>
                  <div className="rows">
                    {alt[dir].slice(0, MAX).map((o) => (
                      <div className="row" key={o}>
                        <span>{byId.get(o)?.label}</span> <button onClick={() => p.onDetour?.(o)}>Add detour</button>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null,
            )}
          </div>
        )}
        {(["inn", "out"] as const).map((dir) => (
          <div key={dir}>
            <h4>{dir === "inn" ? "Inputs" : "Outputs"}</h4>
            {model[dir].get(n.id)!.slice(0, MAX).map((o) => (
              <details key={o}>
                <summary>{byId.get(o)?.label}</summary>
                <div className="row">
                  <button onClick={() => p.onFocus(o)}>Go to</button>
                  <PickButtons id={o} pick={p.pick} />
                </div>
                {dir === "inn" ? <Supports model={model} a={o} b={n.id} /> : <Supports model={model} a={n.id} b={o} />}
              </details>
            ))}
          </div>
        ))}
      </aside>
    );
  }
  if (!node) return <aside className="details" />;
  const expandId = node.kind === "group" ? (node.group as GroupId) : node.id.replace(/^scc:/, "");
  return (
    <aside className="details">
      <h3>{node.label}</h3>
      <p>{node.members.length} members</p>
      <p><button onClick={() => p.onExpand(node.id)}>Expand {expandId}</button></p>
      <div className="rows">
        {node.members.slice(0, MAX).map((m) => (
          <div className="row" key={m}>
            <span>{byId.get(m)?.label}</span>
            <PickButtons id={m} pick={p.pick} />
          </div>
        ))}
        {node.members.length > MAX && <div className="muted">… {node.members.length - MAX} more</div>}
      </div>
    </aside>
  );
}
