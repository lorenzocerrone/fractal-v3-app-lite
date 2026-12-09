// The page: an image in vizarr, the ROI tables of the image beside it, and the regions of
// the chosen table drawn over it. The state is in the fragment of the address:
//   #source=<base URL of the data>&image=<path>&table=<name>&roi=<name of a region>
// The base URL may hold a token, so it is in the fragment and never sent to a server.
// `units=px` draws in pixels of level 0 in place of micrometres: vizarr's view is in
// micrometres, so this is wrong on purpose, for the test that tells the two apart.
import { Vizarr, type ViewState, type ViewerInfo } from "@biongff/vizarr";
import { useCallback, useEffect, useMemo, useState } from "react";
import { type Units, cameraOn, pixelSize } from "./geometry";
import { Regions } from "./Regions";
import { type RoiTable, type TableEntry, ROI_TABLE_TYPES, listTables, locate, readRoiTable } from "./rois";

function readHash() {
  const q = new URLSearchParams(location.hash.slice(1));
  return {
    source: q.get("source") ?? "",
    image: q.get("image") ?? "",
    table: q.get("table"),
    roi: q.get("roi"),
    units: (q.get("units") === "px" ? "px" : "um") as Units,
  };
}

const sameInfo = (a: ViewerInfo, b: ViewerInfo) =>
  a.sourceUrl === b.sourceUrl &&
  a.isLoading === b.isLoading &&
  JSON.stringify([a.imageBounds, a.viewport, a.zInfo, a.tInfo]) ===
    JSON.stringify([b.imageBounds, b.viewport, b.zInfo, b.tInfo]);

function writeHash(change: Record<string, string | null>) {
  const q = new URLSearchParams(location.hash.slice(1));
  for (const [k, v] of Object.entries(change)) v === null ? q.delete(k) : q.set(k, v);
  history.replaceState(null, "", `#${q}`);
}

type Debug = {
  viewState: ViewState | null;
  info: Omit<ViewerInfo, "setViewState" | "setZSlice" | "setTSlice" | "setInteractionMode"> | null;
  table: RoiTable | null;
  px: { x: number; y: number } | null;
  units: Units;
};
declare global {
  interface Window {
    __roi?: Debug;
  }
}

export default function App() {
  const [{ source, image, units }] = useState(readHash);
  const [tableName, setTableName] = useState(() => readHash().table);
  const [selected, setSelected] = useState(() => readHash().roi);
  const [tables, setTables] = useState<TableEntry[]>([]);
  const [table, setTable] = useState<RoiTable | null>(null);
  const [px, setPx] = useState<{ x: number; y: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The camera, as vizarr reports it. Not passed back as a prop: vizarr adds the size of
  // the canvas to the view state it is given, reports it without, and a controlled
  // `viewState` then loops. The camera moves through the `setViewState` of vizarr.
  const [viewState, setViewState] = useState<ViewState | null>(null);
  const [info, setInfo] = useState<ViewerInfo | null>(null);

  const imageUrl = `${source.replace(/\/+$/, "")}/${image}`;
  const loc = useMemo(() => locate(imageUrl), [imageUrl]);
  // Stable props: vizarr loads its sources again when the array changes, and reports
  // its state on each render. A new array, or a state that is set each time, loops.
  const sources = useMemo(() => [imageUrl], [imageUrl]);
  const onInfo = useCallback((next: ViewerInfo) => {
    setInfo((prev) => (prev && sameInfo(prev, next) ? prev : next));
  }, []);

  useEffect(() => {
    listTables(loc).then(setTables, (e) => setError(String(e)));
    pixelSize(loc).then(setPx, (e) => setError(String(e)));
  }, [loc]);

  useEffect(() => {
    setTable(null);
    if (!tableName) return;
    readRoiTable(loc, tableName).then(setTable, (e) => setError(e?.message ?? String(e)));
  }, [loc, tableName]);

  // The camera on the selected region, once the viewer knows its size.
  const viewport = info?.viewport ?? null;
  const loaded = info !== null && info.imageBounds !== null;
  useEffect(() => {
    if (!table || !px || !viewport || !loaded || !selected) return;
    const region = table.regions.find((r) => r.name === selected);
    if (region) info!.setViewState({ ...cameraOn(region, units, px, viewport), ...viewport });
    // `info` changes when the viewer does; its setter is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, px, viewport?.width, viewport?.height, loaded, selected, units]);

  useEffect(() => {
    const { setViewState: _a, setZSlice: _b, setTSlice: _c, setInteractionMode: _d, ...plain } = info ?? ({} as ViewerInfo);
    window.__roi = { viewState, info: info ? plain : null, table, px, units };
  }, [viewState, info, table, px, units]);

  const choose = (name: string | null) => {
    setTableName(name);
    setSelected(null);
    writeHash({ table: name, roi: null });
  };
  const select = (name: string) => {
    setSelected(name);
    writeHash({ roi: name });
  };

  if (!source || !image) return <p style={{ padding: 16 }}>The address names no image: #source=…&amp;image=…</p>;
  return (
    <div style={{ display: "flex", height: "100%", fontFamily: "system-ui, sans-serif", fontSize: 13 }}>
      <div style={{ flex: 1, position: "relative", minWidth: 0 }} data-testid="viewer">
        <Vizarr
          sources={sources}
          onViewStateChange={setViewState}
          onViewerStateChange={onInfo}
        />
        {table && px && viewState && viewport && (
          <Regions regions={table.regions} units={units} px={px} camera={viewState} size={viewport} selected={selected} />
        )}
      </div>
      <aside style={{ width: 240, overflow: "auto", padding: 10, borderLeft: "1px solid #ccc" }}>
        <h3 style={{ margin: "0 0 6px" }}>ROI tables</h3>
        {tables.length === 0 && <p>No table in this image.</p>}
        <ul style={{ listStyle: "none", padding: 0, margin: 0 }} data-testid="tables">
          {tables.map((t) => {
            const roi = ROI_TABLE_TYPES.includes(t.type as RoiTable["type"]);
            return (
              <li key={t.name}>
                <button disabled={!roi} onClick={() => choose(t.name)} aria-pressed={t.name === tableName}>
                  {t.name}
                </button>{" "}
                <small>{t.type ?? "no type"}</small>
              </li>
            );
          })}
        </ul>
        {error && <p style={{ color: "crimson" }} data-testid="error">{error}</p>}
        {table && (
          <>
            <h3 style={{ margin: "12px 0 6px" }}>
              {table.name} <small>({table.regions.length})</small>
            </h3>
            <ul style={{ listStyle: "none", padding: 0, margin: 0 }} data-testid="regions">
              {table.regions.map((r) => (
                <li key={r.name}>
                  <button onClick={() => select(r.name)} aria-pressed={r.name === selected}>
                    {r.name}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </aside>
    </div>
  );
}
