# Proposed issues for `fractal-v3-spec` (v0.1.0a0, with three additions on v0.1.0a1)

For the maintainers of the specification. Each section below is one issue, written so
that it can be opened as it is.

## Where this comes from, and its limits

One implementation of every component, built from the pages and the models
(`fractal-v3-app-lite`), then a review of it on 2026-12-04 and a round of fixes on
2026-12-07. `docs/bugs.md` of that repository holds the bugs; an id in brackets below,
such as (D3), is a row of that file.

The issues were written on `v0.1.0a0`, and the text below still describes that tag.
This repository now follows `v0.1.0a1`. As I read its changelog, that tag answers two
points below: the condition for a clear next to an apply that runs while jobs run
(issue 5, the first risk: a delete or a clear now waits for each job and each waiting
job result), and the counts that were late (section C: the loop now writes the counts
after each plan). `v0.1.0a1` also drops the word "round", which the text below still
uses. No other issue was checked against `v0.1.0a1`.

Three parts were written on `v0.1.0a1`, on 2026-12-08, after the work that made the
implementation safe against a kill: the last paragraph of issue 18, and the issues 25
and 26.

Read each issue with these limits in mind:

- It is one implementation, on OME-Zarr 0.5, with synthetic tasks, one local runner and
  small plates. Nothing here was tried on 1.x, on a cluster, on an object store or on
  Windows. Where a proposal could hurt one of these, the issue says so, and I may still
  have missed a case.
- Several issues started as bugs of this implementation, and not as gaps of the pages.
  An issue says when that is the case. A rule that I read wrong is weaker evidence than
  a rule that is absent.
- Each issue has a part "Risk, and who it can hurt". A proposal with an empty part there
  would be a proposal that I did not think about enough.

Each issue has the same parts: the scope, what the implementation hit, the proposal, why
an implementer wants it, and the risk.

## The issues at a glance

Kind: **text** changes a page only; **rule** adds or changes what a component must do;
**model** changes a shape of `fractal-spec`, so every implementation and every stored
document is touched.

| # | issue | kind | pages and models |
| --- | --- | --- | --- |
| 1 | One folder, one path: the normal form of a node path | rule, maybe model | `node.md`, `changeset.md`, `output.md`, `NodeRef` |
| 2 | The folder `fractal`, the case of letters, and symbolic links | rule | `task.md`, `apply.md`, `delete.md` |
| 3 | A ledger line that is not valid | rule | `ledger.md` |
| 4 | A system task that refuses its input, and the stored delete | rule, maybe model | `delete.md`, `clear.md`, `run-records.md`, `runner.md` |
| 5 | `clear.md` says two things about a clear that runs again | text, rule | `clear.md` |
| 6 | The sync and a dataset document that it cannot read | text | `sync.md` |
| 7 | What a cancel ends | rule | `runner.md` |
| 8 | A run that cannot go on: the loop, and the jobs with no end state | rule | `run.md`, `run-records.md`, `runner.md` |
| 9 | Which answers an engine must treat as final | text | `selection.md`, `run.md` |
| 10 | Selection counts before a run, and a shape for a predicted node | rule, model | `selection.md`, `NodeRecord` |
| 11 | A temporary step: a job that starts again in one run | rule | `clear.md`, `run.md`, `run-records.md` |
| 12 | The scan is defined less than the step | text, model | `scan.md`, `node.md`, `ScanTask` |
| 13 | The canonical form, its limits, and the path key | text, rule | `node.md`, `changeset.md`, `task.md`, the mock |
| 14 | Six small points to state | text, maybe model | several |
| 15 | The plan does not hold what the apply needs | model | `Plan` |
| 16 | One shared function for the provenance and the path key | model (new code) | `fractal-spec` |
| 17 | Records with no place for what a user must read | model | `RunRecord`, `ProbeRecord`, `StepCounts` |
| 18 | Conformance vectors as data | new files | the examples, the mock |
| 19 | A tag on conditions and on entries of `from` | model | `workflow`, low priority |
| 20 | The size the model is for | text | `README.md` or `run.md` |
| 21 | A scan request: wait, or return an id | rule | `scan.md`, `server.md` |
| 22 | What a runner must offer and must store | rule | `runner.md` |
| 23 | An application on one machine: who can send a request, and which command runs | text | `server.md`, `task-package.md` |
| 24 | The resources of a job: for the runner, changed by a step, with a maximum time | rule, model | `task.md`, `runner.md`, `workflow.md`, `Job`, `Resources`, the step |

## What worked, and should stay

So that the list below is not read as a verdict:

- Every boundary is a document with a model. Each component was built and tested alone.
- The plan is a function on records. The engine was tested with no disk and no process.
- The disk is authoritative, and a run creates only what is absent. Recovery, a second
  run, a user delete and a new parameter are one code path.
- System tasks that can run again made the crash story simple.
- The printed hashes of the examples let me check the hash code before building on it.
- The validator of a task definition caught a real mistake in the example tasks.

---

## A. The safety of the data

These eight came from bugs that removed data or left a dataset stuck. In each, the page
was silent or had one sentence, and the first implementation chose the unsafe reading.

### 1. One folder, one path: the normal form of a node path

**Scope.** The `path` of a node reference, wherever it appears: a changeset, a job
result, a delete input, a clear input, a ledger line, a node record, a filled `path` of
an output. Not in scope: the name of a node, and the absolute folder of a dataset.

**What the implementation hit.** `NodeRef.path` is any text. A probe returned
`./p2.zarr`, `x/../p2.zarr` and `p2.zarr/`, and the apply made three live nodes at one
folder, each with its own hash (D3). The predictor accepted `a//b` and `./x` as a
filled path (P6). `output.md` refuses a path that "starts with `/` or holds `..`", and
no page says more.

**Proposal.** State the normal form in `node.md`: relative, no empty part, no `.` part,
no `..` part, no `/` at the end, and `.` only for the dataset. Then pick one of two
rules and state it for each component:

- **Refuse** (what I would pick): a path that is not in normal form is not a node
  reference. The predictor refuses it, the harness fails the job, the apply gives
  `not_valid`, the delete and the clear refuse their input.
- **Normalise**: the harness and the apply write the normal form.

This implementation normalises in the harness and the apply today, and refuses in the
predictor. I now think that refusing everywhere is better, see the risk.

