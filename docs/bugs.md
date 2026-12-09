# Known bugs

The bugs that the review of 2026-12-04 found, at the commit `4b8ba5d`. The line numbers
are of that commit. A missing feature is not here: `docs/roadmap.md` holds those. A choice
that `docs/spec-notes.md` declares is not here either.

Each bug has an id, so that a commit or a test can name it. The column "known by" says
how sure the bug is:

- **run**: an experiment reproduced it during the review.
- **read**: the code shows it, and no experiment ran.
- **suspected**: likely from the code, and not checked.

The severity:

- **data loss**: the bug removes or damages data of the user, in or outside the dataset.
- **wrong**: the result differs from what the specification says.
- **stuck**: a dataset or a run cannot go on with no manual repair.
- **crash**: a traceback where a refusal or an error text belongs.
- **minor**: the rest.

A bug that is fixed keeps its row, with the commit of the fix. "Partly fixed" says what
is still open. Phase 0 of `docs/roadmap.md` worked on the bugs of "Fix first", on
2026-12-07: each one is fixed, but A2, which is fixed in part. Each fix has a test that
names the id of its bug. The four rows that phase 0 added (D12, D13, S10, A14) had
their fixes after it, on the same day, with D11 in part.

Phase 1 worked on every row with the severity data loss, wrong or stuck. A row that
phase 1 leaves open says so: "**Not fixed in phase 1:**" and why.

The state on 2026-12-08, at the end of phase 1: each row with the severity data loss,
wrong or stuck is fixed, or has such a note (D8, D13, E2, R2, T3, P5, P6, A14, each in
part). A2 is fixed as a whole now. Phase 1 added two rows, and fixed them: E9, which
the new tests of the engine found, and A15, which the crash tests found. The property
tests found no bug. The rows that are still open have the severity
minor, and two have the severity crash (a part of T7, X2).

## Fix first

These remove data, or let a process write to the dataset when the records say that
nothing runs.

| id | severity | what |
| --- | --- | --- |
| T1 | data loss | The task library removes a node that exists when the name of a new node is `.`, `..` or holds `..`. **Fixed in `da4670d`.** |
| D1 | data loss | A delete of the path `Fractal` removes the ledger on a file system that ignores case. **Fixed in `e69b08b`.** |
| D2 | data loss | A delete or a harness write follows a symbolic link out of the dataset. **Fixed in `e69b08b`.** A link that stays inside the dataset is not refused, see D13. |
| D3 | wrong | A path is not normalised, so one folder gets several live nodes. **Fixed in `e69b08b`.** |
| D4 | data loss | An append after a last ledger line with no newline loses the two lines. **Fixed in `6b39783`.** |
| R1 | data loss | A cancel ends the harness and not the task, which keeps writing. **Fixed in `6b600b9`.** |
| A1 | stuck | A refused user delete stays stored, and every later run fails on it. **Fixed in `0306148`.** A system task that refuses its input ends with the exit code 2, and the application removes the stored delete only then. |
| A2 | data loss | The API runs any command and writes outside the home folder, with no check of who asks. **Partly fixed in `04ee19b`:** a package command must be the name of a file in the `bin` of the tasks, so the request starts no other program. **Fixed in `fae1ad2`:** a guard checks the `Host`, the `Origin` and a token of each request. |

## fractal-hash

| id | severity | known by | what | where |
| --- | --- | --- | --- | --- |
| H1 | crash | run | An integer of 2**53 or more, a NaN, an infinity or a key that is not a text raises an error of `rfc8785`, not an error of the package. Note 6 declares the integer case, and not the others. **Fixed in `64d4105`.** `HashError`, a `ValueError` with the reason. | `fractal_hash/__init__.py:14` |
| H2 | minor | run | No check of the arguments: `node_hash(None, None, None)` returns a hash. | `fractal_hash/__init__.py:28` |
| H3 | minor | read | The rule of the path key (`docs/node.md`) is not here. `fractal-disk` holds it, so a second harness must write it again. | `fractal_disk/changes.py:60-76` |
| H4 | wrong | read | No code checks the limit of 16 KiB of a canonical form (`docs/changeset.md`). **Fixed by `v0.1.0a1`:** the model of the changeset holds the limit, so the harness fails the job of such a task output, and since `1c8f65d` (S3) the apply refuses a job result with such a value with `not_valid`. A test in `066132b`. | — |
| H5 | minor | read | `rfc8785` and `fractal-spec` have no pinned version. A change of the canonical form changes every hash. | `fractal-hash/pyproject.toml:6` |

## fractal-predictor

