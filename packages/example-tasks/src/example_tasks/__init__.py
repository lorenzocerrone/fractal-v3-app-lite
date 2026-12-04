"""An example task package for Fractal v3, OME-Zarr 0.5: the five tasks of the running
example of the specification, on synthetic data.

``example-tasks <task> <task input> <task output>`` is the command of each task.
``example-tasks manifest`` prints the manifest, and ``example-tasks make-raw <folder>``
writes raw data for the converter.
"""

import sys

from example_tasks.raw import make_raw
from example_tasks.tasks import package


def main() -> None:
    if sys.argv[1:2] == ["make-raw"]:
        rows, columns, fields = (sys.argv[3:6] + ["AB", "3", "2"][len(sys.argv[3:6]) :])[:3]
        make_raw(sys.argv[2], rows, int(columns), int(fields))
        return
    package.main()


__all__ = ["main", "make_raw", "package"]
