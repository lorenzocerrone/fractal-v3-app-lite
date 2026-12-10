"""The data service of the application: the files of a dataset, for a viewer in a page.

Of the application only. The server has a data service of its own, standalone, with
its own auth (docs/roadmap.md, phase 4, item 3). A page asks only for an address,
so the interface is ``address`` and ``stop``.

The application opens no file of a dataset: this part starts the program ``serve``
of the system tasks, which is on the side of the disk, with the folder of the
dataset (docs/viewer.md, "Who serves the pixels"). One such process runs for a
dataset. It answers a read of a file to who holds its token, and names only the
origins that it was given as pages that read an answer. It ends by itself after
``IDLE`` seconds with no request, and when the application is gone.
"""

import json
import os
import subprocess
import threading
import time
from collections.abc import Sequence
from pathlib import Path

from fractal_runner_local import LocalPlace, Place, one_name
from fractal_runner_local.place import Process
from fractal_spec.models.node.db import DatasetRecord

from fractal_app_lite.errors import Refused

ERROR_LINES = 8


def _last_lines(text: str) -> str:
    lines = [line for line in text.strip().splitlines() if line.strip()]
    return "\n".join(lines[-ERROR_LINES:]) or "the process ended with an error"


class LocalFiles:
    IDLE = 900.0  # seconds with no request after which the file server ends
    START = 20.0  # seconds to wait for the file server to be ready

    def __init__(
        self,
        work: str | Path,
        environment: str | Path,
        kill_after: float = 10.0,
        place: Place | None = None,
    ):
        """``work`` holds the work folder of each dataset, where the file server
        writes its log (``serve/serve.log``) and its port and token
        (``serve/serve.json``, which only the user reads). ``environment`` is the
        folder ``bin`` that holds ``fractal-system-task``. ``place`` is where the
        program runs: this machine when None. The address is on this machine, at
        the port where the place forwards the port of the program."""
        self.work_root, self.environment = Path(work), Path(environment)
        self.place: Place = place if place is not None else LocalPlace(kill_after)
        self.kill_after = kill_after
        # The server of the files of each dataset that a page looks at: its process,
        # the folder that it serves, the pages that read it, and its address.
        self._serving: dict[str, tuple[Process, str, frozenset[str], str]] = {}
        self._lock = threading.Lock()

    def _place(self, dataset: DatasetRecord) -> Path:
        if not one_name(dataset.name):
            raise ValueError(f"{dataset.name!r} is not a name for the work folder of a dataset")
        return self.work_root / dataset.name / "serve"

    def address(self, dataset: DatasetRecord, origins: Sequence[str] = ()) -> str:
        """Start a server of the files of a dataset, or find the one that runs, and
        return its address, which holds a token: ``http://127.0.0.1:<port>/<token>``.
        A file of the dataset is at ``<address>/<path>``. Only a page of ``origins``
        reads an answer."""
        wanted = frozenset(origins)
        with self._lock:
            running = self._serving.get(dataset.name)
            if running is not None:
                process, folder, known, address = running
                # The same dataset, each page that asks is known, and it still runs.
                if process.poll() is None and folder == dataset.folder and wanted <= known:
                    return address
                wanted |= known if folder == dataset.folder else frozenset()
                self._stop(dataset.name)
            program = self.environment / "fractal-system-task"
            if not self.place.is_file(program):
                raise Refused(
                    f"fractal-system-task is not a command of the environment {self.environment}"
                )
            place = self._place(dataset)
            self.place.mkdir(place)
            state = place / "serve.json"
            self.place.unlink(state)
            command = [
                str(program),
                "serve",
                str(dataset.folder),
                str(state),
                "--idle",
                str(self.IDLE),
                "--parent",
                str(os.getpid()),
            ]
            for origin in sorted(wanted):
                command += ["--origin", origin]
            # Its own group of processes: a stop of a run does not reach it.
            process = self.place.start(command, self.environment, place / "serve.log")
            limit = time.monotonic() + self.START
            while not self.place.is_file(state):
                if process.poll() is not None or time.monotonic() > limit:
                    process.kill()
                    process.wait()
                    try:
                        said = _last_lines(self.place.read_text(place / "serve.log"))
                    except OSError:
                        said = ""
                    raise Refused(f"the server of the files did not start: {said}")
                time.sleep(0.02)
            ready = json.loads(self.place.read_text(state))
            port = self.place.forward(int(ready["port"]))
            address = f"http://127.0.0.1:{port}/{ready['token']}"
            self._serving[dataset.name] = (process, dataset.folder, wanted, address)
            return address

    def _stop(self, name: str) -> bool:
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

    def stop(self, dataset: DatasetRecord | str) -> bool:
        """End the server of the files of a dataset. False when none runs."""
        name = dataset if isinstance(dataset, str) else dataset.name
        with self._lock:
            return self._stop(name)
