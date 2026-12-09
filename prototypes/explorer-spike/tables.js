import { Deck, OrthographicView } from "@deck.gl/core";
import { ScatterplotLayer } from "@deck.gl/layers";
const out = (s) => (document.getElementById("out").textContent += s + "\n");
const url = "http://127.0.0.1:8997/plate.zarr/tables/big_features/table.parquet";
const polygon = [[0.2, 0.2], [1.6, 0.3], [1.5, 1.6], [0.3, 1.4]];
const t0 = performance.now();
const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
worker.postMessage({ url, x: "feat_0", y: "feat_1", polygon });
const r = await new Promise((ok) => (worker.onmessage = (e) => ok(e.data)));
const tWorker = performance.now() - t0, tr = performance.now();
const colors = new Uint8Array(4 * r.n);
for (let i = 0; i < r.n; i++) colors.set(r.mask[i] ? [220, 60, 60, 160] : [120, 120, 120, 60], 4 * i);
let drawn = false;
new Deck({
  parent: document.getElementById("app"), width: 800, height: 800,
  views: [new OrthographicView({ flipY: false })], initialViewState: { target: [0.9, 0.9, 0], zoom: Math.log2(800 / 2.2) },
  layers: [new ScatterplotLayer({ id: "s", data: { length: r.n, attributes: {
    getPosition: { value: r.positions, size: 2 }, getFillColor: { value: colors, size: 4, normalized: true } } },
    radiusUnits: "pixels", getRadius: 1 })],
  onAfterRender: () => { if (!drawn) { drawn = true; window.__tables = { ...r.t, worker_total: tWorker, render: performance.now() - tr, n: r.n, kept: r.kept, columns: r.columns, MB: r.bytes / 1e6, mean: r.mean }; } },
});