| id | severity | known by | what | where |
| --- | --- | --- | --- | --- |
| P1 | wrong | run | `_text` uses `str()`. The parameters `2` and `2.0` give the paths `n_2.zarr` and `n_2.0.zarr` with one job hash and one node hash. The JSON Schema type `integer` accepts `2.0`, so the engine does not refuse it. **Fixed in `9177524`.** A number with an integral value is written as an integer. | `fractal_predictor/__init__.py:88-89` |
| P2 | wrong | run | A template in the value of a parameter is not checked against the grammar (`docs/output.md`: no nesting, no filter, no literal brace). `{image.name\|upper}` goes into the path as it is, and `{{image.name}}` is filled. **Fixed in `9177524`.** A text value that a template reads must match the grammar of the specification. | `fractal_predictor/__init__.py` |
| P3 | crash | run | A parameter of 2**53 or more raises `IntegerDomainError`. The command ends with a traceback and writes no answer. **Fixed in `9177524`.** A refusal with the text of the hash. | `fractal_predictor/__init__.py`, `cli.py` |
| P4 | crash | run | `required_parameters` raises `AttributeError` on a schema that the model accepts (`"properties": {"a": "str"}`), and reads `"required": "abc"` as three names. **Fixed in `9177524`.** A part with the wrong JSON type counts as absent, as in the check of the specification. | `fractal_predictor/__init__.py:46-51` |
| P5 | wrong | run | A value that is not a text or a number becomes a path: `0_None.zarr`, `0_True.zarr`, `0_['a'].zarr`. An empty value gives `0_.zarr`. **Fixed in `9177524`.** A value that is no text and no integer is refused. **Not fixed in phase 1:** an empty text. `docs/output.md` refuses a filled name or path that is empty, and `0_` is not empty. | `fractal_predictor/__init__.py:88-89` |
| P6 | wrong | run | The path check refuses `..` and a first `/` only. It accepts `a//b`, `./x`, a name with `/`, a NUL or a new line, two exact outputs at one path, and an output at the path of the primary node. The path of a bound node is not checked: `/etc` gives `/etc/0_nuclei.zarr`. **Partly fixed in `da4670d`:** the predictor refuses a filled path that is not in its normal form (`a//b`, `./x`, a `/` at the end, `.`) or holds a control character. **Fixed in `9177524`:** two exact outputs at one path, an output at the path of a node of the job, and the path of a bound node. **Not fixed in phase 1:** a name with `/`. The name of a 0.5 well is `A/1`, and no page forbids it. | `fractal_predictor/__init__.py:92-96` |
| P7 | wrong | run | A secondary argument that is not optional and has no node still gets a prediction. A bound name that is no argument is ignored (`docs/task.md`). A list where one node belongs is accepted, and a `many` list is not sorted. **Fixed in `9177524`.** Each case is a refusal, and a list is sorted by path and id. | `fractal_predictor/__init__.py:66-74` |
| P8 | minor | read | `predict` returns a refusal and `predict_scan` raises `Refused`. `scheme=1` is written at line 147 and does not use `fractal_hash.SCHEME` (**fixed in `9177524`**). | `fractal_predictor/__init__.py:147` |
| P9 | minor | run | The command is `fractal-predict`, and the specification names `predict`. It has no usage text and no error text for a missing file, a bad JSON or a wrong number of arguments. | `fractal_predictor/cli.py:12` |

## fractal-engine

| id | severity | known by | what | where |
| --- | --- | --- | --- | --- |
| E1 | wrong | run | A job is created on an answer that is not final. `docs/selection.md`: an answer is not final when a predicate reads a free value. The engine takes the answer as final when the nodes of the named step are predicted. With an optional `label` and `where values.qc == ok`, the plan holds the `measure` job with `label: null` beside the `segment` job. A later round then deletes a node that the same run created. **Fixed in `d8a070b`.** An answer that reads a free value is final only when each step that its selection names is closed. | `fractal_engine/selection.py:236-238` |
| E2 | wrong | run | A node is deleted before its answer is final (`docs/run.md`, "The current node"). The group `maybe_overwrite` is given only when the old primary node is a blind candidate now. After the delete of one `check` verdict, the label of the image is in `plan.deletes` when the `check` job has not run. The mock of the specification is safer here. **Fixed in `d8a070b`.** A node whose job no step requires stays in `maybe_overwrite` while a step with its task can still get a candidate. The engine still deletes sooner than the mock when a step has a job or a final reason for the primary node of the old job: no test compares the two on the same inputs yet. **Not fixed in phase 1:** the comparison with the mock. `fractal-spec` `v0.1.0a1` ships no mock in its wheel, so a test here cannot import it; `docs/spec-feedback.md`, issue 18, asks for the mock or its vectors as data. | `fractal_engine/plan.py:434-441` |
| E3 | stuck | run | The loop catches `FrameworkFailed` only, and `model_validate_json` is outside the `try` of `_system`. A system task result that is not valid, or an error of the database, leaves `run()` with no `end_run`. The run stays `active` and the dataset is locked. The next run fails at the same apply. **Fixed in `6b96216`.** | `fractal_engine/loop.py:89`, `loop.py:238` |
| E4 | wrong | run | A run ends when some of its job records are `submitted` or `running` (`docs/run-records.md`). It happens after an error of the runner, and when the iterator of the runner ends early. **Fixed in `6b96216`.** | `fractal_engine/loop.py:177-185` |
| E5 | minor | run | `update_job` is inside the `try` of the runner, so an error of the database reads "the runner failed". | `fractal_engine/loop.py:177-182` |
| E6 | stuck | run | A cycle of parents in the node records never ends in `Analysis`: `ancestors` keeps no set of the nodes it saw. **Fixed in `da1289f`.** `RecordsNotValid` with a text; a run ends with it, and the preview and the counts are refused with it. | `fractal_engine/index.py:66-71` |
| E9 | wrong | run | A job is created on an answer that a job to come can still change. An answer with exactly one node counted as final for a node argument of one node. With a step whose task has a maybe output (`find`, one `spot` for each image) and a later step that takes the one spot of a well: one job of `find` fails, the later job starts on the one spot that exists, and the next run refuses it ("takes one node, and gets 2") and deletes its node. The same with an entry on a step whose task has `other_outputs: true`. Also, a step counted as closed when the steps of its primary selection were closed, and `docs/run.md` says each step that a selection of the step names. Found in phase 1. **Fixed in `3bf50ea`.** | `fractal_engine/selection.py`, `plan.py`, `_step` |
| E7 | minor | read | The `Runner` protocol has no "state of a job" (`docs/runner.md` names three actions). The app calls `.state`, `.command` and `.log`, and the protocol holds none of them. **Fixed in `865ffac`.** | `fractal_engine/protocols.py:30-42` |
| E8 | minor | read | `given()` keeps its cache by `id(entries)`. The constant `GROUPS` is not used, and the groups are the numbers 0 to 3 with 9 as "none". | `fractal_engine/selection.py:84`, `plan.py:42` |

