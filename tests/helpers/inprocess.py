"""A runner that starts no process: the harness, the system tasks and the example
tasks run in the process of the test. For the property tests and the crash tests,
which run the story many times.

Only ``command`` starts a process, as the local runner does: the manifest of the
package and the raw data of the demo, one time for a test.
"""

import contextlib
import sys
import threading
import types
from datetime import UTC, datetime
from pathlib import Path

import fractal_harness
from fractal_disk.errors import Refused
from fractal_runner_local import CommandFailed, LocalRunner
from fractal_spec.models.run.db import JobUpdate
from fractal_system_tasks import cli as system_tasks

_one_job = threading.Lock()


class _Tasks:
    """What the harness uses of ``subprocess``, with the example tasks as functions."""

    TimeoutExpired, STDOUT = TimeoutError, None

    def __init__(self, before, after):
        self.before, self.after = before, after

    def run(self, command, stdout, **_):
        from example_tasks import package

        if command[0] != "example-tasks":
            raise OSError(f"{command[0]} is not a command of this runner")
        self.before()
        code = 0
        try:
            with contextlib.redirect_stderr(stdout), contextlib.redirect_stdout(stdout):
                package.main(command[1:])
        except SystemExit as end:
            code = end.code if isinstance(end.code, int) else 1
        self.after()
        return types.SimpleNamespace(returncode=code)


class InProcessRunner(LocalRunner):
    """``fails`` says which jobs fail before their task starts. ``point`` is called
    at each moment where a real process can be killed, with a name."""

    def __init__(self, work, fails=lambda job: False, point=lambda name: None):
        super().__init__(work, Path(sys.executable).parent)
        self.fails, self.point = fails, point

    def _job(self, dataset, job) -> None:
        tasks = _Tasks(lambda: self.point("task start"), lambda: self.point("task end"))
        with _one_job:
            real, fractal_harness.subprocess = fractal_harness.subprocess, tasks
            try:
                fractal_harness.run_job(job, str(self.work(dataset)))
            finally:
                fractal_harness.subprocess = real

    def run(self, dataset, jobs, stop):
        for job in jobs:
            yield JobUpdate(job=job.job, state="submitted", time=datetime.now(UTC))
        for job in jobs:
            error = None
            if stop():
                error = "cancelled"
            else:
                yield JobUpdate(job=job.job, state="running", time=datetime.now(UTC))
                try:
                    if self.fails(job):
                        raise ValueError("the test says that this job fails")
                    self._job(dataset, job)
                except Exception as problem:
                    error = f"{type(problem).__name__}: {problem}"
            state = "done" if error is None else "failed"
            yield JobUpdate(job=job.job, state=state, time=datetime.now(UTC), error=error)

    def state(self, dataset, run, job):
        now = datetime.now(UTC)
        if self.result_file(dataset, run, job).exists():
            return JobUpdate(job=job, state="done", time=now)
        return JobUpdate(job=job, state="failed", time=now, error="the process is gone")

    cancel = state

    def system_task(self, dataset, name, document):
        self.point(f"{name} start")
        try:
            text = system_tasks.run(
                name, document.model_dump_json(by_alias=True), str(self.work(dataset))
            )
        except Exception as error:
            code = system_tasks.REFUSED if isinstance(error, Refused) else 1
            text = f"the {name} failed: {type(error).__name__}: {error}"
            raise CommandFailed(text, code) from error
        self.point(f"{name} end")
        return text
