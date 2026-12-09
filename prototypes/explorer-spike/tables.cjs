const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  for (const run of ["cold", "warm"]) {
    const p = await b.newPage({ viewport: { width: 800, height: 800 } });
    p.on("pageerror", (e) => console.log("pageerror", e.message));
    await p.goto("http://127.0.0.1:5173/tables.html");
    await p.waitForFunction(() => window.__tables, null, { timeout: 120000 });
    const t = await p.evaluate(() => window.__tables);
    const f = (k) => `${k} ${Math.round(t[k])} ms`;
    console.log(`${run}: rows ${t.n}, kept ${t.kept}, ${t.columns} columns in the file, ${t.MB.toFixed(1)} MB read`);
    console.log("  " + ["footer", "load", "filter", "aggregate", "worker_total", "render"].map(f).join(", "));
    if (run === "warm") await p.screenshot({ path: "shot_scatter.png" });
    await p.close();
  }
  await b.close();
})();
