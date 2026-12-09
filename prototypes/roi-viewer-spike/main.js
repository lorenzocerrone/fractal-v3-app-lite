import { Deck, OrthographicView } from "@deck.gl/core";
import { PolygonLayer } from "@deck.gl/layers";
import { loadOmeZarr, MultiscaleImageLayer } from "@hms-dbmi/viv";
import * as zarr from "zarrita";

const q = new URLSearchParams(location.search);
const data = q.get("data") ?? "http://127.0.0.1:8997/plate.zarr";
const well = q.get("well") ?? "A/01";
const focus = q.get("focus"); // a ROI index to move the camera to
const out = (s) => (document.getElementById("out").textContent += s + "\n");
const t0 = performance.now();

// The image, with Viv.
const image = `${data}/${well}/0`;
const { data: pyramid, metadata } = await loadOmeZarr(image, { type: "multiscales" });
const ms = metadata.multiscales[0];
const scale0 = ms.datasets[0].coordinateTransformations.find((t) => t.type === "scale").scale;
const axes = ms.axes.map((a) => a.name);
const px = { x: scale0[axes.indexOf("x")], y: scale0[axes.indexOf("y")] };
out(`image ${pyramid[0].shape} levels=${pyramid.length} axes=${axes} px=${px.x} tile=${pyramid[0].tileSize}`);

// The ROI table, with zarrita: AnnData, numeric columns in X, names in var/_index.
const root = await zarr.open(new zarr.FetchStore(`${image}/tables/nuclei_ROI_table`), { kind: "group" });
const get = async (p) => zarr.get(await zarr.open(root.resolve(p), { kind: "array" }));
const X = await get("X");
const names = Array.from((await get("var/_index/values")).data ?? []);
const col = (n) => names.indexOf(n);
const [nRows, nCols] = X.shape;
const rois = [];
for (let i = 0; i < nRows; i++) {
  const v = (n) => X.data[i * nCols + col(n)];
  const x = v("x_micrometer") / px.x, y = v("y_micrometer") / px.y;
  const w = v("len_x_micrometer") / px.x, h = v("len_y_micrometer") / px.y;
  rois.push({ i, polygon: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], box: [x, y, w, h] });
}
out(`table ${root.attrs.type} rows=${nRows} region=${JSON.stringify(root.attrs.region)}`);
out(`rois px ${JSON.stringify(rois.map((r) => r.box.map(Math.round)))}`);

// The view: the whole image, or one ROI.
const [H, W] = [pyramid[0].shape[axes.indexOf("y")], pyramid[0].shape[axes.indexOf("x")]];
let target = [W / 2, H / 2, 0], zoom = Math.log2(800 / Math.max(W, H));
if (focus !== null) {
  const [x, y, w, h] = rois[+focus].box;
  target = [x + w / 2, y + h / 2, 0];
  zoom = Math.log2(800 / (1.5 * Math.max(w, h)));
}
const layers = [
  new MultiscaleImageLayer({
    id: "image", loader: pyramid, selections: [Object.fromEntries(axes.filter((a) => a !== "x" && a !== "y").map((a) => [a, 0]))],
    colors: [[255, 255, 255]], contrastLimits: [[0, 5500]], channelsVisible: [true],
  }),
  new PolygonLayer({
    id: "rois", data: rois, getPolygon: (d) => d.polygon, filled: false, stroked: true,
    getLineColor: [255, 0, 0], lineWidthUnits: "pixels", getLineWidth: 2,
  }),
];
let tiles = 0;
new Deck({
  parent: document.getElementById("app"), width: 800, height: 800,
  views: [new OrthographicView({ id: "ortho", controller: true })],
  initialViewState: { target, zoom }, layers,
  onAfterRender: () => { tiles++; }, onError: (e, layer) => { out(`DECK ERROR ${layer?.id}: ${e?.message ?? e}`); },
});
// Ready when tiles stop arriving.
const wait = () => new Promise((r) => setTimeout(r, 300));
let last = -1; while (last !== tiles) { last = tiles; await wait(); }
window.__spike = { ms: Math.round(performance.now() - t0), rois: rois.map((r) => r.box), target, zoom, px };
out(`ready in ${window.__spike.ms} ms`);
