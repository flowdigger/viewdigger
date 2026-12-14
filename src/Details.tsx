import type { Model, Projection } from "./projection";
import { edgeKey, GROUP_LABEL, type GroupId } from "./projection";

const MAX = 150;

export interface DetailsProps {
  model: Model;
  projection: Projection;
  selected: string | null;
  expanded: { groups: Set<string>; sccs: Set<string> };
  onExpand(id: string): void;
  onCollapse(id: string): void;
  onFocus(id: string): void;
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

  const node = projection.nodes.find((n) => n.id === selected);
  if (!node) return <aside className="details" />;
  const byId = new Map(model.graph.nodes.map((n) => [n.id, n]));
  if (node.kind === "node") {
    const n = byId.get(node.id)!;
    const group = model.groupOf.get(n.id)!;
    return (
      <aside className="details">
        <h3>{n.label}</h3>
        <p className="muted">{n.id}</p>
        <p>{GROUP_LABEL[group]} · {n.kind}{n.components.length ? ` · ${n.components.join(", ")}` : ""}</p>
        <p>
          <button onClick={() => p.onCollapse(group)}>Collapse {GROUP_LABEL[group]}</button>
        </p>
        {(["inn", "out"] as const).map((dir) => (
          <div key={dir}>
            <h4>{dir === "inn" ? "Inputs" : "Outputs"}</h4>
            {model[dir].get(n.id)!.slice(0, MAX).map((o) => (
              <details key={o}>
                <summary>{byId.get(o)?.label}</summary>
                <button onClick={() => p.onFocus(o)}>Go to</button>
                {dir === "inn" ? <Supports model={model} a={o} b={n.id} /> : <Supports model={model} a={n.id} b={o} />}
              </details>
            ))}
          </div>
        ))}
      </aside>
    );
  }
  const expandId = node.kind === "group" ? (node.group as GroupId) : node.id.replace(/^scc:/, "");
  return (
    <aside className="details">
      <h3>{node.label}</h3>
      <p>{node.members.length} members</p>
      <p><button onClick={() => p.onExpand(node.id)}>Expand {expandId}</button></p>
      <ul>
        {node.members.slice(0, MAX).map((m) => <li key={m}>{byId.get(m)?.label}</li>)}
        {node.members.length > MAX && <li className="muted">… {node.members.length - MAX} more</li>}
      </ul>
    </aside>
  );
}
