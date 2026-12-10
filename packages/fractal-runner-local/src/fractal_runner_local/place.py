"""The place: where the datasets are, and what runs there.

A place starts a program there, sends a signal to a group of processes there, finds
a process there again after a restart, and reads and writes the files of the work
folders there. The runner, and the parts of the application beside it (its
environments, its data service, its desktop), reach the place only through this
interface: so a place that is reached in another way (over SSH, later) needs a new
place and no change to them (docs/roadmap.md, phase 4, item 3, step 2).

``LocalPlace`` is this machine. A port that a program listens on at the place is
reached at ``forward(port)``: on this machine, the port itself.

The place opens no file of a dataset for its callers: they ask for files of the work
folders, and for names and kinds of entries. What a program at the place reads is of
the program.
"""

import os
import signal
import subprocess
import sys
import time
from collections.abc import Sequence
from pathlib import Path
from typing import Protocol


class Process(Protocol):
    """A program that runs at the place: as ``subprocess.Popen`` gives it."""

    pid: int
    returncode: int | None

    def poll(self) -> int | None: ...
    def wait(self, timeout: float | None = None) -> int:
        """Its exit code, or ``subprocess.TimeoutExpired`` after ``timeout``."""
        ...

    def terminate(self) -> None: ...
    def kill(self) -> None: ...


class Place(Protocol):
    # Programs ------------------------------------------------------------------------

    def run(
        self, arguments: Sequence[str], path: Path | None, time_limit: float | None
    ) -> tuple[int, str, str]:
        """Run a program to its end, in its own group of processes, with ``path``
        first on the path, and return its exit code, its output and its error
        output. After ``time_limit`` seconds (None: no limit), or when the caller
        stops, the place ends the whole group and raises ``TimeoutError`` or the
        error of the caller."""
        ...

    def start(
        self,
        arguments: Sequence[str],
        path: Path | None,
        log: Path,
        output: bool = True,
        group: bool = True,
    ) -> Process:
        """Start a program and return at once. What it prints to its error output
        goes to the file ``log``, and its output too when ``output``, else nowhere.
        With ``group`` it has a group of processes of its own, whose id is its id: a
        signal to the group reaches what it starts, and a stop of the caller does
        not reach it."""
        ...

    def signal_group(self, pid: int, number: int) -> bool:
        """Send a signal to a group of processes; 0 only asks whether it holds one.
        False when the group holds no process."""
        ...

    def end_group(self, pid: int, process: Process | None = None) -> None:
        """End every process of a group, and return when none is left: first a
        request to end, then a kill. ``process`` is the first one, when the caller
        started it."""
        ...

    def started_at(self, pid: int) -> str | None:
        """When a process started, as a text that is the same each time for one
        process, or None when no process has the id, or only one that has ended."""
        ...

    def forward(self, port: int) -> int:
        """The port of this machine where a port of the place is reached."""
        ...

    # The files of the work folders, and names and kinds of entries ---------------------

    def is_file(self, path: Path) -> bool: ...
    def is_dir(self, path: Path) -> bool: ...
    def exists(self, path: Path) -> bool: ...
    def size(self, path: Path) -> int:
        """The size of a file, 0 when there is none."""
        ...

    def read_text(self, path: Path) -> str:
        """The text of a file, with each byte that is not UTF-8 replaced."""
        ...

    def read_part(self, path: Path, start: int, size: int) -> bytes: ...
    def write_text(self, path: Path, text: str) -> None:
        """Write a file through a rename: a reader sees the old text or the new."""
        ...

    def mkdir(self, path: Path) -> None:
        """Make a folder and each folder above it that is not there."""
        ...

    def unlink(self, path: Path) -> None:
        """Remove a file; nothing when there is none."""
        ...

    def glob(self, folder: Path, pattern: str) -> list[Path]: ...


def started_at(pid: int) -> str | None:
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


class LocalPlace:
    """This machine."""

    def __init__(self, kill_after: float = 10.0):
        """A time limit asks the group of a program to end, and kills it after
        ``kill_after`` seconds."""
        self.kill_after = kill_after

    @staticmethod
    def _environment(path: Path | None) -> dict[str, str]:
        if path is None:
            return dict(os.environ)
        return os.environ | {"PATH": f"{path}{os.pathsep}{os.environ.get('PATH', '')}"}

    # Programs ------------------------------------------------------------------------

    def run(
        self, arguments: Sequence[str], path: Path | None, time_limit: float | None
    ) -> tuple[int, str, str]:
        process = subprocess.Popen(
            list(arguments),
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            errors="replace",
            env=self._environment(path),
            start_new_session=True,  # its own process group, for the time limit
        )
        try:
            output, errors = process.communicate(timeout=time_limit)
        except subprocess.TimeoutExpired:
            self.end_group(process.pid, process)
            process.communicate()
            raise TimeoutError(time_limit) from None
        except BaseException:
            self.end_group(process.pid, process)
            raise
        return process.returncode, output, errors

    def start(
        self,
        arguments: Sequence[str],
        path: Path | None,
        log: Path,
        output: bool = True,
        group: bool = True,
    ) -> Process:
        with open(log, "ab") as file:
            return subprocess.Popen(
                list(arguments),
                stdin=subprocess.DEVNULL,
                stdout=file if output else subprocess.DEVNULL,
                stderr=file,
                env=self._environment(path),
                start_new_session=group,
            )

    def signal_group(self, pid: int, number: int) -> bool:
        try:
            os.killpg(pid, number)
        except OSError:  # no such group, or only processes that have ended
            return False
        return True

    def end_group(self, pid: int, process: Process | None = None) -> None:
        """SIGTERM, and SIGKILL after ``kill_after``."""

        number, limit = signal.SIGTERM, time.monotonic() + self.kill_after
        while self.signal_group(pid, number):
            number = 0  # then only ask whether a process is left
            if process is not None:
                process.poll()
            if time.monotonic() > limit:
                self.signal_group(pid, signal.SIGKILL)
                limit = float("inf")
            time.sleep(0.02)
        if process is not None:
            process.wait()

    def started_at(self, pid: int) -> str | None:
        return started_at(pid)

    def forward(self, port: int) -> int:
        return port

    # Files ---------------------------------------------------------------------------

    def is_file(self, path: Path) -> bool:
        return Path(path).is_file()

    def is_dir(self, path: Path) -> bool:
        return Path(path).is_dir()

    def exists(self, path: Path) -> bool:
        return Path(path).exists()

    def size(self, path: Path) -> int:
        try:
            return Path(path).stat().st_size
        except FileNotFoundError:
            return 0

    def read_text(self, path: Path) -> str:
        return Path(path).read_text(errors="replace")

    def read_part(self, path: Path, start: int, size: int) -> bytes:
        with open(path, "rb") as handle:
            handle.seek(start)
            return handle.read(size)

    def write_text(self, path: Path, text: str) -> None:
        path = Path(path)
        temporary = path.with_name(path.name + ".tmp")
        temporary.write_text(text)
        os.replace(temporary, path)

    def mkdir(self, path: Path) -> None:
        Path(path).mkdir(parents=True, exist_ok=True)

    def unlink(self, path: Path) -> None:
        Path(path).unlink(missing_ok=True)

    def glob(self, folder: Path, pattern: str) -> list[Path]:
        return sorted(Path(folder).glob(pattern))
