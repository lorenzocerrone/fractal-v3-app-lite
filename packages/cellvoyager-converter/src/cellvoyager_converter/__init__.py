"""A converter for Yokogawa CellVoyager plates (CV7000, CV8000) for Fractal v3,
OME-Zarr 0.5. The parse of the acquisition is the one of ``fractal-uzh-converters``,
and the write of an image the one of ``ome-zarr-converters-tools``.

``cellvoyager-converter <task> <task input> <task output>`` is the command of each
task, ``cellvoyager-converter manifest`` prints the manifest, and
``cellvoyager-converter make-sample <folder> [rows] [columns] [fields]`` writes a small
acquisition made from the sample image of ngio (``cellvoyager_converter.sample``).
``cellvoyager-converter make-cycles <folder> [rows] [columns] [fields]`` writes the same
plate imaged two times, the second cycle moved by a known shift.
"""

import sys

from cellvoyager_converter.tasks import package


def main() -> None:
    if sys.argv[1:2] == ["make-sample"]:
        from cellvoyager_converter.sample import make_sample

        rows, columns, fields = (sys.argv[3:6] + ["BC", "4", "4"][len(sys.argv[3:6]) :])[:3]
        print(make_sample(sys.argv[2], rows, int(columns), int(fields)))
        return
    if sys.argv[1:2] == ["make-cycles"]:
        from cellvoyager_converter.sample import make_cycles

        rows, columns, fields = (sys.argv[3:6] + ["BC", "4", "2"][len(sys.argv[3:6]) :])[:3]
        print(make_cycles(sys.argv[2], rows, int(columns), int(fields)))
        return
    package.main()


__all__ = ["main", "package"]
