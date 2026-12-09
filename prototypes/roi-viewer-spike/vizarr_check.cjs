const { chromium } = require("playwright");
const D = "http://127.0.0.1:8997/plate.zarr", N = "http://127.0.0.1:8996/plate.zarr";
const enc = encodeURIComponent;
const cases = [
  ["1_image_unsharded", `?source=${enc(D + "/A/01/0")}`],
  ["2_image_sharded_clamp", `?source=${enc(D + "/A/02/0")}`],
  ["3_image_sharded_noclamp", `?source=${enc(N + "/A/02/0")}`],
  ["4_plate", `?source=${enc(D)}`],
  ["5_image_label_roi_table", `?source=${enc(D + "/A/01/0")}&label=nuclei&roi=1&anndata=${enc(D + "/A/01/0/tables/nuclei_features")}`],
];
(async () => {
  const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  for (const [name, q] of cases) {
    const p = await b.newPage({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 1 });
    const errs = new Set();
    p.on("pageerror", (e) => errs.add("pageerror: " + e.message.slice(0, 160)));
    p.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) errs.add("console: " + m.text().slice(0, 160)); });
    p.on("requestfailed", (r) => errs.add("failed: " + r.url().replace(/http:\/\/127.0.0.1:\d+/, "") + " " + r.failure()?.errorText));
    await p.goto("http://127.0.0.1:4173/" + q);
    await p.waitForTimeout(8000);
    await p.screenshot({ path: `vz_${name}.png` });
    console.log(`== ${name}\n  ${[...errs].slice(0, 4).join("\n  ") || "no errors"}`);
    await p.close();
  }
  await b.close();
})();
