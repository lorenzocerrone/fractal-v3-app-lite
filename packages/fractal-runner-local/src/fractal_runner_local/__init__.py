"""The runner of one place: this machine. See docs/runner.md.

The runner reads no workflow, no step and no record. It starts one process of the
harness for each job, and one process for each system task. It imports neither: it
starts the commands ``fractal-harness`` and ``fractal-system-task`` of the environment
of the place.

A job outlives the runner. The process of a harness is in its own session, and the
runner writes the process id and the start time of the process in the work folder of
the job, in ``process.json``. A runner that starts later finds the process again with
them: ``state`` and ``cancel`` work on a job that another runner started. A process id
alone is not enough, because the system gives the id of an ended process to a new one.
"""

import json
import os
import queue
import re
import shlex
import signal
import subprocess
import sys
import threading
import time
import uuid
from collections.abc import Callable, Iterator, Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import TypeGuard

from fractal_spec.models.base import Model
from fractal_spec.models.node.db import DatasetRecord
from fractal_spec.models.run.db import JobState, JobUpdate
from fractal_spec.models.task.common import Job, ProbeJob

ERROR_LINES = 8
# The name of the document of a dataset in its folder, for OME-Zarr 0.5: see the
# layout on disk of the specification. The runner looks for the name, and opens no
# file with it.
DATASET_DOCUMENT = "fractal_dataset.json"
MAX_FOLDERS = 2000  # the most folders in one answer of ``folders``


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


TASK_LIBRARY = "fractal-task-lib"  # a distribution that needs it is a task package


def task_commands(folder: Path) -> list[str]:
    """The commands, in the folder ``bin`` of an environment, of each installed
    distribution that needs the task library: such a command prints the manifest of
    a task package. This reads what the installer wrote about each distribution
    (``entry_points.txt`` and ``METADATA``), and starts nothing. A task package that
    is built with no task library is not found: a user names its command."""
    found = set()
    for info in folder.parent.glob("lib/python*/site-packages/*.dist-info"):
        try:
            points = (info / "entry_points.txt").read_text(errors="replace")
        except OSError:
            continue  # most distributions have no command
        scripts, inside = [], False
        for line in points.splitlines():
            line = line.strip()
            if line.startswith("["):
                inside = line == "[console_scripts]"
            elif inside and "=" in line and not line.startswith(("#", ";")):
                scripts.append(line.split("=", 1)[0].strip())
        if not scripts:
            continue
        try:
            metadata = (info / "METADATA").read_text(errors="replace")
        except OSError:
            continue
        needs = re.findall(r"(?m)^Requires-Dist:\s*([A-Za-z0-9._-]+)", metadata)
        if any(re.sub(r"[-_.]+", "-", name).lower() == TASK_LIBRARY for name in needs):
            found.update(name for name in scripts if one_name(name) and (folder / name).is_file())
    return sorted(found)


def normal_path(path: object) -> TypeGuard[str]:
    """True for a relative path in its normal form, with ``/``: no empty part, no
    ``.``, no ``..``, no ``\\`` and no NUL. The path of a node is one."""
    if not isinstance(path, str) or not path or path.startswith("/"):
        return False
    if "\\" in path or "\0" in path:
        return False
    return all(part not in ("", ".", "..") for part in path.split("/"))


