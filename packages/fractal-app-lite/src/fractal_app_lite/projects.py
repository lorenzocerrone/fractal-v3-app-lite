"""A project: what a user says about one dataset of the application.

The specification says "A dataset has one workflow, and a workflow is for one
dataset" (docs/server.md). So a project is no new record of the server: it is the
dataset record, its workflow and its runs. This module adds what the specification
has no place for: a title and a description for a person, and three times. The name
of the dataset stays its identity, and the name of its work folder.
"""

import re
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field

MAX_NAME = 64
FORMAT = "fractal-lite-project/1"


def _one_line(text: str) -> str:
    text = text.strip()
    if not text:
        raise ValueError("the title of a project is not empty")
    if any(ord(letter) < 32 for letter in text):
        raise ValueError("the title of a project is one line")
    return text


Title = Annotated[str, Field(max_length=120), AfterValidator(_one_line)]
Description = Annotated[str, Field(max_length=10_000)]


class ProjectRecord(BaseModel):
    """What the application stores about a project, beside the dataset record."""

    model_config = ConfigDict(extra="forbid")

    title: Title
    description: Description = ""
    # None for a dataset that an older version of the application registered.
    created: datetime | None = None
    # The last time a user opened the project in the page.
    opened: datetime | None = None
    # The last write of the workflow that changed it.
    edited: datetime | None = None


class PackageRef(BaseModel):
    model_config = ConfigDict(extra="forbid")

    package: str
    version: str


class ProjectFile(BaseModel):
    """A project as a file: what a user says about it, its workflow, and the task
    packages that the workflow names. It holds no data, no folder and no run: a new
    project from the file starts on a folder of its own.

    A file with the ``format`` and a ``workflow`` alone is a project file too."""

    model_config = ConfigDict(extra="forbid")

    format: Literal["fractal-lite-project/1"]
    title: Title | None = None
    description: Description = ""
    ome_zarr_version: str = "0.5"
    workflow: dict[str, Any]
    packages: list[PackageRef] = []


def name_of(title: str) -> str:
    """A name for the dataset of a project with this title: one name of a folder,
    with letters, digits, ``.``, ``_`` and ``-`` only."""
    name = re.sub(r"[^A-Za-z0-9._-]+", "-", title.strip()).strip("-.")[:MAX_NAME].strip("-.")
    return name or "project"


def unique(name: str, taken: set[str]) -> str:
    """The name, or the name with a number when another dataset has it."""
    found, number = name, 1
    while found in taken:
        number += 1
        found = f"{name}-{number}"
    return found
