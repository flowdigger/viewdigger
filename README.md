# viewdigger
Flowdigger visualiser for navigation lineage JSON (`publishers/<name>/navigation/json/*.json`, version 1, `sql-lines-v1` evidence).

- React + TypeScript + Vite, D3 (SVG, pan/zoom), elkjs layered layout in a web worker.
- Collapsed overview by role group (raw, reference, intermediate, operational outputs); double-click or `e` expands groups and SCCs. Expansion is a projection only; edges are aggregated from the source graph, never invented.
- Select a node to highlight its upstream/downstream walks; details panel lists supports and expanded evidence.
- Pan (drag), zoom (wheel, +/− buttons, Fit). Standalone SVG and vector PDF export. Table-lineage v1 JSON is rejected with an explanatory error.

```bash
npm install
npm run dev        # open a file, drop it, or use ?data=<url>
npm test           # VIEWDIGGER_FIXTURE=<path> overrides the default real-data fixture
npm run build
```