**Why.** The hash of a node with no declared path holds the path (the path key). Two
spellings of one folder are two hashes, two ledger entries and two records, and a delete
of one leaves the other pointing at a removed folder. Every later rule assumes that a
folder is one node.

**Risk, and who it can hurt.**

- *Task developers.* A task that writes `./x` today starts to fail. With "refuse" the
  failure is clear and early; with "normalise" the task goes on, and the hash is of a
  path that the task did not write, which is hard to see.
- *A pattern on `NodeRef.path` in the model* would also refuse old records and old
  ledger lines when a server reads them. If the rule goes in the model, it needs a note
  for datasets written before it. A check in the components and not in the model avoids
  this, and lets implementations differ again.
- *This does not solve all of it.* The rule is on the text. A file system that ignores
  case, a symbolic link inside the dataset and the two Unicode forms of one name on
  macOS still give two paths for one folder (D13). This implementation now refuses the
  first two on disk; the Unicode forms are open. Issue 2 covers a part.

### 2. The folder `fractal`, the case of letters, and symbolic links

**Scope.** What counts as "inside the dataset" and as "the folder `fractal`" for the
harness and the four system tasks, on a file system. Not in scope: an object store,
which has no link and its own rule for names.

**What the implementation hit.** `task.md` says a task writes "inside the dataset" and
"no node in the folder `fractal`". On macOS a delete of the path `Fractal` removed
`fractal/ledger.jsonl` (D1). A delete of `link/precious`, where `link` points outside,
removed a folder outside the dataset, and the harness wrote a Fractal block in a
document outside through a plate that is a link (D2). `apply.md` says a root node is
"inside no node"; the first implementation did not check it (D9), and its test for
`fractal` also refused `fractal_plate.zarr` (D10).

**Proposal.** Three sentences, in `delete.md` or in a short section on paths:

1. The first part of a node path is not `fractal`, compared with no case.
2. The harness and each system task refuse a path that a symbolic link takes out of the
   folder of the dataset, or into the folder `fractal`.
3. Say who checks "inside no node", and against what: the ledger, or the documents on
   disk. I check the documents on disk.

**Why.** The delete is the only component that removes a folder, and its input comes
from records, from a user and, through the apply, from a task. An implementer who reads
"relative and inside the dataset" writes a check on the text, as I did, and the check on
the text is wrong on the two most common desktop file systems.

**Risk, and who it can hurt.**

- *Users who link data in.* A plate that is a link to other storage is a real practice,
  to avoid a copy. With rule 2 the plate is no node of the dataset: this
  implementation refuses every symbolic link in a node path (D13), and its sync names
  the plate as missing (S10). Before making this normative, decide whether a linked
  node is a supported case; if it is, the answer is the foreign node and the import,
  and rule 2 needs an exception that I have not designed.
- *Users on Linux* lose the name `Fractal` for a root node, for a case that their file
  system does not have. That is the price of one rule for every platform.
- *It is a check, then an act.* A link made between the two is not caught. The rule
  protects against mistakes, and not against an attacker with write access.
- *Cost.* Resolving a path is one or more calls for each node. On a network file system
  with many nodes this is not free. I did not measure it.

### 3. A ledger line that is not valid

**Scope.** What a reader and a writer of `fractal/ledger.jsonl` do with a line that is
not a ledger line. Not in scope: the lock of the file, and `fsync`.

**What the implementation hit.** `ledger.md` covers one case: a last line that is not a
full JSON document, which a reader ignores and a writer removes. The first reader
skipped every line that was not JSON, so a damaged line in the middle was lost with no
word (D6). A line that is JSON and no ledger line (`{"x":1}`, `3`), or bytes that are
not UTF-8, raised in every system task, with no way out (D5). A full last line with no
new line at its end was joined with the next append, and both lines were lost (D4).

**Proposal.** In "The file":

- A writer starts each append on a new line, also when the last line has none.
- "A last line that is not a full JSON document" means the text after the last new
  line. A line that ends with a new line is never ignored.
- A line that is not UTF-8, not JSON, or not a `job`, `node` or `state` line is an
  error. A reader does not skip it, and a system task does not run on such a ledger.
- Say what a reader does with a `line` kind that it does not know.

**Why.** For an auxiliary node and a node with no data, the ledger is the only record on
disk. A reader that skips a line loses such a node for ever, and the next sync then
tells the server that it never existed.

**Risk, and who it can hurt.**

- *Users with a ledger that is damaged today.* A dataset that works, with a line that a
  lenient reader skips, stops working after this rule until someone repairs the file.
  This implementation ships a command that moves such lines aside. That command loses
  what the lines said, and for an auxiliary node nothing can bring it back. The
  specification would have to say whether such a repair is allowed, and it is not a
  small thing to bless.
- *Future versions.* "An unknown kind is an error" means a new line kind breaks every
  older reader. "An unknown kind is skipped" brings back the silent skip. This needs a
  decision together with the version of the ledger, which the file does not state.
- *The last point above is the one I am least sure about.*

### 4. A system task that refuses its input, and the stored delete

**Scope.** How a system task says "I refuse this input and changed nothing", as apart
from "I failed in the middle", and what the server does with the stored delete in each
case. Not in scope: the refusals of the apply, which have a shape already.

**What the implementation hit.** `delete.md` says the server writes the stored delete
before the delete starts, and `run-records.md` says the next run starts a stored delete
again. A user delete with a path that the delete refuses stayed stored. Each later run
started it again, failed again, and ended `stopped`; only "forget the dataset" removed
it (A1). No page says how a system task returns an error at all.

**Proposal.**

1. A system task checks its whole input before its first write. An input that it
   refuses changes nothing.
2. The result of a system task can say `refused`, with a text. The server then removes
   the stored delete. For any other failure the stored delete stays, and the next run
   finishes it.

This implementation uses the exit code 2 of the command for the refusal. That was the
smallest change here, and I do not propose it for the specification, see the risk.

**Why.** The stored delete exists so that a delete that stopped half way is finished.
That is right only when the delete can ever succeed. Without a way to tell the two
cases, a server must choose between a dataset that is stuck and a delete that is left
half done.

**Risk, and who it can hurt.**

- *An exit code* does not survive every runner: a batch system has its own codes, and a
  wrapper script can hide it. A field in the result document is safer, and it is a
  **model change** to `DeleteResult`, `ClearResult` and `SyncResult`, or a new common
  shape. Every implementation and the mock are touched.
