import assert from "node:assert/strict";
import { it } from "node:test";
import { fromScreen, readCamera, regionAt, toScreen, writeCamera } from "../src/geometry.ts";
import type { Region } from "../src/rois.ts";

const region = (name: string, x: number, y: number, lenX: number, lenY: number): Region => ({
  name, x, y, lenX, lenY, z: 0, lenZ: 1,
});
const px = { x: 0.5, y: 0.5 };

it("finds the region under a point, the smallest when they overlap", () => {
  const big = region("big", 0, 0, 100, 100);
  const small = region("small", 10, 10, 5, 5);
  assert.equal(regionAt([50, 50], [big, small], "um", px)?.name, "big");
  assert.equal(regionAt([12, 12], [big, small], "um", px)?.name, "small");
  assert.equal(regionAt([150, 50], [big, small], "um", px), null);
  // in pixels, the point is in pixels too: 24 px = 12 um
  assert.equal(regionAt([24, 24], [big, small], "px", px)?.name, "small");
});

it("puts a point of the view on the canvas and back", () => {
  const camera = { target: [100, 50] as [number, number], zoom: 1 };
  const size = { width: 400, height: 300 };
  assert.deepEqual(toScreen([100, 50], camera, size), [200, 150]);
  assert.deepEqual(toScreen([110, 40], camera, size), [220, 130]);
  assert.deepEqual(fromScreen([220, 130], camera, size), [110, 40]);
});

it("writes the camera in the address and reads it back", () => {
  const c = { target: [12.3456, -7.5] as [number, number], zoom: 1.23456 };
  assert.equal(writeCamera(c), "12.35,-7.50,1.235");
  assert.deepEqual(readCamera(writeCamera(c)), { target: [12.35, -7.5], zoom: 1.235 });
  assert.equal(readCamera(null), null);
  assert.equal(readCamera("1,2"), null);
  assert.equal(readCamera("a,b,c"), null);
});