## fractal-runner-local

| id | severity | known by | what | where |
| --- | --- | --- | --- | --- |
| R1 | data loss | run | A cancel calls `terminate()` on the harness only (`docs/runner.md`: "The runner ends the process"). Four task processes went on writing after each job said `failed`, `cancelled`. The run reads `stopped`, and a new run can start on the same dataset. **Fixed in `6b600b9`.** | `fractal_runner_local/__init__.py:106` |
| R2 | wrong | run | The runner stores no process id (`docs/runner.md`: "stores what it needs to find a process in a place that outlives the server"). After a kill of the app, `state()` says "the process is gone" for a harness and a task that still run. **Fixed in `7c74d49`.** `process.json` in the work folder of the job holds the process id and the start time of the harness. `state()` and the new `cancel()` find the process with the two, and send no signal to a process that only has the id. **Not fixed in phase 1:** a kill of the application between the start of a harness and the write of `process.json` leaves a job that no runner finds; the id of a process is not known before its start. | `fractal_runner_local/__init__.py:131-136` |
| R3 | wrong | run | `done` comes from the exit code 0, with no check that the job result exists. A harness that ends with 0 and no result is `done` in `run()` and `failed` in `state()`. **Fixed in `7c74d49`.** `done` needs the job result. | `fractal_runner_local/__init__.py:109-110` |
| R4 | stuck | run | No time limit for a job, a system task or a command. After `terminate()` the runner waits with no `kill()`, so a harness that ignores the signal holds the cancel. **Fixed in `6b600b9` and `7c74d49`:** a cancel kills the process group after `kill_after` seconds (10 by default). `job_time`, `command_time` (60 s) and `system_time` are the time limits of the runner; a job and a system task have no limit unless one is set. | `fractal_runner_local/__init__.py:107` |
| R5 | wrong | run | Each call of `run()` makes its own pool. Two calls with `max_workers=4` ran 8 tasks at one time. **Fixed in `7c74d49`.** One limit of workers for the runner. | `fractal_runner_local/__init__.py:121` |
| R6 | crash | run | A byte that is not UTF-8 in `harness.err` turns the error of the job into a `UnicodeDecodeError`. **Fixed in `7c74d49`.** | `fractal_runner_local/__init__.py:112` |
| R7 | minor | run | A harness that a signal ended gives "the process ended with an error", with no name of the signal. | `fractal_runner_local/__init__.py:29` |
| R8 | minor | run | `log()` reads the whole file in memory: 61 MB of log is a text of 61 MB. No code removes a job folder. | `fractal_runner_local/__init__.py:138-145` |
| R9 | wrong | run | `work()` joins the name of the dataset with no check: `../../escaped` is outside the work folder. See A4. **Fixed in `04ee19b`.** | `fractal_runner_local/__init__.py:45` |
| R10 | wrong | run | `command()` joins `bin` with the first argument. An absolute path replaces `bin`, so any program runs. See A2. **Fixed in `04ee19b`.** | `fractal_runner_local/__init__.py:60` |

## fractal-disk

