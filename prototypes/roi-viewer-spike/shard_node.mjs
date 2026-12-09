import * as zarr from "./node_modules/@vivjs/loaders/node_modules/zarrita/dist/src/index.js";
const a = await zarr.open(new zarr.FetchStore("http://127.0.0.1:8997/plate.zarr/A/02/0/0"), { kind: "array" });
console.log("shape", a.shape, "chunks", a.chunks);
try { const c = await a.getChunk([0, 0]); console.log("chunk", c.shape, c.data[0]); } catch (e) { console.log("ERR", e.message); }
