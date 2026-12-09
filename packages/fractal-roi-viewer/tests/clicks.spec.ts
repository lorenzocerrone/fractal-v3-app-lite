// The clicks, both ways, and the view in the address.
import { expect, test } from "@playwright/test";
import { toScreen } from "../src/geometry.ts";
import { hashOf, open, ready } from "./helpers.ts";

const centre = (r: { x: number; y: number; lenX: number; lenY: number }) => [r.x + r.lenX / 2, r.y + r.lenY / 2];
const camera = (page: import("@playwright/test").Page) => page.evaluate(() => window.__roi!.viewState!);

test("a click on a region in the list moves the camera to it", async ({ page }) => {
  const { state } = await open(page, "image=A/01/0&table=FOV_ROI_table");
  await page.getByRole("button", { name: "FOV_2", exact: true }).click();
  await expect(page.getByRole("button", { name: "FOV_2", exact: true })).toHaveAttribute("aria-pressed", "true");
  const r = state.regions.find((r) => r.name === "FOV_2")!;
  await expect.poll(async () => (await camera(page)).target[0]).toBeCloseTo(centre(r)[0], 3);
  expect((await camera(page)).target[1]).toBeCloseTo(centre(r)[1], 3);
  expect((await hashOf(page)).roi).toBe("FOV_2");
  await expect(page.locator('[data-region="FOV_2"]')).toHaveAttribute("stroke", "#ffff00");
});

test("a click on a region in the image selects it in the list, and the camera stays", async ({ page }) => {
  const { state, at } = await open(page, "image=A/02/0&table=nuclei_ROI_table");
  const r = state.regions.find((r) => r.name === "2")!;
  const [sx, sy] = toScreen(centre(r) as [number, number], state.camera, state.size);
  await page.mouse.move(at.x + sx, at.y + sy);
  await expect(page.locator('[data-region="2"]')).toHaveAttribute("stroke-width", "3"); // hovered
  await page.mouse.click(at.x + sx, at.y + sy);
  await expect(page.getByRole("button", { name: "2", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[data-region="2"]')).toHaveAttribute("stroke", "#ffff00");
  expect((await hashOf(page)).roi).toBe("2");
  expect(await camera(page)).toMatchObject({ target: state.camera.target, zoom: state.camera.zoom });

  // A click on no region clears the selection.
  const [bx, by] = toScreen([5, 5], state.camera, state.size); // the corner of the image: background
  await page.mouse.click(at.x + bx, at.y + by);
  await expect(page.locator('[aria-pressed="true"]', { hasText: /^2$/ })).toHaveCount(0);
  expect((await hashOf(page)).roi).toBeUndefined();
});

test("a reload keeps the view and the selection", async ({ page }) => {
  const { at } = await open(page, "image=A/01/0&table=nuclei_ROI_table");
  await page.getByRole("button", { name: "4", exact: true }).click();
  // Then the user moves away: a drag, and a turn of the wheel.
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(at.x + at.width / 2 - 80, at.y + at.height / 2 + 40, { steps: 8 });
  await page.mouse.up();
  await page.mouse.wheel(0, 200);
  await page.waitForTimeout(800); // the camera rests, and goes to the address
  const before = await camera(page);
  const hash = await hashOf(page);
  expect(hash.roi).toBe("4");
  expect(hash.view).toBeTruthy();

  await page.reload();
  const after = await ready(page);
  expect(after.camera.target[0]).toBeCloseTo(before.target[0], 1);
  expect(after.camera.target[1]).toBeCloseTo(before.target[1], 1);
  expect(after.camera.zoom).toBeCloseTo(before.zoom, 2);
  await expect(page.getByRole("button", { name: "4", exact: true })).toHaveAttribute("aria-pressed", "true");
});
