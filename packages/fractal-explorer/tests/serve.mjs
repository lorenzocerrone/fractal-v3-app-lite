// A static server of a folder, for the tests: of the data, and of the built page
// (a folder is its index.html; a script has its MIME type, as a module needs). GET and HEAD, range requests as RFC 9110
// says (a suffix range, a range clamped at the end of the file, 416 for one that
// starts past it), and CORS for any origin with the header Range allowed. Python's
// http.server ignores Range, and the explorer needs it (docs/explorer.md).
//
//   node serve.mjs <folder> <port>
//
// Each request is counted by path: GET /__requests gives them, and DELETE
// /__requests clears them, so a test can say what the page read.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const root = path.resolve(process.argv[2]);
const port = Number(process.argv[3]);
/** @type {{ method: string, path: string, range: string }[]} */
let requests = [];

const TYPES = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript',
	'.mjs': 'text/javascript',
	'.css': 'text/css',
	'.json': 'application/json',
	'.wasm': 'application/wasm',
	'.svg': 'image/svg+xml'
};

const cors = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Headers': 'Range',
	'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges'
};

http
	.createServer((req, res) => {
		const url = new URL(req.url, 'http://x');
		if (url.pathname === '/__requests') {
			if (req.method === 'DELETE') requests = [];
			res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
			return res.end(JSON.stringify(requests));
		}
		if (req.method === 'OPTIONS') {
			res.writeHead(204, { ...cors, 'Access-Control-Allow-Methods': 'GET, HEAD' });
			return res.end();
		}
		const relative = decodeURIComponent(url.pathname);
		requests.push({ method: req.method, path: relative, range: req.headers.range ?? '' });
		let file = path.join(root, relative);
		if (file === root || (fs.existsSync(file) && fs.statSync(file).isDirectory())) file = path.join(file, 'index.html');
		if (
			(req.method !== 'GET' && req.method !== 'HEAD') ||
			!file.startsWith(root + path.sep) ||
			!fs.existsSync(file) ||
			fs.statSync(file).isDirectory()
		) {
			res.writeHead(404, cors);
			return res.end();
		}
		const size = fs.statSync(file).size;
		const head = { ...cors, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
		const type = TYPES[path.extname(file)];
		if (type) head['Content-Type'] = type;
		const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
		if (!range || (range[1] === '' && range[2] === '')) {
			res.writeHead(200, { ...head, 'Content-Length': size });
			return req.method === 'HEAD' ? res.end() : fs.createReadStream(file).pipe(res);
		}
		let start;
		let end;
		if (range[1] === '') {
			start = Math.max(0, size - Number(range[2]));
			end = size - 1;
		} else {
			start = Number(range[1]);
			end = range[2] === '' ? size - 1 : Math.min(Number(range[2]), size - 1);
		}
		if (start >= size || start > end) {
			res.writeHead(416, { ...head, 'Content-Range': `bytes */${size}` });
			return res.end();
		}
		res.writeHead(206, { ...head, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
		return req.method === 'HEAD' ? res.end() : fs.createReadStream(file, { start, end }).pipe(res);
	})
	.listen(port, '127.0.0.1', () => console.log(`serving ${root} on http://127.0.0.1:${port}`));
