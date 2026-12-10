// A table in Parquet (ngio's backend `parquet`: `<table>/table.parquet`), read with
// hyparquet over HTTP. The list of columns is in the footer; a read fetches the
// chunks of the columns it is asked for, and nothing else.
import { asyncBufferFromUrl, parquetMetadataAsync, parquetRead } from 'hyparquet';
import { ColumnBuilder } from './columns.js';

const TEXT_TYPES = new Set(['BYTE_ARRAY', 'FIXED_LEN_BYTE_ARRAY']);

/** The kind of a column from its element of the Parquet schema. */
export function kindOf(element) {
	if (TEXT_TYPES.has(element.type)) return 'text';
	if (element.type === 'BOOLEAN') return 'number';
	return 'number';
}

/**
 * @param {string} url the URL of table.parquet
 * @param {{ fetch?: typeof fetch }} [options]
 */
export async function openParquet(url, { fetch } = {}) {
	const file = await asyncBufferFromUrl({ url, fetch });
	const metadata = await parquetMetadataAsync(file);
	const rows = Number(metadata.num_rows);
	// The leaves of the schema below the root: flat tables only.
	const elements = metadata.schema.slice(1).filter((element) => !element.num_children);
	/** @type {import('./columns.js').ColumnInfo[]} */
	const columns = elements.map((element) => ({ name: element.name, kind: kindOf(element), where: 'parquet' }));
	const float32 = new Set(elements.filter((element) => element.type === 'FLOAT').map((element) => element.name));
	return {
		rows,
		columns,
		/** @param {string[]} names */
		async read(names) {
			const builders = Object.fromEntries(
				names.map((name) => {
					const info = columns.find((column) => column.name === name);
					if (!info) throw new Error(`The table has no column ${name}.`);
					return [name, new ColumnBuilder(info.kind, rows, float32.has(name))];
				})
			);
			await parquetRead({
				file,
				metadata,
				columns: names,
				onChunk: ({ columnName, columnData, rowStart }) => builders[columnName]?.put(rowStart, columnData)
			});
			return Object.fromEntries(Object.entries(builders).map(([name, builder]) => [name, builder.done()]));
		}
	};
}
