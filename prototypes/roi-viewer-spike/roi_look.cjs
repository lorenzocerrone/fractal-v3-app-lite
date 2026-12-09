const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 1 });
  await p.goto(`http://127.0.0.1:4173/?source=${encodeURIComponent("http://127.0.0.1:8997/plate.zarr/A/01/0")}&roi=1`);
  await p.waitForTimeout(6000);
  await p.screenshot({ path: "roi_look.png" });
  console.log(await p.locator("button").evaluateAll((bs) => bs.map((b) => (b.getAttribute("aria-label") || b.innerText || b.title).trim()).filter(Boolean)));
  await b.close();
})();
