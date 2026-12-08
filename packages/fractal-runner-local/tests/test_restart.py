"""The runner after a restart, R2 of docs/bugs.md: a job outlives the runner that
started it, and a new runner finds its process again. A driver takes the part of the
app: a process that starts the job and is killed.

Every file is below ``tmp_path``, and each test ends the processes that it started.
"""

import json
import signal
import threading
import time

import pytest
from fractal_runner_local import CommandFailed, LocalRunner, started_at
from runner_place import (
    alive,
    assert_nothing_runs,
    dataset_of,
    end_place,
    make_place,
    pids_of,
    probe,
    start_driver,
    wait_for,
)


@pytest.fixture
def place(tmp_path):
    bin_ = make_place(tmp_path)
    yield bin_
    end_place(bin_)


def killed_app(tmp_path, place, mode):
    """Start one job in a driver, kill the driver when the job runs, and return a
    new runner, the dataset and the job."""
    (place / "mode").write_text(mode)
    dataset = dataset_of(tmp_path)
    job = probe(dataset)
    driver = start_driver(tmp_path, place, [job])
    runner = LocalRunner(tmp_path / "work", place, kill_after=0.5)
    try:
        wait_for((runner.job_folder(dataset, job.job) / "process.json").exists, what="the job")
        wait_for(lambda: pids_of(place), what="the harness")
        if mode in ("polite", "orphan"):
            wait_for((place / "beat").exists, what="the task")
    finally:
        driver.send_signal(signal.SIGKILL)
        driver.wait()
    return runner, dataset, job


def test_r2_the_runner_finds_a_job_after_a_restart(tmp_path, place):
    runner, dataset, job = killed_app(tmp_path, place, "gate")
    harness = pids_of(place)[0]
    assert alive(harness)  # the job outlives the app
    assert runner.state(dataset, job.run, job.job).state == "running"
    (place / "go").write_text("")
    wait_for(lambda: runner.state(dataset, job.run, job.job).state != "running")
    assert runner.state(dataset, job.run, job.job).state == "done"
    assert runner.result_file(dataset, job.run, job.job).exists()
    assert_nothing_runs(place)


def test_r2_a_cancel_after_a_restart_ends_the_task(tmp_path, place):
    runner, dataset, job = killed_app(tmp_path, place, "polite")
    assert runner.state(dataset, job.run, job.job).state == "running"
    update = runner.cancel(dataset, job.run, job.job)
    assert (update.state, update.error) == ("failed", "cancelled")
    assert_nothing_runs(place)
    # A second cancel, and the state, of a job with no process and no job result.
    for update in (
        runner.cancel(dataset, job.run, job.job),
        runner.state(dataset, job.run, job.job),
    ):
        assert (update.state, update.error) == ("failed", "the process is gone")


def test_r2_another_process_with_the_id_is_not_the_job(tmp_path, place):
    runner, dataset, job = killed_app(tmp_path, place, "gate")
    harness = pids_of(place)[0]
    file = runner.job_folder(dataset, job.job) / "process.json"
    record = json.loads(file.read_text())
    assert record["pid"] == harness and record["started"] == started_at(harness)
    # The same id with another start time is another process: no signal goes to it.
    file.write_text(json.dumps(record | {"started": "another time"}))
    assert runner.state(dataset, job.run, job.job).error == "the process is gone"
    assert runner.cancel(dataset, job.run, job.job).error == "the process is gone"
    time.sleep(0.2)
    assert alive(harness)


def test_r2_a_task_whose_harness_is_gone_is_ended(tmp_path, place):
    runner, dataset, job = killed_app(tmp_path, place, "orphan")
    harness, task = pids_of(place)
    (place / "go").write_text("")
    wait_for(lambda: started_at(harness) is None, what="the end of the harness")
    assert alive(task)
    # No harness is left to write a job result: the runner ends the task, and then
    # says that the job failed.
    update = runner.state(dataset, job.run, job.job)
    assert (update.state, update.error) == ("failed", "the process is gone")
    assert_nothing_runs(place)


def test_r2_a_job_that_no_runner_started(tmp_path, place):
    runner, dataset = LocalRunner(tmp_path / "work", place), dataset_of(tmp_path)
    job = probe(dataset)
    assert runner.state(dataset, job.run, job.job).error == "the process is gone"
    assert runner.cancel(dataset, job.run, job.job).error == "the process is gone"
    # A process record that is not valid is no process.
    folder = runner.job_folder(dataset, job.job)
    folder.mkdir(parents=True)
    for text in ("{", "[]", '{"pid": "x"}', '{"pid": 1}', '{"pid": 0}', '{"pid": -1}'):
        (folder / "process.json").write_text(text)
        assert runner.state(dataset, job.run, job.job).error == "the process is gone"
    file = runner.result_file(dataset, job.run, job.job)
    file.parent.mkdir(parents=True)
    file.write_text("{}")
    assert runner.state(dataset, job.run, job.job).state == "done"
    assert runner.cancel(dataset, job.run, job.job).state == "done"


