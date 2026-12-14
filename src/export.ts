const BAKED = ["fill", "stroke", "stroke-width", "stroke-dasharray", "opacity", "font-family", "font-size"];

/** Copies computed CSS onto the clone, since the standalone SVG has no stylesheet. */
function bakeStyles(live: Element, clone: Element) {
  const cs = getComputedStyle(live);
  const css = BAKED.map((k) => [k, cs.getPropertyValue(k)] as const)
    .filter(([k, v]) => v && !(k === "opacity" && v === "1"))
    .map(([k, v]) => `${k}:${v}`)
    .join(";");
  if (css) clone.setAttribute("style", css);
  [...live.children].forEach((c, i) => bakeStyles(c, clone.children[i]));
}

/** Standalone SVG: clones the live graph, drops interactivity, embeds minimal style. */
export function exportSvg(svg: SVGSVGElement, width: number, height: number): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  bakeStyles(svg, clone);
  const g = clone.querySelector("g")!;
  g.removeAttribute("transform");
  clone.querySelectorAll("[tabindex]").forEach((el) => {
    el.removeAttribute("tabindex");
    el.removeAttribute("role");
  });
  clone.querySelectorAll('.edge-hit').forEach((el) => el.remove());
  clone.querySelectorAll("[class]").forEach((el) => el.removeAttribute("class"));
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("viewBox", `0 0 ${Math.ceil(width)} ${Math.ceil(height)}`);
  clone.setAttribute("width", String(Math.ceil(width)));
  clone.setAttribute("height", String(Math.ceil(height)));
  const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
  style.textContent = "text{font-family:sans-serif}";
  clone.insertBefore(style, clone.firstChild);
  return new XMLSerializer().serializeToString(clone);
}

export function download(name: string, content: string | Blob, type: string) {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** Vector PDF: one page sized to the graph, scaled down if beyond PDF page limits. */
export async function exportPdf(svg: SVGSVGElement, width: number, height: number): Promise<Blob> {
  const [{ jsPDF }, { svg2pdf }] = await Promise.all([import("jspdf"), import("svg2pdf.js")]);
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-99999px;top:0";
  host.innerHTML = exportSvg(svg, width, height);
  document.body.appendChild(host);
  try {
    const scale = Math.min(1, 14000 / Math.max(width, height));
    const w = width * scale;
    const h = height * scale;
    const doc = new jsPDF({ unit: "pt", format: [w, h], orientation: w >= h ? "l" : "p" });
    await svg2pdf(host.firstElementChild as SVGSVGElement, doc, { x: 0, y: 0, width: w, height: h });
    return doc.output("blob");
  } finally {
    host.remove();
  }
}
