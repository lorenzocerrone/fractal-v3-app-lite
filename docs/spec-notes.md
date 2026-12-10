# Notes on the specification (v0.1.0a2)

Points that the pages leave open or state in two ways, and what this implementation does.
Each one is a question for the specification, not a decision of it.

1. **The canonical form.** `docs/node.md` says RFC 8785; the mock uses `json.dumps` with
   sorted keys. `fractal-hash` uses RFC 8785. The two agree on every hash that a page
   prints (`packages/fractal-hash/tests/test_hash.py`). They differ for `1` and `1.0`,
   for each text that is not ASCII (`"é"`), for `1e-7`, `1e16` and `-0.0`, and in the
   order of some keys that are not ASCII. A dataset with such a name or value has other
   hashes than the mock gives.
2. **The `..` of a filled path.** `docs/output.md` refuses a filled `path` that "holds
   `..`". The predictor refuses the two characters anywhere in the path, also in a name
   such as `a..b`.
3. **The order of `ancestors` in a predict request.** The page does not say it; the
   docstring of `PredictRequest.ancestors` does: "from its parent to the dataset". The
   predictor reads the nearest node first, so `parent_of` is the first entry.
4. **A secondary node argument with no node, in the provenance.** The predictor writes
   `null` for it, as the mock does, so the name is in the hash of the job.
5. **The exact output of a scan task** has no predict request. `predict_scan` fills its
   templates from the parameters, for an output with a folder. An exact auxiliary output
   of a scan cannot be predicted, because its hash holds its value.

6. **An integer of a value above 2**53.** RFC 8785 writes a number as an IEEE 754
   double, so the canonical form has no integer above 2**53. A scan task that puts a
   time in nanoseconds in the value of a unit gets no hash. The example converter writes
   the time as a text. This harness fails the job with the error of the hash,
   `HashError`, and the predictor refuses a parameter with such a value.
7. **Which jobs a job waits for.** The page leaves the rule to the engine. This engine
   adds a predicted node for each exact output of a job that is not applied, so a later
   step counts it and its job waits for that one job. An answer is final when the nodes
   of each step that the selection names are known: the step is closed, or its task has
   only exact outputs and each of its candidates has a job or a final reason. A
   `has_derived` is final only when each step that it names is closed. An answer with
   exactly one node is not final for that reason (E9): the engine then waits for more
   jobs than some answers need, for example for each job of a step whose task has
   `other_outputs: true`. See `fractal_engine/selection.py`.
8. **The selection counts before a run** hold the predicted nodes, and `final` is false
   until each named step is closed, because a job of a predicted node can still fail.
9. **A job with one hash starts one time in a run**, and a temporary step can need its
   data two times in one run. The loop starts a job again only when the earlier job of
   the run with that hash is applied and the plan needs the data of its cleared node.
10. **The key of a node of a scan.** The hash of a scan node does not hold the key. The
    apply stores the key of the changeset for an auxiliary node, and no key for a node
    with a folder.
11. **A clear that runs again.** `docs/clear.md` returns the cleared nodes. This clear
    returns a node also when an earlier clear removed its data, so that the server sets
    `no_data` after a clear that stopped in the middle.
12. **End a delete.** The store also removes the node record of each stored node that
    the delete result does not name: a record with no ledger entry would stay for ever.
13. **The list of a scan in the database.** The server keeps one list for each scan: the
    nodes of every probe, with the job line of the last probe. A job line of a probe does
    not take the place of an earlier one with the same hash, because the two can name
    different nodes.
14. **A scan request waits** for its probes and their apply, and returns the probe
    records. The mark `foreign` on disk is open in the specification, and is not here.
15. **No symbolic link in a node path.** The disk side refuses a path with a part that
    is a symbolic link, also when the link stays inside the dataset, and a part that the
    disk spells with another case of the letters. One folder then has one path.
16. **A list entry that is no path of a node.** No page says what the sync does with a
    list that names `../x.zarr`, the folder `fractal` or a linked folder. This sync names
    the entry as `missing` and reads nothing there.
17. **A list that cannot be read.** The apply refuses a job with `not_valid` when the
    list that names its new node is no JSON document. No page gives a reason for it.
18. **The command of a task.** Its first word is the name of a program in the `bin` of
    the environment of the task. The runner starts no job with another command.

## What `v0.1.0a1` changed, and what this implementation does

The models did not change. The rules below are new in the pages (the `CHANGELOG.md` of
the specification, "Unreleased").

