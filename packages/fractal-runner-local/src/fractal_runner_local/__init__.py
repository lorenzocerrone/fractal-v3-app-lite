"""The runner of one place: this machine. See docs/runner.md.

The runner reads no workflow, no step and no record. It starts one process of the
harness for each job, and one process for each system task. It imports neither: it
starts the commands ``fractal-harness`` and ``fractal-system-task`` of the environment
of the place.

The runner runs jobs, and nothing else: the application and the server share it.
What only the application needs (the environments that it installs, the server of
the files for a page, napari, the folders of the place) is in parts of the
application beside it (docs/roadmap.md, phase 4, item 3). The runner reads the
environment of a task package from a lookup that it is given, and writes none.

The runner reaches its place only through a ``Place`` (``place.py``): it starts the
programs there, and reads and writes its work folders there. ``LocalPlace`` is this
machine.

A job outlives the runner. The process of a harness is in its own session, and the
runner writes the process id and the start time of the process in the work folder of
the job, in ``process.json``. A runner that starts later finds the process again with
them: ``state`` and ``cancel`` work on a job that another runner started. A process id
alone is not enough, because the system gives the id of an ended process to a new one.
"""

import json
import queue
import shlex
import subprocess
import threading
import time
import uuid
from collections.abc import Callable, Iterator, Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Protocol, TypeGuard

from fractal_spec.models.base import Model
from fractal_spec.models.node.db import DatasetRecord
from fractal_spec.models.run.db import JobState, JobUpdate
from fractal_spec.models.task.common import Job, ProbeJob

from fractal_runner_local.place import LocalPlace, Place, Process, started_at

__all__ = [
    "CommandFailed",
    "Environments",
    "LocalPlace",
    "LocalRunner",
    "Place",
    "one_name",
    "started_at",
]

ERROR_LINES = 8


class CommandFailed(Exception):
    """A process of the place ended with an error. The text is its error output, and
    ``code`` is its exit code, or None when it did not start. A system task ends with
    2 when it refuses its input and changed nothing."""

    def __init__(self, text: str, code: int | None = None):
        super().__init__(text)
        self.code = code


def _last_lines(text: str) -> str:
    lines = [line for line in text.strip().splitlines() if line.strip()]
    return "\n".join(lines[-ERROR_LINES:]) or "the process ended with an error"


def one_name(name: object) -> TypeGuard[str]:
    """True for one name of a file or of a folder: not ``.`` or ``..``, and with no
    separator and no control character. A path that is joined with such a name stays
    inside its folder."""
    return (
        isinstance(name, str)
        and name not in ("", ".", "..")
        and not any(letter in "/\\" or ord(letter) < 32 for letter in name)
    )


class Environments(Protocol):
    """Where the environment of each task package is: the runner reads it, and never
    writes it. The application gives the lookup of the environments that it knows,
    the server its own (docs/runner.md: the runner stores the environment of each
    package at each version, and not who creates it)."""

    def bin(self, package: str, version: str) -> Path | None:
        """The folder ``bin`` of the environment of a package at a version, or None
        for the default environment."""
        ...

    def bins(self) -> Sequence[Path]:
        """The folder ``bin`` of each environment of a task package."""
        ...


