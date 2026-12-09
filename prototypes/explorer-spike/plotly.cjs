const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const runs = (process.argv[2] || "1000000:two,300000:two,100000:two,1000000:one").split(",");
  for (const run of runs) {
    const [n, mode] = run.split(":");
    const p = await b.newPage({ viewport: { width: 820, height: 2300 } });
    p.on("pageerror", (e) => console.log("pageerror", e.message));
    await p.goto(`http://127.0.0.1:5173/plotly.html?n=${n}&mode=${mode}`);
    await p.waitForFunction(() => window.__plotly, null, { timeout: 300000 });
    const R = await p.evaluate(() => window.__plotly);
    // Lasso: a drag over the middle of the plot.
    const pts = [[250, 250], [550, 260], [560, 550], [260, 540], [250, 255]];
    await p.mouse.move(...pts[0]); await p.mouse.down();
    for (const q of pts.slice(1)) await p.mouse.move(...q, { steps: 5 });
    await p.mouse.up();
    await p.waitForFunction(() => window.__marks.selected, null, { timeout: 120000 }).catch(() => {});
    const L = await p.evaluate(() => window.__marks);
    R.lasso = L.selected ? L.selected - L.up : NaN; R.nsel = L.nsel;
    // Hover: switch drag mode off, move onto the dense middle, time to the hover event.
    await p.evaluate(async () => { await window.Plotly.restyle(window.__el, { selectedpoints: [null] }); await window.Plotly.relayout(window.__el, { dragmode: "zoom" }); window.__marks.hover = 0; });
    await p.mouse.move(380, 380); await p.waitForTimeout(50); await p.mouse.move(400, 400);
    await p.waitForFunction(() => window.__marks.hover, null, { timeout: 60000 }).catch(() => {});
    const H = await p.evaluate(() => window.__marks);
    R.hover = H.hover ? H.hover - H.move : NaN;
    const f = (k) => `${k} ${Math.round(R[k])} ms`;
    console.log(`n ${R.n} (${R.mode} trace${R.mode === "two" ? "s" : ""}), lasso selected ${R.nsel}`);
    console.log("  " + ["worker_total", "split", "scatter_plot", "scatter_react", "lasso", "hover", "histogram", "heatmap", "density"].map(f).join(", "));
    if (n === "1000000" && mode === "two") await p.screenshot({ path: "shot_plotly.png", clip: { x: 0, y: 0, width: 820, height: 2200 } });
    await p.close();
  }
  await b.close();
})();