| id | severity | known by | what | where |
| --- | --- | --- | --- | --- |
| D1 | data loss | run | `safe()` compares `fractal` with the case of the letters. On macOS, a delete of the path `Fractal` removed `fractal/ledger.jsonl`. **Fixed in `e69b08b`.** | `fractal_disk/v05.py:34-39` |
| D2 | data loss | run | `safe()` does not look at symbolic links. A delete of `link/precious`, where `link` points outside the dataset, removed the folder outside. The harness wrote a Fractal block in a `zarr.json` outside through a plate that is a link. **Fixed in `e69b08b`.** A link that stays inside the dataset is not refused, see D13. | `fractal_disk/v05.py:34-39`, `v05.py:102` |
| D3 | wrong | run | `safe()` returns the clean path, and the apply uses the path of the changeset as it is. `./p2.zarr`, `x/../p2.zarr` and `p2.zarr/` became three live nodes at one folder. **Fixed in `e69b08b`.** | `fractal_disk/v05.py:34-39`, `fractal_system_tasks/apply.py` |
| D4 | data loss | run | A full last line of the ledger with no new line at its end: the next append joins it. A reader drops the two lines. An applied job lost its job line, and a new label had a job line and no node line. **Fixed in `6b39783`.** | `fractal_disk/ledger.py:95-112` |
| D5 | stuck | run | A ledger line that is JSON and not a line (`{"x":1}`, `[]`, `3`), or bytes that are not UTF-8, raises in every system task, and in the sync too. No path repairs it. **Fixed in `6b39783`.** `fractal-system-task repair-ledger <dataset folder>` repairs the file. | `fractal_disk/ledger.py:43-56` |
| D6 | wrong | read | The reader skips each line that is not JSON. `docs/ledger.md` lets a reader ignore the last line only, so a damaged line in the middle is lost with no word. **Fixed in `6b39783`.** | `fractal_disk/ledger.py:36-39` |
| D7 | data loss | read | The repair of a cut last line writes the whole ledger again in place, with no rename. No code calls `fsync`. **Fixed in `6b39783`.** The rename has an `fsync`. **Fixed in `53266b9`:** each append has one too. | `fractal_disk/ledger.py:102` |
| D8 | wrong | run | No lock, and one fixed name `.tmp`. Two processes that each add 200 root entries left 229 of 401, with 100 errors. The server is the guard in the specification, and nothing guards on disk. **Not fixed in phase 1:** a lock belongs to the server, and the dataset holds none. The active run record and the probe records are the lock (`docs/run-records.md`), so two system tasks on one dataset mean two servers, which the specification forbids. Since phase 1 a run stays active while one of its jobs lives after a restart (A5), and a busy dataset answers 409 (A8). | `fractal_disk/v05.py:49-54` |
| D9 | wrong | run | A plate inside an image is accepted (`plate.zarr/A/1/0/inner.zarr`). `docs/apply.md`: "free, and inside no node". **Fixed in `e69b08b`.** | `fractal_disk/v05.py:124` |
| D10 | wrong | run | A root node named `fractal_plate.zarr` is refused: the check is `startswith("fractal")`. **Fixed in `e69b08b`.** | `fractal_disk/v05.py:124` |
| D11 | crash | run | An apply of a root node on a dataset document that is not valid raises `TypeError`. The document is never checked against `DatasetDocument0x`. **Partly fixed in `23bac18`:** a document with no list of nodes refuses the root node with `not_valid`, before any write. **Fixed in `453d199`:** each entry of the list of the dataset, of a plate and of a well is checked too. | `fractal_disk/v05.py:181` |
| D12 | data loss | run | `_group` reads a `labels` or a `tables` group document that is not valid JSON as "no document", and the apply writes a new list over it: the names that the old document listed are lost. The same fault as S2, in the apply. Found in phase 0. **Fixed in `23bac18`.** The apply reads the list of each new node before its first write, and refuses the job with `not_valid` when it cannot. A delete leaves such a list as it is, and removes the folder. | `fractal_disk/v05.py`, `_group`, `_edit_names` |
| D13 | wrong | run | One folder still has two safe paths in two cases: a symbolic link that stays inside the dataset (`alias` to `plate.zarr`), and a second spelling on a file system that ignores case (`PLATE.zarr`). `safe` refuses only a link that leaves the dataset or reaches the folder `fractal`. A delete through such a path removes the folder of a node whose ledger entry stays. Found in phase 0. **Fixed in `23bac18`.** `safe` refuses a path with a part that is a symbolic link, and a part that the disk spells in another way. Still two paths for one folder: the two Unicode forms of a name, on a file system that takes them as one. **Not fixed in phase 1:** a fix needs a rule of the specification for the form of a path; a rule here (NFC only) would refuse a folder that Linux holds with an NFD name. A dataset with a linked plate cannot hold that plate as a node (see S10). | `fractal_disk/v05.py`, `safe` |

## fractal-harness

