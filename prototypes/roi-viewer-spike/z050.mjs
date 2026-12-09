// Run with zarrita 0.5.0, the version that @biongff/roi-selector pins: npm i zarrita@0.5.0
import * as zarr from "zarrita";
const base = "http://127.0.0.1:8997/plate.zarr/A/01/0/tables";
for (const p of ["nuclei_ROI_plain/var/_index", "nuclei_ROI_table/var/_index/values", "nuclei_ROI_table/X"]) {
  try { const a = await zarr.open(new zarr.FetchStore(base + "/" + p), { kind: "array" }); const d = await zarr.get(a); console.log("OK ", p, a.dtype, Array.from(d.data).slice(0, 3)); }
  catch (e) { console.log("ERR", p, "-", e.message.slice(0, 160)); }
}
