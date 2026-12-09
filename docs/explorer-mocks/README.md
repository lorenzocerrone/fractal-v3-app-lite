# UI mocks of the explorer (2026-12-09)

A copy of the design canvas "Fractal explorer — UI mocks"
(https://claude.ai/artifact/NyaMRpa95G9FiGF7bLk7u1), kept here so the session that builds
the explorer has them in the repository. The canvas is the live version; these files are
its `project/` folder and open only in that canvas viewer, not as plain HTML.

| file | screen |
| --- | --- |
| `Tree.dc.html` | 0 · Dataset tree: dataset → plates → wells → images → labels and tables, with a search, filters by kind, and the Fractal record, holds, metadata and actions of the selected node. Not needed for the first version. |
| `Main.dc.html` | 1 · Open a plate: the URL (filled in by the app), the plate summary, and the catalogue of its tables (level, kind, format, size, region, the task that wrote it, and where it opens). |
| `Explore.dc.html` | 2 · Explore a feature table: the table picker (with a warning for 384 image tables), the loaded columns, an ordered list of filters with the count after each, a scatter with a lasso, a histogram with the range filter, the plate heatmap (mean, median, count) with a selected well, a by-condition table, export, and the share link. |
| `canvas.json` | The layout of the canvas and its notes, including the list of assumptions. |

All numbers in the mocks are simulated (a 16 × 24 plate, 40 cells per well, 28 on edge
wells). The charts in the mocks are HTML; the explorer draws them with Plotly.js
(`docs/explorer.md`, "The plots").
