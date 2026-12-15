// The reads of the preview, through the data service, as the viewer reads: the page
// asks the application where the files of the dataset are (a read-only server of
// them, with a token), and reads them over HTTP. An image with zarrita, a table in
// Parquet with hyparquet, by ranges of bytes, a table in CSV whole when it is small
// and else its start. The page loads this module when it shows a preview, and not
// before: the readers stay out of the first load.
import * as zarr from 'zarrita';
import { asyncBufferFromUrl, parquetMetadataAsync, parquetReadObjects } from 'hyparquet';
import { api } from '../api.js';
import {
	multiscalesOf,
	channelsOf,
	levelsOf,
	axesOf,
	planeOf,
	tooLarge,
	selectionOf,
	channelOf,
	rangeOf
} from './image.js';
import { ROWS, formatOf, readable, columnsOf, numeric, sizeWords } from './table.js';
import { WHOLE, START, tableOf, pick } from './csv.js';
import { PREVIEW } from '../words.js';

// The address of the files of each dataset. The server of the files ends after a
// while with no request: a read that fails asks for a new address, one time.
const addresses = new Map();

function filesOf(dataset, fresh = false) {
	if (fresh || !addresses.has(dataset)) {
		const asked = api.post(`/datasets/${encodeURIComponent(dataset)}/files`, {}).then((answer) => answer.url);
		asked.catch(() => addresses.delete(dataset));
		addresses.set(dataset, asked);
	}
	return addresses.get(dataset);
}

/** `read(base)` on the address of the files, and again on a new address if it fails. */
async function withFiles(dataset, read) {
	try {
		return await read(await filesOf(dataset));
	} catch (error) {
		if (error?.status) throw error; // the application refused: no new address helps
		return read(await filesOf(dataset, true));
	}
}

const pathOf = (path) => path.split('/').map(encodeURIComponent).join('/');

/**
 * The group of a node, and the way to open its arrays: Zarr v3 first, as the
 * application writes, and v2 when the group has no `zarr.json`. One request for a
 * group of v3, where `zarr.open` asks v2 first.
 */
async function groupOf(base, path) {
	const location = zarr.root(new zarr.FetchStore(base)).resolve(path);
	try {
		return { group: await zarr.open.v3(location, { kind: 'group' }), open: zarr.open.v3 };
	} catch (error) {
		if (!(error instanceof zarr.NotFoundError)) throw error;
		return { group: await zarr.open.v2(location, { kind: 'group' }), open: zarr.open.v2 };
	}
}

/**
 * One plane of the coarsest level of an image or of a label. The answer:
 * `{ plane, full, levels }`, the size of the plane read and of the finest level, and,
 * when the plane is not too large, `values` and the channel (`{ label, window }`).
 */
async function readLevel(base, path) {
	const { group, open } = await groupOf(base, path);
	const multiscale = multiscalesOf(group.attrs);
	if (!multiscale) throw new Error(`${path} has no multiscales`);
	const levels = levelsOf(multiscale);
	const coarsest = await open(group.resolve(levels.coarsest), { kind: 'array' });
	const finest = levels.count > 1 ? await open(group.resolve(levels.finest), { kind: 'array' }) : coarsest;
	const axes = axesOf(multiscale, coarsest.shape.length);
	const plane = planeOf(coarsest.shape, axes);
	const full = planeOf(finest.shape, axesOf(multiscale, finest.shape.length));
	if (tooLarge(plane)) return { plane, full, levels: levels.count, large: true };
	const channels = channelsOf(group.attrs);
	const at = axes.c >= 0 ? channelOf(channels) : 0;
	const chunk = await zarr.get(coarsest, selectionOf(coarsest.shape, axes, at));
	return { plane, full, levels: levels.count, large: false, values: chunk.data, channel: channels[at] ?? null };
}

/**
 * The preview of an image or of a label: `{ image, label }`. A label that is in the
 * folder `labels` of an image (`image`, its path) is drawn over the image; the image
 * of a label that cannot be read leaves the label alone.
 */
export function readPicture(dataset, path, image = null) {
	return withFiles(dataset, async (base) => {
		if (!image) {
			const found = await readLevel(base, path);
			if (!found.large) found.range = rangeOf(found.values, found.channel);
			return { image: found, label: null };
		}
		const [label, under] = await Promise.all([readLevel(base, path), readLevel(base, image).catch(() => null)]);
		if (under && !under.large) under.range = rangeOf(under.values, under.channel);
		return { image: under, label };
	});
}

/**
 * A table in CSV: the whole file up to `WHOLE` bytes, and then `rows` is its count
 * of rows. Of a larger file the first `START` bytes, by a range: the rows before
 * the line that the range cuts, and `rows` is null, since the page does not know
 * the count.
 */
async function readCsv(url) {
	const ask = async (options) => {
		const answer = await fetch(url, options);
		// The path of the file with no token of the data service.
		if (!answer.ok) throw new Error(`${answer.status} for ${new URL(url).pathname.split('/').slice(2).join('/')}`);
		return answer;
	};
	const asked = await ask({ method: 'HEAD' });
	const size = Number(asked.headers.get('Content-Length'));
	const whole = size <= WHOLE;
	const answer = await ask(whole ? {} : { headers: { Range: `bytes=0-${START - 1}` } });
	const bytes = new Uint8Array(await answer.arrayBuffer());
	// A server that does not know ranges answers the whole file: its start is enough.
	const text = new TextDecoder().decode(whole ? bytes : bytes.subarray(0, START));
	const { columns, rows } = tableOf(text, !whole);
	if (!columns.length) throw new Error(whole ? PREVIEW.noColumns : PREVIEW.longLine(sizeWords(START)));
	const first = rows.slice(0, ROWS);
	return { rows: whole ? rows.length : null, first: first.length, columns, size, read: async (names) => pick(first, names) };
}

/**
 * The preview of a table: `{ format }`, and for a table that the page reads, its
 * count of rows, its columns (`{ name, numeric }`), the size of its file and
 * `read(names)`, the first rows of these columns as records. Of a large table in
 * CSV the page reads the start only: `rows` is null, and `first` the count of the
 * rows that it shows.
 */
export function readTable(dataset, path) {
	return withFiles(dataset, async (base) => {
		const { group } = await groupOf(base, path);
		const format = formatOf(group.attrs);
		if (!readable(format)) return { format };
		if (format === 'csv') return { format, ...(await readCsv(`${base}/${pathOf(path)}/table.csv`)) };
		const file = await asyncBufferFromUrl({ url: `${base}/${pathOf(path)}/table.parquet` });
		const metadata = await parquetMetadataAsync(file);
		const rows = Number(metadata.num_rows);
		const columns = columnsOf(metadata.schema).map((one) => ({ name: one.name, numeric: numeric(one) }));
		return {
			format,
			rows,
			columns,
			size: file.byteLength,
			read: (names) =>
				parquetReadObjects({ file, metadata, columns: names, rowStart: 0, rowEnd: Math.min(ROWS, rows) })
		};
	});
}
