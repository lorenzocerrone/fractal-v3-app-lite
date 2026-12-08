"""The application after a kill, A5 and A10 of docs/bugs.md, with real processes. A
driver takes the part of the application that is killed. The harness of the place
waits for a file before it starts the real harness, so a test decides when a job ends.

Every file is below ``tmp_path``, and each test ends the processes that it started.
"""

import contextlib
import os
import signal
import subprocess
import sys
from pathlib import Path

import pytest
from fractal_app_lite import Application, Refused
from fractal_runner_local import LocalRunner
from runner_place import wait_for

REAL = Path(sys.executable).parent

HARNESS = """#!{python}
import json, os, sys, time
from pathlib import Path
here = Path(__file__).parent
with open(here / "pids", "a") as pids:
    pids.write(f"{{os.getpid()}} ")
job = json.loads(Path(sys.argv[1]).read_text())
if "scan" not in job or (here / "hold-probes").exists():
    (here / "waiting").write_text("")
    while not (here / "go").exists():
        time.sleep(0.02)
os.execv({real!r}, [{real!r}, *sys.argv[1:]])
"""

DRIVER = """
import sys, time
from fractal_app_lite import Application, demo
from fractal_runner_local import LocalRunner
home, bin_, what = sys.argv[1:4]
application = Application(home, LocalRunner(home + "/work", bin_, kill_after=0.5))
name = demo.create(application, rows="A", columns=1, fields=1)
if what == "run":
    application.scan(name)
    application.start_run(name)
    time.sleep(600)
application.scan(name)
"""


@pytest.fixture
def place(tmp_path):
    """A folder ``bin`` with each command of the tasks, and a harness that waits."""
    bin_ = tmp_path / "bin"
    bin_.mkdir()
    for name in ("example-tasks", "fractal-system-task"):
        (bin_ / name).write_text(f'#!/bin/sh\nexec "{REAL / name}" "$@"\n')
        (bin_ / name).chmod(0o755)
    real = str(REAL / "fractal-harness")
    (bin_ / "fractal-harness").write_text(HARNESS.format(python=sys.executable, real=real))
    (bin_ / "fractal-harness").chmod(0o755)
    yield bin_
    if (bin_ / "pids").exists():
        for pid in (bin_ / "pids").read_text().split():
            with contextlib.suppress(ProcessLookupError, PermissionError):
                os.killpg(int(pid), signal.SIGKILL)


def killed(tmp_path, place, what):
    """Start the driver, kill it when a harness waits, and return a new application."""
    home = tmp_path / "home"
    driver = subprocess.Popen([sys.executable, "-c", DRIVER, str(home), str(place), what])
    try:
        waits = place / "waiting"
        wait_for(lambda: waits.exists() or driver.poll() is not None, 120, "a harness that waits")
        assert driver.poll() is None, "the driver ended before its job started"
        wait_for(lambda: list((home / "work").glob("*/jobs/*/process.json")), what="the job")
    finally:
        driver.send_signal(signal.SIGKILL)
        driver.wait()
    return Application(home, LocalRunner(home / "work", place, kill_after=0.5))


def test_a5_a_run_stays_active_while_its_job_lives(tmp_path, place):
    application = killed(tmp_path, place, "run")
    (found,) = application.store.runs("demo")
    run = found["record"].run
    assert found["record"].state == "active"
    assert application.busy("demo") == "a run"
    with pytest.raises(Refused, match="a run of the dataset demo is active"):
        application.start_run("demo")
    assert [job.state for job in application.store.job_records(run)] == ["running"]
    # The job ends: the run ends as stopped, and its job is done and not failed.
    (place / "go").write_text("")
    record = application.wait(run, 60)
    assert record.state == "stopped"
    assert application.store.run(run)["error"] == "the application stopped during the run"
    assert [job.state for job in application.store.job_records(run)] == ["done"]
    # The next run applies the waiting job result, and starts no job again for it.
    again = application.run("demo")
    assert again.state == "complete"
    hashes = [job.hash for job in application.store.job_records(again.run)]
    assert application.store.job_records(run)[0].hash not in hashes
    assert application.run("demo").state == "complete"


def test_a5_a_stop_after_a_restart_ends_the_job(tmp_path, place):
    application = killed(tmp_path, place, "run")
    (found,) = application.store.runs("demo")
    run = found["record"].run
    application.stop_run(run)
    assert application.wait(run, 60).state == "stopped"
    (job,) = application.store.job_records(run)
    assert (job.state, job.error) == ("failed", "cancelled")
    (place / "go").write_text("")
    assert application.run("demo").state == "complete"


def test_a5_a_probe_holds_its_dataset_until_it_ends(tmp_path, place):
    (place / "hold-probes").write_text("")
    application = killed(tmp_path, place, "scan")
    (probe,) = application.store.probes("demo")
    assert probe.state == "running"
    with pytest.raises(Refused, match="a probe of the dataset demo has not ended"):
        application.scan("demo")
    (place / "go").write_text("")
    wait_for(lambda: application.store.job(probe.job).state == "failed", 60)
    assert application.store.job(probe.job).error == "the application stopped before the apply"
    # The user sends the scan request again.
    application.scan("demo")
    assert application.run("demo").state == "complete"


def test_a10_an_error_in_the_apply_of_a_probe_leaves_the_dataset_free(tmp_path, place, monkeypatch):
    (place / "go").write_text("")
    home = tmp_path / "home"
    application = Application(home, LocalRunner(home / "work", place))
    from fractal_app_lite import demo

    name = demo.create(application, rows="A", columns=1, fields=1)

    def broken(*arguments):
        raise RuntimeError("the store cannot write")

    with monkeypatch.context() as patch:
        patch.setattr(application.store, "end_apply", broken)
        with pytest.raises(RuntimeError, match="the store cannot write"):
            application.scan(name)
    (probe,) = application.store.probes(name)
    assert (probe.state, probe.error) == ("failed", "the scan request failed before the apply")
    application.scan(name)
    assert application.run(name).state == "complete"


def test_a9_the_server_ends_with_an_open_websocket(tmp_path):
    """A SIGTERM ends the server while a client listens for the events."""
    import socket
    import time

    websockets = pytest.importorskip("websockets.sync.client")
    with socket.socket() as free:
        free.bind(("127.0.0.1", 0))
        port = free.getsockname()[1]
    environment = os.environ | {
        "FRACTAL_LITE_HOME": str(tmp_path / "home"),
        "FRACTAL_LITE_TASKS_BIN": str(REAL),
    }
    command = [sys.executable, "-m", "uvicorn", "fractal_app_lite.api:app"]
    server = subprocess.Popen(
        [*command, "--host", "127.0.0.1", "--port", str(port)],
        env=environment,
        stderr=subprocess.DEVNULL,
    )
    try:

        def connected():
            with contextlib.suppress(OSError), socket.create_connection(("127.0.0.1", port), 0.2):
                return True
            return False

        wait_for(connected, 60, "the server")
        token = (tmp_path / "home" / "token").read_text()
        address = f"ws://127.0.0.1:{port}/api/datasets/none/events?token={token}"
        with websockets.connect(address) as client:
            assert "changes" in client.recv(10)
            server.send_signal(signal.SIGTERM)
            started = time.monotonic()
            server.wait(20)
            assert time.monotonic() - started < 10
    finally:
        server.kill()
        server.wait()
