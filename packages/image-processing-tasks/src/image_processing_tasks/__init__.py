"""Image processing for Fractal v3: minimal forms of tasks of ``fractal-tasks-core``,
written again on ngio, with basic parameters and little handling of edge cases."""

from image_processing_tasks.tasks import package


def main() -> None:
    package.main()


__all__ = ["main", "package"]
