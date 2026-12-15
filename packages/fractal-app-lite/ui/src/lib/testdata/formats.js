// The tables of `formats/`, for the tests of the readers: one feature table, one ROI
// table and one masking ROI table that ngio 1.1.6 wrote in AnnData, in Parquet and in
// CSV (`packages/explorer-core/testing/make_tables.py`), and `truth.json`, their
// values. Read as the page reads: zarrita over HTTP, with a `fetch` on the files.
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import * as zarr from 'zarrita';

const BASE = 'http://data/formats';
const folder = new URL('./formats/', import.meta.url);

/** What ngio wrote, by table: `features`, `fov`, `masking`; and `formats`. */
export const truth = JSON.parse(readFileSync(new URL('truth.json', folder), 'utf8'));

/** The requests of the readers since the last `asked.length = 0`: the paths. */
export const asked = [];

// ngio writes its arrays in shards: zarrita reads a shard by ranges of bytes, from
// its start or from its end (`bytes=-20`).
async function fetch(request, options = {}) {
	const url = typeof request === 'string' ? request : request.url;
	const path = url.slice(BASE.length + 1);
	asked.push(path);
	let bytes;
	try {
		bytes = await readFile(new URL(path, folder));
	} catch {
		return new Response('', { status: 404 });
	}
	const headers = new Headers(options.headers ?? request.headers);
	const range = /^bytes=(\d*)-(\d*)$/.exec(headers.get('Range') ?? '');
	if (!range) return new Response(bytes);
	const from = range[1] === '' ? bytes.length - Number(range[2]) : Number(range[1]);
	const to = range[1] === '' || range[2] === '' ? bytes.length : Number(range[2]) + 1;
	return new Response(bytes.subarray(from, to), {
		status: 206,
		headers: { 'Content-Range': `bytes ${from}-${to - 1}/${bytes.length}` }
	});
}

/** The folder of the tables as the location of an image: its tables are in `tables/`. */
export const image = () => zarr.root(new zarr.FetchStore(BASE, { fetch }));
