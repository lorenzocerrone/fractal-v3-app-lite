// A static server for the fixture: CORS, and ranges ended at the end of the file, as
// the data service of the app does. `node tests/serve.mjs tests/data 8997`.
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
const root = path.resolve(process.argv[2]); const port = +process.argv[3];
http.createServer((req, res) => {
  const file = path.join(root, decodeURIComponent(new URL(req.url, "http://x").pathname));
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  const size = fs.statSync(file).size; const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
  if (m) { let s, e; if (m[1] === "") { s = size - +m[2]; e = size - 1; } else { s = +m[1]; e = m[2] ? Math.min(+m[2], size - 1) : size - 1; }
    res.writeHead(206, { "Content-Range": `bytes ${s}-${e}/${size}`, "Content-Length": e - s + 1 }); fs.createReadStream(file, { start: s, end: e }).pipe(res);
  } else { res.writeHead(200, { "Content-Length": size }); fs.createReadStream(file).pipe(res); }
}).listen(port, "127.0.0.1");