class LocalRunner:
    def __init__(
        self,
        work: str | Path,
        environment: str | Path,
        max_workers: int = 4,
        kill_after: float = 10.0,
        job_time: float | None = None,
        command_time: float | None = 60.0,
        system_time: float | None = None,
        environments: Environments | None = None,
        place: Place | None = None,
    ):
        """``work`` holds one work folder for each dataset. ``environment`` is the
        folder ``bin`` of the default environment: the harness and the system tasks
        start from it, and so does each task package that ``environments`` gives no
        environment of its own. A cancel asks the processes of a job to end, and
        kills them after ``kill_after`` seconds.

        At most ``max_workers`` jobs run at one time, for every call of ``run``
        together. ``job_time``, ``command_time`` and ``system_time`` are the time
        limits of a job, of a command and of a system task, in seconds; None is no
        limit. The runner ends what passes its limit. ``place`` is where the jobs
        run: this machine when None."""
        self.work_root, self.default = Path(work), Path(environment)
        self.place: Place = place if place is not None else LocalPlace(kill_after)
        self.max_workers, self.kill_after = max_workers, kill_after
        self.job_time, self.command_time, self.system_time = job_time, command_time, system_time
        # The lookup of the environment of each task package, or None: each package
        # runs in the default environment. The runner creates none.
        self.environments = environments
        self._todo: queue.SimpleQueue = queue.SimpleQueue()
        self._workers: list[threading.Thread] = []
        self._lock = threading.Lock()
        # One lock for each dataset: its system tasks run one after the other
        # (docs/runner.md), whoever starts them.
        self._system_locks: dict[str, threading.Lock] = {}

    def work(self, dataset: DatasetRecord | str) -> Path:
        name = dataset if isinstance(dataset, str) else dataset.name
        if not one_name(name):
            raise ValueError(f"{name!r} is not a name for the work folder of a dataset")
        return self.work_root / name

    def bin_of(self, task=None) -> Path:
        """The folder ``bin`` of the environment of a task package, or the default
        one. ``task`` names a package and a version."""
        if task is None or self.environments is None:
            return self.default
        return self.environments.bin(task.package, task.version) or self.default

    def bin_with(self, name: object) -> Path:
        """The first environment whose folder ``bin`` holds a file with this name:
        the default one, then each environment of a task package. The default one
        when none does."""
        others = self.environments.bins() if self.environments is not None else ()
        for folder in (self.default, *others):
            if one_name(name) and self.place.is_file(folder / name):
                return folder
        return self.default

    def is_command(self, name: object, task=None) -> TypeGuard[str]:
        """True for the name of a file in the folder ``bin`` of the environment."""
        return one_name(name) and self.place.is_file(self.bin_of(task) / name)

    def refuses(self, command: object, task=None) -> str | None:
        """Why the runner starts no job with this command of a task, or None. The
        first word of the command is the name of a file in the folder ``bin`` of the
        environment of the task: a manifest names no other program."""
        try:
            words = shlex.split(command) if isinstance(command, str) else []
        except ValueError:
            words = []
        if words and self.is_command(words[0], task):
            return None
        first = words[0] if words else command
        return (
            f"the command {command!r} of a task: {first!r} is not a command of the "
            f"environment {self.bin_of(task)}"
        )

    NO_LIMIT = -1.0  # for ``command``: no time limit, where None is the default limit

    def command(self, arguments: Sequence[str], task=None, time_limit: float | None = None) -> str:
        """Run a command of an environment to its end, and return what it prints.
        The command is the name of a file in the folder ``bin`` of the environment:
        the runner starts no other program. With no ``task``, the environment is the
        first one that holds the command, see ``bin_with``. The runner ends a command
        that runs for more than ``time_limit`` seconds, or than ``command_time`` with
        None."""
        folder = self.bin_with(arguments[0]) if task is None else self.bin_of(task)
        return self._command(folder, arguments, time_limit)

    def _command(self, folder: Path, arguments: Sequence[str], time_limit: float | None) -> str:
        if not (one_name(arguments[0]) and self.place.is_file(folder / arguments[0])):
            raise CommandFailed(f"{arguments[0]} is not a command of the environment {folder}")
        limit = self.command_time if time_limit is None else time_limit
        limit = None if limit is None or limit < 0 else limit
        try:
            code, output, errors = self.place.run(
                [str(folder / arguments[0]), *arguments[1:]], folder, limit
            )
        except TimeoutError:
            raise CommandFailed(
                f"{arguments[0]} did not end in {limit:g} s, and the runner ended it"
            ) from None
        except OSError as error:
            raise CommandFailed(f"{arguments[0]} cannot start: {error}") from error
        if code != 0:
            raise CommandFailed(_last_lines(errors), code)
        return output

    # The jobs ---------------------------------------------------------------------

    def job_folder(self, dataset: DatasetRecord | str, job: uuid.UUID | str) -> Path:
        return self.work(dataset) / "jobs" / str(job)

    def result_file(self, dataset: DatasetRecord | str, run, job) -> Path:
        """Where the harness writes the job result of a job."""
        return self.work(dataset) / "results" / str(run) / f"{job}.json"

    # The process of a job, for a runner that starts later -----------------------------

    def _process_file(self, dataset: DatasetRecord | str, job) -> Path:
        return self.job_folder(dataset, job) / "process.json"

    def _write_process(self, dataset, job: Job | ProbeJob, pid: int) -> None:
        """Write what finds the process of the job again, through a rename."""
        record = {
            "pid": pid,
            "started": self.place.started_at(pid),
            "run": str(job.run),
            "time": time.time(),
        }
        self.place.write_text(self._process_file(dataset, job.job), json.dumps(record))

    def _find(self, dataset, job) -> tuple[int | None, dict]:
        """The process group of a job that still holds a process, or None, and the
        record of the process. The id of the harness is the id of its group."""
        try:
            record = json.loads(self.place.read_text(self._process_file(dataset, job)))
            pid = int(record["pid"])
        except (OSError, ValueError, KeyError, TypeError):
            return None, {}
        if pid <= 1 or not self.place.signal_group(pid, 0):
            return None, record
        now = self.place.started_at(pid)
        if now is not None and now != record.get("started"):
            # Another process has the id of the harness: it is never sent a signal.
            return None, record
        # The harness, or a group with no harness: the system gives the id of a group
        # to no new process while the group holds one, so these are processes of the job.
        return pid, record

    def state(self, dataset: DatasetRecord, run: uuid.UUID, job: uuid.UUID) -> JobUpdate:
        """The state of a job, also of one that another runner started: ``running``
        while its harness runs, ``done`` when its job result exists, and ``failed``
        in each other case. A task whose harness is gone is ended first."""
        pid, record = self._find(dataset, job)
        now = datetime.now(UTC)
        if pid is not None and self.place.started_at(pid) is not None:
            passed = time.time() - float(record.get("time") or time.time())
            if self.job_time is None or passed <= self.job_time:
                return JobUpdate(job=job, state="running", started=now)
            self.place.end_group(pid)
            return JobUpdate(job=job, state="failed", ended=datetime.now(UTC), error=self._late())
        if pid is not None:
            self.place.end_group(pid)  # no harness is left to write the job result
        if self.place.exists(self.result_file(dataset, run, job)):
            return JobUpdate(job=job, state="done", ended=now)
        return JobUpdate(job=job, state="failed", ended=now, error="the process is gone")

    def cancel(self, dataset: DatasetRecord, run: uuid.UUID, job: uuid.UUID) -> JobUpdate:
        """End the processes of a job, also of one that another runner started, and
        return its end state: ``failed`` with the text ``cancelled``, or the state of
        a job that had ended already."""
        pid, _ = self._find(dataset, job)
        if pid is None:
            return self.state(dataset, run, job)
        self.place.end_group(pid)
        return JobUpdate(job=job, state="failed", ended=datetime.now(UTC), error="cancelled")

    def _late(self) -> str:
        return f"the time limit of {self.job_time:g} s passed, and the runner ended the job"

    # The workers --------------------------------------------------------------------

    def _submit(self, work: Callable[[], None]) -> None:
        """Give one piece of work to the workers of the runner. The threads end with
        the program, and do not hold it: the jobs outlive the runner."""
        self._todo.put(work)
        with self._lock:
            if len(self._workers) < self.max_workers:
                thread = threading.Thread(target=self._work, daemon=True)
                self._workers.append(thread)
                thread.start()

    def _work(self) -> None:
        while True:
            self._todo.get()()

    def _one(self, dataset, job, stop, updates: queue.Queue) -> None:
        def update(state: JobState, error: str | None = None) -> None:
            now = datetime.now(UTC)
            started = now if state == "running" else None
            ended = now if state in ("done", "failed") else None
            updates.put(
                JobUpdate(job=job.job, state=state, started=started, ended=ended, error=error)
            )

        try:
            if stop():
                return update("failed", "cancelled")
            folder = self.job_folder(dataset, job.job)
            self.place.mkdir(folder)
            self.place.write_text(folder / "job.json", job.model_dump_json(indent=2, by_alias=True))
            environment = self.bin_of(job.task)
            refused = self.refuses(job.command, job.task)
            if refused is not None:
                return update("failed", refused)
            self.place.unlink(folder / "harness.err")
            process: Process = self.place.start(
                [
                    # The harness is of the place, and the task of its package: the
                    # harness finds the command of the task on the path.
                    str(self.default / "fractal-harness"),
                    str(folder / "job.json"),
                    str(self.work(dataset)),
                ],
                environment,
                folder / "harness.err",
                output=False,
            )
            began = time.monotonic()
            try:
                self._write_process(dataset, job, process.pid)
                update("running")
                while True:
                    try:
                        code = process.wait(timeout=0.1)
                        break
                    except subprocess.TimeoutExpired:
                        if stop():
                            self.place.end_group(process.pid, process)
                            return update("failed", "cancelled")
                        if self.job_time is not None and time.monotonic() - began > self.job_time:
                            self.place.end_group(process.pid, process)
                            return update("failed", self._late())
            finally:
                # No process of the job is left when the job has its end state, also
                # when the harness ended and its task did not.
                self.place.end_group(process.pid, process)
                self.place.unlink(self._process_file(dataset, job.job))
            if code != 0:
                # What the harness printed can hold any byte (R6).
                text = self.place.read_text(folder / "harness.err")
                update("failed", _last_lines(text))
            elif not self.place.exists(self.result_file(dataset, job.run, job.job)):
                # ``done`` says that the job result exists: the apply reads it (R3).
                update("failed", "the harness ended with no error and wrote no job result")
            else:
                update("done")
        except Exception as error:  # a job that cannot start is a failed job
            update("failed", f"{type(error).__name__}: {error}")

    def run(
        self, dataset: DatasetRecord, jobs: Sequence[Job | ProbeJob], stop: Callable[[], bool]
    ) -> Iterator[JobUpdate]:
        """Start each job, and give each job update until every job has ended."""
        updates: queue.Queue = queue.Queue()
        submitted = ended = 0
        try:
            for job in jobs:
                yield JobUpdate(job=job.job, state="submitted")
                submitted += 1
                self._submit(lambda job=job: self._one(dataset, job, stop, updates))
            while ended < submitted:
                update = updates.get()
                ended += update.state in ("done", "failed")
                yield update
        finally:
            # A caller that closes the iterator early still gets no job that runs
            # with no one to read its end: wait for each job that was submitted.
            while ended < submitted:
                ended += updates.get().state in ("done", "failed")

    LOG_PART = 64 * 1024  # bytes

    def log_part(
        self, dataset: DatasetRecord | str, job: uuid.UUID | str, start: int | None = None
    ) -> dict:
        """A part of what the task of a job printed, from the byte ``start`` of
        ``log.txt`` and at most ``LOG_PART`` bytes; with no ``start``, its last
        part. ``end`` is where the next part starts, ``size`` the size of the whole
        log, and ``harness`` what the harness itself printed, which is short."""
        folder = self.job_folder(dataset, job)
        file = folder / "log.txt"
        size = self.place.size(file)
        begin = max(0, size - self.LOG_PART) if start is None else min(start, size)
        text = self.place.read_part(file, begin, self.LOG_PART) if size > begin else b""
        harness = folder / "harness.err"
        return {
            "text": text.decode(errors="replace"),
            "start": begin,
            "end": begin + len(text),
            "size": size,
            "harness": self.place.read_text(harness) if self.place.exists(harness) else "",
        }

    def log(self, dataset: DatasetRecord | str, job: uuid.UUID | str) -> str:
        """What the task of a job printed."""
        text = ""
        for name in ("log.txt", "harness.err"):
            file = self.job_folder(dataset, job) / name
            if self.place.exists(file):
                text += self.place.read_text(file)
        return text

    # The system tasks -------------------------------------------------------------

    def _system(self, arguments: Sequence[str], time_limit: float) -> str:
        """A command of the default environment, and of no environment of a task
        package: a package cannot stand in for a system task."""
        return self._command(self.default, arguments, time_limit)

    def _system_lock(self, dataset: DatasetRecord) -> threading.Lock:
        with self._lock:
            return self._system_locks.setdefault(dataset.name, threading.Lock())

    def system_task(self, dataset: DatasetRecord, name: str, document: Model) -> str:
        """Run a system task to its end, and return its result as JSON. For one
        dataset, it starts only after each earlier system task of that dataset has
        ended, so two system tasks never write the lists and the ledger of a dataset
        at the same time."""
        with self._system_lock(dataset):
            return self._system_task(dataset, name, document)

    def _system_task(self, dataset: DatasetRecord, name: str, document: Model) -> str:
        folder = self.work(dataset) / "system"
        self.place.mkdir(folder)
        stem = folder / f"{name}-{uuid.uuid4().hex}"
        input_file, result_file = Path(f"{stem}.in.json"), Path(f"{stem}.out.json")
        self.place.write_text(input_file, document.model_dump_json(by_alias=True))
        try:
            self._system(
                [
                    "fractal-system-task",
                    name,
                    str(input_file),
                    str(result_file),
                    str(self.work(dataset)),
                ],
                time_limit=self.NO_LIMIT if self.system_time is None else self.system_time,
            )
            return self.place.read_text(result_file)
        except CommandFailed as error:
            raise CommandFailed(f"the {name} failed: {error}", error.code) from error
        finally:
            self.place.unlink(input_file)
            self.place.unlink(result_file)
