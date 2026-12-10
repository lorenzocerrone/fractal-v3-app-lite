// What OME-Zarr 0.4 and 0.5 say alike, once the app has found the metadata (at the top
// of `.zattrs` in 0.4, under `ome` in the attributes of `zarr.json` in 0.5): the wells
// of a plate and the images of a well.
import { normalPath } from '../fragment.js';
import { ReadError } from './http.js';

/** The wells of a plate's metadata, with the names of their row and column. */
export function plateWells(path, ome) {
	const plate = ome.plate;
	if (!plate || !Array.isArray(plate.wells)) throw new ReadError(`${path} is not a plate: its metadata lists no wells.`);
	const rows = (plate.rows ?? []).map((row) => String(row.name));
	const columns = (plate.columns ?? []).map((column) => String(column.name));
	return {
		name: typeof plate.name === 'string' ? plate.name : '',
		rows,
		columns,
		wells: plate.wells.map((well) => ({
			path: normalPath(well.path),
			row: rows[well.rowIndex] ?? String(well.path).split('/')[0],
			column: columns[well.columnIndex] ?? String(well.path).split('/')[1]
		}))
	};
}

/** The paths of the images of a well's metadata, relative to the well. */
export function wellImages(path, ome) {
	const well = ome.well;
	if (!well || !Array.isArray(well.images)) throw new ReadError(`${path} is not a well: its metadata lists no images.`);
	return well.images.map((image) => normalPath(image.path));
}