def test_the_start_time_of_a_process():
    import os

    assert started_at(os.getpid()) is not None
    assert started_at(os.getpid()) == started_at(os.getpid())
    assert started_at(2**22 + 12345) is None  # no process has this id


def run_all(runner, dataset, jobs):
    return list(runner.run(dataset, jobs, lambda: False))


def test_r3_a_harness_that_ends_with_0_and_no_result_is_failed(tmp_path, place):
    (place / "mode").write_text("no-result")
    runner, dataset = LocalRunner(tmp_path / "work", place), dataset_of(tmp_path)
    job = probe(dataset)
    last = run_all(runner, dataset, [job])[-1]
    assert last.state == "failed"
    assert last.error == "the harness ended with no error and wrote no job result"
    # ``run`` and ``state`` agree.
    assert runner.state(dataset, job.run, job.job).state == "failed"
    assert not (runner.job_folder(dataset, job.job) / "process.json").exists()


def test_r3_a_job_with_a_result_is_done(tmp_path, place):
    (place / "mode").write_text("gate")
    (place / "go").write_text("")
    runner, dataset = LocalRunner(tmp_path / "work", place), dataset_of(tmp_path)
    job = probe(dataset)
    assert [one.state for one in run_all(runner, dataset, [job])] == [
        "submitted",
        "running",
        "done",
    ]
    assert runner.state(dataset, job.run, job.job).state == "done"


def test_r6_bytes_that_are_not_utf8_in_the_error_of_the_harness(tmp_path, place):
    (place / "mode").write_text("bytes")
    runner, dataset = LocalRunner(tmp_path / "work", place), dataset_of(tmp_path)
    last = run_all(runner, dataset, [probe(dataset)])[-1]
    assert last.state == "failed" and last.error.endswith("the harness prints bytes")


def test_r5_two_calls_share_one_limit_of_workers(tmp_path, place):
    (place / "mode").write_text("count")
    runner = LocalRunner(tmp_path / "work", place, max_workers=2)
    dataset = dataset_of(tmp_path)
    ends = []

    def call():
        ends.append(run_all(runner, dataset, [probe(dataset) for _ in range(3)]))

    threads = [threading.Thread(target=call) for _ in range(2)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(60)
    assert len(ends) == 2 and all(
        sum(one.state == "done" for one in updates) == 3 for updates in ends
    )
    seen = [int(count) for count in (place / "seen").read_text().split()]
    assert len(seen) == 6 and max(seen) == 2


def test_r4_a_job_over_its_time_limit_is_ended(tmp_path, place):
    (place / "mode").write_text("polite")
    runner = LocalRunner(tmp_path / "work", place, kill_after=0.5, job_time=0.5)
    dataset = dataset_of(tmp_path)
    started = time.monotonic()
    last = run_all(runner, dataset, [probe(dataset)])[-1]
    assert last.state == "failed"
    assert last.error == "the time limit of 0.5 s passed, and the runner ended the job"
    assert time.monotonic() - started < 20
    assert_nothing_runs(place)


def test_r4_a_job_over_its_time_limit_after_a_restart(tmp_path, place):
    runner, dataset, job = killed_app(tmp_path, place, "polite")
    runner.job_time = 0.01
    time.sleep(0.05)
    update = runner.state(dataset, job.run, job.job)
    assert update.state == "failed" and "the time limit of 0.01 s passed" in update.error
    assert_nothing_runs(place)


def test_r4_a_command_over_its_time_limit_is_ended(tmp_path, place):
    import sys

    slow = place / "slow"
    slow.write_text(
        f"#!{sys.executable}\n"
        "import os, pathlib, sys, time\n"
        "pathlib.Path(sys.argv[1]).write_text(str(os.getpid()))\n"
        "time.sleep(600)\n"
    )
    slow.chmod(0o755)
    runner = LocalRunner(tmp_path / "work", place, kill_after=0.5, command_time=0.5)
    with pytest.raises(CommandFailed, match=r"slow did not end in 0\.5 s"):
        runner.command(["slow", str(place / "pids")])
    assert_nothing_runs(place)
    # The time limit of a call, and a system task with the limit of the system tasks.
    runner = LocalRunner(tmp_path / "work", place, kill_after=0.5, system_time=0.5)
    with pytest.raises(CommandFailed, match=r"slow did not end in 0\.3 s"):
        runner.command(["slow", str(place / "pids")], time_limit=0.3)
    (place / "fractal-system-task").write_text(
        slow.read_text().replace("sys.argv[1]", f"{str(place / 'pids')!r}")
    )
    (place / "fractal-system-task").chmod(0o755)
    with pytest.raises(CommandFailed, match=r"the sync failed: .* did not end in 0\.5 s"):
        runner.system_task(dataset_of(tmp_path), "sync", dataset_of(tmp_path))
    assert_nothing_runs(place)
