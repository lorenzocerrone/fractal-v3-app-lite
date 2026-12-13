# The rehearsal of the agent stories

P18 of `docs/demo-plan.md`: the two agent stories of the demo (3 and 4 of "The demo
story"), run by Claude through the MCP server `fractal` on the demo project "Nuclei of
cardiomyocytes", with the person at the page. Run on 2026-12-12, on `main` at the merge
of P17 (#26).

## How it ran

- The app on a fresh home folder, on port 8766 (an old server held 8765):
  `FRACTAL_LITE_HOME=<home> pixi run -e app uvicorn fractal_app_lite.api:app --port 8766`,
  with the UI and the explorer built.
- The MCP server as `.mcp.json` starts it (`pixi run --frozen -e mcp fractal-mcp`),
  with `FRACTAL_MCP_URL` and `FRACTAL_LITE_HOME` set to that app. The session that ran
  the rehearsal had not loaded the server as tools, so a small stdio client of the
  `mcp` package called its tools one by one: the same server, the same tools, the same
  answers as in Claude Code.
- The start of story 3, as a person through the HTTP API: the demo project created,
  its workflow cut to the scan and Convert, scanned, and run 1 (8 Convert, done).
- The person at the page, in Chrome.

## Story 3: Claude builds a workflow

The prompt: "segment the nuclei on the DAPI channel and measure their intensity in
every well".

| Step | The tool | What it showed |
| --- | --- | --- |
| 1 | `describe_dataset` | The project, then its plate: rows B and C, columns 03 to 06, 8 wells, 1 image each, no label, 24 tables. |
| 2 | `list_tasks` | The tasks of `basic-analysis-tasks` and `cellvoyager-converter`, each with what it does. |
| 3 | `describe_task` ×3 | `threshold_segmentation` (the channel a model, the threshold raw), `measure_features` (`label` with no default), `plate_table` (`tables` with no default). |
| 4 | `get_workflow` | The scan and Convert, revision 3. |
| 5 | `preview` of a first draft, with no bindings | "Next run: 8 Segment nuclei; Convert kept. Creates 8 nodes, deletes nothing. 9 blocked": "label gets no node" (8, Measure nuclei) and "tables gets no node" (1, Plate table). |
| 6 | `preview` of the draft with the bindings | "Next run: 8 Segment nuclei; then 8 Measure nuclei, 1 Plate table; Convert kept. Creates 17 nodes, deletes nothing. Nothing blocked, nothing refused." |
| 7 | `set_workflow` on revision 3 | Stored, revision 4. |
| 8 | The person presses Run | Run 2, by a person: 17 jobs done in 20 s. |

In the page: the three steps appeared at once, with "8 to run", "8 queued" and "1
queued"; the Run button said "Run · 17 jobs", the number of the preview; the activity
line said "Claude added the steps Segment nuclei, Measure nuclei and Plate table", and
under "2 earlier": "Claude previewed a draft: 8 jobs, 9 blocked" and "Claude previewed
a draft: 17 jobs, nothing blocked".

## Story 4: Claude asks the expert

| Step | The tool | What it showed |
| --- | --- | --- |
| 1 | `save_version` "before the trials" | v1, by Claude. |
| 2 | `get_workflow`, `preview` of a draft with two trials on `plate.zarr/B/06/0` (the highest dose): Trial A automatic (`nuclei_auto`), Trial B 1200 (`nuclei_1200`) | "Next run: 1 Trial A: automatic, 1 Trial B: 1200; Convert, Segment nuclei, Measure nuclei, Plate table kept. Creates 2 nodes, deletes nothing." |
| 3 | `set_workflow` on revision 4 | Stored, revision 5. |
| 4 | The person presses Run | Run 3: the 2 trial jobs, 2.3 s each. |
| 5 | `ask_to_compare` | c1: "Which segmentation of the nuclei of B/06 (highest dose) is better?" |
| 6 | `wait_for_choice` ×2 | "still open" after each two minutes, as it should. The page of the person had not offered the comparison (below). |
| 7 | The person reloads, opens the comparison, keeps A | `wait_for_choice`: chosen, `a`, `nuclei_auto`. |
| 8 | `restore_version` v1 on revision 5 | Stored, revision 6. The automatic threshold is the one of v1: nothing to change. |
| 9 | `preview` | "Next run: no job; Convert, Segment nuclei, Measure nuclei, Plate table kept. Creates 0 nodes, deletes 2 nodes": the two labels of the trials, in `deletes` and not in "created again" (the fix of P3 holds). |
| 10 | `save_version` "chosen" | v2, by Claude. |
| 11 | The person presses Run | Run 4, by a person: no job, 2 nodes deleted in 0.2 s. The plate keeps its 8 labels `nuclei`. |

`list_versions`, read before run 4, then reads as the story: "chosen" and "before
the trials" by Claude, and the copies of runs 1, 2 and 3 (run 4 adds its own).

## What broke, and what was fixed

- **The skill did not say how to bind Plate table.** An agent that follows it writes a
  Plate table that is blocked ("tables gets no node"), and has to guess the relation.
  Fixed: the skill gives the binding (`descendant_of` the Measure step) and the primary
  (the plate of the scan).
- **"4 fields each" against 1 image per well.** The description of the project says 4
  fields, and `describe_dataset` says 1 image per well: the fields are regions of the
  image. Fixed: the skill says so.
- **The end of the trials.** The skill said how to start them, not how to end them.
  Fixed: restore the version from before them with the settings of the chosen trial,
  preview, save "chosen", and leave the run that deletes the trial labels to the
  person.
- **The page of the person did not offer the comparison c1.** After a reload the bar
  "Claude asks you to compare two results" was there, and in a second tab opened before
  a test comparison (c2), the offer came within 2 s with no reload: the message of the
  websocket and the page work, and the page connects again after a cut, with a resync
  that reads the comparisons (`api.js`, `live.js`). Why the first page missed it is not
  known: it was not reproduced. Named for P16, to try again: a page left open through
  the two runs, then a comparison. The way round on the day: reload. Two weak spots
  that could look like this, found by the review, neither shown to be the cause:
  `refresh()` reads the comparisons only after four other reads succeed (`live.js`),
  so one failed read skips them until the next refresh; and the socket connects again
  only on `onclose` (`api.js`), so a tab that Chrome froze, or a socket dead with no
  close, gets nothing until a reload. For P16: read the comparisons apart from that
  chain, and read again on `visibilitychange`, as `activity.svelte.js` does.
- **The end of the trials, told first.** The skill now says to tell the person that
  the next run deletes the trial labels before the restore, and to take the trial
  steps out of the workflow of now, not restore, when the person changed it during
  the trials (found by the review).
- The test comparison c2 was closed with a choice sent through the API by the rehearsal,
  not by the person.

## For the day

- Start the app and the MCP server on the same home folder, and check `/mcp` in Claude
  Code before the audience comes.
- Reload the page after it has been in the background for long.
- The run of story 3 takes about 20 s on this plate, the trials about 3 s.
