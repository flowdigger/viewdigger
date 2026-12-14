# viewdigger
Flowdigger visualiser for navigation lineage JSON (`publishers/<name>/navigation/json/*.json`, version 1, `sql-lines-v1` evidence).

- React + TypeScript + Vite, D3 (SVG, pan/zoom), elkjs layered layout in a web worker.
- Collapsed overview by role group (raw, reference, intermediate, operational outputs); double-click or `e` expands groups and SCCs. Expansion is a projection only; edges are aggregated from the source graph, never invented.
- Select a node to highlight its upstream/downstream walks; details panel lists supports and expanded evidence.
- Journey: pick a start (search box or Details: `Start` / `+Start`) and one or more ends (`+End`). The journey is the union of the shortest path for every (start, end) pair (shared prefixes drawn once; unreachable pairs reported), laid out as a snake above the dimmed overview: steps run left to right and wrap to a new row when the row is full. Dashed arcs connect the start/end group boxes with the journey. Select a journey node to list on-route alternatives and `Add detour` (shortest start → via → end). `Play` reveals the journey step by step; `Fit journey` zooms to it.
- Pan (drag), zoom (wheel, +/− buttons, Fit). Standalone SVG and vector PDF export. Table-lineage v1 JSON is rejected with an explanatory error.

```bash
npm install
npm run dev        # open a file, drop it, or use ?data=<url>
npm test           # VIEWDIGGER_FIXTURE=<path> overrides the default real-data fixture
npm run build
```
