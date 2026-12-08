"""A converter for Yokogawa CellVoyager plates (CV7000, CV8000) for Fractal v3,
OME-Zarr 0.5. The parse of the acquisition is the one of ``fractal-uzh-converters``,
and the write of an image the one of ``ome-zarr-converters-tools``.

``cellvoyager-converter <task> <task input> <task output>`` is the command of each
task, and ``cellvoyager-converter manifest`` prints the manifest.
"""

from cellvoyager_converter.tasks import package


def main() -> None:
    package.main()


__all__ = ["main", "package"]