- *"Before the first write" is a promise that is easy to break.* A check that reads the
  disk (a link, a ledger) can pass, and the write after it can still fail. An
  implementation that reports `refused` after a write makes the server drop a delete
  that is half done. The rule needs a test in the conformance vectors.
- *The same question exists for a stored delete of a run*, and I did not solve it: a
  plan delete that is refused still stops each run.

### 5. `clear.md` says two things about a clear that runs again

**Scope.** The clear of a node whose ledger entry says `no_data` already. Also what the
clear result names in that case.

**What the implementation hit.** The page says "The clear does nothing for a node that
has no data already, so it can run again", and also "A later run finishes a clear that
stopped". A clear writes the ledger first. A clear that stopped after that write left
the list entry and the folder, and the next clear did nothing for it, as the first
sentence says. After it the folder existed, the list named it, the ledger said
`no_data`, and a sync returned `data` (S1).

**Proposal.** Replace the first sentence: the clear does the list step and the folder
step also for a node that has no data already; both change nothing when they are done.
And say that the clear result names such a node, so that the server sets `no_data`
after a clear that stopped before the write in the database.

**Why.** "Ledger first" and "does nothing when the ledger says done" cannot both hold
for an operation that must be finished after a stop.

**Risk, and who it can hurt.**

- *An engine that applies while jobs run.* Between the end of a job that makes the data
  again and its apply, the folder exists and the ledger says `no_data`. A clear in that
  window now removes fresh data. The order of the round prevents it today (clear, then
  jobs, then apply). An engine with streaming rounds would have to prove that no clear
  starts in that window. The page should state this condition next to the rule.
- *A user who puts files by hand* in the folder of a cleared node loses them at the
  next clear of that node.

### 6. The sync and a dataset document that it cannot read

**Scope.** One sentence of `sync.md`. Not in scope: a document that is valid JSON and
not a valid dataset document, which is a wider question (D11).

**What the implementation hit.** "When the folder has no document of the dataset, the
sync writes the document." The first sync read a document that was cut in the middle as
"no document", and wrote an empty one over it. Every root node was then unlisted (S2).

**Proposal.** "No document" means that the file does not exist. A file that the sync
cannot read is an error, and the sync writes nothing.

**Why.** The page already says "The sync lists nothing and removes nothing". The
sentence about the new dataset is the one place where the sync writes a list, so it is
the one place that needs the guard.

**Risk, and who it can hurt.** Small. A user with a cut file must repair it by hand,
and the specification gives no tool; the root nodes are still on disk and a sync after
the repair names what is unlisted. The same fault exists in the apply for a `labels`
or a `tables` group that cannot be read (D12, fixed here with a refusal `not_valid`), so the sentence may belong in
a general rule: no component writes over a document that it cannot read.

### 7. What a cancel ends

**Scope.** The sentence "The runner ends the process" of `runner.md`, and the moment
when the runner may return `failed`, `cancelled`.

**What the implementation hit.** The harness and the task are two processes. The first
runner ended the harness. Four tasks went on writing after each job said `failed`,
`cancelled`; the run read `stopped`, and a new run could start on the same dataset
(R1). A harness that ignored the signal held the cancel for ever (R4).

**Proposal.** A cancel ends every process of the job: the harness, the task, and what
the task started. The runner returns the job update only when none is left. A runner
may end them by force after a time that it chooses.

**Why.** The run record is the only lock of a dataset. `failed` must mean "writes
nothing more", or the lock does not hold.

**Risk, and who it can hurt.**

- *Runner authors.* On a batch system this is one command. On one machine it needs a
  process group, which a task can leave on purpose and which Windows does not have in
  this form. The rule should say "every process that the runner can reach", and name
  the gap.
- *Data.* An end by force can stop a task in the middle of a file. The folder is then
  half written. The page should say what removes it: here the task library removes what
  a stopped job left, at the place of the new node, when the job runs again.
- *A longer cancel.* A user waits for the time limit before the run reads `stopped`.

### 8. A run that cannot go on: the loop, and the jobs with no end state

**Scope.** What the loop does when a system task returns a result that is not valid,
when a write in the database fails, and when the runner fails or stops giving job
updates. Not in scope: the server that starts again, which `run-records.md` covers.

**What the implementation hit.** `run-records.md`: "A run has ended only when each of
its job records is `done` or `failed`." The first loop caught one kind of error. Any
other left the run `active` for ever, and the dataset locked (E3). After an error of
the runner, the run ended with job records still `submitted` or `running` (E4).

**Proposal.** In `run.md`, "the end of a run": any failure of the framework ends the
run as `stopped`, with a text. Before the end, the loop tells the runner to cancel, and
each job with no end state gets `failed` with a text.

**Why.** Two rules of the pages meet here and neither says who wins: a run must end,
and a run ends only when its jobs have ended.

**Risk, and who it can hurt.** This is the issue where I am least sure that my fix is
right for every place.

- *On a cluster,* when the runner cannot be reached, the loop cannot cancel. Writing
  `failed` then says that a job has ended while it still runs, and the next run can
  start on the same dataset. That is the bug of issue 7 again, made by the rule itself.
  The safe alternative is to leave the run `active` until the runner answers, which is
  the stuck dataset again. For a local runner the cancel always works, so I chose to
  end the run. A cluster runner may need the other choice, and the page should let the
  runner say which.
- *Issue 17* is needed for this: `RunRecord` has no place for the text.

---

## B. Rules that two implementations can read in two ways

### 9. Which answers an engine must treat as final

**Scope.** `selection.md`, "The three answers", and `run.md`, "The current node". A
statement of the minimum, and of which numbers are the same for every engine.

**What the implementation hit.** The page lists three cases where an answer is not
final, and lets an engine wait for more. The mock waits for the closed step. This
engine uses a predicted node for each exact output of a job that is not applied.

I have to correct the first version of this point. The review found that this engine
breaks the rule that the page does state: it creates a job on an answer that reads a
free value (E1), and it deletes a node before the answer is final (E2). Both are bugs
here and are still open. So a part of what I called an open rule was my reading. The
mock is right in the second case.

**Proposal.** What remains after that correction:

- Say which numbers of a plan and of a preview every engine must agree on, and which
  can differ because an engine waits longer. Today a user interface cannot tell.
- Add the case of E1 as an example with numbers: an optional argument and a predicate
  on a free value.

