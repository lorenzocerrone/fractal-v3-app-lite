"""The environments of the task packages, of the application only.

The runner reads where the environment of a package is (``bin``, ``bins``), and
writes nothing. This part of the application writes that map, and says what the
environments of the place hold, for the page of the task packages. The server has
environments of its own, and gives its runner its own lookup (docs/roadmap.md,
phase 4, item 3). Nothing is installed here yet: each environment exists before the
application starts, or a user installs one while it runs and asks for a reload.
"""

import json
import os
import re
import threading
from collections.abc import Callable, Sequence
from pathlib import Path

from fractal_runner_local import LocalPlace, Place, one_name

from fractal_app_lite.errors import Refused

TASK_LIBRARY = "fractal-task-lib"  # a distribution that needs it is a task package

# The folder ``bin`` of the environment of a task package, by its name and version, or
# by its name for each version.
Map = dict[tuple[str, str] | str, Path]


def task_environments(default: Path) -> dict[str, Path]:
    """The folder ``bin`` of the environment of each task package that has its own,
    by the name of the package. ``FRACTAL_LITE_TASK_ENVS`` is a JSON object from a
    name to a folder. With no variable, and with no ``FRACTAL_LITE_TASKS_BIN``, each
    environment beside the default one (``.pixi/envs/<name>/bin``) whose command with
    its own name is of a task package (``task_commands``) is the environment of the
    package of that name. An environment of a tool with a command of its own name
    (``mcp``) is not."""
    text = os.environ.get("FRACTAL_LITE_TASK_ENVS")
    if text:
        try:
            given = json.loads(text)
            if not isinstance(given, dict):
                raise ValueError("not an object")
            return {str(name): Path(str(folder)) for name, folder in given.items()}
        except ValueError as error:
            raise Refused(f"FRACTAL_LITE_TASK_ENVS is not a JSON object: {error}") from error
    found = {}
    if os.environ.get("FRACTAL_LITE_TASKS_BIN"):
        return found
    if default.name == "bin" and default.parent.parent.name == "envs":
        for folder in sorted(default.parent.parent.iterdir()):
            if folder != default.parent and folder.name in task_commands(folder / "bin"):
                found[folder.name] = folder / "bin"
    return found


def task_commands(folder: Path, place: Place | None = None) -> list[str]:
    """The commands, in the folder ``bin`` of an environment, of each installed
    distribution that needs the task library: such a command prints the manifest of
    a task package. This reads what the installer wrote about each distribution
    (``entry_points.txt`` and ``METADATA``), and starts nothing. A task package that
    is built with no task library is not found: a user names its command."""
    place = place if place is not None else LocalPlace()
    found = set()
    for info in place.glob(folder.parent, "lib/python*/site-packages/*.dist-info"):
        try:
            points = place.read_text(info / "entry_points.txt")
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
            metadata = place.read_text(info / "METADATA")
        except OSError:
            continue
        needs = re.findall(r"(?m)^Requires-Dist:\s*([A-Za-z0-9._-]+)", metadata)
        if any(re.sub(r"[-_.]+", "-", name).lower() == TASK_LIBRARY for name in needs):
            found.update(
                name for name in scripts if one_name(name) and place.is_file(folder / name)
            )
    return sorted(found)


class LocalEnvironments:
    """The environments of the task packages on this machine: the default one, and
    a map from a package to the environment of its own.

    ``read`` gives the map again for a reload, or None when the map was given and
    cannot be read again."""

    def __init__(
        self,
        default: str | Path,
        environments: Map | None = None,
        read: Callable[[], Map] | None = None,
        place: Place | None = None,
    ):
        self.default = Path(default)
        self.place: Place = place if place is not None else LocalPlace()
        self._map: Map = dict(environments or {})
        self._read = read
        self._lock = threading.Lock()

    @classmethod
    def of_place(cls, default: Path, place: Place | None = None) -> "LocalEnvironments":
        """The map of the variables and of the pixi environments beside the default
        one, which a reload reads again."""

        def read() -> Map:
            found: Map = {}
            found.update(task_environments(default))
            return found

        return cls(default, read(), read, place)

    # What the runner reads ---------------------------------------------------------

    def bin(self, package: str, version: str) -> Path | None:
        known = self._map  # one map, also during a reload
        return known.get((package, version)) or known.get(package)

    def bins(self) -> Sequence[Path]:
        return list(self._map.values())

    # What the application does with them -------------------------------------------

    def set(self, key: tuple[str, str] | str, folder: str | Path) -> None:
        """Give a package (``name``, or ``(name, version)``) an environment of its
        own."""
        with self._lock:
            self._map = self._map | {key: Path(folder)}

    @property
    def reloadable(self) -> bool:
        return self._read is not None

    def reload(self) -> None:
        """Read the map again: a user installed an environment while the application
        runs. A job that starts now sees the old map or the new one, never a part of
        each."""
        if self._read is None:
            raise Refused(
                "the application did not choose the environments of this runner, "
                "and cannot read them again"
            )
        found = self._read()
        with self._lock:
            self._map = found

    def status(self, packages: Sequence[tuple[str, str]] = ()) -> dict:
        """Where the tasks of each package run, and which environments of this
        machine hold a task package, for a person who manages the packages.

        ``default``: the folder ``bin`` of the default environment. ``packages``:
        for each pair of a name and a version, its folder ``bin``, whether the
        folder exists, and where the choice comes from: ``version`` and ``package``
        for an environment of its own, ``default`` for the default one. ``found``:
        each command that prints the manifest of a task package. An environment of
        the map is of the package of its name (``environment`` is ``own``). In the
        default environment (``default``), the commands are those of each installed
        distribution that needs the task library, see ``task_commands``. This reads
        names of files and what the installer wrote about each distribution: it
        starts nothing."""
        known = self._map

        def place(folder: Path) -> dict:
            return {"bin": str(folder), "exists": self.place.is_dir(folder)}

        answer: dict = {"default": place(self.default), "packages": [], "found": []}
        for package, version in packages:
            if (package, version) in known:
                folder, source = known[(package, version)], "version"
            elif package in known:
                folder, source = known[package], "package"
            else:
                folder, source = self.default, "default"
            answer["packages"].append(
                {"package": package, "version": version, "source": source} | place(folder)
            )
        for key, folder in known.items():
            name = key if isinstance(key, str) else key[0]
            answer["found"].append(
                {
                    "name": name,
                    "command": name
                    if one_name(name) and self.place.is_file(folder / name)
                    else None,
                    "environment": "own",
                }
                | place(folder)
            )
        for name in task_commands(self.default, self.place):
            answer["found"].append(
                {"name": name, "command": name, "environment": "default"} | place(self.default)
            )
        return answer
