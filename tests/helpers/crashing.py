"""The moments where a process can be killed, as points that a test counts.

``Points`` counts each point of an operation. With ``at``, the point with that
number raises ``Crash``: no effect comes after it, as after a kill. A point is before
a write, or in the middle of one: a temporary file with no rename, a part of the
lines of a ledger write with a last line that is cut, a part of a folder removed.

``Crash`` is no ``Exception``: the code under test does not catch it. Code that
runs in a ``finally`` after it gets a ``Crash`` at its next point, so it writes
nothing either.
"""

import contextlib
import os
import shutil
import signal
import threading
from pathlib import Path

from fractal_disk import files, ledger, v05


class Crash(BaseException):
    """The process is killed here."""


class Points:
    """The jobs of a run and its applies are in two threads: one lock counts the
    points of both."""

    def __init__(self, at: int | None = None):
        self.at, self.count, self.dead, self.names = at, 0, None, []
        self._lock = threading.Lock()

    def due(self, name: str) -> bool:
        """Count one point. True when the process is killed in it."""
        with self._lock:
            if self.dead is not None:
                raise Crash(self.dead)
            self.count += 1
            self.names.append(name)
            if self.count == self.at:
                self.dead = name
                return True
            return False

    def die(self) -> None:
        raise Crash(self.dead)

    def hit(self, name: str) -> None:
        if self.due(name):
            self.die()


class KillPoints(Points):
    """The points of a real process: it kills itself, with no code after the point."""

    def die(self) -> None:
        os.kill(os.getpid(), signal.SIGKILL)


@contextlib.contextmanager
def crash_points(points: Points, store: bool = True):
    """Count the points of the disk side while the block runs, and with ``store``
    the points of the store of the application."""
    real_write, real_ledger = files.write_text, ledger.LedgerWriter.write
    real_remove = v05.remove_folder
    if store:
        from fractal_app_lite.store import Store

        real_store = Store._write

    def write_text(file, text, sync=True):
        file = Path(file)
        points.hit(f"write {file.name}")
        if points.due(f"write {file.name}, no rename"):
            file.parent.mkdir(parents=True, exist_ok=True)
            file.with_name(file.name + ".tmp").write_text(text, encoding="utf-8")
            points.die()
        real_write(file, text, sync)

    def ledger_write(self, *lines):
        if not lines:
            return
        points.hit("ledger")
        if points.due("ledger, a part of the lines"):
            # Each line but the last, and the first half of the last one.
            texts = [line.model_dump_json(exclude_none=False) + "\n" for line in lines]
            self.file.parent.mkdir(parents=True, exist_ok=True)
            with open(self.file, "a") as file:
                file.write("".join(texts[:-1]) + texts[-1][: len(texts[-1]) // 2])
            points.die()
        real_ledger(self, *lines)

    def remove_folder(dataset, path):
        points.hit("remove")
        if points.due("remove, a part of the folder"):
            folder = Path(dataset) / v05.safe(Path(dataset), path)
            for found in sorted(folder.rglob("*")) if folder.is_dir() else []:
                if found.is_file():
                    os.unlink(found)
                    break
            else:
                shutil.rmtree(folder, ignore_errors=True)
            points.die()
        real_remove(dataset, path)

    def store_write(self):
        points.hit("store")
        return real_store(self)

    files.write_text, ledger.LedgerWriter.write = write_text, ledger_write
    v05.remove_folder = remove_folder
    if store:
        Store._write = store_write
    try:
        yield points
    finally:
        files.write_text, ledger.LedgerWriter.write = real_write, real_ledger
        v05.remove_folder = real_remove
        if store:
            Store._write = real_store


# A real process ----------------------------------------------------------------------

PLAN = "FRACTAL_CRASH"  # the file of the plan: {"program": ..., "nth": ..., "at": ...}


def arm(program: str) -> None:
    """Called first by a wrapper command of ``tests/test_crash.py``. The plan names a
    program (``harness``, ``apply``, ``delete``, ``clear``), which start of it, and a
    point. That one process kills itself at the point, with SIGKILL. The plan is used
    one time: the process takes its file with a rename."""
    import json
    import uuid

    file = os.environ.get(PLAN)
    if not file or not os.path.exists(file):
        return
    try:
        plan = json.loads(Path(file).read_text())
    except (OSError, ValueError):
        return  # another process took the plan
    if plan["program"] != program:
        return
    starts = Path(file + ".starts")
    starts.mkdir(exist_ok=True)
    (starts / uuid.uuid4().hex).write_text("")
    if len(list(starts.iterdir())) < plan["nth"]:
        return
    try:
        os.rename(file, file + ".used")
    except OSError:
        return
    points = KillPoints(plan["at"])
    crash_points(points, store=False).__enter__()
    if program == "harness":
        import subprocess
        import types

        import fractal_harness

        def run(*arguments, **options):
            points.hit("task start")
            done = subprocess.run(*arguments, **options)
            points.hit("task end")
            return done

        fractal_harness.subprocess = types.SimpleNamespace(
            run=run, STDOUT=subprocess.STDOUT, TimeoutExpired=subprocess.TimeoutExpired
        )
