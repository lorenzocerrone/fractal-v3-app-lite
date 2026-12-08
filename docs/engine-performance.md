# Engine performance: the plan, the options and the numbers

This page records what was measured about the speed of the engine on 2026-12-07 and
2026-12-08, the ways to make it faster that were looked at, and what was decided. Every
number is from one laptop with macOS, 11 cores and 36 GB of memory. A number that is an
estimate says so.

## The plan

Decided on 2026-12-08:

1. **The prototype keeps the engine in pure Python.** The prototype is not expected to
   go much above one thousand node records. At that size a preview takes about 0.05 s
   and every measured operation is under 0.3 s.
2. **A faster engine is a later feature.** It comes after a strict definition of
   conformance exists, so that a second engine can be checked against the first.
3. **The hash does not change.** The hash is not frozen in a prototype, but it is not
   what costs the time. See "The hash" below.

The rest of this page is for the day that the later feature starts.

## The size to aim for

The upper bound of a real dataset, as stated by the user: a multiplexing screen with a
few large plates. One plate is 384 wells, 5 cycles and about 48 nodes for each image,
because each of many steps creates a node. That is 384 x 5 x 48 = about 92 thousand
nodes for one plate, and 200 to 500 thousand for a screen. The real deployment uses
Postgres.

The aim used on this page is the one of the roadmap: an answer in half a second.

## The Python engine today

Measured with `pixi run -e dev bench` (`benchmarks/scale.py`), in seconds, after the
three small changes of `9c4b4e8`. The dataset is `screen` with more wells in one plate,
18 records for each well, after a complete run of the workflow with four steps.

| seconds | 1010 records | 10010 records | 100010 records | 1000010 records |
| --- | ---: | ---: | ---: | ---: |
| preview, new dataset | 0.05 | 0.51 | 5.44 | 57.07 |
| preview, nothing to do | 0.04 | 0.44 | 4.75 | 51.04 |
| preview, new parameter | 0.05 | 0.61 | 8.32 | 102.35 |
| sync, on disk | 0.27 | 3.31 | 54.67 | 837.99 |
| store, write a sync | 0.01 | 0.11 | 1.35 | 17.87 |
| store, read the records | 0.01 | 0.09 | 1.04 | 14.90 |

- A preview in the application is "read the records" and then "preview". It is over
  half a second from about 10 thousand records.
- The preview grows in a straight line with the records. The sync grows faster: 15
  times for 10 times the records. The laptop went to sleep during the run at one
  million, so the number of the sync at that size needs a second measure.
- Each number above 20 thousand records is one measure.
- Nothing failed at one million records: the sync returned every record and the store
  took them.

**Memory.** Measured at 100 thousand records:

| what holds the memory | for each record | at one million |
| --- | ---: | ---: |
| the node records | 1.1 KB | about 1.1 GB |
| the analysis of a complete dataset | about 3 KB | about 3 GB |
| the analysis of a new dataset | about 10 KB for each node to come | about 10 GB |

The peak of the process at one million records was 10.3 GB at the first preview. The
analysis of a new dataset builds a full record for each node that the jobs will create,
each with its own copy of the provenance of the job.

**What is left in Python.** About 50 microseconds for each candidate, spread over the
predictor, the construction of the models and the selections, with no large part. The
three small changes gave 1.2 to 1.4 times at 10 thousand records. More changes of this
kind will give little. The pause of the garbage collector was the largest of the three.

## The options

Four ways were looked at. Three have a trial with numbers. No trial is in the
repository: each was a throwaway program.

### What each trial is

The trial of the database and the trial in Rust compute the same thing: the preview of
the workflow with four steps of the benchmark, written by hand for these four steps.
Each gives the state of each step, the closed steps, the selection counts and the
groups "overwrite" and "deleted".

- At 10 thousand records each trial gives the numbers of the Python engine in five
  cases: a new dataset, a complete dataset, a new parameter, and the last two on a
  dataset that is half done, with failed jobs and with nodes that a user deleted. The
  counts were compared, and not the lists of the nodes.
