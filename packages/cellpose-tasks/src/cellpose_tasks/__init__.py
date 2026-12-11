"""A segmentation with Cellpose-SAM for Fractal v3, on ngio."""

from cellpose_tasks.tasks import package


def main() -> None:
    package.main()


__all__ = ["main", "package"]
