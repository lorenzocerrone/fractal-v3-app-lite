const { chromium } = require("playwright");
const { PNG } = require("pngjs");
(async () => {
  const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  for (const [well, focus] of [["A/01", null], ["A/02", null], ["A/02", "2"]]) {
    const page = await browser.newPage({ viewport: { width: 800, height: 800 }, deviceScaleFactor: 1 });
    const errors = []; page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.goto(`http://127.0.0.1:5173/?well=${well}${focus ? `&focus=${focus}` : ""}`);
    try { await page.waitForFunction(() => window.__spike, null, { timeout: 60000 }); } catch (e) { console.log(well, "NOT READY", errors.slice(0, 3)); continue; }
    const s = await page.evaluate(() => window.__spike);
    const text = await page.textContent("#out");
    const shot = `shot_${well.replace("/", "")}_${focus ?? "all"}.png`;
    const png = PNG.sync.read(await page.screenshot({ path: shot }));
    const scale = 2 ** s.zoom, toScreen = (x, y) => [Math.round((x - s.target[0]) * scale + 400), Math.round((y - s.target[1]) * scale + 400)];
    const rgb = ([sx, sy]) => { const i = (sy * 800 + sx) * 4; return [png.data[i], png.data[i + 1], png.data[i + 2]]; };
    const results = s.rois.map(([x, y, w, h], i) => {
      const edge = rgb(toScreen(x, y + h / 2));      // left edge, middle
      const inside = rgb(toScreen(x + w / 2, y + h / 2));
      const outside = rgb(toScreen(x - 6 / scale, y + h / 2)); // 6 screen px left of the edge
      return { i, edge, inside, outside };
    });
    console.log(`== ${well} focus=${focus} ${shot}\n${text.trim()}\nerrors: ${errors.length ? errors.slice(0, 3) : "none"}`);
    for (const r of results) console.log(`  roi ${r.i}: edge ${r.edge} inside ${r.inside} outside ${r.outside}`);
    await page.close();
  }
  await browser.close();
})();
