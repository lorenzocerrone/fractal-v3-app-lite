// Where a region is in vizarr's view, and the camera on one.
//
// vizarr's view is in physical units: it places an image with a model matrix built from
// the `scale` of its first level, and reports the bounds of an image of 1024 pixels at
// 0.65 um as 0..665.6 "micrometer". A region of an ngio ROI table is in micrometres from
// the origin of the image, so it goes in as written (`units: "um"`). `px` is the Viv
// spike's way (micrometres over the pixel size): kept for the test that tells the two
// apart.
import * as zarr from "zarrita";
import type { Loc, Region } from "./rois";

export type Units = "um" | "px";
export type Size = { width: number; height: number };
export type Camera = { target: [number, number]; zoom: number };

/** The pixel size of level 0 of an image, in x and y: the `scale` of its first dataset. */
export async function pixelSize(image: Loc): Promise<{ x: number; y: number }> {
  const group = await zarr.open.v3(image, { kind: "group" });
  const attrs = (group.attrs.ome ?? group.attrs) as {
    multiscales: Array<{
      axes: Array<{ name: string }>;
      datasets: Array<{ coordinateTransformations: Array<{ type: string; scale?: number[] }> }>;
    }>;
  };
  const ms = attrs.multiscales[0];
  const axes = ms.axes.map((a) => a.name);
  const scale = ms.datasets[0].coordinateTransformations.find((t) => t.type === "scale")?.scale;
  if (!scale) return { x: 1, y: 1 };
  return { x: scale[axes.indexOf("x")], y: scale[axes.indexOf("y")] };
}

/** A region as [x, y, width, height] in the coordinates of the view. */
export function box(r: Region, units: Units, px: { x: number; y: number }): [number, number, number, number] {
  const [sx, sy] = units === "um" ? [1, 1] : [px.x, px.y];
  return [r.x / sx, r.y / sy, r.lenX / sx, r.lenY / sy];
}

/**
 * A point of the view on the canvas, in CSS pixels: deck.gl's orthographic view, with y
 * down, the target at the centre and 2^zoom canvas pixels to a unit of the view.
 */
export function toScreen([x, y]: [number, number], camera: Camera, size: Size): [number, number] {
  const k = 2 ** camera.zoom;
  return [size.width / 2 + (x - camera.target[0]) * k, size.height / 2 + (y - camera.target[1]) * k];
}

/** A point of the canvas in the view: the inverse of `toScreen`. */
export function fromScreen([sx, sy]: [number, number], camera: Camera, size: Size): [number, number] {
  const k = 2 ** camera.zoom;
  return [camera.target[0] + (sx - size.width / 2) / k, camera.target[1] + (sy - size.height / 2) / k];
}

/** The camera on a region: its centre in the middle, the region 1.5 times smaller than the view. */
export function cameraOn(r: Region, units: Units, px: { x: number; y: number }, size: Size): Camera {
  const [x, y, w, h] = box(r, units, px);
  const zoom = Math.log2(Math.min(size.width / (1.5 * w), size.height / (1.5 * h)));
  return { target: [x + w / 2, y + h / 2], zoom };
}

/** The region under a point of the view: the smallest one that holds it, or null. */
export function regionAt(
  [x, y]: [number, number],
  regions: Region[],
  units: Units,
  px: { x: number; y: number },
): Region | null {
  let best: Region | null = null;
  let bestArea = Infinity;
  for (const r of regions) {
    const [rx, ry, w, h] = box(r, units, px);
    if (x >= rx && x <= rx + w && y >= ry && y <= ry + h && w * h < bestArea) {
      best = r;
      bestArea = w * h;
    }
  }
  return best;
}

/** The camera in the address: `x,y,zoom`, rounded so that it stays short. */
export function writeCamera(c: Camera): string {
  return [c.target[0].toFixed(2), c.target[1].toFixed(2), c.zoom.toFixed(3)].join(",");
}

export function readCamera(text: string | null): Camera | null {
  const n = (text ?? "").split(",").map(Number);
  if (n.length !== 3 || n.some((v) => !Number.isFinite(v))) return null;
  return { target: [n[0], n[1]], zoom: n[2] };
}
