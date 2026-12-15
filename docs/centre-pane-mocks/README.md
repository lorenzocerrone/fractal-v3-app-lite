# UI mocks of the centre pane (2026-12-12)

A copy of the page "Workflow-first" of the design canvas "Workspace centre pane: ideas"
(https://claude.ai/artifact/XKHaGaCssbherqMrpCyBhH), kept here so that the sessions that
build `docs/centre-pane-plan.md` have them in the repository. The user approved these
mocks with the plan: a step of the plan builds what they show. The files open only in
the canvas viewer, not as plain HTML; a session reads them as text (the body is HTML
with inline styles, and the script at the end holds the made-up data).

| file | board |
| --- | --- |
| `Step.dc.html` | M · A step selected: the editor of today, the line of its runs, "Run 13 used 1200 · take it back", the example output. |
| `StepRunning.dc.html` | Q · A step selected while a run goes on, a run that another started: the status line says it and offers "Show run 14". |
| `Workflow.dc.html` | F · The workflow selected: the graph and the plan of the next run, with a reason for each step. |
| `Run.dc.html` | G · A run selected: its progress on the graph, its jobs, its log. |
| `Node.dc.html` | H · An image node selected: what made it, then and now, its runs, a small picture. |
| `NodeTable.dc.html` | L · A table node selected: the same, with its first rows. |
| `History.dc.html` | O · The history: the runs and the saved versions as one list. |
| `Compare.dc.html` | P · The changes between two workflows: the list, the graph with marks, the cost of a restore. |
| `Comparison.dc.html` | R · A comparison of two results selected: the two viewers and "Keep A / Keep B" of today, in the centre, with what differs between the two sides. Added after the others, the same day. |
| `Agent.dc.html` | S · An agent at work: the button of the agent in the top bar with what it did, its mark on a step, a run and a node, the notice on a step that it changed, "Hands off". Added after the others, the same day. |
| `Zoom.dc.html` | N · The graph in a window that moves and zooms, left to right. Large: read the first 60 lines and the script at the end. |
| `canvas.json` | The layout of the canvas and its notes. |

## The look (2026-12-13)

The page "New look" of the same canvas: the same views in the look that the user
approved on 2026-12-13. These boards say how a view looks and which words show; the
boards above say what is in it and how it behaves. `docs/centre-pane-plan.md`, section
"The look", has the rules and the colours.

| file | board |
| --- | --- |
| `WorkflowPrecise.dc.html` | T1 · The workflow selected. The first board of the look: the two side panes, the cards, the legend. |
| `LookStep.dc.html` | T2 · A step selected. |
| `LookStepRunning.dc.html` | T3 · A step selected while a run goes on. |
| `LookRun.dc.html` | T4 · A run selected. |
| `LookNode.dc.html` | T5 · A label node selected. |
| `LookTable.dc.html` | T6 · A table node selected. |
| `LookHistory.dc.html` | T7 · The history. |
| `LookChanges.dc.html` | T8 · The changes between two workflows. |
| `LookComparison.dc.html` | T9 · A comparison of two results. |
| `LookAgent.dc.html` | T10 · An agent at work, with the list of its button open. |

The T boards hold no script data: all is in the body. The pictures of nuclei are drawn
with circles. The graphs of T4 and T8 are drawn small to leave room.

The T boards were drawn again on 2026-12-13 to match the plan after its two reviews:
green and amber for a state, the words of today on a card ("22 to run", "22 exist"),
no "take it back" beside a value, no "trial", the history of board O, and the main
controls of today's page (Tasks, undo and redo, "Add a scan", Tree / Plate, sync).
The letter boards were not: the plan lists where they are wrong, under "Where a
board is wrong", and its text wins over a board.

`look/T1.jpg` to `look/T10.jpg` are pictures of the T boards, for a session that
cannot open the canvas. The two bars at the top and the button "Ask Claude" at the
bottom are of the canvas viewer, not of the page.

All numbers are made up. F and G draw the graph by hand; N uses the layout of the app,
turned by a quarter, so its edges are an approximation. The sentences that start with
"New:" or "Unchanged:" are notes for the reader of the mock, not text of the page.

Not copied: the three static scale sheets (I, J, K), the board of the card styles
(U), and the page "Data-first", a direction that the user set aside.

## After the review (2026-12-14)

Two boards of the canvas "Workspace look: step colour and accents"
(https://claude.ai/artifact/XRNn3xa8tTfa3bGmfmf1Hf), drawn after the user's review of
the whole plan. Each shows several ways; the user chose one of each.

| file | board |
| --- | --- |
| `LookStepColours.dc.html` | U1 · The colour of a step on its nodes, four ways. Chosen: C, the row takes the band of the card, behind a switch that is off at first. Changed on 2026-12-15, after the build: no switch, and a square behind the icon of the nodes that the lens picks (see "The look" of the plan). |
| `LookAccents.dc.html` | U2 · Accents, three ways. Chosen: B, a deeper petrol, stronger bands, the head of a step in its colour, and coral for the main action alone. |