**Why.** Two engines that both follow the page show a user a different number of
rounds, a different `waiting`, and different counts before the first run.

**Risk, and who it can hurt.** A normative list of "the same for every engine" limits
what a later engine can do, for example streaming rounds. If the list is too long it
freezes the design of the mock. I would start with the end state of a run and the set
of jobs of a complete run, and nothing about rounds. And since my own engine is wrong
here, this proposal should be checked against the mock before anyone acts on it.

### 10. Selection counts before a run, and a shape for a predicted node

**Scope.** Whether a selection count can hold a node that no job created yet, and the
shape of such a node in a list of records.

**What the implementation hit.** The counts are defined on node records. Before a run
there are none below the scan, so every count is zero, at the moment when a user needs
them most. This engine counts predicted nodes and sets `final` to false until each
named step is closed. To do it, it builds a `NodeRecord` with the job mark of a job
that did not run, because the model refuses a record with no provenance.

**Proposal.** Decide if a count can hold a predicted node. If yes: define `final` for
that case, and give the predicted node a shape, or a field on the record.

**Why.** A record that states a job mark of a job that never ran is a lie in the one
shape that the whole design trusts.

**Risk, and who it can hurt.** A **model change**. A field `predicted` on `NodeRecord`
is read by every server, and a server that forgets to filter it stores a node that does
not exist. A separate shape is safer and costs every engine a second code path. Also,
a predicted count is a promise that a failed job breaks: a user interface must show it
as "expected", or users will read it as "exists".

### 11. A temporary step: a job that starts again in one run

**Scope.** `clear.md` and `run-records.md` together: when the loop can start a job
whose hash a job record of the run already has, and how the job of a node with no data
enters the plan.

**What the implementation hit.** `run-records.md`: the loop removes each job whose hash
a job record of the run has. `clear.md`: a later job can need the data of a cleared
node, and the job that makes it again has the hash of the applied job. In one run both
hold for one hash. This loop allows a restart when the earlier job of the run is
applied, and needed two more guards so that a job that keeps failing to restore its
data does not start for ever. The page also does not say what `exist` and `closed` mean
for a step while the data of its node is absent.

**Proposal.** State the rule in `clear.md`, with its end condition. One option that
needs no guard: a clear waits for the end of the run, so a run never clears a node that
it may need again.

**Why.** This was the part of the loop with the most special cases, all of them my own.

**Risk, and who it can hurt.** "A clear waits for the end of the run" keeps the data of
every temporary step on disk for the whole run. For a user who marks a step temporary
because the disk is small, that defeats the feature on the largest runs. The other
option, a stated restart rule, keeps the disk small and keeps the guards. I do not know
which the users of temporary steps need.

### 12. The scan is defined less than the step

**Scope.** Four gaps in `scan.md` and `node.md`.

**What the implementation hit.**

- No predict request for a scan task, so nothing says how its templates are filled.
- An exact auxiliary output of a scan cannot be predicted, because its hash holds its
  value, and the model allows one.
- The `key` of a node of a scan is in the ledger example and not in `node.md`.
- Two probes with the same parameters have the same job hash and can return different
  nodes. If the job line of the second takes the place of the first, the list of the
  scan loses the nodes that the second did not see.

**Proposal.** A section "the prediction of a scan" in `scan.md`; refuse an exact
auxiliary output of a scan task in the model; define the key; and say that the list of
a scan is stored as a list, and not derived from one job line for each hash.

**Why.** Each gap was small, and each needed a choice (notes 5, 10 and 13 of
`docs/spec-notes.md`) that a second implementation would make another way.

**Risk, and who it can hurt.** Refusing an exact auxiliary output in the model breaks a
task package that declares one today; I know of none, and I cannot see other packages.
Storing the list of a scan as a list is one more thing that the server and the ledger
must keep in step.

### 13. The canonical form, its limits, and the path key

**Scope.** `node.md`, "The hash", the mock, and one sentence each of `changeset.md` and
`task.md`.

**What the implementation hit.**

- `node.md` says RFC 8785. The mock uses `json.dumps` with sorted keys. They agree on
  every printed hash. They differ for `1` and `1.0`, and also for each text that is not
  ASCII, for `1e-7`, `1e16` and `-0.0` (N1). A dataset with the name `é` has other
  hashes in the mock than in an implementation that follows the page.
- RFC 8785 writes a number as a double, so there is no integer of 2**53 or more. A
  converter that put a time in nanoseconds in the value of a unit failed in the hash.
- `changeset.md` gives a limit of 16 KiB for the canonical form of a value. No page
  says which component checks it (H4). None does here.
- `node.md` says the path key of an auxiliary node is the folder of its parent with its
  id. `task.md` says the harness writes no path key for a node of an exact output. For
  an exact auxiliary output the two disagree.

**Proposal.** Make the mock use RFC 8785, and add one printed hash with a name that is
not ASCII. State the limit on numbers in `node.md` and say who refuses such a value,
with which text. Name the owner of the 16 KiB limit. Settle the path key of an exact
auxiliary output in one page and point to it from the other.

**Why.** The hash is the identity of everything. A difference here is silent: two
implementations work alone, and disagree on every node the first time they share a
dataset.

**Risk, and who it can hurt.**

- *Anyone with data written by the mock.* Changing the mock changes its hashes for
  names that are not ASCII. If such datasets exist, they need a note or a new `scheme`.
- *Task developers* get a new failure for a large integer. It should come from the task
  library, early, and not from the hash, late.
- *The 16 KiB check* in the harness fails a job that passes today.

### 14. Six small points to state

**Scope.** One sentence each. They are grouped because each is too small for an issue;
split them if that is easier to track.

1. **The `..` of a filled path.** "Holds `..`" can mean a part of the path or the two
   characters. This predictor refuses the two characters anywhere, also in `a..b`.
2. **The order of `ancestors`** in a predict request. The docstring of the model gives
   it ("from its parent to the dataset"); `output.md` does not. I missed the docstring
   at first (N2). One sentence in the page would do.
3. **A secondary node argument with no node**: say that its name is in the provenance
   with `null`, as the mock does. It changes the hash of the job.
4. **End a delete**: a stored node with a node record and no ledger entry is in no
   delete result. Say that the server removes the record of each stored node.
