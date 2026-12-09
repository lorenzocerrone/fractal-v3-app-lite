// The shape of a column in the explorer, whatever file it comes from:
//
// - a number column is a typed array of floats, with NaN for a missing value
//   (Float32Array when the file holds float32, else Float64Array);
// - a text column is a dictionary: `{ codes: Int32Array, labels: string[] }`, with the
//   code -1 for a missing value. A set filter, a group and a colour by text are then
//   integer work, and the column crosses to and from the worker as two transfers.
//
// A column of the list (`ColumnInfo`) says its name, its kind and where it is.

/**
 * @typedef {{ name: string, kind: 'number' | 'text', where: string }} ColumnInfo
 * @typedef {Float32Array | Float64Array} NumberColumn
 * @typedef {{ codes: Int32Array, labels: string[] }} TextColumn
 * @typedef {NumberColumn | TextColumn} ColumnData
 */

export const isText = (data) => data != null && !ArrayBuffer.isView(data) && 'codes' in data;

/** A column being filled chunk by chunk: numbers into a typed array, text into codes. */
export class ColumnBuilder {
	/** @param {'number' | 'text'} kind @param {number} rows @param {boolean} [float32] */
	constructor(kind, rows, float32 = false) {
		this.kind = kind;
		if (kind === 'number') this.values = float32 ? new Float32Array(rows).fill(NaN) : new Float64Array(rows).fill(NaN);
		else {
			this.codes = new Int32Array(rows).fill(-1);
			/** @type {string[]} */
			this.labels = [];
			/** @type {Map<string, number>} */
			this.index = new Map();
		}
	}

	/** Write `values` (any array-like) from row `start` on. */
	put(start, values) {
		if (this.kind === 'number') {
			const target = this.values;
			if (ArrayBuffer.isView(values) && !(values instanceof BigInt64Array) && !(values instanceof BigUint64Array)) {
				target.set(values, start);
				return;
			}
			for (let i = 0; i < values.length; i++) target[start + i] = toNumber(values[i]);
			return;
		}
		for (let i = 0; i < values.length; i++) this.codes[start + i] = this.code(values[i]);
	}

	/** The code of one text value, with -1 for a missing one. */
	code(value) {
		if (value === null || value === undefined) return -1;
		const text = typeof value === 'string' ? value : String(value);
		let code = this.index.get(text);
		if (code === undefined) {
			code = this.labels.length;
			this.labels.push(text);
			this.index.set(text, code);
		}
		return code;
	}

	/** @returns {ColumnData} */
	done() {
		return this.kind === 'number' ? this.values : { codes: this.codes, labels: this.labels };
	}
}

/** A value of a file as a number: NaN for null, a bigint as a number, a boolean as 0 or 1. */
export function toNumber(value) {
	if (value === null || value === undefined) return NaN;
	if (typeof value === 'bigint') return Number(value);
	if (typeof value === 'boolean') return value ? 1 : 0;
	return typeof value === 'number' ? value : Number(value);
}

/** The value of row `i` of a column, as a person reads it: a number, a text, or null. */
export function valueAt(data, i) {
	if (isText(data)) {
		const code = data.codes[i];
		return code < 0 ? null : data.labels[code];
	}
	const value = data[i];
	return Number.isNaN(value) ? null : value;
}

/** Columns of the same name from several tables, one after the other. */
export function concatColumns(parts) {
	const rows = parts.reduce((sum, part) => sum + (isText(part) ? part.codes.length : part.length), 0);
	const first = parts[0];
	if (!isText(first)) {
		const all = parts.every((part) => part instanceof Float32Array) ? new Float32Array(rows) : new Float64Array(rows);
		let at = 0;
		for (const part of parts) {
			all.set(part, at);
			at += part.length;
		}
		return all;
	}
	const builder = new ColumnBuilder('text', rows);
	let at = 0;
	for (const part of parts) {
		const map = part.labels.map((label) => builder.code(label));
		for (let i = 0; i < part.codes.length; i++) builder.codes[at + i] = part.codes[i] < 0 ? -1 : map[part.codes[i]];
		at += part.codes.length;
	}
	return builder.done();
}
