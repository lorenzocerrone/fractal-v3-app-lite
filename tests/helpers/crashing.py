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
from pathlib import Path

from fractal_app_lite.store import Store
from fractal_disk import files, ledger, v05


class Crash(BaseException):
    """The process is killed here."""


class Points:
    def __init__(self, at: int | None = None):
        self.at, self.count, self.dead, self.names = at, 0, None, []

    def due(self, name: str) -> bool:
        """Count one point. True when the process is killed in it."""
        if self.dead is not None:
            raise Crash(self.dead)
        self.count += 1
        self.names.append(name)
        if self.count == self.at:
            self.dead = name
            return True
        return False

    def hit(self, name: str) -> None:
        if self.due(name):
            raise Crash(name)


@contextlib.contextmanager
def crash_points(points: Points):
    """Count the points of the disk side and of the store while the block runs."""
    real_write, real_ledger = files.write_text, ledger.LedgerWriter.write
    real_remove, real_store = v05.remove_folder, Store._write

    def write_text(file, text, sync=True):
        file = Path(file)
        points.hit(f"write {file.name}")
        if points.due(f"write {file.name}, no rename"):
            file.parent.mkdir(parents=True, exist_ok=True)
            file.with_name(file.name + ".tmp").write_text(text, encoding="utf-8")
            raise Crash(points.dead)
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
            raise Crash(points.dead)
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
            raise Crash(points.dead)
        real_remove(dataset, path)

    def store_write(self):
        points.hit("store")
        return real_store(self)

    files.write_text, ledger.LedgerWriter.write = write_text, ledger_write
    v05.remove_folder, Store._write = remove_folder, store_write
    try:
        yield points
    finally:
        files.write_text, ledger.LedgerWriter.write = real_write, real_ledger
        v05.remove_folder, Store._write = real_remove, real_store
