"""A segmentation, a measurement and the table of a plate for Fractal v3, OME-Zarr 0.5, on ngio and
scikit-image.

``basic-analysis-tasks <task> <task input> <task output>`` is the command of each
task, and ``basic-analysis-tasks manifest`` prints the manifest.
"""

from basic_analysis_tasks.tasks import package


def main() -> None:
    package.main()


__all__ = ["main", "package"]
