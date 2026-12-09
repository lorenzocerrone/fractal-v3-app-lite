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
    workflow: dict[str, Any] | None = None


class PackageRequest(Body):
    """A task package: the command that prints its manifest, or the manifest."""

    command: str | None = None
    manifest: dict[str, Any] | None = None

    @model_validator(mode="after")
    def one_of_the_two(self):
        if (self.command is None) == (self.manifest is None):
            raise ValueError("give the command of a task package or its manifest, and not both")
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
