---
name: fractal-workflow
description: How to build, check and run an image analysis workflow in fractal-app-lite through its MCP tools (describe_dataset, list_tasks, describe_task, get_workflow, set_workflow, preview, run, run_status), and how to create, edit and remove a project of the app (create_project, edit_project, delete_project). Use it before writing or changing the workflow of a project of the app, before creating or removing a project, and whenever the person asks to segment, measure, or analyse the images of a plate in the app.
---

# A workflow in fractal-app-lite

The app runs on this machine (`pixi run -e app serve`), and a person has it open in
a browser. You drive the same app through the tools of the MCP server `fractal`.
Everything you write shows in their page with your name, and the numbers of your
preview are the numbers on their Run button. You do not invent the workflow: you
read the tasks that the app has, write a workflow from them, and let the preview
check it.

## The model

- **The dataset** is a tree of nodes: a plate, its wells, the images of each well,
  and the labels and tables of each image. `describe_dataset` gives the types, the
  plate (rows, columns, images per well) and the names of the labels and tables.
- **A scan** (`scans`) uses a scan task to list what exists, such as the raw files of
  a microscope. It has `id`, `task` and `parameters`. A person starts a scan from the
  page; there is no tool for it.
- **A step** (`steps`) runs a task once for each node of its **primary** argument:
  `{"id", "name", "task", "parameters", "primary", "secondary"}`. `task` is the
  reference that `describe_task` gives: `{"package", "name", "version"}`. The steps are
  in order: a step reads only scans and earlier steps.
- **The primary selection** says which nodes: `{"from": [{"step": "convert", "output":
  "image"}]}`, or `{"from": [{"scan": "<id>", "output": "unit"}]}` for the nodes of a
  scan. A `where` beside `from` narrows it.
- **A secondary argument** is another node that the job reads, such as the label to
  measure. With no entry in `secondary`, the task's default binding is used (in
  `describe_task`, `default` of each argument); an argument with no default and no
  binding gets no node, and its jobs are blocked. A binding is a walk of relations
  from the primary node:

  ```json
  "secondary": {
    "label": {"related": [{"type": "derived_from", "from": [{"step": "segment", "output": "label"}]}]}
  }
  ```

  The relations are `derived_from` (made from the node), `descendant_of`,
  `ancestor_of` and `sibling_of`; each has `from` and can have a `where`.
- **A filter** (`where`) is a condition on a node: `{"type": "equals", "attribute":
  "path", "value": "plate.zarr/B/03/0"}` (a list as `value` means any of them),
  `{"type": "exists", "attribute": "values.row"}`, joined with `{"all": [...]}`,
  `{"any": [...]}` and `{"not": ...}`. The attribute is `type`, `name`, `role`, `path`
  or `values.<key>` (for a well: `values.row`, `values.column`).
- **The parameters** follow the JSON Schema of the task in `describe_task`. Leave out a
  parameter to take its default.
- **A run on a part** of the plate is a workflow whose steps have a `where` on their
  primary argument. There is no run of a part of the workflow.

## The projects

A project is one dataset in one folder, with its workflow, its versions and its runs.
`describe_dataset` with no name lists them.

- **Create a project when the person asks for one**, with `create_project`: the
  folder, a title, and a description if they gave one. The folder is new (its parent
  exists), empty, or holds a dataset already. With `check_only` the answer says what
  the request would do, and nothing is written: use it when you are not sure of the
  folder. A refusal says each reason in words. A folder with other content is refused:
  the tool never adopts one. Choose another folder with the person, or tell them to
  adopt it in the page, in the dialog of a new project. The answer holds the name of
  the dataset, which every other tool takes. The project starts with no step: build
  its workflow as below.
- **`edit_project`** changes the title or the description. The name of the dataset
  stays. The page of the person says that you changed it.
- **Never remove a project that the person did not ask to remove, in words.** "Clean
  up", "start again" or a project that looks unused is no such request: ask.
  `delete_project` makes the app forget the project: its workflow, its versions and
  its runs are gone for good. **A removal leaves the files**: the folder of the
  dataset stays as it is, and the answer says its path. Say so to the person. A
  project with a run that goes on is not removed.

## How to read a preview

`preview` checks a workflow, or a draft of it, in seconds and touches no data. Read
it after every change, before you write:

