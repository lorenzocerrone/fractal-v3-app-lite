// The reader on the fixture (python tests/make_fixture.py tests/data, with ngio 1.1.6).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { FileSystemStore } from "@zarrita/storage";
import * as zarr from "zarrita";
import { listTables, readRoiTable } from "../src/rois.ts";

const data = join(import.meta.dirname, "data");
if (!existsSync(join(data, "truth.json")))
  throw new Error("No fixture: run `python tests/make_fixture.py tests/data` with ngio 1.1.6");
const truth = JSON.parse(readFileSync(join(data, "truth.json"), "utf-8"));
const PIX: number = truth.pixel_size;
const BOXES: Array<[number, number, number, number]> = truth.boxes_px;

const image = (well: string) => zarr.root(new FileSystemStore(join(data, "plate.zarr", well, "0")));
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-4, `${a} != ${b}`);

for (const well of truth.wells as string[]) {
  describe(`well ${well}`, () => {
    it("lists the tables with their type and region", async () => {
      assert.deepEqual(await listTables(image(well)), [
        { name: "nuclei_ROI_table", type: "masking_roi_table", region: "../labels/nuclei" },
        { name: "FOV_ROI_table", type: "roi_table", region: null },
        { name: "nuclei_features", type: "feature_table", region: "../labels/nuclei" },
      ]);
    });

    for (const [table, names, indexName] of [
      ["nuclei_ROI_table", ["1", "2", "3", "4"], "label"],
      ["FOV_ROI_table", truth.fields, "FieldIndex"],
    ] as const) {
      it(`reads ${table}: the boxes in micrometres`, async () => {
        const t = await readRoiTable(image(well), table);
        assert.equal(t.indexName, indexName);
        assert.deepEqual(
          t.regions.map((r) => r.name),
          names,
        );
        t.regions.forEach((r, i) => {
          const [y, x, h, w] = BOXES[i];
          close(r.x, x * PIX);
          close(r.y, y * PIX);
          close(r.lenX, w * PIX);
          close(r.lenY, h * PIX);
          assert.equal(typeof r.z, "number");
        });
      });
    }

    it("refuses a feature table", async () => {
      await assert.rejects(readRoiTable(image(well), "nuclei_features"), /feature_table, not a ROI table/);
    });
  });
}

it("an image with no tables has none", async () => {
  assert.deepEqual(await listTables(zarr.root(new FileSystemStore(join(data, "plate.zarr")))), []);
});
