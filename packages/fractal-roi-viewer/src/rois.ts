// The ROI tables of an image, and the regions of one, as ngio writes them (ngio table
// spec v1), in the three formats of a table that the pages read: AnnData in Zarr v3,
// ngio's default, Parquet and CSV. The attribute `backend` of the table says which.
//
// What ngio writes (checked on the fixture of tests/make_fixture.py and on the tables
// of tests/formats, ngio 1.1.6):
// - `tables/` lists the tables in its attribute `tables`.
// - A table is a group with `type` (`roi_table`, `masking_roi_table`, ...), `region`
//   (`{path: "../labels/<name>"}` for a masking ROI table), `backend` and `index_key`
//   in its attributes.
// - In AnnData (`backend` is `anndata`, `anndata_v1` or absent): `X` is a 2D array of
//   floats (float64 or float32); the names of its columns are in `var/_index`; the
//   names of the rows are the index of `obs`, named by the attribute `_index` of `obs`
//   (`FieldIndex`, `label`). Both indexes are groups of encoding
//   `nullable-string-array` (also the integer index `label`), with `values` and a
//   `mask`. An older or other writer may use plain arrays, or `nullable-integer`: all
//   are read the same way. Read with zarrita >= 0.7.7, which decodes the Zarr v3
//   `string` data type.
// - In Parquet (`parquet`) and in CSV (`csv`): one file in the group, `table.parquet`
//   or `table.csv`, with the index as a column of its own, named by `index_key`. A
//   converter writes its tables of fields of view in CSV. The file is read whole,
//   through the store: a ROI table is small. Parquet with hyparquet, as the other pages.
import { parquetReadObjects } from "hyparquet";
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
  /** The name of the index of the table: `FieldIndex`, `label`. */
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

/** The rows of a ROI table, whatever its format: their names, and a column by its name. */
interface Rows {
  indexName: string;
  names: Array<string | number | null>;
  /** The values of a column, or null when the table has no such column. */
  column(name: string): Array<number | null> | null;
}

const FORMATS: Record<string, string> = { json: "JSON", experimental_json_v1: "JSON" };

/** The rows of a table in AnnData: `X`, `var/_index` and the index of `obs`. */
async function annDataRows(table: zarr.Group<zarr.Readable>, name: string): Promise<Rows> {
  const obs = await zarr.open.v3(table.resolve("obs"), { kind: "group" });
  const indexName = (obs.attrs._index as string) ?? (table.attrs.index_key as string) ?? "_index";
  const [names, colNames, X] = await Promise.all([
    readColumn(obs.resolve(indexName)),
    readColumn(table.resolve("var/_index")),
    zarr.open.v3(table.resolve("X"), { kind: "array" }).then((a) => zarr.get(a)),
  ]);
  if (X.shape.length !== 2) throw new Error(`${name}: X has ${X.shape.length} dimensions, not 2`);
  const [nRows, nCols] = X.shape;
  if (nCols !== colNames.length || nRows !== names.length)
    throw new Error(`${name}: X is ${nRows}x${nCols}, the indexes are ${names.length} and ${colNames.length}`);
  const data = X.data as ArrayLike<number>;
  const [rs, cs] = X.stride;
  return {
    indexName,
    names,
    column(col) {
      const j = colNames.indexOf(col);
      return j < 0 ? null : names.map((_, i) => Number(data[i * rs + j * cs]));
    },
  };
}

/** The bytes of a file of the group of a table, read whole through the store. */
async function fileOf(table: zarr.Group<zarr.Readable>, name: string, file: string): Promise<Uint8Array> {
  const bytes = await table.store.get(table.resolve(file).path);
  if (!bytes) throw new Error(`${name}: no file ${file} in the table`);
  return bytes;
}

/** The name of the index of a table in a file: `index_key`, or what ngio gives its type. */
const indexKeyOf = (attrs: Attrs) =>
  typeof attrs.index_key === "string" ? attrs.index_key : attrs.type === "masking_roi_table" ? "label" : "FieldIndex";

/** A number of a file: a missing value is null, an integer of 64 bits a number. */
const numberOf = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));

/** The rows of records, one for each row of a file, by the names of its columns. */
function recordRows(records: Array<Record<string, unknown>>, columns: string[], indexName: string): Rows {
  const has = columns.includes(indexName);
  return {
    indexName,
    names: records.map((row) => {
      const v = has ? row[indexName] : null;
      return v === null || v === undefined || v === "" ? null : typeof v === "bigint" ? Number(v) : (v as string | number);
    }),
    column: (col) => (columns.includes(col) ? records.map((row) => numberOf(row[col])) : null),
  };
}

