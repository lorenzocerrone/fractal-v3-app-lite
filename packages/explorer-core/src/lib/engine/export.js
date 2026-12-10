// The export: the kept rows of the columns that the user picks, in CSV or Parquet.
import { parquetWriteBuffer } from 'hyparquet-writer';
import { isText } from '../tables/columns.js';
import { toCsv } from './core.js';

/** The kept rows of `names` as a Parquet file (an ArrayBuffer). */
export function toParquet(names, columns, mask) {
	let kept = 0;
	for (let i = 0; i < mask.length; i++) kept += mask[i];
	const columnData = names.map((name) => {
		const column = columns[name];
		const data = new Array(kept);
		for (let i = 0, j = 0; i < mask.length; i++) {
			if (!mask[i]) continue;
			if (isText(column)) data[j++] = column.codes[i] < 0 ? null : column.labels[column.codes[i]];
			else data[j++] = Number.isNaN(column[i]) ? null : column[i];
		}
		const type = isText(column) ? 'STRING' : column instanceof Float32Array ? 'FLOAT' : 'DOUBLE';
		return { name, data, type, nullable: true };
	});
	return parquetWriteBuffer({ columnData });
}

/** The kept rows in a format: `{ data, type }` for a Blob. */
export function exportRows(format, names, columns, mask) {
	if (format === 'parquet') return { data: toParquet(names, columns, mask), type: 'application/vnd.apache.parquet' };
	return { data: toCsv(names, columns, mask), type: 'text/csv' };
}