| id | severity | known by | what | where |
| --- | --- | --- | --- | --- |
| HA1 | stuck | read | `subprocess.run` has no time limit. A task that hangs holds its job for ever. **Fixed in `4a7b98a`.** `FRACTAL_TASK_TIME_LIMIT` is the limit in seconds; with no such variable a task has no limit, since a real task can run for hours. | `fractal_harness/__init__.py:82` |
| HA2 | wrong | run | A job with two changesets, where the second node is not on disk: the job fails, and the first node keeps the Fractal block of the failed job. The harness skips a document that holds a hash, so a later job that does not write `zarr.json` again takes that block. **Fixed in `c14c020`.** The harness checks every changeset before its first write, and removes its blocks when a write fails. The fault was wider than this row: a job that stopped after its block left a block with its job mark, the next job kept it, and the record of the apply and the block on disk stated two job marks for ever. The harness now keeps the block of a node that a list names, and writes the block of a node that no list names (spec note 26). | `fractal_harness/__init__.py:113` |
| HA3 | crash | run | A task output that is not UTF-8 raises `UnicodeDecodeError`, not `JobFailed`. Only the catch of the command saves it. **Fixed in `9fdb0d2`.** | `fractal_harness/__init__.py:93` |
| HA4 | wrong | suspected | The job result is written in place. A stop in the middle leaves a cut file, and S3 makes it block the apply. **Fixed in `53266b9`.** The job result, the task output of the library and the result of a system task are written through a rename, with an `fsync`. | `fractal_harness/__init__.py:135` |
| HA5 | minor | run | The command with too few arguments ends with a traceback of an unpack. **Fixed in `9fdb0d2`.** A usage text and the code 2. | `fractal_harness/cli.py:18` |

## fractal-system-tasks

| id | severity | known by | what | where |
| --- | --- | --- | --- | --- |
| S1 | wrong | run | A clear that stopped after its ledger write is not finished by the next clear. `had_data` is false, so the list and the folder stay. After it the folder exists, the list names it, the ledger says `no_data`, and a sync returns `data`. Note 11 covers the result only. **Fixed in `6037d7c`.** | `fractal_system_tasks/delete.py:103-111` |
| S2 | data loss | run | A sync writes an empty `fractal_dataset.json` over one that is not valid JSON. Every root node is then "unlisted". `docs/sync.md`: "The sync lists nothing and removes nothing." **Fixed in `6037d7c`.** | `fractal_system_tasks/sync.py:24-26` |
| S3 | stuck | run | One job result that is not valid stops the apply of the whole set with a `ValidationError`. The set never applies. **Fixed in `1c8f65d`.** The apply refuses the job of such a result with `not_valid`, names its primary node, and goes on with the others (spec note 27). A job result that holds the job mark of another job is refused in the same way. | `fractal_system_tasks/apply.py:164` |
| S4 | wrong | run | A delete of unlisted data changes other documents: the delete of `plate.zarr/A/1/0/0` added `"well": {}` to the `ome` of the image and `"plate": {}` to the well. `docs/delete.md`: "The delete removes the folder." **Fixed in `8a96954`.** A change that removes a name adds no key to a document. | `fractal_system_tasks/delete.py:65`, `fractal_disk/v05.py:265-277` |
| S5 | wrong | run | The delete and the clear run the rules of 0.5 on a dataset record that says `1.0`. The apply and the sync refuse it. **Fixed in `ca54f92`.** Each of the four refuses another version before its first write, and the command ends with 2. | `fractal_system_tasks/delete.py:28`, `delete.py:90` |
| S6 | wrong | run | A probe that returns one node reference two times gives two live ledger entries for it. **Fixed in `4d3dcb5`.** The apply refuses the second changeset with `path_exists`, and a probe with one refusal is not applied. | `fractal_system_tasks/apply.py` |
| S7 | wrong | run | `fractal-system-task apply in out`, with no work folder, ends with 0 and an empty result: it reads `None/results/...`. **Fixed in `ca54f92`.** A usage text and the code 2, also for an unknown name and for too few arguments. | `fractal_system_tasks/cli.py:27`, `cli.py:35` |
| S8 | wrong | run | A delete of a folder that is not a node (`plate.zarr/A`) removes the folder and ends the entries, and the well stays in the list of the plate. **Fixed in `8a96954`.** The delete unlists each ended node whose parent is outside the folder, and the wells of a row folder that the plate lists. | `fractal_system_tasks/delete.py` |
| S9 | minor | read | The tests import `fractal_harness`, and the package does not declare it. | `fractal-system-tasks/tests/test_disk_side.py` |
| S10 | stuck | run | A sync fails as a whole when a list names a path that `safe` refuses (`../x.zarr`, a link out of the dataset, `fractal`): one `ValueError` and no sync result, so the dataset cannot be registered. Before phase 0 only `..` and an absolute path did this; a linked plate does it now too. Found in phase 0. **Fixed in `23bac18`.** The sync names such a list entry as `missing`, reads nothing there, and returns the other nodes. No request removes the entry from the list: a delete refuses the path. | `fractal_system_tasks/sync.py`, `follow` |

## fractal-task-lib