- `summary`: the next run in one sentence, as the Run button says it.
- `steps`: for each step, `jobs` that start now, `waiting` jobs that wait for an
  earlier step, `exist` jobs whose result exists and is kept, and `blocked` and
  `refused` candidates.
- `blocked` and `refused`: each case with its step, its reason in words, and examples.
  "label gets no node" means a secondary argument has no binding that finds a node.
  A blocked step is a mistake of the workflow: fix it before a run.
- `creates`, `created_again` and `deletes`: what the run writes, writes again, and
  deletes for good, counted as the Run button counts them. `deletes` holds the
  `not_seen` nodes too: they come from a node that the last scan did not find.
  Something in `deletes` that the person did not ask to delete is a mistake.
- `check` and `error`: the workflow is not valid, or names something that is not
  there. Fix it first. "has not probed" is not yours to fix: ask the person to scan
  from the page.

## The rules

1. Read before you write: `describe_dataset`, `list_tasks`, `describe_task` for each
   task you use, and `get_workflow` for the workflow and its revision.
2. Preview the draft after each change, and read the reasons. A workflow with blocked
   or refused cases, or with a delete nobody asked for, is not done.
3. Write with `set_workflow` and the revision you read. A refusal means someone,
   maybe the person in the page, wrote the workflow since: read it again, make your
   change on their version, and preview again. Never write over their change.
4. Before an experiment, keep the workflow from before it: save a version with
   `save_version` when the server has it, or keep the workflow and say so to the
   person.
5. Never start a full run, and never write a workflow that deletes results, without
   the person saying so. Tell them what the preview says, and let them press Run in
   the page or ask you to.
6. Say what you did in the words of the page: the names of the steps and the numbers
   of the preview.
7. The person can set "Hands off" on a project in the page (`hands_off` of
   `describe_dataset`): you may read and preview, and not change. Then `set_workflow`,
   `restore_version`, `run`, `edit_project` and `delete_project` are refused, with a
   text that says the person asked for it. Stop there: do not try again, and do not
   look for another way to make the change. Tell the person what you wanted to do,
   and wait until they set it off and say you may go on. `preview`, `save_version` and
   `ask_to_compare` still work. A run that you started before goes on: the person
   stops it in the page if they want to.
8. Create a project when the person asks for one. Never remove a project that the
   person did not ask to remove, in words; a removal leaves the files of its folder.

## The real tasks

What the review of the real plate found (`basic-analysis-tasks`,
`cellvoyager-converter`):

- A Measure with no label binding is blocked ("8 blocked" in the preview): its
  `label` has no default. Bind it `derived_from` the segmentation step, as in the
  example above.
- A Plate table with no binding is blocked too ("1 blocked", "tables gets no node"):
  bind its `tables` `descendant_of` the Measure step, and its primary is the plate of
  the scan, `{"from": [{"scan": "<id>", "output": "plate"}]}`:

  ```json
  "secondary": {
    "tables": {"related": [{"type": "descendant_of", "from": [{"step": "measure", "output": "table"}]}]}
  }
  ```

- A field of view is a region of an image (its `FOV_ROI_table`), not an image of its
  own: a plate of "4 fields each" can have one image per well.
- The channel is a model, `{"label": "DAPI"}` (or `{"wavelength_id": ...}`, or
  `{"index": 0}`): give exactly one. A wrong channel label fails only when the job
  runs, not in the preview: check the names of the channels with the person.
- The thresholds of the real plate are raw intensities, not fractions of the range.
- Two trial segmentations of one image: two steps, each with its own `label_name` and
  threshold, and a `where` on the `path` of the primary argument that keeps one image.
  They give one job each, and their labels sit on the same image. Measure and the
  later steps name the chosen segmentation step by its id, so they do not see the
  trials.
- After the choice of the person: first tell them that the trial steps go, and that
  the next run deletes the labels of the trials; write only when they agree. Then
  restore the version from before the trials, give its segmentation the settings of
  the chosen trial (nothing to change when the chosen one has them already), preview,
  and save the version "chosen". Let the person run it. When someone else changed the
  workflow since you wrote the trials (`get_workflow` holds more than the trials
  added), a restore would write over their change: take the two trial steps out of
  the workflow of now instead, and give the chosen settings to its segmentation.
