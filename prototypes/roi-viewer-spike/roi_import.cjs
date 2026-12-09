const { chromium } = require("playwright");
const D = "http://127.0.0.1:8997/plate.zarr";
(async () => {
  const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  for (const table of ["nuclei_ROI_table", "nuclei_ROI_plain"]) {
    const p = await b.newPage({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 1 });
    const logs = [];
    p.on("console", (m) => { const t = m.text(); if (/roi|ROI|table|Table/.test(t) && !/404/.test(t)) logs.push(`${m.type()}: ${t.slice(0, 200)}`); });
    p.on("pageerror", (e) => logs.push("pageerror: " + e.message.slice(0, 200)));
    await p.goto(`http://127.0.0.1:4173/?source=${encodeURIComponent(D + "/A/01/0")}&roi=1`);
    await p.waitForTimeout(5000);
    await p.getByRole("button", { name: "Select a region of interest" }).click();
    await p.waitForTimeout(1500);
    await p.screenshot({ path: `roi_select_${table}.png` });
    await p.locator("button", { hasText: "Import ROIs" }).click({ timeout: 10000 });
    await p.waitForTimeout(2500);
    const listed = await p.locator("[role=dialog] label").allTextContents();
    await p.locator("[role=dialog] label", { hasText: table }).click();
    await p.getByRole("button", { name: "Import", exact: true }).click();
    await p.waitForTimeout(4000);
    await p.screenshot({ path: `roi_import_${table}.png` });
    const panel = (await p.locator("body").innerText()).split("\n").filter((l) => /roi|ROI|label|^[0-9]+$/i.test(l)).slice(0, 12);
    console.log(`== ${table}\n  dialog lists: ${JSON.stringify(listed)}\n  panel: ${JSON.stringify(panel)}\n  ${logs.slice(0, 6).join("\n  ") || "no ROI logs"}`);
    await p.close();
  }
  await b.close();
})();
