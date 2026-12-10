"""``fractal-system-task folders [<folder>] [--hidden]``: the folders inside a folder of
the place, for a user who chooses the folder of a dataset. No system task of the
specification, and it writes nothing: it prints one JSON object.

It is a program on the side of the disk, as ``serve`` is, so that the application
lists the folders of the place where the dataset is, and the runner only starts it.
A server that assigns the folder of each dataset needs none (issue 31 of
``docs/spec-feedback.md``).

It reads the names and the kinds of the entries, and opens no file. With no folder:
the home folder of the user. The object holds ``path`` (the folder, absolute),
``parent`` (or null for a root), ``home``, ``exists``, ``folder`` (it is a folder),
``dataset`` (it holds the document of a dataset), ``entries`` (how many entries it
has, the hidden ones not counted), ``folders`` (``name``, ``dataset`` and ``zarr``
for each folder inside, by name; a hidden one only with ``--hidden``), ``more`` (the
folders that the answer leaves out) and ``error`` (why the folder cannot be read, or
null).
"""

import json
import os
import sys
from pathlib import Path

from fractal_disk.errors import Refused
from fractal_disk.layout import dataset_documents

MAX_FOLDERS = 2000  # the most folders in one answer

USAGE = "usage: fractal-system-task folders [<folder>] [--hidden]"


def folders(path: str | None = None, hidden: bool = False) -> dict:
    """The answer for one folder; ``Refused`` for a path that is not absolute and
    normal."""
    if path is not None and not isinstance(path, str):
        raise Refused(f"{path!r} is not the path of a folder")
    start = Path(path) if path else Path.home()
    if not start.is_absolute() or "\0" in str(start) or ".." in start.parts:
        raise Refused(f"{path!r} is not the absolute path of a folder, with no ..")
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
    documents = dataset_documents()  # the document of a dataset, in each version
    found = []
    try:
        with os.scandir(start) as entries:
            answer["exists"] = answer["folder"] = True
            for entry in entries:
                if entry.name in documents:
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
            "dataset": any(os.path.lexists(start / name / one) for one in documents),
            "zarr": name.endswith(".zarr"),
        }
        for name in found[:MAX_FOLDERS]
    ]
    return answer


def main(arguments: list[str]) -> None:
    """Print the answer for the folder of the arguments. ``Refused`` for arguments
    that are not these, or a path that is not absolute and normal."""
    hidden = "--hidden" in arguments
    rest = [one for one in arguments if one != "--hidden"]
    if len(rest) > 1 or any(one.startswith("--") for one in rest):
        raise Refused(USAGE)
    print(json.dumps(folders(rest[0] if rest else None, hidden)))
    sys.stdout.flush()