/** The rows of a table in Parquet: the file `table.parquet`, with hyparquet. */
async function parquetRows(table: zarr.Group<zarr.Readable>, name: string): Promise<Rows> {
  const bytes = await fileOf(table, name, "table.parquet");
  const file = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const records = await parquetReadObjects({ file });
  // A table of no row names no column in its records: its regions are none.
  return recordRows(records, Object.keys(records[0] ?? {}), indexKeyOf(table.attrs));
}

/**
 * The lines of a text in CSV, each one the texts of its cells: a cell in quotes holds
 * commas, line breaks and quotes, each written two times. As pyarrow writes for ngio:
 * the names and the texts in quotes, the numbers bare, an empty cell for none.
 */
export function csvLines(text: string): string[][] {
  const lines: string[][] = [];
  let cells: string[] = [];
  let value = "";
  let quoted = false;
  let inside = false;
  const endCell = () => {
    cells.push(value);
    value = "";
    quoted = false;
  };
  const endLine = () => {
    endCell();
    if (cells.length > 1 || cells[0] !== "") lines.push(cells);
    cells = [];
  };
  for (let at = text.charCodeAt(0) === 0xfeff ? 1 : 0; at < text.length; at++) {
    const char = text[at];
    if (inside) {
      if (char !== '"') value += char;
      else if (text[at + 1] === '"') {
        value += '"';
        at++;
      } else inside = false;
    } else if (char === '"' && !value && !quoted) {
      quoted = true;
      inside = true;
    } else if (char === ",") endCell();
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[at + 1] === "\n") at++;
      endLine();
    } else value += char;
  }
  if (value || cells.length || quoted) endLine();
  return lines;
}

/** The rows of a table in CSV: the file `table.csv`. */
async function csvRows(table: zarr.Group<zarr.Readable>, name: string): Promise<Rows> {
  const text = new TextDecoder().decode(await fileOf(table, name, "table.csv"));
  const [columns = [], ...lines] = csvLines(text);
  const records = lines.map((line) => Object.fromEntries(columns.map((col, at) => [col, line[at] ?? ""])));
  return recordRows(records, columns, indexKeyOf(table.attrs));
}

/** The rows of a table by its `backend`; a table with none is in AnnData, as for ngio. */
function rowsOf(table: zarr.Group<zarr.Readable>, name: string): Promise<Rows> {
  const backend = table.attrs.backend;
  if (backend === undefined || backend === null || backend === "anndata" || backend === "anndata_v1")
    return annDataRows(table, name);
  if (backend === "parquet" || backend === "experimental_parquet_v1") return parquetRows(table, name);
  if (backend === "csv" || backend === "experimental_csv_v1") return csvRows(table, name);
  throw new Error(
    `${name} is in ${FORMATS[String(backend)] ?? String(backend)}: the viewer reads ROI tables in AnnData, in Parquet and in CSV`,
  );
}

/** The regions of the table `name` of an image. Refuses a table that is no ROI table. */
export async function readRoiTable(image: Loc, name: string): Promise<RoiTable> {
  const table = await zarr.open.v3(image.resolve(`tables/${name}`), { kind: "group" });
  const type = table.attrs.type as string | undefined;
  if (!ROI_TABLE_TYPES.includes(type as RoiTable["type"]))
    throw new Error(`${name} is a ${type ?? "table with no type"}, not a ROI table`);

  const rows = await rowsOf(table, name);
  const column = (col: string, required: boolean) => {
    const values = rows.column(col);
    if (!values && required) throw new Error(`${name}: no column ${col}`);
    return (i: number) => (values ? values[i] : null);
  };
  const x = column("x_micrometer", true);
  const y = column("y_micrometer", true);
  const lenX = column("len_x_micrometer", true);
  const lenY = column("len_y_micrometer", true);
  const z = column("z_micrometer", false);
  const lenZ = column("len_z_micrometer", false);

  const regions: Region[] = rows.names.map((rowName, i) => ({
    name: rowName === null ? `#${i}` : String(rowName),
    x: x(i)!,
    y: y(i)!,
    lenX: lenX(i)!,
    lenY: lenY(i)!,
    z: z(i),
    lenZ: lenZ(i),
  }));
  return { name, type: type as RoiTable["type"], region: regionOf(table.attrs), indexName: rows.indexName, regions };
}
