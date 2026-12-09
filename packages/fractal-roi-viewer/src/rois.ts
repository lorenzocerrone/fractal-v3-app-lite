// The ROI tables of an image, and the regions of one, as ngio writes them: AnnData in
// Zarr v3 (ngio table spec v1). Read with zarrita >= 0.7.7, which decodes the Zarr v3
// `string` data type.
//
// What ngio writes (checked on the fixture of tests/make_fixture.py, ngio 1.1.6):
// - `tables/` lists the tables in its attribute `tables`.
// - A table is a group with `type` (`roi_table`, `masking_roi_table`, ...), `region`
//   (`{path: "../labels/<name>"}` for a masking ROI table) and `index_key` in its
//   attributes.
// - `X` is a 2D array of floats (float64 or float32); the names of its columns are in
//   `var/_index`; the names of the rows are the index of `obs`, named by the attribute
//   `_index` of `obs` (`FieldIndex`, `label`).
// - Both indexes are groups of encoding `nullable-string-array` (also the integer index
//   `label`), with `values` and a `mask`. An older or other writer may use plain arrays,
//   or `nullable-integer`: all are read the same way.
import * as zarr from "zarrita";

export type Loc = zarr.Location<zarr.Readable>;

export const ROI_TABLE_TYPES = ["roi_table", "masking_roi_table"] as const;

/** One region, in micrometres from the origin of the image. */
export interface Region {
  /** The index of the row: a field name, or the label number as text. */
  name: string;
  x: number;
  y: number;
  lenX: number;
  lenY: number;
  z: number | null;
  lenZ: number | null;
}

export interface TableEntry {
  name: string;
  /** The `type` attribute: `roi_table`, `masking_roi_table`, `feature_table`... or null. */
  type: string | null;
  /** The path of the label that a masking ROI table is of, relative to the table. */
  region: string | null;
}

export interface RoiTable extends TableEntry {
  type: (typeof ROI_TABLE_TYPES)[number];
  /** The name of the index of `obs`: `FieldIndex`, `label`. */
  indexName: string;
  regions: Region[];
}

/** The location of a node at an address over HTTP. */
export function locate(url: string): Loc {
  return zarr.root(new zarr.FetchStore(url.replace(/\/+$/, "")));
}

type Attrs = Record<string, unknown>;

function regionOf(attrs: Attrs): string | null {
  const region = attrs.region;
  if (typeof region === "string") return region;
  if (region && typeof region === "object" && typeof (region as Attrs).path === "string")
    return (region as Attrs).path as string;
  return null;
}

/** The tables of an image (the `tables` group under it), with the type of each. */
export async function listTables(image: Loc): Promise<TableEntry[]> {
  let group;
  try {
    group = await zarr.open.v3(image.resolve("tables"), { kind: "group" });
  } catch (e) {
    if (e instanceof zarr.NotFoundError) return [];
    throw e;
  }
  const names = Array.isArray(group.attrs.tables) ? (group.attrs.tables as string[]) : [];
  return Promise.all(
    names.map(async (name) => {
      try {
        const table = await zarr.open.v3(group.resolve(name), { kind: "group" });
        return { name, type: (table.attrs.type as string) ?? null, region: regionOf(table.attrs) };
      } catch {
        return { name, type: null, region: null };
      }
    }),
  );
}

/** The values of a 1D node, as plain JS values; a masked entry is null. */
async function readColumn(loc: Loc): Promise<Array<string | number | null>> {
  const node = await zarr.open.v3(loc);
  if (node instanceof zarr.Array) return plain(await zarr.get(node));
  const kind = node.attrs["encoding-type"];
  if (typeof kind !== "string" || !kind.startsWith("nullable-"))
    throw new Error(`${loc.path}: a group of encoding ${JSON.stringify(kind)}, not a column`);
  const values = plain(await zarr.get(await zarr.open.v3(node.resolve("values"), { kind: "array" })));
  let mask: Array<unknown> = [];
  try {
    mask = plain(await zarr.get(await zarr.open.v3(node.resolve("mask"), { kind: "array" })));
  } catch (e) {
    if (!(e instanceof zarr.NotFoundError)) throw e;
  }
  return values.map((v, i) => (mask[i] ? null : v));
}

function plain(chunk: { data: unknown }): Array<string | number | null> {
  return Array.from(chunk.data as ArrayLike<unknown>, (v) =>
    typeof v === "bigint" ? Number(v) : (v as string | number | null),
  );
}

/** The regions of the table `name` of an image. Refuses a table that is no ROI table. */
export async function readRoiTable(image: Loc, name: string): Promise<RoiTable> {
  const table = await zarr.open.v3(image.resolve(`tables/${name}`), { kind: "group" });
  const type = table.attrs.type as string | undefined;
  if (!ROI_TABLE_TYPES.includes(type as RoiTable["type"]))
    throw new Error(`${name} is a ${type ?? "table with no type"}, not a ROI table`);

  const obs = await zarr.open.v3(table.resolve("obs"), { kind: "group" });
  const indexName = (obs.attrs._index as string) ?? (table.attrs.index_key as string) ?? "_index";
  const [rowNames, colNames, X] = await Promise.all([
    readColumn(obs.resolve(indexName)),
    readColumn(table.resolve("var/_index")),
    zarr.open.v3(table.resolve("X"), { kind: "array" }).then((a) => zarr.get(a)),
  ]);
  if (X.shape.length !== 2) throw new Error(`${name}: X has ${X.shape.length} dimensions, not 2`);
  const [nRows, nCols] = X.shape;
  if (nCols !== colNames.length || nRows !== rowNames.length)
    throw new Error(`${name}: X is ${nRows}x${nCols}, the indexes are ${rowNames.length} and ${colNames.length}`);

  const data = X.data as ArrayLike<number>;
  const [rs, cs] = X.stride;
  const column = (col: string, required: boolean) => {
    const j = colNames.indexOf(col);
    if (j < 0 && required) throw new Error(`${name}: no column ${col}`);
    return (i: number) => (j < 0 ? null : Number(data[i * rs + j * cs]));
  };
  const x = column("x_micrometer", true);
  const y = column("y_micrometer", true);
  const lenX = column("len_x_micrometer", true);
  const lenY = column("len_y_micrometer", true);
  const z = column("z_micrometer", false);
  const lenZ = column("len_z_micrometer", false);

  const regions: Region[] = [];
  for (let i = 0; i < nRows; i++) {
    regions.push({
      name: rowNames[i] === null ? `#${i}` : String(rowNames[i]),
      x: x(i)!,
      y: y(i)!,
      lenX: lenX(i)!,
      lenY: lenY(i)!,
      z: z(i),
      lenZ: lenZ(i),
    });
  }
  return { name, type: type as RoiTable["type"], region: regionOf(table.attrs), indexName, regions };
}
