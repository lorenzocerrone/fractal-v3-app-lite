"""The bodies of the requests of the API that the specification gives no model for.
A body that is not valid is refused with 422 before the application reads it.

The dataset record and the scan request are models of the specification.
"""

from typing import Annotated, Any

from fractal_spec.models.node.common import NodeRef
from pydantic import BaseModel, ConfigDict, Field, model_validator


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class DemoRequest(Body):
    name: str = "demo"
    rows: Annotated[str, Field(pattern="^[A-Z]{1,26}$")] = "ABC"
    columns: Annotated[int, Field(ge=1, le=48)] = 4
    fields: Annotated[int, Field(ge=1, le=64)] = 2


class DeleteRequest(Body):
    """The nodes of a delete request. With ``dry`` the answer is the cascade, and
    nothing is deleted."""

    model_config = ConfigDict(extra="forbid")  # a node reference is read from JSON

    nodes: list[NodeRef]
    dry: bool = False


class PreviewRequest(Body):
    """The workflow to preview, or the stored one. With ``new``, the answer also
    names each node that the next run creates, and each node that it clears."""

    workflow: dict[str, Any] | None = None
    new: bool = False


class PackageRequest(Body):
    """A task package: the command that prints its manifest, or the manifest."""

    command: str | None = None
    manifest: dict[str, Any] | None = None

    @model_validator(mode="after")
    def one_of_the_two(self):
        if (self.command is None) == (self.manifest is None):
            raise ValueError("give the command of a task package or its manifest, and not both")
        return self


class ProjectRequest(Body):
    """A new dataset, and so a new project. With no ``name``, the dataset takes one
    from the ``title``. ``adopt``: the folder holds something that is no dataset, and
    the user wants a dataset there. ``dry``: the answer says what the request does
    and why it is refused, and nothing is written. ``project``: a project file; the
    new project starts with its workflow, and with its title and its description
    when the request gives none."""

    name: str | None = None
    title: str | None = None
    description: str = ""
    folder: str
    ome_zarr_version: str
    adopt: bool = False
    dry: bool = False
    project: dict[str, Any] | None = None

    @model_validator(mode="after")
    def a_name_or_a_title(self):
        title = self.title
        if title is None and self.project is not None:
            title = self.project.get("title")
        if self.name is None and not (isinstance(title, str) and title.strip()):
            raise ValueError("give the name of the dataset or the title of the project")
        return self


class ProjectChange(Body):
    """A new title or a new description of a project."""

    title: str | None = None
    description: str | None = None

    @model_validator(mode="after")
    def one_of_the_two(self):
        if self.title is None and self.description is None:
            raise ValueError("give a title or a description")
        return self


class ViewRequest(Body):
    """The node that the viewer opens, by its path."""

    path: str


class FilesRequest(Body):
    """A viewer in the page reads the files of a dataset. ``path``: the node that it
    reads first, which the application checks."""

    path: str | None = None
