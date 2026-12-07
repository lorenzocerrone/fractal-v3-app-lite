"""The runner of one place: this machine. See docs/runner.md.

The runner reads no workflow, no step and no record. It starts one process of the
harness for each job, and one process for each system task. It imports neither: it
starts the commands ``fractal-harness`` and ``fractal-system-task`` of the environment
of the place.
"""

import os
import queue
import shlex
import signal
import subprocess
import time
import uuid
from collections.abc import Callable, Iterator, Sequence
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path

from fractal_spec.models.base import Model
from fractal_spec.models.node.db import DatasetRecord
from fractal_spec.models.run.db import JobUpdate
from fractal_spec.models.task.common import Job, ProbeJob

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


def one_name(name: object) -> bool:
    """True for one name of a file or of a folder: not ``.`` or ``..``, and with no
    separator and no control character. A path that is joined with such a name stays
    inside its folder."""
    return (
        isinstance(name, str)
        and name not in ("", ".", "..")
        and not any(letter in "/\\" or ord(letter) < 32 for letter in name)
    )


class LocalRunner:
    def __init__(
        self,
        work: str | Path,
        environment: str | Path,
        max_workers: int = 4,
        kill_after: float = 10.0,
    ):
        """``work`` holds one work folder for each dataset. ``environment`` is the
        folder ``bin`` of the default environment of the task packages. A cancel asks
        the processes of a job to end, and kills them after ``kill_after`` seconds."""
        self.work_root, self.default = Path(work), Path(environment)
        self.max_workers, self.kill_after = max_workers, kill_after
        self.environments: dict[tuple[str, str], Path] = {}  # by package and version

    def work(self, dataset: DatasetRecord | str) -> Path:
        name = dataset if isinstance(dataset, str) else dataset.name
        if not one_name(name):
            raise ValueError(f"{name!r} is not a name for the work folder of a dataset")
        return self.work_root / name

    def bin_of(self, task=None) -> Path:
        if task is None:
            return self.default
        return self.environments.get((task.package, task.version), self.default)

    def _environment(self, folder: Path) -> dict[str, str]:
        return os.environ | {"PATH": f"{folder}{os.pathsep}{os.environ.get('PATH', '')}"}

    def is_command(self, name: object, task=None) -> bool:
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

    def command(self, arguments: Sequence[str], task=None) -> str:
        """Run a command of an environment to its end, and return what it prints.
        The command is the name of a file in the folder ``bin`` of the environment:
        the runner starts no other program."""
        folder = self.bin_of(task)
        if not self.is_command(arguments[0], task):
            raise CommandFailed(f"{arguments[0]} is not a command of the environment {folder}")
        try:
            done = subprocess.run(
                [str(folder / arguments[0]), *arguments[1:]],
                capture_output=True,
                text=True,
                env=self._environment(folder),
                check=False,
            )
        except OSError as error:
            raise CommandFailed(f"{arguments[0]} cannot start: {error}") from error
        if done.returncode != 0:
            raise CommandFailed(_last_lines(done.stderr), done.returncode)
        return done.stdout

    # The jobs ---------------------------------------------------------------------

    def job_folder(self, dataset: DatasetRecord | str, job: uuid.UUID | str) -> Path:
        return self.work(dataset) / "jobs" / str(job)

    @staticmethod
    def _signal(process: subprocess.Popen, number: int) -> bool:
        """Send a signal to the process group of the harness: the harness, its task
        and what the task started. False when the group holds no process."""
        try:
            os.killpg(process.pid, number)
        except OSError:  # no such group, or only processes that have ended
            return False
        return True

    def _end_group(self, process: subprocess.Popen) -> None:
        """End every process of the job, and return when none is left: a job that
        has ended writes nothing. First SIGTERM, and SIGKILL after ``kill_after``."""
        number, limit = signal.SIGTERM, time.monotonic() + self.kill_after
        while self._signal(process, number):
            number = 0  # then only ask whether a process is left
            process.poll()
            if time.monotonic() > limit:
                self._signal(process, signal.SIGKILL)
                limit = float("inf")
            time.sleep(0.02)
        process.wait()

    def _one(self, dataset, job, stop, updates: queue.Queue) -> None:
        def update(state: str, error: str | None = None) -> None:
            updates.put(JobUpdate(job=job.job, state=state, time=datetime.now(UTC), error=error))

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
                        str(environment / "fractal-harness"),
                        str(folder / "job.json"),
                        str(self.work(dataset)),
                    ],
                    stdout=subprocess.DEVNULL,
                    stderr=errors,
                    env=self._environment(environment),
                    start_new_session=True,  # its own process group, for the cancel
                )
                update("running")
                try:
                    while True:
                        try:
                            code = process.wait(timeout=0.1)
                            break
                        except subprocess.TimeoutExpired:
                            if stop():
                                self._end_group(process)
                                return update("failed", "cancelled")
                finally:
                    # No process of the job is left when the job has its end state,
                    # also when the harness ended and its task did not.
                    self._end_group(process)
            if code == 0:
                update("done")
            else:
                update("failed", _last_lines((folder / "harness.err").read_text()))
        except Exception as error:  # a job that cannot start is a failed job
            update("failed", f"{type(error).__name__}: {error}")

    def run(
        self, dataset: DatasetRecord, jobs: Sequence[Job | ProbeJob], stop: Callable[[], bool]
    ) -> Iterator[JobUpdate]:
        """Start each job, and give each job update until every job has ended."""
        updates: queue.Queue = queue.Queue()
        with ThreadPoolExecutor(max_workers=self.max_workers) as pool:
            for job in jobs:
                yield JobUpdate(job=job.job, state="submitted", time=datetime.now(UTC))
                pool.submit(self._one, dataset, job, stop, updates)
            ended = 0
            while ended < len(jobs):
                update = updates.get()
                ended += update.state in ("done", "failed")
                yield update

    def state(self, dataset: DatasetRecord, run: uuid.UUID, job: uuid.UUID) -> JobUpdate:
        """The state of a job whose process this runner no longer holds."""
        now = datetime.now(UTC)
        if (self.work(dataset) / "results" / str(run) / f"{job}.json").exists():
            return JobUpdate(job=job, state="done", time=now)
        return JobUpdate(job=job, state="failed", time=now, error="the process is gone")

    def log(self, dataset: DatasetRecord | str, job: uuid.UUID | str) -> str:
        """What the task of a job printed."""
        text = ""
        for name in ("log.txt", "harness.err"):
            file = self.job_folder(dataset, job) / name
            if file.exists():
                text += file.read_text(errors="replace")
        return text

    # The system tasks -------------------------------------------------------------

    def system_task(self, dataset: DatasetRecord, name: str, document: Model) -> str:
        """Run a system task to its end, and return its result as JSON."""
        folder = self.work(dataset) / "system"
        folder.mkdir(parents=True, exist_ok=True)
        stem = folder / f"{name}-{uuid.uuid4().hex}"
        input_file, result_file = Path(f"{stem}.in.json"), Path(f"{stem}.out.json")
        input_file.write_text(document.model_dump_json(by_alias=True))
        try:
            self.command(
                [
                    "fractal-system-task",
                    name,
                    str(input_file),
                    str(result_file),
                    str(self.work(dataset)),
                ]
            )
            return result_file.read_text()
        except CommandFailed as error:
            raise CommandFailed(f"the {name} failed: {error}", error.code) from error
        finally:
            input_file.unlink(missing_ok=True)
            result_file.unlink(missing_ok=True)
