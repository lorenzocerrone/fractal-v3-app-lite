import * as zarr from "zarrita";
const base = "http://127.0.0.1:8997/plate.zarr/A/01/0/tables";
for (const [p, kind] of [["nuclei_ROI_plain/var/_index", "array"], ["nuclei_ROI_table/var/_index/values", "array"], ["nuclei_ROI_table/var/_index", "array"]]) {
  try { const a = await zarr.open(new zarr.FetchStore(base + "/" + p), { kind }); const d = await zarr.get(a); console.log("OK ", p, Array.from(d.data).slice(0, 3)); }
  catch (e) { console.log("ERR", p, "-", e.message.slice(0, 120)); }
}