def started_at(pid: int) -> str | None:
    """When the process started, as a text that is the same each time for one process,
    or None when no process has the id, or only one that has ended. Two processes
    with one id have two start times."""
    if sys.platform.startswith("linux"):
        try:
            text = Path(f"/proc/{pid}/stat").read_text()
        except OSError:
            return None
        # The name of the program is in brackets and can hold a space or a bracket.
        fields = text.rsplit(")", 1)[-1].split()
        if len(fields) < 20 or fields[0] in ("Z", "X"):
            return None
        return fields[19]  # the start time, in ticks since the start of the system
    try:
        done = subprocess.run(
            ["/bin/ps", "-o", "stat=,lstart=", "-p", str(pid)],
            capture_output=True,
            text=True,
            env={"LC_ALL": "C", "PATH": "/bin:/usr/bin"},
            check=False,
        )
    except OSError:
        return None
    words = done.stdout.split(None, 1)
    if done.returncode != 0 or len(words) < 2 or words[0].startswith("Z"):
        return None
    return words[1].strip()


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
        viewer: str | Path | None = None,
    ):
        """``work`` holds one work folder for each dataset. ``environment`` is the
        folder ``bin`` of the default environment: the harness and the system tasks
        start from it, and so does each task package that ``environments`` does not
        name. A cancel asks the processes of a job to end, and kills them after
        ``kill_after`` seconds.

        At most ``max_workers`` jobs run at one time, for every call of ``run``
        together. ``job_time``, ``command_time`` and ``system_time`` are the time
        limits of a job, of a command and of a system task, in seconds; None is no
        limit. The runner ends what passes its limit."""
        self.work_root, self.default = Path(work), Path(environment)
        # The folder ``bin`` of the environment of the viewer, or None.
        self.viewer = Path(viewer) if viewer is not None else None
        self.max_workers, self.kill_after = max_workers, kill_after
        self.job_time, self.command_time, self.system_time = job_time, command_time, system_time
        # The folder ``bin`` of the environment of a task package, by its name and
        # version, or by its name for each version. The runner creates none: someone
        # installed each one before (docs/runner.md, "stores the environment").
        self.environments: dict[tuple[str, str] | str, Path] = {}
        self._todo: queue.SimpleQueue = queue.SimpleQueue()
        self._workers: list[threading.Thread] = []
        self._lock = threading.Lock()
        # One lock for each dataset: its system tasks run one after the other
        # (docs/runner.md), whoever starts them.
        self._system_locks: dict[str, threading.Lock] = {}
        # The server of the files of each dataset that a page looks at: its process,
        # the folder that it serves, the pages that read it, and its address.
        self._serving: dict[str, tuple[subprocess.Popen, str, frozenset[str], str]] = {}
        self._serve_lock = threading.Lock()

    def work(self, dataset: DatasetRecord | str) -> Path:
        name = dataset if isinstance(dataset, str) else dataset.name
        if not one_name(name):
            raise ValueError(f"{name!r} is not a name for the work folder of a dataset")
        return self.work_root / name

    def bin_of(self, task=None) -> Path:
        """The folder ``bin`` of the environment of a task package, or the default
        one. ``task`` names a package and a version."""
        if task is None:
            return self.default
        by_version = self.environments.get((task.package, task.version))
        return by_version or self.environments.get(task.package) or self.default

    def bin_with(self, name: object) -> Path:
        """The first environment whose folder ``bin`` holds a file with this name:
        the default one, then each environment of a task package. The default one
        when none does."""
        for folder in (self.default, *self.environments.values()):
            if one_name(name) and (folder / name).is_file():
                return folder
        return self.default

    def _environment(self, folder: Path) -> dict[str, str]:
        return os.environ | {"PATH": f"{folder}{os.pathsep}{os.environ.get('PATH', '')}"}

    def is_command(self, name: object, task=None) -> TypeGuard[str]:
        """True for the name of a file in the folder ``bin`` of the environment."""
        return one_name(name) and (self.bin_of(task) / name).is_file()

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

    def environment_status(self, packages: Sequence[tuple[str, str]] = ()) -> dict:
        """Where the tasks of each package run, and which environments of this
        machine hold a task package, for a person who manages the packages.

        ``default``: the folder ``bin`` of the default environment. ``packages``:
        for each pair of a name and a version, its folder ``bin``, whether the
        folder exists, and where the choice comes from: ``version`` and ``package``
        for an environment of its own, ``default`` for the default one. ``found``:
        each command that prints the manifest of a task package. An environment of
        the map is of the package of its name (``environment`` is ``own``). In the
        default environment (``default``), the commands are those of each installed
        distribution that needs the task library, see ``task_commands``. The runner
        reads names of files and what the installer wrote about each distribution:
        it starts nothing."""

        def place(folder: Path) -> dict:
            return {"bin": str(folder), "exists": folder.is_dir()}

        answer: dict = {"default": place(self.default), "packages": [], "found": []}
        for package, version in packages:
            if (package, version) in self.environments:
                folder, source = self.environments[(package, version)], "version"
            elif package in self.environments:
                folder, source = self.environments[package], "package"
            else:
                folder, source = self.default, "default"
            answer["packages"].append(
                {"package": package, "version": version, "source": source} | place(folder)
            )
        for key, folder in self.environments.items():
            name = key if isinstance(key, str) else key[0]
            answer["found"].append(
                {
                    "name": name,
                    "command": name if one_name(name) and (folder / name).is_file() else None,
                    "environment": "own",
                }
                | place(folder)
            )
        for name in task_commands(self.default):
            answer["found"].append(
                {"name": name, "command": name, "environment": "default"} | place(self.default)
            )
        return answer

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
        if not (one_name(arguments[0]) and (folder / arguments[0]).is_file()):
            raise CommandFailed(f"{arguments[0]} is not a command of the environment {folder}")
        limit = self.command_time if time_limit is None else time_limit
        limit = None if limit is None or limit < 0 else limit
        try:
            process = subprocess.Popen(
                [str(folder / arguments[0]), *arguments[1:]],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                errors="replace",
                env=self._environment(folder),
                start_new_session=True,  # its own process group, for the time limit
            )
        except OSError as error:
            raise CommandFailed(f"{arguments[0]} cannot start: {error}") from error
        try:
            output, errors = process.communicate(timeout=limit)
        except subprocess.TimeoutExpired:
            self._end_group(process.pid, process)
            process.communicate()
            raise CommandFailed(
                f"{arguments[0]} did not end in {limit:g} s, and the runner ended it"
            ) from None
        except BaseException:
            self._end_group(process.pid, process)
            raise
        if process.returncode != 0:
            raise CommandFailed(_last_lines(errors), process.returncode)
        return output

    # The jobs ---------------------------------------------------------------------

    def job_folder(self, dataset: DatasetRecord | str, job: uuid.UUID | str) -> Path:
        return self.work(dataset) / "jobs" / str(job)

    def result_file(self, dataset: DatasetRecord | str, run, job) -> Path:
        """Where the harness writes the job result of a job."""
        return self.work(dataset) / "results" / str(run) / f"{job}.json"

    @staticmethod
    def _signal(pid: int, number: int) -> bool:
        """Send a signal to the process group of a harness: the harness, its task
        and what the task started. False when the group holds no process."""
        try:
            os.killpg(pid, number)
        except OSError:  # no such group, or only processes that have ended
            return False
        return True

    def _end_group(self, pid: int, process: subprocess.Popen | None = None) -> None:
        """End every process of the group, and return when none is left: a job that
        has ended writes nothing. First SIGTERM, and SIGKILL after ``kill_after``.
        ``process`` is the harness when this runner started it."""
        number, limit = signal.SIGTERM, time.monotonic() + self.kill_after
        while self._signal(pid, number):
            number = 0  # then only ask whether a process is left
            if process is not None:
                process.poll()
            if time.monotonic() > limit:
                self._signal(pid, signal.SIGKILL)
                limit = float("inf")
            time.sleep(0.02)
        if process is not None:
            process.wait()

    # The process of a job, for a runner that starts later -----------------------------

    def _process_file(self, dataset: DatasetRecord | str, job) -> Path:
        return self.job_folder(dataset, job) / "process.json"

    def _write_process(self, dataset, job: Job | ProbeJob, pid: int) -> None:
        """Write what finds the process of the job again, through a rename."""
        record = {"pid": pid, "started": started_at(pid), "run": str(job.run), "time": time.time()}
        file = self._process_file(dataset, job.job)
        temporary = file.with_name(file.name + ".tmp")
        temporary.write_text(json.dumps(record))
        os.replace(temporary, file)

    def _find(self, dataset, job) -> tuple[int | None, dict]:
        """The process group of a job that still holds a process, or None, and the
        record of the process. The id of the harness is the id of its group."""
        try:
            record = json.loads(self._process_file(dataset, job).read_text())
            pid = int(record["pid"])
        except (OSError, ValueError, KeyError, TypeError):
            return None, {}
        if pid <= 1 or not self._signal(pid, 0):
            return None, record
        now = started_at(pid)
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
        if pid is not None and started_at(pid) is not None:
            passed = time.time() - float(record.get("time") or time.time())
            if self.job_time is None or passed <= self.job_time:
                return JobUpdate(job=job, state="running", started=now)
            self._end_group(pid)
            return JobUpdate(job=job, state="failed", ended=datetime.now(UTC), error=self._late())
        if pid is not None:
            self._end_group(pid)  # no harness is left to write the job result
        if self.result_file(dataset, run, job).exists():
            return JobUpdate(job=job, state="done", ended=now)
        return JobUpdate(job=job, state="failed", ended=now, error="the process is gone")

    def cancel(self, dataset: DatasetRecord, run: uuid.UUID, job: uuid.UUID) -> JobUpdate:
        """End the processes of a job, also of one that another runner started, and
        return its end state: ``failed`` with the text ``cancelled``, or the state of
        a job that had ended already."""
        pid, _ = self._find(dataset, job)
        if pid is None:
            return self.state(dataset, run, job)
        self._end_group(pid)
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
            folder.mkdir(parents=True, exist_ok=True)
            (folder / "job.json").write_text(job.model_dump_json(indent=2, by_alias=True))
            environment = self.bin_of(job.task)
            refused = self.refuses(job.command, job.task)
            if refused is not None:
                return update("failed", refused)
            with open(folder / "harness.err", "w") as errors:
                process = subprocess.Popen(
                    [
                        # The harness is of the place, and the task of its package:
                        # the harness finds the command of the task on the path.
                        str(self.default / "fractal-harness"),
                        str(folder / "job.json"),
                        str(self.work(dataset)),
                    ],
                    stdout=subprocess.DEVNULL,
                    stderr=errors,
                    env=self._environment(environment),
                    start_new_session=True,  # its own process group, for the cancel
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
                                self._end_group(process.pid, process)
                                return update("failed", "cancelled")
                            if (
                                self.job_time is not None
                                and time.monotonic() - began > self.job_time
                            ):
                                self._end_group(process.pid, process)
                                return update("failed", self._late())
                finally:
                    # No process of the job is left when the job has its end state,
                    # also when the harness ended and its task did not.
                    self._end_group(process.pid, process)
                    self._process_file(dataset, job.job).unlink(missing_ok=True)
            if code != 0:
                # What the harness printed can hold any byte (R6).
                text = (folder / "harness.err").read_text(errors="replace")
                update("failed", _last_lines(text))
            elif not self.result_file(dataset, job.run, job.job).exists():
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

    # The viewer ---------------------------------------------------------------------

    def open_viewer(self, dataset: DatasetRecord, path: str) -> int:
        """Start napari on one node of a dataset, with the reader of OME-Zarr, and
        return at once with its process id. napari runs on its own: the runner does
        not wait for it, and the user closes it. What it prints goes to
        ``viewer.log`` in the work folder of the dataset. The runner opens no file of
        the dataset: it gives napari the folder of the node."""
        if not normal_path(path):
            raise CommandFailed(f"{path!r} is not the path of a node of the dataset")
        if self.viewer is None or not (self.viewer / "napari").is_file():
            raise CommandFailed(
                "no viewer: install the environment viewer (pixi install -e viewer), "
                "or set FRACTAL_LITE_VIEWER_BIN"
            )
        folder = self.work(dataset)
        folder.mkdir(parents=True, exist_ok=True)
        with (folder / "viewer.log").open("ab") as log:
            process = subprocess.Popen(
                [
                    str(self.viewer / "napari"),
                    "--plugin",
                    "napari-ome-zarr",
                    str(Path(dataset.folder) / path),
                ],
                stdin=subprocess.DEVNULL,
                stdout=log,
                stderr=subprocess.STDOUT,
                env=self._environment(self.viewer),
                start_new_session=True,  # it outlives a stop of the server
            )
        return process.pid

    SERVE_IDLE = 900.0  # seconds with no request after which the file server ends
    SERVE_START = 20.0  # seconds that the runner waits for the file server to be ready

    def serve(self, dataset: DatasetRecord, origins: Sequence[str] = ()) -> str:
        """Give the files of a dataset to a viewer in a page, and return the address
        of the dataset there: ``http://127.0.0.1:<port>/<token>``.

        The runner opens no file of the dataset: it starts the program ``serve`` of
        the system tasks, which is on the side of the disk, with the folder of the
        dataset. One such process runs for a dataset. It answers a read of a file
        to who holds its token, and names only ``origins`` as pages that read an
        answer. It ends by itself after ``SERVE_IDLE`` seconds with no request, and
        when this process is gone. What it prints goes to ``serve/serve.log`` in the
        work folder of the dataset, and its port and its token to ``serve.json``
        there, which only the user reads."""
        wanted = frozenset(origins)
        with self._serve_lock:
            running = self._serving.get(dataset.name)
            if running is not None:
                process, folder, known, address = running
                # The same dataset, each page that asks is known, and it still runs.
                if process.poll() is None and folder == dataset.folder and wanted <= known:
                    return address
                wanted |= known if folder == dataset.folder else frozenset()
                self._stop_serving(dataset.name)
            if not self.is_command("fractal-system-task"):
                raise CommandFailed(
                    f"fractal-system-task is not a command of the environment {self.default}"
                )
            place = self.work(dataset) / "serve"
            place.mkdir(parents=True, exist_ok=True)
            state = place / "serve.json"
            state.unlink(missing_ok=True)
            command = [
                str(self.default / "fractal-system-task"),
                "serve",
                str(dataset.folder),
                str(state),
                "--idle",
                str(self.SERVE_IDLE),
                "--parent",
                str(os.getpid()),
            ]
            for origin in sorted(wanted):
                command += ["--origin", origin]
            with (place / "serve.log").open("ab") as log:
                process = subprocess.Popen(
                    command,
                    stdin=subprocess.DEVNULL,
                    stdout=log,
                    stderr=subprocess.STDOUT,
                    env=self._environment(self.default),
                    start_new_session=True,  # a stop of a run does not reach it
                )
            limit = time.monotonic() + self.SERVE_START
            while not state.is_file():
                if process.poll() is not None or time.monotonic() > limit:
                    process.kill()
                    process.wait()
                    try:
                        said = _last_lines((place / "serve.log").read_text(errors="replace"))
                    except OSError:
                        said = ""
                    raise CommandFailed(f"the server of the files did not start: {said}")
                time.sleep(0.02)
            ready = json.loads(state.read_text())
            address = f"http://127.0.0.1:{int(ready['port'])}/{ready['token']}"
            self._serving[dataset.name] = (process, dataset.folder, wanted, address)
            return address

    def _stop_serving(self, name: str) -> bool:
        running = self._serving.pop(name, None)
        if running is None:
            return False
        process = running[0]
        alive = process.poll() is None
        if alive:
            process.terminate()
            try:
                process.wait(timeout=self.kill_after)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
        return alive

    def stop_serving(self, dataset: DatasetRecord | str) -> bool:
        """End the server of the files of a dataset. False when none runs."""
        name = dataset if isinstance(dataset, str) else dataset.name
        with self._serve_lock:
            return self._stop_serving(name)

    def folders(self, path: str | None = None, hidden: bool = False) -> dict:
        """The folders inside a folder of this machine, for a user who chooses the
        folder of a dataset. With no ``path``: the home folder of the user. The
        runner reads the names and the kinds of the entries, and opens no file.

        The answer holds ``path`` (the folder, absolute), ``parent`` (or None for a
        root), ``home``, ``exists``, ``folder`` (it is a folder), ``dataset`` (it
        holds the document of a dataset), ``entries`` (how many entries it has, the
        hidden ones not counted), ``folders`` (``name``, ``dataset`` and ``zarr`` for
        each folder inside, by name; a hidden one only with ``hidden``), ``more``
        (the folders that the answer leaves out) and ``error`` (why the runner
        cannot read the folder, or None)."""
        if path is not None and not isinstance(path, str):
            raise CommandFailed(f"{path!r} is not the path of a folder")
        start = Path(path) if path else Path.home()
        if not start.is_absolute() or "\0" in str(start) or ".." in start.parts:
            raise CommandFailed(f"{path!r} is not the absolute path of a folder, with no ..")
        answer: dict = {
            "path": str(start),
            "parent": str(start.parent) if start.parent != start else None,
            "home": str(Path.home()),
            "exists": False,
            "folder": False,
            "dataset": False,
            "entries": 0,
            "folders": [],
            "more": 0,
            "error": None,
        }
        found = []
        try:
            with os.scandir(start) as entries:
                answer["exists"] = answer["folder"] = True
                for entry in entries:
                    if entry.name == DATASET_DOCUMENT:
                        answer["dataset"] = True
                    if entry.name.startswith("."):
                        if not hidden:
                            continue
                    else:
                        answer["entries"] += 1
                    try:
                        inside = entry.is_dir()
                    except OSError:
                        inside = False
                    if inside:
                        found.append(entry.name)
        except FileNotFoundError:
            return answer
        except NotADirectoryError:
            return answer | {"exists": True}
        except OSError as error:
            return answer | {"exists": True, "folder": True, "error": error.strerror or str(error)}
        found.sort(key=lambda name: (name.casefold(), name))
        answer["more"] = max(0, len(found) - MAX_FOLDERS)
        answer["folders"] = [
            {
                "name": name,
                "dataset": os.path.lexists(start / name / DATASET_DOCUMENT),
                "zarr": name.endswith(".zarr"),
            }
            for name in found[:MAX_FOLDERS]
        ]
        return answer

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
        size = file.stat().st_size if file.exists() else 0
        begin = max(0, size - self.LOG_PART) if start is None else min(start, size)
        text = b""
        if size > begin:
            with file.open("rb") as handle:
                handle.seek(begin)
                text = handle.read(self.LOG_PART)
        harness = folder / "harness.err"
        return {
            "text": text.decode(errors="replace"),
            "start": begin,
            "end": begin + len(text),
            "size": size,
            "harness": harness.read_text(errors="replace") if harness.exists() else "",
        }

    def log(self, dataset: DatasetRecord | str, job: uuid.UUID | str) -> str:
        """What the task of a job printed."""
        text = ""
        for name in ("log.txt", "harness.err"):
            file = self.job_folder(dataset, job) / name
            if file.exists():
                text += file.read_text(errors="replace")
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
        folder.mkdir(parents=True, exist_ok=True)
        stem = folder / f"{name}-{uuid.uuid4().hex}"
        input_file, result_file = Path(f"{stem}.in.json"), Path(f"{stem}.out.json")
        input_file.write_text(document.model_dump_json(by_alias=True))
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
            return result_file.read_text()
        except CommandFailed as error:
            raise CommandFailed(f"the {name} failed: {error}", error.code) from error
        finally:
            input_file.unlink(missing_ok=True)
            result_file.unlink(missing_ok=True)
