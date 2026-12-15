// The reader on one ROI table and one masking ROI table that ngio 1.1.6 wrote in
// AnnData, in Parquet and in CSV (tests/formats, in git; written by
// packages/explorer-core/testing/make_tables.py): the three formats give the same regions.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";
import { FileSystemStore } from "@zarrita/storage";
import * as zarr from "zarrita";
import { csvLines, readRoiTable } from "../src/rois.ts";

const data = join(import.meta.dirname, "formats");
const truth = JSON.parse(readFileSync(join(data, "truth.json"), "utf-8"));
const image = zarr.root(new FileSystemStore(data));

for (const [table, type, region] of [
  ["fov", "roi_table", null],
  ["masking", "masking_roi_table", "../labels/nuclei"],
] as const) {
  for (const format of truth.formats as string[]) {
    it(`a ${type} in ${format}: the regions that ngio wrote`, async () => {
      const found = await readRoiTable(image, `${table}_${format}`);
      assert.equal(found.type, type);
      assert.equal(found.region, region);
      assert.equal(found.indexName, truth[table].index);
      assert.deepEqual(found.regions, truth[table].regions);
    });
  }
}

it("a feature table in Parquet or in CSV is refused as one in AnnData is", async () => {
  for (const format of truth.formats as string[])
    await assert.rejects(readRoiTable(image, `features_${format}`), /features_\w+ is a feature_table, not a ROI table/);
});

it("the lines of a text in CSV: quotes, a comma and a quote in quotes, CRLF", () => {
  assert.deepEqual(csvLines('"a","b"\r\n"x, ""y""",1\n\n,2'), [
    ["a", "b"],
    ['x, "y"', "1"],
    ["", "2"],
  ]);
  assert.deepEqual(csvLines(""), []);
});