5. **The name of a dataset.** `DatasetName` is any text. The name is a key in the
   records and, in practice, a folder name in a work folder. Here the name `..` was
   accepted and `../../escape` wrote outside the home folder (A3, A4).
6. **The folder of a new node in the task library.** `delete.md` says a task removes
   nothing, and a job that runs again must be able to write where a stopped job left
   half a folder. Say who removes that folder. Here the task library does, and its
   first version removed the input image for the name `..` (T1).

**Risk, and who it can hurt.** Point 5 is the only one with a cost: a pattern on
`DatasetName` refuses names that work today, such as a name with a space or a `/` used
as a group. A rule in the page ("one name of a folder") with no pattern in the model is
softer. Point 6 gives the task library a power to remove, which is the kind of code
where T1 happened; the alternative, a system task that removes leftovers, is more work
for every implementation.

---

## C. The models of `fractal-spec`

### 15. The plan does not hold what the apply needs

**Scope.** `Plan.jobs`.

**What the implementation hit.** `Plan.jobs` holds `Job`. The loop must write
`JobToApply` in the job record, with the predicted exact outputs. The plan computed
them and drops them, so the loop reads them from the engine beside the plan.

**Proposal.** `Plan.jobs` holds `JobToApply`, or the plan has `outputs` by job hash.

**Why.** Then the plan is the whole interface between the two parts of the engine, and
a loop can be written against the document alone.

**Risk, and who it can hurt.** A **model change** to a shape that a user interface
reads. A plan of a large screen gets larger: one predicted node for each exact output
of each job. Whoever sends a plan over HTTP on each edit pays for it.

### 16. One shared function for the provenance and the path key

**Scope.** Two rules that both sides of the boundary must compute in the same way: a
job to its provenance, and a changeset to its path key.

**What the implementation hit.** The engine needs the provenance of a job for a
predicted node; the harness and the apply need it for the Fractal block and the job
line. `fractal-spec` "holds no behaviour", so both sides wrote the same lines. The rule
of the path key lives in the disk package here, so a second harness would write it
again (H3).

**Proposal.** Pure functions in `fractal-spec`, or in a small package beside it with
the hash rules.

**Why.** The hash of a job depends on these lines. If the two copies ever differ, every
job runs again, and nothing reports why.

**Risk, and who it can hurt.** It breaks the rule that the package holds no behaviour,
and that rule has a value: an implementation in another language reads the pages, and
not the Python. Shared code can become the real specification while the page falls
behind. Conformance vectors (issue 18) give the same safety with no shared code, and I
would do that first.

### 17. Records with no place for what a user must read

**Scope.** `RunRecord`, `ProbeRecord`, `StepCounts`.

**What the implementation hit.**

- `RunRecord` has no error text. A run that stops because a system task failed has only
  the state `stopped`. Here the text is in a column beside the record.
- `ProbeRecord` has no place for a refusal of the apply. A probe that is `done` and
  refused looks like a probe with no result.
- `StepCounts` are written after a round from the plan before the round, so they are
  one round late while the run is active.

**Proposal.** An optional `error` on `RunRecord`; the refusals on `ProbeRecord`; and a
sentence that says what the counts hold while the state is `active`.

**Why.** Issues 4 and 8 both end in "with a text", and the text has nowhere to go.

**Risk, and who it can hurt.** Optional fields are cheap for readers. The risk is in
what goes in the text: an error of a system task can hold an absolute folder of the
user's machine, and a run record is shown and may be shared.

### 18. Conformance vectors as data

**Scope.** The examples of the pages, shipped as data files with the library.

**What the implementation hit.** The examples are in the pages and in the mock. To test
the engine I wrote the `screen` dataset again as records, by hand. Almost every bug of
the review was a case that no page prints with numbers.

**Proposal.** A workflow, task definitions and node records as files, with the expected
plan, preview, counts, hashes and apply result. Add the cases that no page prints: a
`maybe` output, `has_derived`, an anchor, `sibling_of`, a node not seen by a probe, a
cleared node that a later job needs, a predicate on a free value (issue 9), and the
refusals of issues 1 to 3.

The mock is a part of this: `v0.1.0a1` ships no mock in its wheel
(`packages = ["src/fractal_spec"]`), so an implementation cannot run its engine against
the mock on the same inputs. `fractal-v3-app-lite` owes that comparison for the rule
"no delete before an answer is final" (E2 of its `docs/bugs.md`), and waits for the
mock in the wheel or for these vectors.

**Why.** It is what would have saved the most time here, and the only way to see a
difference between two implementations without reading both.

**Risk, and who it can hurt.** The maintainers pay: each change of a rule now also
changes files, and a vector that is wrong becomes the specification for everyone who
tests against it. Vectors for rules where an engine may differ (issue 9) must be marked
as such, or they forbid what the page allows.

### 19. A tag on conditions and on entries of `from`

**Scope.** The workflow model. Low priority.

**What the implementation hit.** An entry of `from` and a condition say what they are
by which key is present, and `where` is one condition or a list. Every reader writes
the same chain of "has this key".

**Proposal.** A `type` on each, as the predicates have, or a helper that returns the
kind. If `where` is always a list, one branch goes away.

**Risk, and who it can hurt.** A **breaking change** of the workflow document, which
users write by hand and store. The gain is for implementers only. I would not do this
before a version where the workflow changes for another reason.

---

## D. Things the pages do not cover, and an implementer needs

### 20. The size the model is for

**Scope.** One sentence with a target.

**What the implementation hit.** The plan and the preview read every node record, each
time. Measured here: a plan takes about 0.9 s on 13.8 thousand node records and grows
with their number; an apply of 100 jobs on a ledger of 50 thousand nodes takes 1.6 s.
That is one implementation in Python, not tuned.

**Proposal.** State the number of node records that the design is for, and whether a
preview is expected on each edit.

**Risk, and who it can hurt.** A number in the specification is read as a promise. Too
small, and it permits designs that fail on a real screen; too large, and it rules out
the simple server that the pages describe.

### 21. A scan request: wait, or return an id

**Scope.** `scan.md` and `server.md`.

**What the implementation hit.** The page says the server "returns the scan results". A
probe of a large folder can take minutes. This application waits.

**Proposal.** Say whether a scan request waits, or returns an id that a user asks about
later, as a run does.

**Risk, and who it can hurt.** An id makes the scan a second thing with a state, beside
the run, in every server and every user interface.

### 22. What a runner must offer and must store