| id | severity | known by | what | where |
| --- | --- | --- | --- | --- |
| T1 | data loss | run | `_new` normalises the path and removes what is there when no list names it. The name is not checked. With `segment`: `label_name=".."` removes the input image, `"../../1"` removes the next image, and `"."` removes the whole group `labels`. `docs/task.md`: a task creates nodes only. The predictor refuses `..` and not `.`, so the last case is likely open from the app; no experiment ran through the app. **Fixed in `da4670d`.** | `fractal_task_lib/__init__.py:87-95` |
| T2 | wrong | read | A task has no way to return a warning (`docs/changeset.md`, story T9). **Fixed in `db53cf4`.** `warn(text)`. | `fractal_task_lib/__init__.py:249-250` |
| T3 | wrong | run | No check that the function returned each exact output, or that a name and a path follow the template. A task that returns nothing ends with 0 and no changeset. **Partly fixed in `db53cf4`:** an exact output has exactly one changeset, and each changeset names an output of the definition unless the task has other outputs. **Not fixed in phase 1:** the name and the path against the template. The apply compares them with the prediction (`not_exact`), and the library has no predictor. | `fractal_task_lib/__init__.py:240-250` |
| T4 | wrong | run | The check of the parameters accepts more than the schema: `threshold: "0.3"` and `min_size: true` pass. **Fixed in `db53cf4`.** The values are checked as JSON, in the strict mode. | `fractal_task_lib/__init__.py:223` |
| T5 | wrong | run | A changeset given as a dict is not checked: `path: "/etc/x"` goes in the task output. **Fixed in `db53cf4`.** Each path of each changeset is the safe path of a node. | `fractal_task_lib/__init__.py` |
| T6 | crash | run | `Node(**document)` raises `TypeError` on a field of the task input that it does not know. A new field of the specification breaks every task. **Fixed in `db53cf4`.** | `fractal_task_lib/__init__.py:234` |
| T7 | crash | run | Errors with no clear text for the author: a parameter with no type, a single `New` returned, a second function with one name (the first is lost with no word), and `main` with too few arguments. **Partly fixed in `db53cf4`:** a single `New` is a list of one. | `fractal_task_lib/__init__.py:182`, `:259` |
| T8 | minor | read | `add_table` gives the holder role `well` for an image and a plate too. It works only because of how `v05.listed_in` reads. **Fixed in `5c3e71f`:** the role `image`, which reads the tables of a plate, a well and an image. | `fractal_task_lib/__init__.py:129` |
| T9 | minor | read | The task output is written in place (**fixed in `53266b9`**, through a rename). `scan_task()` takes no `resources` (**fixed in `5c3e71f`**). One `Package` has one OME-Zarr version, and the tasks are kept by function name, so two definitions of one name cannot exist. | `fractal_task_lib/__init__.py:182`, `:202`, `:262` |

## example-tasks

| id | severity | known by | what | where |
| --- | --- | --- | --- | --- |
| X1 | wrong | run | A `raw_path` that does not exist gives a plate with no well and the exit code 0. A test relies on it. **Fixed in `1c8aace`.** The task fails before its first write. | `example_tasks/tasks.py`, `tests/test_tasks.py:135-141` |
| X2 | crash | read | `well_table` calls `int()` on a part of a path, so it fails on an image whose name is not a number. | `example_tasks/tasks.py:276`, `:282` |
| X3 | wrong | run | `segment` checks the threshold in its body and not in its schema. The engine cannot refuse it before the run, and 8 jobs fail. **Fixed in `1c8aace`.** The limits are in the type of the parameter, with `Field` of the task library. | `example_tasks/tasks.py:181` |
| X4 | minor | read | The version of the package is `1.0.0` in the code and `0.1.0a0` in `pyproject.toml`. `manifest.json` is outside `src`, so the wheel does not hold it. | `example_tasks/tasks.py:21` |
| X5 | minor | read | `measure` does not check that the label and the image have one shape. | `example_tasks/tasks.py` |

## fractal-app-lite

