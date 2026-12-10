"""The layout of a dataset on disk, for each version of OME-Zarr that the disk side
reads: one interface, and one module for each version behind it.

The harness, the system tasks and the task library take the layout of the version
that their input names (``layout_of``), and call it; none of them names a version.
Only 0.5 is here. OME-Zarr 1.x is a second module with the same functions, and one
more entry in ``LAYOUTS`` (docs/roadmap.md, phase 4, item 1). The review found no
assumption of 0.5 in the hash, the predictor or the engine.
"""

from collections.abc import Iterator
from pathlib import Path
from typing import Protocol

from fractal_disk import v05
from fractal_disk.errors import Refused


class Layout(Protocol):
    """What the disk side does with a dataset of one version. Each path is relative
    to the dataset folder, ``.`` for the dataset; each role is ``dataset``,
    ``plate``, ``well``, ``image``, ``label`` or ``table``."""

    VERSION: str
    DATASET_DOCUMENT: str  # the name of the document of a dataset, in its folder
    ROLE_OF: dict[str, str]  # the role of the node of each type of changeset
    HOLDS: dict[str, tuple[str, ...]]  # the roles that a node of a role can hold
    LISTED_BY: dict[str, str]  # the role of the node that lists a node of a role

    # Paths.
    def safe(self, dataset: Path, path: str) -> str:
        """The normal form of the path of a node, inside the dataset, or
        ``ValueError``."""
        ...

    def node_above(self, dataset: Path, path: str) -> str | None: ...

    # Documents.
    def read_dataset_document(self, dataset: Path) -> dict | None: ...
    def write_dataset_document(self, dataset: Path, name: str) -> None: ...
    def read_attributes(self, dataset: Path, path: str) -> dict | None: ...
    def read_block(self, dataset: Path, path: str) -> dict | None: ...
    def write_block(self, dataset: Path, path: str, block: dict | None) -> None: ...
    def is_node_document(self, attributes: dict) -> bool: ...
    def remove_folder(self, dataset: Path, path: str) -> None: ...

    # Lists.
    def list_problem(
        self, dataset: Path, role: str, parent_role: str, parent: str
    ) -> str | None: ...
    def check_rule(
        self, dataset: Path, role: str, parent_role: str, parent: str, path: str, name: str
    ) -> str | None: ...
    def list_node(
        self,
        dataset: Path,
        role: str,
        parent_role: str,
        parent: str,
        path: str,
        name: str,
        values: dict | None = None,
    ) -> None: ...
    def unlist_node(
        self, dataset: Path, role: str, parent_role: str, parent: str, path: str, name: str
    ) -> None: ...
    def unlist_path(self, dataset: Path, path: str) -> None: ...
    def listed_in(self, dataset: Path, role: str, path: str) -> Iterator[tuple[str, str, str]]: ...
    def is_listed(self, dataset: Path, role: str, parent: str, path: str) -> bool: ...
    def unlisted(self, dataset: Path, listed: set[str]) -> list[str]: ...


LAYOUTS: dict[str, Layout] = {"0.5": v05}


def layout_of(version: str, what: str = "disk side") -> Layout:
    """The layout of a version, or ``Refused`` before any write: ``what`` names the
    program for the text (S5 of docs/bugs.md)."""
    layout = LAYOUTS.get(version)
    if layout is None:
        known = ", ".join(LAYOUTS)
        raise Refused(f"this {what} is for OME-Zarr {known}, not {version}")
    return layout


def layout_of_folder(dataset: Path) -> Layout | None:
    """The layout of the dataset in a folder, by the document that it holds, or None
    when it holds the document of no version."""
    for layout in LAYOUTS.values():
        if (Path(dataset) / layout.DATASET_DOCUMENT).is_file():
            return layout
    return None


def dataset_documents() -> frozenset[str]:
    """The name of the document of a dataset, in each version."""
    return frozenset(layout.DATASET_DOCUMENT for layout in LAYOUTS.values())