19. **The loop starts an apply while other jobs run** (since phase 3; before, it waited
    for every job of a plan). Each call of `Runner.run` gives its job updates in a
    thread of its own, into one queue. The thread of the run reads it, writes each
    record, and starts one apply on every job result that waits, then requests a new
    plan and starts its jobs next to the ones that run. So one apply runs at a time,
    and the local runner also runs the system tasks of one dataset one after the other
    (`docs/runner.md`). A plan also follows the end of each call of the runner. The
    run ends when no job runs, no job result waits and the plan holds nothing to
    start. A run that the user stops is the one case that leaves a waiting result.
20. **A delete or a clear starts alone**, and only when no job runs and no job result
    waits. A plan can hold a delete, a clear and jobs. The loop starts the delete and
    requests a new plan, then the clear and a new plan, then the jobs. While a job runs
    or a result waits, the loop starts nothing from such a plan: it waits, starts the
    apply and requests a new plan (`docs/run.md`). A delete or a clear that comes back
    unchanged in the next plan ends the run with an error of the framework.
21. **The counts** are written after each plan and at the end of the run.
22. **A delete of a user** first starts the apply on each waiting job result of the
    dataset. An apply that fails refuses the delete, and nothing is stored. The preview
    of the delete (`nodes_to_delete`) starts no apply, so it cannot name the nodes of a
    waiting job result.
23. **Two jobs of one set that name one node reference** are both refused with
    `path_exists`, before the first write. The apply reads every job result of the set
    first. A job of the set that another changeset refuses still counts as a job that
    names the node.
24. **An image in a well.** The apply writes the acquisition in the plate, then the
    image in the well.
25. **A reader reads a document again** one time after an error of the file system. A
    second error gives the same answer as an absent document. The writers replace a
    document with one rename, so a local disk gives no such error.

## What `v0.1.0a2` changed, and what this implementation does

26. **The provenance holds the node reference of each input.** `primary` has `path` and
    `id` beside `node`, and an entry of `secondary` is an object `{node, path, id}`, no
    longer a hash. `fractal_hash.job_provenance` builds the provenance for the harness,
    the engine and the predictor, and `provenance_hash` leaves out each `path` and `id`.
    So the hash of a job with a secondary node changed (the example of `docs/node.md`
    is now `540e9f0a…`), and a dataset written on `v0.1.0a1` does not match it.
27. **A job update has `started` and `ended`** in the place of one `time`. The runner
    sets `started` on `running` and `ended` on `done` and `failed`; the store writes
    each one that is set. The rest of the runner change (four operations, a loop that
    requests the state of the jobs, one system task at a time for a dataset) is not
    adopted yet.

## The choices of phase 1

26. **The block of a node that no list names.** `docs/apply.md` says that the harness
    "changes no document that holds" a hash. A job that stops after its block leaves
    such a document, and no list names it. The next job would keep that block, and the
    apply would store another job mark than the disk states. So this harness follows
    the list rule of `docs/task.md`: it keeps the block of a node that a list names,
    and writes its own block on a node that no list names. A job that fails in the
    harness leaves no block. When the list cannot be read, a document that holds a
    hash keeps it, and the apply refuses the node (note 17).
27. **A job result that the apply cannot read.** The list of reasons of `docs/apply.md`
    is closed and has no reason for it. This apply refuses the job with `not_valid`,
    names the primary node of the job (the dataset for a probe), and goes on with the
    other jobs. A job result that holds the job mark of another job is the same case.
28. **The time limit of a task** is of the place, not of the task: the harness reads
    the seconds in `FRACTAL_TASK_TIME_LIMIT`. With no such variable a task has no
    limit. The job of a task that the harness ends fails with a text.
29. **A number in a template.** `docs/output.md` lets a template read a parameter
    that is "a string or an integer". The JSON Schema type `integer` accepts `2.0`,
    and `2` and `2.0` have one canonical form, so one hash. The predictor writes both
    as `2`. It refuses a value that is no text and no integer: a boolean, a null, a
    list, an object, `1.5`. An empty text is not refused: only a filled name or path
    that is empty is.
30. **The path of a node of a job.** The predictor refuses a predict request whose
    primary or bound node has a path that is not `.` or a relative path in its normal
    form. It refuses an exact output at the path of a node of the job, and two exact
    outputs at one path. A name with `/` is not refused: the name of a 0.5 well is
    `A/1`.
31. **A binding that the task does not take.** The predictor refuses a bound name that
    is no node argument, a list for an argument of one node, one node for a `many`
    argument, and no node for an argument that is not optional. It sorts a `many` list
    by path and id.
32. **What finds a job after a restart.** `docs/runner.md` asks the runner to store
    "what it needs to find a process in a place that outlives the server". The local
    runner writes `process.json` in the work folder of the job: the process id of the
    harness, which is the id of its process group, and the start time of the process.
    An id alone is not enough, because the system gives it to a new process. A
    process with the id and another start time is not the job, and gets no signal. A
    group whose harness has ended and whose task still runs is ended: no harness is
    left to write the job result.
