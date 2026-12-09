import { asyncBufferFromUrl, parquetMetadataAsync, parquetRead } from "hyparquet";
const ROWS = "ABCDEFGHIJKLMNOP";
self.onmessage = async ({ data: { url, x, y, polygon } }) => {
  const t = {}; let t0 = performance.now(); let bytes = 0;
  const _fetch = self.fetch; self.fetch = async (u, o) => { const r = await _fetch(u, o); if (r.status === 206) bytes += +r.headers.get("content-length"); return r; };
  const file = await asyncBufferFromUrl({ url });
  const metadata = await parquetMetadataAsync(file);
  const n = Number(metadata.num_rows);
  const names = metadata.schema.slice(1).map((s) => s.name);
  t.footer = performance.now() - t0; t0 = performance.now();
  // The columns of one view, and no other: assembled from the chunks as typed arrays.
  const want = ["row", "column", x, y];
  const cols = { [x]: new Float32Array(n), [y]: new Float32Array(n), row: new Uint8Array(n), column: new Uint8Array(n) };
  await parquetRead({ file, metadata, columns: want, onChunk: ({ columnName, columnData, rowStart }) => {
    const dst = cols[columnName];
    if (columnName === "row") for (let i = 0; i < columnData.length; i++) dst[rowStart + i] = ROWS.indexOf(columnData[i]);
    else dst.set(columnData, rowStart);
  } });
  t.load = performance.now() - t0; t0 = performance.now();
  // A polygon filter on the scatter plot of x and y: a mask.
  const mask = new Uint8Array(n); const P = polygon; let kept = 0;
  for (let i = 0; i < n; i++) {
    const px = cols[x][i], py = cols[y][i]; let inside = false;
    for (let a = 0, b = P.length - 1; a < P.length; b = a++) {
      if ((P[a][1] > py) !== (P[b][1] > py) && px < ((P[b][0] - P[a][0]) * (py - P[a][1])) / (P[b][1] - P[a][1]) + P[a][0]) inside = !inside;
    }
    mask[i] = inside; kept += inside;
  }
  t.filter = performance.now() - t0; t0 = performance.now();
  // The mean of x by well, over the rows that the filter keeps: 384 groups.
  const sum = new Float64Array(384), count = new Uint32Array(384);
  for (let i = 0; i < n; i++) if (mask[i]) { const g = cols.row[i] * 24 + cols.column[i] - 1; sum[g] += cols[x][i]; count[g]++; }
  const mean = Array.from(sum, (s, g) => (count[g] ? s / count[g] : null));
  t.aggregate = performance.now() - t0; t0 = performance.now();
  const positions = new Float32Array(2 * n);
  for (let i = 0; i < n; i++) { positions[2 * i] = cols[x][i]; positions[2 * i + 1] = cols[y][i]; }
  self.postMessage({ n, kept, columns: names.length, bytes, t, mean: [mean[0], mean[383]], positions, mask }, [positions.buffer, mask.buffer]);
};
