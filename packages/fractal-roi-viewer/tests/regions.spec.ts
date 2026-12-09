// The regions of a ROI table over vizarr, checked by the pixels of the page: the right
// edge of each region is the colour of the outline, just inside it is the object that
// vizarr drew, just outside is the background. The fixture's objects are bright, its
// background dark (tests/make_fixture.py).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Page, expect, test } from "@playwright/test";
import { PNG } from "pngjs";
import { type Camera, box, toScreen } from "../src/geometry.ts";
import type { Region } from "../src/rois.ts";
import { DATA_PORT } from "../playwright.config.ts";

const truth = JSON.parse(readFileSync(join(import.meta.dirname, "data", "truth.json"), "utf-8"));
const PIX: number = truth.pixel_size;
const SOURCE = `http://127.0.0.1:${DATA_PORT}/plate.zarr`;

type State = {
  camera: Camera;
  size: { width: number; height: number };
  regions: Region[];
  bounds: { xMax: number; yMax: number; spatialUnit: string };
};

async function open(page: Page, hash: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`/#source=${SOURCE}&${hash}`);
  await page.waitForFunction(
    () => {
      const r = window.__roi;
      return r?.info && !r.info.isLoading && r.info.imageBounds && r.table && r.viewState && r.px;
    },
    null,
    { timeout: 30_000 },
  );
  await expect(page.locator("[data-region]")).toHaveCount(4);
  await page.waitForTimeout(1500); // the tiles of the view
  const s = await page.evaluate(() => {
    const r = window.__roi!;
    return { camera: r.viewState, size: r.info!.viewport, regions: r.table!.regions, bounds: r.info!.imageBounds };
  });
  // The overlay and vizarr's canvas are at the same place, of the same size.
  const canvas = await page.locator("[data-testid=viewer] canvas").first().boundingBox();
  const svg = await page.getByTestId("regions-overlay").boundingBox();
  expect(canvas).toEqual(svg);
  const png = PNG.sync.read(await page.screenshot());
  const rgb = ([sx, sy]: [number, number]) => {
    const i = (Math.round(sy + svg!.y) * png.width + Math.round(sx + svg!.x)) * 4;
    return [png.data[i], png.data[i + 1], png.data[i + 2]];
  };
  return { state: s as State, rgb, errors };
}

const bright = ([r, g, b]: number[]) => Math.max(r, g, b) > 120;
const dark = ([r, g, b]: number[]) => Math.max(r, g, b) < 60;
const red = ([r, g, b]: number[]) => r > 200 && g < 80 && b < 80;
const yellow = ([r, g, b]: number[]) => r > 200 && g > 200 && b < 80;

/** For each region: the right edge, a point inside near it, a point outside near it. */
function samples(s: State, units: "um" | "px", rgb: (p: [number, number]) => number[]) {
  return s.regions.map((r) => {
    const [x, y, w, h] = box(r, units, { x: PIX, y: PIX });
    const [ex, ey] = toScreen([x + w, y + h / 2], s.camera, s.size);
    return { name: r.name, edge: rgb([ex, ey]), inside: rgb([ex - 6, ey]), outside: rgb([ex + 6, ey]) };
  });
}

test("vizarr's view is in micrometres", async ({ page }) => {
  const { state } = await open(page, "image=A/01/0&table=nuclei_ROI_table");
  expect(state.bounds.spatialUnit).toBe("micrometer");
  expect(state.bounds.xMax).toBeCloseTo(1024 * PIX, 3);
  expect(state.bounds.yMax).toBeCloseTo(1024 * PIX, 3);
});

for (const well of ["A/01", "A/02"]) {
  for (const table of ["nuclei_ROI_table", "FOV_ROI_table"]) {
    test(`${well} ${table}: each region is drawn on its object`, async ({ page }) => {
      const { state, rgb, errors } = await open(page, `image=${well}/0&table=${table}`);
      for (const s of samples(state, "um", rgb)) {
        expect.soft(red(s.edge), `${s.name} edge ${s.edge}`).toBe(true);
        expect.soft(bright(s.inside), `${s.name} inside ${s.inside}`).toBe(true);
        expect.soft(dark(s.outside), `${s.name} outside ${s.outside}`).toBe(true);
      }
      expect(errors).toEqual([]);
    });
  }
}

test("drawn in pixels of level 0, the regions miss their objects", async ({ page }) => {
  const { state, rgb } = await open(page, "image=A/01/0&table=nuclei_ROI_table&units=px");
  const hits = samples(state, "px", rgb).filter((s) => bright(s.inside) && dark(s.outside));
  expect(hits).toEqual([]);
});

test("roi= puts the camera on the region, outlined as selected", async ({ page }) => {
  const { state, rgb } = await open(page, "image=A/02/0&table=nuclei_ROI_table&roi=3");
  const r = state.regions.find((r) => r.name === "3")!;
  expect(state.camera.target[0]).toBeCloseTo(r.x + r.lenX / 2, 3);
  expect(state.camera.target[1]).toBeCloseTo(r.y + r.lenY / 2, 3);
  expect(bright(rgb([state.size.width / 2, state.size.height / 2]))).toBe(true);
  const s = samples(state, "um", rgb).find((s) => s.name === "3")!;
  expect(yellow(s.edge), `edge ${s.edge}`).toBe(true);
  expect(dark(s.outside), `outside ${s.outside}`).toBe(true);
  await expect(page.getByRole("button", { name: "3", exact: true })).toHaveAttribute("aria-pressed", "true");
});