**Scope.** `runner.md`.

**What the implementation hit.** The page names three actions and requires a runner to
return the state of each job that it started, also after the server starts again. The
runner here stores no process id, so after a kill of the application it says "the
process is gone" for a task that still runs (R2, open). And the application calls a
state, a log and a command on the runner, which the page does not list (E7).

**Proposal.** Say what a runner must store, with the local case as the example: the
process id and the start time. List the log of a job as an action, or say that it is
outside the specification.

**Risk, and who it can hurt.** Each action added to the runner makes "a runner for a
new place is small" less true. This implementation does not meet the rule yet, so this
is a request from the side that failed it.

### 23. An application on one machine: who can send a request, and which command runs

**Scope.** One paragraph of `server.md` and of `task-package.md`. The pages are about a
server with users; this is about the "application on one machine" that they also name.

**What the implementation hit.** The requests change and delete data. The first
application ran any absolute path as a "package command" (A2). A manifest that is
registered as a document can still give any text as the command of a task, and the
harness starts it (A14). This implementation now asks that the first word is a program
of the environment of the tasks, which `python -c` still passes.

**Proposal.** One paragraph: an application that listens on a port checks who sends a
request, and the command of a manifest is trusted input. Say where a manifest may come
from.

**Risk, and who it can hurt.** It is advice about security in a document about data,
and advice that is half complete can be read as "enough". It may be better as a note
that names the two risks and points elsewhere.

### 24. The resources of a job: for the runner, changed by a step, with a maximum time

**Scope.** The `resources` of a task definition and of a scan task: who reads them, how
they reach that component, whether a step can change them, and one more field for a
maximum time. Not in scope: how a runner maps them to its place (the options of a batch
system, a queue, a GPU type), and one environment for each task package.

**What the implementation hit.** Less than in the other issues, and that is the finding.
`task.md` gives three optional fields, `cpus_per_task`, `mem` and `needs_gpu`, and says
"The resources are for the runner". No other page uses them. In this implementation the
task library copies them into the manifest, and nothing reads them: the local runner
starts up to a fixed number of jobs at one time, whatever a job needs. Reading the pages
and the models for the reason, I found four gaps:

- **The runner cannot see them.** The runner receives a `Job`, and `Job` has no
  `resources`. `runner.md` says a runner reads no workflow, no step and no record, so
  it cannot look in the task definition either.
- **A step cannot change them.** The value is of the task, for every dataset. A user
  with a larger plate has no place to ask for more memory.
- **No time.** Nothing limits how long a job runs. Here a task that hangs holds its job
  for ever (R4, HA1 of `docs/bugs.md`, both open).
- **An absent value has no meaning,** and no page says what a runner does when it
  cannot give what a job asks, for example `needs_gpu` on a machine with no GPU.

**Proposal.**

1. **For the runner, and given to it.** Say in `runner.md` that the runner is the one
   reader of the resources, and put the resources of the job in `Job` (and in the job of
   a probe). The engine fills them when it creates the job.
2. **A step can change them.** A step, and a scan, can hold `resources`. A field of the
   step takes the place of the same field of the task definition; a field that the step
   does not write keeps the value of the task.
3. **A maximum time**, as a fourth field, for example `max_time` in seconds. It is a
   limit and not an estimate: when it passes, the runner ends every process of the job
   (issue 7) and returns `failed` with a text that says that the time ran out. Every
   runner enforces it, also on one machine.
4. **An absent field** means "the default of the runner". A job that asks for what the
   place cannot give fails before it starts, with a text.
5. **Not in the hash.** Say that the resources are no part of the provenance: a job
   that runs again with more memory creates the same nodes. The model already keeps
   them out; no page says it.

**Why.** A field that is "for the runner" and that the runner cannot reach is dead, and
an implementer finds out only when writing the second runner. The override belongs to
the step because what a job needs depends on the data more than on the task: the author
of a task cannot know the size of a user's plate. The time is the clearest case. A batch
system plans with the time limit of each job, and gives a job with no stated time the
default of its partition, which is too short for a long job and makes a short job wait.
On one machine the same field is the missing time limit.

**Risk, and who it can hurt.**

- *A model change in three places:* `Job`, the step of the workflow, and `Resources`.
  The workflow is the document that users write and store. The new fields are optional,
  so an old workflow stays valid, and every engine, the mock and every user interface
  for a step still have to learn them.
- *A new kind of field in a step.* Today a change of a step either changes the hash of
  its jobs or is a text for a user. Resources change how a job runs and not what it
  creates. A user can expect that more memory makes the data again, and it does not;
  the reverse mistake, resources in the hash, would delete results for a change of the
  memory. The page must say which, and the preview should show that nothing is deleted.
- *A maximum time that is too low kills a job that would have ended.* The job fails,
  and its folder is half written. So the default should be generous or absent, and the
  page should say what removes the folder (point 6 of issue 14). A user also has to
  learn one more reason for a failed job.
- *The job after a failure.* A user who raises the time or the memory wants the failed
  job to run again. It has the same hash, and a run starts it again only because a
  failed job is not applied. This works with the rules as they are; it should be an
  example in the page, because it is the main use.
- *Sites differ.* Three or four portable fields do not cover a real cluster: an
  account, a partition, a GPU type, a quality of service. Either the runner holds these
  in its own configuration, which I would pick, or the shape grows a free part that no
  two runners read in the same way. The override of a step makes this pressure
  stronger: users will ask for site options in the workflow, and a workflow with them
  no longer moves to another place.
- *Who sets the limit.* On a shared server, a step that can ask for any memory and any
  time lets one user take the cluster. The runner, or the server, needs a maximum of
  its own, and the page should say that a runner can refuse.
- *How sure I am.* The four gaps are in the text and the models, and I checked them
  there. The proposals for a cluster are from how batch systems work in general: this
  implementation has one local runner and never used the resources.

---

### 25. The node records after an apply of a probe that stopped

**Scope.** What `records` of an apply result holds for a probe, and what the server does
when an apply of a probe ends with no answer. Not in scope: the apply of a job of a run,
which this implementation found safe.

**What the implementation hit.** A test that kills the apply at each of its writes found
it (A15). `apply.md` says: "For a probe, `records` holds each new node and each changed
node." An apply of a probe writes the lists and the ledger lines of its nodes, and is
killed before the server stores its answer. The job result of a probe is not applied a
second time: the user sends the scan request again, and a new probe runs. Its apply
finds each node with the same hash, writes nothing, and returns no record of them. The
server then has a list of the scan (from the job line) that names nodes with no node
record. The runs work, and a user sees no node until a sync.