33. **A run after a restart of the server.** A job outlives the application. At its
    start the application keeps a run active while a job of it runs, starts no new
    job for it, and ends it as `stopped` when its last job has ended. The next run
    applies the job results that wait.
34. **One limit of workers.** `max_workers` of the local runner is the number of jobs
    that run at one time in the place, for every run and scan request together. The
    time limits of the runner (a job, a command, a system task) are options of the
    place; only a command has one by default, 60 s.
35. **Who may ask.** The specification leaves the users and their rights to the
    server. This application has one user and listens on the machine of that user,
    so it guards against the other pages of the browser only: the `Host` of a
    request is a name of the machine, its `Origin` is the `Host`, and a request that
    changes something holds a token of this start of the server. It is no login.
36. **The answers of a refusal.** A refused request answers 422 with the reason as a
    text in `detail`, and each reason in `reasons`. A request that is refused because
    the dataset is busy now (another request, an active run, a probe that has not
    ended) answers 409. A body that is no scan request or no dataset record of the
    specification answers 422. The dataset of a scan request is in the path, not in
    the body.
37. **The records after an apply of a probe that stopped.** The apply result of a probe
    holds the new and the changed nodes only. When an apply stops after its writes, the
    next probe finds the same nodes, and no apply result holds their records. This
    application compares the job line of each probe with its node records, and starts
    a sync inside the scan request when a node has no record (A15).
38. **What "the disk and the records agree" means in the tests.** After a kill at any
    point and the same requests again: the next run is complete and a second one
    starts no job, the ledger needs no repair, and a sync changes no node record and
    names nothing missing and nothing unlisted. The nodes are the nodes of the same
    requests with no kill. `tests/helpers/stories.py` holds the check.

## The choices of phase 2

39. **The environment of a task package.** `docs/runner.md` says that the runner stores
    the environment of each task package at each version, and not who creates it. Here
    no one does at run time: `FRACTAL_LITE_TASK_ENVS` is a JSON object from the name of
    a package to the folder `bin` of its environment, and with no variable each pixi
    environment beside `tasks` that holds a command with its own name is the
    environment of the package of that name. A package with no entry is in the
    default environment. The map is by name; the runner also takes a name with a
    version.
40. **Where the harness runs.** `docs/runner.md`: "the process runs in the environment
    of the task package of the job, so that the harness finds the command of the task."
    Here the harness and the system tasks are programs of the default environment,
    and a job starts the harness of the default environment with the `bin` of the
    package first on the path. So a task package does not hold the harness, and its
    versions of pydantic and of the specification are its own. A package cannot stand
    in for the harness or for a system task with a program of the same name.
41. **The command that prints a manifest.** The registration of a package by a command
    looks for the command in the default environment, and then in the environment of
    each package of the map. The commands of the tasks of the manifest are then
    checked against the environment of the package that the manifest names.
42. **A task writes no list.** A task of this repository writes its node with a call
    that takes the folder of the node. For a label or a table that a library wrote
    with its list, inside a node that the same call of the task created, the task
    library takes the name out of the list and returns the node as a new node
    (`written=True`). It does so for no node of the task input: that list is of the
    apply.
43. **The names of a well of a converted plate.** The row and the column of a well are
    the two parts of its path in a plate of Fractal v2: `C` and `02`, and not `2`.
44. **A table.** OME-Zarr has no table. The node of the type table is any group in
    `tables` that the list of its parent names. The real tasks write the tables of
    the Fractal table specification, through ngio; the example tasks keep a format of
    their own.
45. **A project.** `docs/server.md`: "A dataset has one workflow, and a workflow is for
    one dataset". So the project of the application is no new record of the server: it
    is the dataset record, its workflow and its runs. The application keeps, beside
    the dataset record, what the specification has no place for: a title and a
    description for a person, and when the project was created, opened and edited
    (`fractal_app_lite/projects.py`). The name of the dataset is the identity, and it
    does not change: it is the name of the work folder, and each record holds it. A
    request with a title and no name takes the name from the title.
46. **The folder of a new dataset.** The specification says where a dataset is, and
    not which folders a server accepts. This application refuses a folder that is
    the folder of another dataset, holds one, or is inside one: two datasets never
    share files. The paths are compared as texts, so two paths to one folder through
    a link are not found. A folder that does not exist is created, and the folders
    above it are not: before, the sync of a new dataset created the whole path, also
    for a path with a mistake. A folder that holds something and no dataset becomes
    a dataset only when the request says `adopt`.
