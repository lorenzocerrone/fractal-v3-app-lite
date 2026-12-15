// The reads of the preview, through the data service, as the viewer reads: the page
// asks the application where the files of the dataset are (a read-only server of
// them, with a token), and reads them over HTTP. An image with zarrita, a table in
// Parquet with hyparquet, by ranges of bytes, a table in CSV whole when it is small
// and else its start, a table in AnnData with zarrita, the first rows of its arrays. The page loads this module when it shows a preview, and not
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
import { ROWS, formatOf, readable, anndata, columnsOf, numeric, sizeWords } from './table.js';
import { openAnnData } from './anndata.js';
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
		// The application refused, or the page read the file and does not show it: no
		// new address helps.
		if (error?.status || error?.refused) throw error;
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

/** An error of a file that the page read and does not show: no other read helps. */
const refused = (words) => Object.assign(new Error(words), { refused: true });

/**
 * A table in CSV: the whole file up to `WHOLE` bytes, and then `rows` is its count
 * of rows. Of a larger file the first `START` bytes, by a range: the rows before
 * the line that the range cuts, and `rows` is null, since the page does not know
 * the count. Of a file whose size the answer does not say, the start too.
 */
async function readCsv(url) {
	const ask = async (options) => {
		const answer = await fetch(url, options);
		// The path of the file with no token of the data service.
		const file = decodeURIComponent(new URL(url).pathname.split('/').slice(2).join('/'));
		if (!answer.ok) throw new Error(PREVIEW.answered(answer.status, file));
		return answer;
	};
	const said = (await ask({ method: 'HEAD' })).headers.get('Content-Length');
	const length = said === null || said === '' ? NaN : Number(said);
	// An empty file is read whole: no range of bytes is in it.
	const known = Number.isInteger(length) && length >= 0;
	const answer = await ask(known && length <= WHOLE ? {} : { headers: { Range: `bytes=0-${START - 1}` } });
	const bytes = new Uint8Array(await answer.arrayBuffer());
	// What was read is the whole file: a small one, or one that ends before the end
	// of the range. A server that does not know ranges answers the whole of a large
	// file: its start is enough.
	const whole = known ? length <= WHOLE : bytes.length < START;
	const text = new TextDecoder().decode(whole ? bytes : bytes.subarray(0, START));
	const { columns, rows } = tableOf(text, !whole);
	if (!columns.length) throw refused(whole ? PREVIEW.noColumns : PREVIEW.longLine(sizeWords(START)));
	if (!whole && !rows.length) throw refused(PREVIEW.longRow(sizeWords(START)));
	const first = rows.slice(0, ROWS);
	return {
		rows: whole ? rows.length : null,
		first: first.length,
		columns,
		size: known ? length : whole ? bytes.length : NaN,
		read: async (keys) => pick(first, keys)
	};
}

/**
 * The preview of a table: `{ format }`, and for a table that the page reads, its
 * count of rows, its columns (`{ name, numeric }`, and `key` when the name is not
 * what tells a column), the size of its file and `read(keys)`, the first rows of
 * these columns as records by their keys. A table in AnnData is not one file, and
 * has no size. Of a large table in
 * CSV the page reads the start only: `rows` is null, and `first` the count of the
 * rows that it shows.
 */
export function readTable(dataset, path) {
	return withFiles(dataset, async (base) => {
		const { group, open } = await groupOf(base, path);
		const format = formatOf(group.attrs);
		if (!readable(format)) return { format };
		if (anndata(format)) return { format, ...(await openAnnData(group, open, group.attrs, ROWS)) };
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