For a job of a run the page closes this case: "The second apply of a job of a run
returns the same node records and the same job line." A probe has no such sentence.

**Proposal.** One of the two:

1. `records` holds the node record of each node that the probe returned, also of a same
   node. It is the rule of a job ("also when the apply wrote nothing for the node"), and
   the server needs no other step. The cost is a larger answer for a probe of a large
   plate that changed nothing.
2. Keep `records` as it is, and say in `server.md` that a probe which is `done` and not
   applied when the server starts again is followed by a sync before the next request
   that changes the dataset.

This implementation does a third thing, which needs no change of a page and is the
weakest: it compares the job line of each probe with its records, and starts a sync
when a node has no record.

**Risk, and who it can hurt.** Proposal 1 changes an apply result that implementations
already read; a server that stores each record "in place of" the old one is not hurt by
more records. Proposal 2 makes the start of a server slower on a large dataset.

### 26. A `py.typed` file in the package

**Scope.** The wheel of `fractal-spec`. **What the implementation hit.** The package
has annotations on every model and ships no `py.typed`, so a type checker treats each
import of `fractal_spec` as untyped, or needs an option to read the source. This
implementation uses pyright, which reads the source anyway; mypy does not.
**Proposal.** Add the empty file `src/fractal_spec/py.typed`. **Risk.** None that I see:
a user of the models whose own code is wrong gets new errors of a type checker.

### 27. A task that writes with a library for OME-Zarr writes the list of the parent

**Scope.** `docs/task.md`, `docs/apply.md`. **What the implementation hit.** The pages
give the lists to the apply: a task writes the folder of its new node, and the apply
adds the node to the list of its parent. A library for OME-Zarr does the two in one
call. In ngio, `image.derive_label(name)` writes the label and its name in
`labels/zarr.json`, a table container does the same for `tables`, and the functions
for a plate write the wells and the images in the plate and in the well. With such a
call the task breaks the rule with no error at the time: the harness finds a node that
a list names, takes it for a node that exists and writes no Fractal block, and a
second try of the job finds its own node and ends as "exists". The first real tasks
of this implementation avoid it with the functions of ngio that take the folder of
the node (`derive_label(store=...)`, `write_table(store, ...)`), which are less known
and are not there for each kind of node.

**Proposal.** Say in `docs/task.md`, where a task author reads it, that a task writes
no list, and name the trap: "a library that creates a label, a table, an image of a
well or a well of a plate through its parent also writes the list of the parent; use
the call that writes at a folder". And one of the two for the harness:

1. The harness refuses a job whose new node is in a list and has no Fractal block of
   this job: "the task wrote the list of its parent". Today this case is silent.
2. The harness accepts it: a node that a list names, with no block, that the task
   output of this job names, is a new node of this job. Then a task can use any
   library. The cost is the state between the write of the task and the block: a kill
   there leaves a node that a list names and that no ledger line knows.

I would take 1 now. It keeps the rule and makes the mistake loud.

**Risk, and who it can hurt.** Proposal 1 fails a job that passes today with a node
that has no block; I think no one wants that job. Proposal 2 changes what a sync finds
after a kill.

### 28. A node that the task writes inside its own new node

**Scope.** `docs/task.md`, `docs/output.md`. **What the implementation hit.** The
writer of the converter (`ome-zarr-converters-tools`) writes an image and, inside it,
the table of its regions with the list of the tables of the image. The table is a
node: a later step reads it, and a delete of the image must know it. Its parent is a
node that the same job creates. The pages do not say that a changeset can name as its
parent a node of the same task output, and an output of a definition has `in` with
the name of a node argument, not of another output. This implementation returns the
table with no output, in a task with `other_outputs`, after the image in the list of
changesets, and the harness and the apply take it. The task library has
`add_table(image, name, written=True)`: it takes the name out of the list that the
library wrote, so that the apply lists it.

**Proposal.** Say in `docs/changeset.md` that the parent of a changeset can be a new
node of an earlier changeset of the same task output, and that the apply takes them
in their order. Let `in` of an output name another output of the definition, so that
"the table of regions of the new image" can be an exact output with a name and a
path, which a later step can select by its output and not by its name.

**Risk.** A predictor has to predict a node inside a node that it predicts. It is one
more level of the same rule.

### 29. What a scan task can hand to the task of a unit

**Scope.** `docs/node.md` (the value of an auxiliary node), `docs/task.md`. **What
the implementation hit.** A converter has two tasks: one reads the metadata of the
acquisition and finds the images, and one writes an image. In Fractal v2 the first
hands the second the full description of the image (each file, its place in x, y, z
and its channel), in the arguments or in a file beside the data. Here the only thing
that goes from a scan task to the task of a unit is the value of the unit, which is
hashed and has a limit of 16 KiB. The description of one image of a small plate (27
files) is 14 KB, and it holds the absolute path of each file. A larger image does not
fit. So the value says what the image is (the acquisition folder, the well, the name,
the size and the time of the metadata file) and the task of a unit reads the
metadata of the whole acquisition again and takes its image. It is 6 ms here. On a
plate of 384 wells it is one full parse for each image.

**Proposal.** Keep the value small: it is the identity of the unit. Say so in
`docs/node.md`, with the converter as the example, and say what the value should
hold so that a change of the raw data is a change of the hash. For the cost, one of:
a scan task may write a file for each unit in the work folder of the dataset, which
the harness gives to the task of the unit and which is no part of the hash; or the
pages say that a task of a unit reads its source again and a converter should make
that read cheap.

**Risk.** A file beside the value is a second thing that must agree with the value. A
task that reads it and not the value can give two results for one hash.

### 30. What a node of the task input holds

**Scope.** `docs/task.md`, the task input. **What the implementation hit.** A node of
the task input has a path, an absolute path, the dataset folder, an id and, for an
auxiliary node, a value. The first real tasks open each node again to learn what the
framework knows: the role and the type, and the free values (the acquisition of an
image). It is no problem for a task that opens the node anyway. A task that takes
many secondary nodes and selects among them by a value has to open each one.

