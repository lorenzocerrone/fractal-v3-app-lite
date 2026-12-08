"""The cancel of the local runner, R1 and R4 of docs/bugs.md, with a harness of the
test: a script that starts a "task", a child that ignores SIGTERM and writes a file.

Every file is below ``tmp_path``, and each test ends the processes that it started.
"""

import threading

import pytest
from fractal_runner_local import LocalRunner
from runner_place import assert_nothing_runs, dataset_of, end_place, make_place, probe


@pytest.fixture
def place(tmp_path):
    """The folder ``bin`` with the harness of the test, and the end of what it started."""
    bin_ = make_place(tmp_path)
    yield bin_
    end_place(bin_)


def run_and_cancel(tmp_path, place, mode: str, cancel: bool = True):
    """Start one job, cancel it when its task writes, and return the job updates."""
    (place / "mode").write_text(mode)
    runner = LocalRunner(tmp_path / "work", place, kill_after=0.5)
    dataset = dataset_of(tmp_path)
    job = probe(dataset)
    updates = []
    stop = (place / "beat").exists if cancel else (lambda: False)
    thread = threading.Thread(
        target=lambda: updates.extend(runner.run(dataset, [job], stop)), daemon=True
    )
    thread.start()
    thread.join(10)
    assert not thread.is_alive(), "the runner still waits for the harness"
    return updates


def test_r1_a_cancel_ends_the_task_of_the_harness(tmp_path, place):
    updates = run_and_cancel(tmp_path, place, "polite")
    assert [(one.state, one.error) for one in updates][-1] == ("failed", "cancelled")
    assert_nothing_runs(place)


def test_r4_a_harness_that_ignores_the_signal_is_killed_after_a_time(tmp_path, place):
    updates = run_and_cancel(tmp_path, place, "deaf")
    assert [(one.state, one.error) for one in updates][-1] == ("failed", "cancelled")
    assert_nothing_runs(place)


def test_r1_a_harness_that_ends_with_an_error_leaves_no_task(tmp_path, place):
    updates = run_and_cancel(tmp_path, place, "crash", cancel=False)
    assert updates[-1].state == "failed" and "ends with an error" in updates[-1].error
    assert_nothing_runs(place)
