// What the tests of the page share: open it on the fixture, wait until it is drawn, and
// read its pixels.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Page, expect } from "@playwright/test";
import { PNG } from "pngjs";
import type { Camera } from "../src/geometry.ts";
import type { Region } from "../src/rois.ts";
import { DATA_PORT } from "../playwright.config.ts";

export const truth = JSON.parse(readFileSync(join(import.meta.dirname, "data", "truth.json"), "utf-8"));
export const PIX: number = truth.pixel_size;
export const SOURCE = `http://127.0.0.1:${DATA_PORT}/plate.zarr`;

export type State = {
  camera: Camera;
  size: { width: number; height: number };
  regions: Region[];
  bounds: { xMax: number; yMax: number; spatialUnit: string };
};

/** The state of the page, once vizarr has drawn the image and the regions are on it. */
export async function ready(page: Page): Promise<State> {
  await page.waitForFunction(
    () => {
      const r = window.__roi;
      return r?.info && !r.info.isLoading && r.info.imageBounds && r.table && r.viewState && r.px;
    },
    null,
    { timeout: 30_000 },
  );
  await expect(page.locator("[data-region]")).not.toHaveCount(0);
  await page.waitForTimeout(1500); // the tiles of the view, and the first camera
  return (await page.evaluate(() => {
    const r = window.__roi!;
    return { camera: r.viewState, size: r.info!.viewport, regions: r.table!.regions, bounds: r.info!.imageBounds };
  })) as State;
}

/** The place of vizarr's canvas on the page; the overlay of the regions is on it. */
export async function canvasBox(page: Page) {
  const canvas = await page.locator("[data-testid=viewer] canvas").first().boundingBox();
  const svg = await page.getByTestId("regions-overlay").boundingBox();
  expect(canvas).toEqual(svg);
  return canvas!;
}

export async function open(page: Page, hash: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`/#source=${SOURCE}&${hash}`);
  const state = await ready(page);
  const at = await canvasBox(page);
  const png = PNG.sync.read(await page.screenshot());
  const rgb = ([sx, sy]: [number, number]) => {
    const i = (Math.round(sy + at.y) * png.width + Math.round(sx + at.x)) * 4;
    return [png.data[i], png.data[i + 1], png.data[i + 2]];
  };
  return { state, rgb, errors, at };
}

export const bright = ([r, g, b]: number[]) => Math.max(r, g, b) > 120;
export const dark = ([r, g, b]: number[]) => Math.max(r, g, b) < 60;
export const red = ([r, g, b]: number[]) => r > 200 && g < 80 && b < 80;
export const yellow = ([r, g, b]: number[]) => r > 200 && g > 200 && b < 80;

/** The fragment of the address, as a map. */
export const hashOf = async (page: Page) =>
  Object.fromEntries(new URLSearchParams((await page.evaluate(() => location.hash)).slice(1)));