**Proposal.** Add the role and the free values of the Fractal block to each node of
the task input. **Risk.** A larger task input for a task with many secondary nodes.

### 31. A runner that lists the folders of its place, and which folder a dataset may take

**Scope.** `runner.md` and `server.md`. **What the implementation hit.** A dataset
record holds an absolute folder, and a person must give it. A page with one field for a
path is where the first users failed: the path is of the machine of the runner, a
mistake in it created a tree of folders (the sync of a new dataset made each parent),
and two datasets could take one folder or one inside the other, and then delete each
other's nodes. This application now has a fourth kind of call on the runner, beside
the jobs, the system tasks and the log: the folders inside a folder, by name, with a
mark on a folder that holds a dataset.

**Proposal.** Say in `server.md` that the folders of two datasets do not overlap, and
who checks it. A server that assigns the folder of each dataset meets it by its
construction, and the server of Fractal does so (2026-12-10): say that this is the
way the specification expects, and that a server that takes a folder from its user
checks it itself. Listing the folders of the place is then outside the specification
and not an action of a runner: this application, which takes a folder from its user,
lists them with a program on the side of the disk, as it serves the files, and the
runner only starts it.

**Risk.** "The folders do not overlap" cannot be checked through links without a read
of the disk; a server that assigns the folders under one root of its own does not
meet that case.

### 32. The group of a node whose step is gone, when it comes from a node that is created again

**Scope.** `run.md`, the preview. **What the implementation hit.** The page gives two
rules that disagree for one case. "Deleted. No job creates the node again. For
example, the workflow no longer has the step or the scan of the node." And: "A node
that a job created from a node of a group is in the same group." A user removes the
last step of a workflow and changes a parameter of the step before it. The nodes of
the removed step come from nodes that are in "overwrite", so by the second rule they
are "overwrite" too: "the job of the node runs again". No job creates them again. An
application that asks the user before a run deletes data for good reads "deleted", and
does not ask (A18). The order "deleted, not seen, overwrite, maybe overwrite" decides
between the groups of the nodes that a job took, and not between such a group and a
reason of the node itself.

**Proposal.** A node whose step or scan the workflow no longer has is "deleted",
whatever it comes from. Then the second rule gives the same group to what was made
from it. Or keep the rule, and say in the page that "overwrite" can hold a node that
no job creates again, so that an application counts such nodes itself.

**Risk.** "The workflow no longer has the step" needs a definition: this
implementation says that no step has the task of the node, which is wrong for a
workflow with two steps of one task when the user removes one of them.

### 33. The nodes that a run creates, in the preview

**Scope.** `run.md`, the preview; issue 10 asks for the shape of a predicted node.
**What the implementation hit.** The preview names what a run deletes, and counts the
jobs of each step. The first thing that a user of the page asked was the other half:
which nodes will there be after the run. The engine knows it for each exact output,
and this application adds it to the answer of its preview route (note 49 of
`docs/spec-notes.md`). **Proposal.** Either a list in `Preview`, with a limit, or a
sentence that an engine can give it and how a node of it is written. **Risk.** The
list is as long as the dataset for the first run of a workflow, and it is not final
for a step that is not closed.

### 34. A task package after it is registered: a new manifest for a version, and a removal

**Scope.** `server.md`, the requests; `task-package.md`.
**What the implementation hit.** The server has one request for a task package,
"register a task package: stores the manifest". Two cases came with the first page
that manages the packages. (a) A user registers a manifest with the name and the
version of a registered one. The pages do not say whether the server refuses it or
replaces the one that is there. A replace changes what an existing node means: its
provenance names the task and the version, and the hash of a job holds neither the
manifest nor the command. A run that plans while the manifest changes can start a
job with a definition that its plan did not see. (b) No request removes a task
package. A user who registered a wrong one cannot take it away.
**What this implementation does.** It replaces, and it removes
(`DELETE /api/packages/{package}/{version}`), both refused while a request changes
the dataset of a project whose workflow names the package (note 51 of
`docs/spec-notes.md`). The records of jobs and nodes stay as they are.
**Proposal.** Say that a version of a task package is one manifest for ever, and that
a changed manifest needs a new version; or say what a replace does to the nodes of
the old one. Add a request that removes a task package, and say what it does when a
workflow names it. **Risk.** "One manifest for ever" is hard on a task author who
develops a package and runs it from a checkout: a development version would need its
own rule.

### 35. How a client reads the pixels, when the server opens no file

**Scope.** `server.md`, the two sides; `runner.md`.
**What the implementation hit.** The server opens no file of a dataset, and a user
wants to look at an image in the client. The pages have no request for it, and no
method of the runner. Three things had to be decided with no page to follow.
(a) Who serves the files: a program on the side of the disk, started by the runner,
since the runner is what reaches the place of the dataset. (b) What it serves: the
files of the nodes, and not the folder `fractal` with the ledger and the staging.
(c) Whether it waits for a run: it does not, so a reader can meet a chunk that a job
is writing.
**What this implementation does.** Note 52 of `docs/spec-notes.md`: a read-only file
server as a system task, a method `serve` of the runner that answers an address, and
a request of the server that passes it to the client.
**Proposal.** Say in `server.md` that a client reads the data of a node from the
place of the dataset and not from the server, and give the runner a method that
answers where: an address with a time to live, for a node or for the dataset. Say
that such a read takes no lock and can see data that a run is writing, and that the
node record is what says when the data is whole. **Risk.** For a runner on a cluster
the address is not reachable from the machine of the user. The method then needs a
tunnel or a proxy, and the specification would have to say who opens it; a storage
with its own HTTP address (an object store) needs no program at all.

## What I would open first

1. **Issues 1, 2 and 3.** They are where an implementation that follows the pages
   removes data. Each is a few sentences, apart from the open question on linked data in
   issue 2.
2. **Issue 18**, with the cases of 1 to 3 in it. The vectors would have caught most of
   the review.
3. **Issues 4 and 8**, together with 17, because they need a decision from someone who
   knows the cluster runner. My fixes are right for one machine and may be wrong there.
4. **Issue 9** only after a check against the mock, since my engine is wrong in that
   area.

5. **Issue 24** before a second runner is written, since the runner cannot read the
   resources today. It needs the same person as 4 and 8.

6. **Issue 27**, since each task author who uses a library for OME-Zarr meets it in
   the first hour, and the failure is silent.

The rest can wait for the version in which their page changes anyway.
