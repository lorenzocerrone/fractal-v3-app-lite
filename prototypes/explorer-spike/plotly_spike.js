import Plotly from "plotly.js-dist-min";
const url = "http://127.0.0.1:8997/plate.zarr/tables/big_features/table.parquet";
const polygon = [[0.2, 0.2], [1.6, 0.3], [1.5, 1.6], [0.3, 1.4]];
const q = new URLSearchParams(location.search);
const N = +(q.get("n") || 1e6), mode = q.get("mode") || "two";
const frame = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
const R = {};
const t0 = performance.now();
const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
worker.postMessage({ url, x: "feat_0", y: "feat_1", polygon });
const r = await new Promise((ok) => (worker.onmessage = (e) => ok(e.data)));
R.worker_total = performance.now() - t0;
const n = Math.min(N, r.n);
let t = performance.now();
const traces = [];
if (mode === "two") {
  let k = 0; for (let i = 0; i < n; i++) k += r.mask[i];
  const kx = new Float32Array(k), ky = new Float32Array(k), ox = new Float32Array(n - k), oy = new Float32Array(n - k);
  for (let i = 0, a = 0, b = 0; i < n; i++) {
    if (r.mask[i]) { kx[a] = r.positions[2 * i]; ky[a++] = r.positions[2 * i + 1]; }
    else { ox[b] = r.positions[2 * i]; oy[b++] = r.positions[2 * i + 1]; }
  }
  traces.push({ type: "scattergl", mode: "markers", name: "filtered out", x: ox, y: oy, marker: { size: 2, color: "#c4c8ce" }, hoverinfo: "skip" });
  traces.push({ type: "scattergl", mode: "markers", name: "kept", x: kx, y: ky, marker: { size: 2, color: "#257de0" } });
} else {
  const x = new Float32Array(n), y = new Float32Array(n), c = new Float32Array(n);
  for (let i = 0; i < n; i++) { x[i] = r.positions[2 * i]; y[i] = r.positions[2 * i + 1]; c[i] = r.mask[i]; }
  traces.push({ type: "scattergl", mode: "markers", x, y, marker: { size: 2, color: c, colorscale: [[0, "#c4c8ce"], [1, "#257de0"]] } });
}
R.split = performance.now() - t;
const el = document.getElementById("scatter");
t = performance.now();
await Plotly.newPlot(el, traces, { width: 800, height: 800, dragmode: "lasso", hovermode: "closest", margin: { l: 50, r: 10, t: 10, b: 40 }, showlegend: true }, { displaylogo: false });
await frame();
R.scatter_plot = performance.now() - t;
// Restyle: the filter changes, the plot is redrawn with new arrays (shuffled order of the same points).
// A filter change: new arrays for both traces (here the two swapped), drawn with Plotly.react.
t = performance.now();
await Plotly.react(el, [{ ...traces[0], x: traces[1].x, y: traces[1].y }, { ...traces[1], x: traces[0].x, y: traces[0].y }], el.layout);
await frame();
R.scatter_react = performance.now() - t;
await Plotly.react(el, traces, el.layout); await frame();
window.__marks = {};
window.addEventListener("mouseup", () => (window.__marks.up = performance.now()), true);
window.addEventListener("mousemove", () => (window.__marks.move = performance.now()), true);
el.on("plotly_selected", (ev) => { window.__marks.selected = performance.now(); window.__marks.nsel = ev ? ev.points.length : 0; });
el.on("plotly_hover", (ev) => { window.__marks.hover = performance.now(); });
// Histogram of x over all rows.
const hx = new Float32Array(n); for (let i = 0; i < n; i++) hx[i] = r.positions[2 * i];
t = performance.now();
await Plotly.newPlot("hist", [{ type: "histogram", x: hx, nbinsx: 60, marker: { color: "#257de0" } }], { width: 800, height: 400 });
await frame(); R.histogram = performance.now() - t;
// Plate heatmap of the per-well means: 16 x 24.
const z = []; for (let a = 0; a < 16; a++) { z.push([]); for (let b = 0; b < 24; b++) z[a].push(Math.random()); }
t = performance.now();
await Plotly.newPlot("heat", [{ type: "heatmap", z, colorscale: "Blues" }], { width: 800, height: 400, yaxis: { autorange: "reversed" } });
await frame(); R.heatmap = performance.now() - t;
// Density in place of points: a 2D histogram of x and y.
const hy = new Float32Array(n); for (let i = 0; i < n; i++) hy[i] = r.positions[2 * i + 1];
t = performance.now();
await Plotly.newPlot("dens", [{ type: "histogram2d", x: hx, y: hy, nbinsx: 200, nbinsy: 200, colorscale: "Blues" }], { width: 800, height: 600 });
await frame(); R.density = performance.now() - t;
window.Plotly = Plotly; window.__el = el;
window.__plotly = { ...R, n, mode, kept: r.kept };