- At one million records the counts are the expected ones. The Python engine did not
  run beside the trial at that size.
- No trial covers the groups "maybe overwrite", "not seen" and "foreign", a node with
  no data, a free value, or most checks of "accepts". No trial is a general engine.

### 1. A compiled core, in Rust

The same algorithm as the Python engine: indexes over the records, one candidate at a
time, one SHA-256 for each job. In seconds, on one thread, with the read of the records
from SQLite, the indexes and the analysis:

| records | new dataset | nothing to do | new parameter |
| --- | ---: | ---: | ---: |
| 30008 | 0.06 | 0.09 | 0.14 |
| 100010 | 0.22 | 0.34 | 0.42 |
| 300008 | 0.68 | 1.11 | 1.36 |
| 1000010 | 2.5 | 4.1 | 5.4 |

- This is 13 to 20 times faster than the Python engine.
- At one million records and a new parameter: 1.1 s to read, 1.7 s for the indexes and
  2.6 s for the analysis. The peak of the memory is 3.1 GB.
- The hash is the same byte for byte: the trial computed the hash of each of the
  722228 stored jobs again, and each was equal. The parameters were taken in their
  stored canonical text, so the form of a number is not yet written in Rust.
- Eight threads give about 1.4 times. The indexes and the predicted nodes are built
  one at a time, and this limits the gain.
- The trial keeps a hash as a text of 64 characters and copies it often. Most of the
  time that is left is in these texts and in the lookup tables. A compact key was not
  tried.

For: it is the same algorithm as today, so the two engines are simple to compare. One
engine serves the application on SQLite and a server on Postgres. Against: the shapes
exist two times while the specification moves, and the build needs a compiler.

### 2. Set operations in the database

Each selection is a join over the tables of the nodes and of the jobs, and each step
writes its candidates and its nodes to a temporary table. No hash is computed. A job
exists when a past job has the same task, the same parameters and the same inputs.

In seconds, at one million records, the best of three with the data in memory:

| preview | SQLite | Postgres 18 | Postgres 18, integer keys |
| --- | ---: | ---: | ---: |
| new dataset | 2.3 | 2.6 | 1.6 |
| nothing to do | 9.2 | 4.9 | 3.1 |
| new parameter | 7.9 | 4.8 | 3.4 |

- At 10 thousand records each of the three takes 0.02 to 0.08 s.
- The read of 500 thousand paths of the group "overwrite" takes 0.2 s more. The
  cascade through the derived nodes, as a recursive query, takes about 1 s more in
  Postgres. The trial measures the cascade and does not use it.
- SQLite scans one million rows in 0.05 s. Its time is in the lookups of one row at a
  time. Postgres joins whole tables, and this gives about 2 times.
- An integer key in the place of the text of a hash gives about 1.5 times more.
- Postgres ran on the laptop, with 4 GB of shared buffers and 256 MB of working
  memory. A real server will differ.

One finding changes the idea of "no hash". A job that runs again on the same inputs
creates its node again with the same hash, so a later job still exists. The queries
need the history of the past jobs and of the nodes that they made, also for a job that
is no longer applied. The ledger holds this history. With it, the queries are equal to
the engine on the dataset that is half done.

For: no record leaves the database, no cache is needed, and a selection over the whole
dataset costs no more than another. Against: it is another algorithm than the engine,
so it is harder to prove equal, and the plan still needs the hash of each job that the
loop starts. This rule must also hold: the hash of a job comes from its task, its
parameters and its inputs and from nothing else. The specification says that the
engine "compares the hash and nothing else", so it needs one sentence that allows the
comparison of the parts.

### 3. Partitions

Nothing of this is built. Every number in this part is an estimate.

The idea is to compute again only what changed. A partition is a part of the dataset
with a version number. The result of the analysis of a partition is kept, and it is
computed again only when its version changes. This also means that only the records of
the changed partitions are read. A partition is first a unit of reuse. Work in parallel
is a second gain.

Three things cross the border of a partition, and the design must handle each:

- **Derivation.** A task can write its output in another plate. Two parts with a
  derivation between them are one partition. So are two parts that hold nodes of one
  job.
- **The state of a step.** If an answer is final depends on the closed steps, and a
  closed step is a fact of the whole dataset. A partition takes these facts as input
  and returns its share of them.
- **A read of the whole dataset.** A secondary `from` selection, and a walk that
  starts at the dataset. For these the layer runs the analysis on the whole dataset,
  as today.

The specification at `v0.1.0a1` allows this. It defines the plan by its result and not
by the method, and `output.md` says that a job writes only inside a node that the job
takes. One line of `output.md`, about where a maybe output can go, was not read in
full and must be checked first.

Three forms, from the simplest:

| form | what is kept | after one job in one well |
| --- | --- | --- |
| one cut for all steps | each plate | the plate is computed again |
| one cut for each step | for each step, the part that the step reads: a well, a plate or the dataset | the well for the steps of a well, the plate for the steps of a plate |
| no cut | each candidate | only the candidates that can see the change |

- With a few large plates, the first form gives little in Python: one plate of 92
  thousand nodes takes 5 to 8 s.
- The second form reads the reach of a step from its selections, and keeps a version
  on each node of the tree. A well of 240 nodes would take about 10 to 20 ms in
  Python. A change of the whole workflow still computes everything again.
- The third form is the most flexible, and a mistake in it gives an old answer with no
  error. It was not recommended.

A test must hold for each form: on random datasets and workflows, the result with
partitions is equal to the result on the whole dataset.

### 4. Another hash

Not needed. In nanoseconds, in Rust, for the text of one job (309 bytes):

| | one hash |
| --- | ---: |
| SHA-256, in software | 675 |
| SHA-256, with the instructions of the processor | 109 |
| BLAKE3 | 283 |
| XXH3 of 128 bits, not cryptographic | 12 |
| the text to hash | 83 |

With the instructions of the processor, the hash is about 7% of the trial in Rust at
one million records. A hash that is not cryptographic would save about 5% more. In
Python one hash of a job costs 5.7 microseconds, and SHA-256 is 0.4 of them: the rest
is the text to hash.

One saving needs no change of the specification. Each engine computes the hash of
every stored job again when it builds its indexes, because a node record holds the
provenance and not the hash of the job. A store that keeps the hash of the job beside
the record removes this work.

## The options side by side

At the size to aim for, one plate of about 92 thousand nodes and a screen of about 370
thousand, in seconds. Every number is scaled from the measures above by the number of
the records, so each is an estimate. The last column also assumes a layer of partitions
that is not built.

| request | Python today | Rust, whole dataset | Rust, one partition for each plate |
| --- | ---: | ---: | ---: |
| one plate changed | 18 to 31 | 0.9 to 1.7 | 0.2 to 0.4 |
| a change of the whole workflow | 18 to 31 | 0.9 to 1.7 | 0.9 to 1.7, less with one thread for each plate |

Postgres was measured at 10 thousand and at one million records only. At one million
it is level with Rust.

## The order, when this work starts

1. Define strict conformance, with vectors that a second engine must pass.
2. Add a benchmark dataset with the real shape: 384 wells, 5 cycles and about 48
   steps. Every number on this page is from a workflow with four steps and 18 records
   for each well, scaled by the number of the records. A workflow that is twelve times
   longer was not measured.
3. Choose between the compiled core and the set operations. At one million records
   their speed is the same, so the choice is on the other points above.
4. Add partitions only if the whole dataset is too slow at the real size. Start with
   one cut for each plate, and write the unit as "a part of the tree with a version",
   so that one cut for each step can follow.

## Not measured

- The UI, the apply, and a plan in the middle of a run. If the loop reads the whole
  dataset after each applied job, a run is the first thing that is too slow.
- The read of the records from Postgres into another process.
- The sync on a network file system. On the laptop it is 14 minutes at one million
  records and it reads one document for each node.
- The runner: one process for each job, with many thousands of jobs.
- A second laptop.