| id | severity | known by | what | where |
| --- | --- | --- | --- | --- |
| A1 | stuck | run | A user delete stores its delete, and a delete that the system task refuses stays stored. Each later run starts with it and ends `stopped`. The preview says that the run can start. No request removes it; only "forget the dataset" does. **Fixed in `0306148`.** A system task that refuses its input ends with the exit code 2, and the application removes the stored delete only then. | `fractal_app_lite/application.py:436` |
| A2 | data loss | run | `POST /api/packages {"command": "/bin/echo"}` runs any absolute path with the argument `manifest`. No request is checked for its `Host` or its `Origin`, and the websocket accepts any `Origin`. A cross-site form is refused; a DNS rebinding is not. **Partly fixed in `04ee19b`:** a package command must be the name of a file in the `bin` of the tasks, so the request starts no other program. **Fixed in `fae1ad2`:** a guard refuses a request whose `Host` is no name of this machine or whose `Origin` is not the `Host`, and a change with no token of this start of the server. The websocket is checked the same way. | `fractal_app_lite/api.py`, `application.py:185` |
| A3 | data loss | run | `POST /api/demo {"name": "../../escape"}` wrote raw data outside the home folder before the name was refused. **Fixed in `04ee19b`.** | `fractal_app_lite/demo.py:86-88` |
| A4 | wrong | run | A dataset with the name `..` is accepted: only `/` is refused. Its work folder is the home folder. **Fixed in `04ee19b`.** | `fractal_app_lite/application.py:131` |
| A5 | wrong | read | The recovery at start ends an active run at once, and `state()` looks for a result file only. `docs/server.md`: the server ends the run "when each of its jobs has ended". A harness that lived through the kill is `failed` when it can still write. Needs R2. **Fixed in `15920de`.** A run with a job that still runs stays active after a restart, and ends as `stopped` when its last job ends. A stop cancels the jobs through the runner. The same for a probe. | `fractal_app_lite/application.py:101-120` |
| A6 | crash | run | No body has a type. An answer 500 comes from `POST /api/demo {"columns": "x"}`, `POST /api/datasets {"name": 5}`, a delete with nodes that are not node references, and `POST /api/runs/not-a-uuid/stop`. **Fixed in `606e834`.** Each body and each path has a type, and the answer is 422 with a text. | `fractal_app_lite/api.py:217`, `application.py:131`, `:407`, `:426` |
| A7 | wrong | run | The body of a scan request is not read as `ScanRequest`. No `scans` means every scan, where the model asks for one or more. `{"scans": "convert_init"}` is read letter by letter. **Fixed in `606e834`.** The body is the `ScanRequest` of the specification with the dataset of the path. The UI names each scan of the workflow. | `fractal_app_lite/application.py` |
| A8 | minor | run | Every refusal is a 422: "the dataset is busy" too, where 409 belongs. A refused run returns its first reason only. **Fixed in `606e834`.** 409 for a dataset that is busy now. Each answer of a refusal holds `reasons`. | `fractal_app_lite/api.py`, `application.py:371` |
| A9 | stuck | run | The websocket handler looks at a counter each 0.3 s and never reads. A SIGTERM waits at "Waiting for background tasks to complete" until a kill. **Fixed in `15920de`.** | `fractal_app_lite/api.py:228-235` |
| A10 | stuck | suspected | An error of `end_apply` or of the validation inside `scan()` leaves the probe done and not applied, and `_take` refuses each request until a restart. **Fixed in `15920de`.** Such a probe is `failed` when the scan request ends with an error. | `fractal_app_lite/application.py:355-356` |
| A11 | minor | read | `run()` reads and validates every run to find one. `unapplied()` reads every job of the dataset for each plan. **Fixed in `e7cb05b`.** Each is an SQL query with an index; the jobs table has the state and the apply of each job as columns. | `fractal_app_lite/store.py:171`, `:373` |
| A12 | minor | read | The UI cannot delete a missing node or unlisted data; it prints them only. `docs/delete.md` lets the user name them, and the API accepts them. | `ui/src/lib/Dataset.svelte:124-131` |
| A13 | minor | read | The UI does not show the workflow copy of a run, which `docs/server.md` asks for. On each event it asks again for the datasets, the nodes, the runs, the probes and the preview: 243 KB for 324 nodes. Phase 3, item 2: a job or a run that changes comes as its record in the event, and the page reads everything again only when the nodes or the probes change. The workflow copy is still not shown. **Fixed in `1743d1e`.** A run shows the workflow that it used, what changed since in words, and a button that brings it back as the workflow. | `ui/src/lib/run/RunWorkflowDiff.svelte` |
| A14 | data loss | read | A manifest that is registered as a document (`POST /api/packages {"manifest": ...}`) can give any text as the `command` of a task, and the harness starts it with `shlex.split`. The check of A2 covers only the request with `command`. Found in phase 0. **Partly fixed in `41d7722`:** the first word of the command of a task must be the name of a file in the `bin` of the tasks. The application refuses a manifest that names another program, and the runner starts no harness for such a job. Still open: a program of the `bin` that runs code from its arguments (`python -c ...`) passes, so the fix needs the check of the origin of a request. **Fixed in `fae1ad2`** for a page of another site, see A2. **Not fixed in phase 1:** the user, and each program of the user, can still register such a manifest. That is what a task package is: its tasks run as the user. | `fractal_app_lite/application.py`, `register_manifest`; `fractal_harness/__init__.py:79` |
| A15 | wrong | run | An apply of a probe that stops after its writes, or whose answer the application does not store, leaves nodes on the disk and in the ledger that the server has no record of. The scan request is sent again, the new probe returns the same nodes, and its apply returns no record of a same node (`docs/apply.md`: "For a probe, `records` holds each new node and each changed node"). The runs work, because the list of the scan names the nodes, and the UI shows no node until a sync. Found in phase 1 by the crash tests. **Fixed in `3926f7f`.** When the job line of a probe names a node that has no record, the application takes the records from a sync. | `fractal_app_lite/application.py`, `_records_of_same_nodes` |
| A16 | data loss | read | Two datasets can take one folder, or one a folder inside the other: `register_dataset` checks the name only. Each then lists, clears and deletes nodes of the other. Found in the design of the projects page. **Fixed in `7d01433`.** A folder that is the folder of another dataset, holds one or is inside one is refused. The paths are compared as texts: a link to the same folder is not found. | `fractal_app_lite/application.py`, `plan_dataset` |
| A17 | minor | read | A new dataset on a path with a mistake creates the whole tree of folders: the sync makes each parent. **Fixed in `7d01433`.** The application creates the folder of a dataset only when the folder above it exists, and a folder with other content becomes a dataset only with `adopt`. | `fractal_app_lite/application.py`, `plan_dataset`; `fractal_system_tasks/sync.py:29` |
| A18 | data loss | run | The run button asks before a run deletes nodes that no job creates again, and it reads the group `deleted` of the preview. A user removes a step and changes a parameter of a step above it: the preview has the nodes of the removed step in `overwrite`, because a node takes the group of the node that it comes from (`docs/run.md` of the specification, "A node that a job created from a node of a group is in the same group"). The button said "created again" and did not ask; the run deleted the nodes for good. Found by a UI test of the workspace. **Fixed in `7186990`** in the application: the answer of the preview names, as `gone`, each such node whose task no step of the workflow has, and the page counts it as deleted. The engine and the preview follow the page of the specification and do not change; see issue 32 of `docs/spec-feedback.md`. | `fractal_app_lite/application.py`, `effect`; `ui/src/lib/run/runButton.js`, `fates` |
| A19 | minor | run | The page asks for as many runs as it shows, and says "more" when the answer is that long. After the user loads every run, the next read of the project gets exactly that many, and "load more runs" comes back with no run behind it. Found by the CI, where the read of a project that the page opens came after the click (`tests/runs.spec.js`). **Fixed:** the page asks for one run more than it shows, and that run says that older runs exist. An answer that was asked before the page loaded more keeps the older runs. | `ui/src/lib/stores/runsPage.js` |
| A20 | data loss | read | The check of A14 reads the tasks of a manifest and not its scan tasks: a manifest can give any text as the `command` of a scan task, and a probe starts it. Found in the review for the Tasks page. **Fixed:** `register_manifest` checks the command of each task and of each scan task. | `fractal_app_lite/application.py` |
| A21 | wrong | run | A run request checks the workflow, then takes the dataset, then reads the workflow again for the run record. A write of the workflow between the two reads starts a run with a workflow that no check saw. Found in the review for the Tasks page. **Fixed:** the run reads the workflow one time after it takes the dataset, and checks that one. | `fractal_app_lite/application.py` |
| A22 | wrong | run | A manifest with the name and the version of a registered one takes its place at any time, also while a run plans with the one that is there: the run can start a job with a definition that its plan did not see. Found in the review for the Tasks page. **Fixed:** no replace and no remove of a task package while a request changes the dataset of a project that uses it (409). | `fractal_app_lite/application.py` |
| A23 | wrong | run | The page reads its run again when the dataset changes, and puts the answer in place whatever the page shows by then. A user who goes to another run while that answer is on its way gets the first run back, under an address that names the other one. Found by the CI in `tests/history.spec.js`, where the answer came after the click on "the run before". **Fixed:** the answer counts only when the page still shows that run and asked for no other one. The test holds the answer back until the user went on. | `ui/src/lib/stores/runs.svelte.js` |
| A24 | minor | read | A link to a node opens the tree on it, and then the nodes of the next run arrive and add rows above it: the node is out of view. Found by `tests/lens.spec.js` on a slow start. **Fixed:** the row of the selection stays in view while the tree changes around it, until the user scrolls or opens or closes a node. The test makes the nodes of the next run come a second late. | `ui/src/lib/workspace/DatasetPane.svelte` |

## The notes and the tests

| id | severity | known by | what | where |
| --- | --- | --- | --- | --- |
| N1 | minor | run | Note 1 says that RFC 8785 and the `json.dumps` of the mock differ for `1` and `1.0`. They differ also for each text that is not ASCII (`"é"`), for `1e-7`, `1e16` and `-0.0`, and in the order of some keys. A dataset with such a name has other hashes than the mock gives. **Fixed:** note 1 names each case, and a test holds the case of a text that is not ASCII. | `docs/spec-notes.md`, note 1 |
| N2 | minor | read | Note 3 says that no page gives the order of `ancestors`. The docstring of `PredictRequest.ancestors` gives it: the nearest first. **Fixed:** note 3 says so. | `docs/spec-notes.md`, note 3 |
| N3 | minor | run | `fractal-disk`, `fractal-harness`, `fractal-task-lib` and `fractal-runner-local` have no test of their own. `pixi run -e tasks test` names two of these folders and collects nothing there. **Partly fixed in `04ee19b`:** `fractal-disk`, `fractal-task-lib`, `fractal-runner-local` and `fractal-app-lite` have tests of their own since phase 0. **Fixed in `9fdb0d2`:** `fractal-harness` has tests of its own. | `packages/*/tests` |
