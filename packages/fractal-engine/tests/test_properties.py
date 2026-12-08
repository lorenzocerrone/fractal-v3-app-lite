"""Properties of the loop, with examples that hypothesis makes: a plate of any small
size, a list of runs with other parameters, and jobs that fail.

The first property is the done check of a run (docs/run.md): after a complete run,
the next run of the same workflow starts no job and deletes no node.
"""

import zlib

from hypothesis import given
from hypothesis import strategies as st

from .test_loop import run, setup
from .world import World, workflow

one_run = st.tuples(
    st.sampled_from([0.2, 0.5]),  # the threshold of segment
    st.booleans(),  # the step segment is temporary
    st.none() | st.integers(0, 7),  # which jobs fail, or None for no failed job
)


def failing(seed):
    if seed is None:
        return lambda job: False

    def fails(job):
        text = f"{seed} {getattr(job, 'step', '')} {job.primary.node.path}"
        return zlib.crc32(text.encode()) % 3 == 0

    return fails


@given(
    rows=st.sampled_from(["A", "AB"]),
    columns=st.sampled_from([[1], [1, 2]]),
    fields=st.integers(1, 2),
    runs=st.lists(one_run, min_size=1, max_size=4),
)
def test_a_complete_run_leaves_nothing_to_do(rows, columns, fields, runs):
    world, database, runner = setup(world=World(rows=rows, columns=columns, fields=fields))
    for threshold, temporary, seed in runs:
        flow = workflow(threshold=threshold, temporary=temporary)
        runner.fails = failing(seed)
        state, record, loop = run(database, runner, flow)
        jobs = database.job_records(record.run)
        # A run ends, each of its jobs has ended, and each job result is applied.
        assert state in ("complete", "incomplete") and loop.error is None
        assert record.ended is not None
        assert all(job.state in ("done", "failed") for job in jobs)
        assert all(job.applied for job in jobs if job.state == "done")
        # A job starts one time in a run.
        assert len({job.hash for job in jobs}) == len(jobs)
        if seed is not None:
            assert state == "incomplete" or not any(job.state == "failed" for job in jobs)
            continue
        assert state == "complete"
        state, again, _ = run(database, runner, flow)
        assert state == "complete"
        assert database.job_records(again.run) == [] and again.deleted == 0
        # The records of the server are the records of the disk.
        stored = {(one.path, one.id): one.state for one in database.node_records("screen")}
        assert stored == {key: one.state for key, one in world.records.items()}