47. **The project file.** `{"format": "fractal-lite-project/1", title, description,
    ome_zarr_version, workflow, packages}`: what a user says about a project, its
    workflow as it is stored, and the task packages that the workflow names. No data,
    no folder and no run. A new dataset can start from such a file. A task package of
    the file that is not registered refuses nothing: the answer names it, and the run
    request refuses it later, as for any workflow. The file is of this application,
    and no document of the specification.
48. **The folders of the place.** A user chooses the folder of a dataset, and the
    dataset is where the runner is, which can be another machine than the one of the
    server. So the runner lists the folders (`Runner.folders`), and the application
    opens no folder itself. The runner reads names and kinds, and opens no file. It
    knows a dataset by the name of its document, `fractal_dataset.json`, for OME-Zarr
    0.5; a test holds that this is the name of `fractal-disk`.
49. **What the page knows about the next run, beside the preview.** The preview of the
    specification names the nodes that a run deletes. A person also asks which nodes
    a run creates. The engine holds them: the predictor gives the node of each exact
    output of a job before the job runs. With `new`, the answer of
    `POST /api/datasets/{dataset}/preview` adds four lists, which are of this
    application and not of the specification: `new` (each such node, with its step,
    whether its job starts now, and whether a node with its path exists), `unpredicted`
    (the outputs with the promise `maybe`, which no one can name before the job),
    `cleared` (the clears of the plan) and `gone`.
50. **A node of a step that the workflow no longer has, made from a node that is
    created again.** `docs/run.md` says two things. "Deleted. No job creates the node
    again. For example, the workflow no longer has the step or the scan of the node."
    And: "A node that a job created from a node of a group is in the same group."
    For such a node the first gives `deleted` and the second `overwrite`. The engine
    follows the second, as the page reads: a node has a reason of its own only when
    the nodes that its job took are current. The application adds `gone` to its
    answer (note 49): the nodes of `overwrite`, `maybe_overwrite` and `not_seen`
    whose task no step of the workflow has. The page counts them as deleted, and asks
    before the run.
51. **A task package after it is registered.** `docs/server.md` has one request for
    a task package: "register a task package: stores the manifest". This application
    adds three, which are not of the specification.
    `GET /api/packages/status` says, for each registered package, the folder `bin`
    of its environment, whether the first word of the command of each task is a
    file there, and the projects whose workflow names the package. It also lists the
    commands of the place that print a manifest and that no registered package is
    of, and the packages that a workflow names and that are not registered. The
    environments of the application answer the part about the place
    (`LocalEnvironments.status`), and start nothing for it; the runner only reads
    the map (`Environments.bin`): for the default environment it reads what the installer
    wrote about each distribution, and a distribution that needs `fractal-task-lib`
    is a task package. A package that is built with no task library is not found,
    and a user names its command.
    `DELETE /api/packages/{package}/{version}` removes the manifest. The records
    keep the name and the version of the task of each job, so nothing else changes:
    the nodes stay, and the history stays. A workflow that names the package is
    refused by the next run request, as for any task that no manifest has. So the
    request is refused while a project uses the package, unless `force`.
    `POST /api/packages/reload` reads the map of the environments again.
    A manifest with the name and the version of a registered one takes its place,
    as before. Two limits are new: not while a request changes the dataset of a
    project that uses the package, and the same manifest again changes nothing.

52. **The files of a dataset, for a viewer in a page.** `docs/server.md` says that
    the server opens no file of a dataset, and no page says how a client reads the
    pixels of an image. This application adds a program and two requests, which are
    not of the specification. `fractal-system-task serve <dataset folder> <state
    file>` is a read-only HTTP server of the files of one dataset: it answers
    `GET` and `HEAD` for a path in its normal form inside the dataset, with no
    symbolic link, and not for the folder `fractal`. It is on the side of the disk,
    beside `apply` and `scan`, and it changes nothing, so it takes no lock of the
    dataset and runs while a run does. A view can so read a chunk that a job is
    writing: it shows an error, and reads again when the node has a new hash.
    The data service of the application starts it (`LocalFiles.address` and
    `stop`), not the runner, and the
    application gives its address to the page (`POST` and `DELETE
    /api/datasets/{dataset}/files`). The address holds a token, and the server
    names in its answers only the origin that the application passed, so the guard
    of the application does not change. With the path of a node, the request checks
    that the node is a record of the dataset, of a type that a viewer reads, and
    answers its address too. The viewer of the page is vizarr, in a window of its
    own, which is a page of the application: it has the origin of the application,
    and it reads the metadata of the node from the files.
    The page gives it the address of an image for a label, from the node records.