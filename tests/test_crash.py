"""The crash tests with real processes and SIGKILL. One round tells the story of the
demo with the local runner, and in it:

- one process of the disk side (a harness, an apply, a delete or a clear) kills
  itself at one of its points, see ``crashing.arm``;
- the application is killed at some moment, and starts again. Its jobs live on, and
  the new application finds them (R2, A5).

The round, a number, chooses which process, which point and which moment. At the
end the disk and the records agree, and the nodes are the nodes of the story with
no kill. ``pixi run -e dev crash-100`` runs 100 rounds.
"""

import contextlib
import json
import os
import random
import signal
import subprocess
import sys
import time
from pathlib import Path

import pytest
from crashing import PLAN
from fractal_app_lite import Application
from fractal_runner_local import LocalRunner
from inprocess import InProcessRunner
from stories import STEPS, check_agreement, make_base, not_busy, reset

REAL = Path(sys.executable).parent
HELPERS = Path(__file__).parent / "helpers"

WRAPPER = """#!{python}
import sys
sys.path.insert(0, {helpers!r})
import crashing
{arm}
from {module} import main
main()
"""
ARM_HARNESS = 'crashing.arm("harness")'
ARM_SYSTEM = "crashing.arm(sys.argv[1] if len(sys.argv) > 1 else '')"


@pytest.fixture(scope="module")
def place(tmp_path_factory):
    """A folder ``bin`` whose harness and system tasks can kill themselves, a home
    folder with the demo, and the nodes of the story with no kill."""
    folder = tmp_path_factory.mktemp("crash")
    bin_ = folder / "bin"
    bin_.mkdir()
    programs = {
        "fractal-harness": (ARM_HARNESS, "fractal_harness.cli"),
        "fractal-system-task": (ARM_SYSTEM, "fractal_system_tasks.cli"),
    }
    for name, (arm, module) in programs.items():
        text = WRAPPER.format(python=sys.executable, helpers=str(HELPERS), arm=arm, module=module)
        (bin_ / name).write_text(text)
        (bin_ / name).chmod(0o755)
    (bin_ / "example-tasks").write_text(f'#!/bin/sh\nexec "{REAL / "example-tasks"}" "$@"\n')
    (bin_ / "example-tasks").chmod(0o755)
    home = make_base(folder, LocalRunner(folder / "home" / "work", bin_))
    application = Application(home, InProcessRunner(home / "work"))
    for _name, request in STEPS:
        request(application)
    wanted = check_agreement(application)
    application.store.db.close()
    return bin_, home, wanted


def end(pid: int) -> None:
    with contextlib.suppress(ProcessLookupError):
        os.kill(pid, signal.SIGKILL)


def test_the_story_with_kills(place, crash_round):
    bin_, home, wanted = place
    reset(home)
    for old in home.parent.glob("progress*"):
        old.unlink()
    choose = random.Random(crash_round)
    plan = home.parent / f"plan-{crash_round}.json"
    program = choose.choice(["harness", "apply", "apply", "delete", "clear"])
    nth = choose.randint(1, {"harness": 12, "apply": 8, "delete": 3, "clear": 1}[program])
    at = choose.randint(1, {"harness": 6, "apply": 30, "delete": 12, "clear": 6}[program])
    plan.write_text(json.dumps({"program": program, "nth": nth, "at": at}))
    # The application is killed in three rounds of four, at a moment of the story.
    kill_after = choose.uniform(0.2, 12.0) if crash_round % 4 != 3 else None
    what = f"round {crash_round}: {program} {nth} at {at}, the application after {kill_after}"

    environment = os.environ | {PLAN: str(plan), "PYTHONPATH": str(HELPERS)}
    command = [sys.executable, str(HELPERS / "crash_driver.py"), str(home), str(bin_)]
    log = home.parent / f"driver-{crash_round}.log"
    drivers = []
    try:
        for start in range(6):
            with open(log, "a") as errors:
                driver = subprocess.Popen(command, env=environment, stderr=errors)
            drivers.append(driver)
            try:
                code = driver.wait(kill_after if start == 0 else 600)
            except subprocess.TimeoutExpired:
                assert start == 0, f"{what}: the story did not end\n{log.read_text()[-2000:]}"
                driver.kill()
                driver.wait()
                continue
            assert code == 0, f"{what}: the driver failed\n{log.read_text()[-2000:]}"
            break
        else:
            raise AssertionError(f"{what}: the story did not end in six starts")
    finally:
        for driver in drivers:
            end(driver.pid)
    used = Path(f"{plan}.used").exists()
    print(f"{what}: {len(drivers)} starts, the plan was {'' if used else 'not '}used")
    # A new application with no plan: the done check, and the nodes of the story.
    application = Application(home, LocalRunner(home / "work", bin_, kill_after=2.0))
    try:
        not_busy(application)
        started = time.monotonic()
        nodes = check_agreement(application)
        assert nodes == wanted, f"{what}: other nodes than the story with no kill"
        assert time.monotonic() - started < 300
    except AssertionError as problem:
        raise AssertionError(f"{what}: {problem}\n{log.read_text()[-2000:]}") from problem
    finally:
        application.store.db.close()
