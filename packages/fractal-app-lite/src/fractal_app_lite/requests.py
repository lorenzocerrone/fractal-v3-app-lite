"""The bodies of the requests of the API that the specification gives no model for.
A body that is not valid is refused with 422 before the application reads it.

The dataset record and the scan request are models of the specification.
"""

import unicodedata
from typing import Annotated, Any, Literal

from fractal_spec.models.node.common import NodeRef
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator

# The most letters of the name of a version, of the question of a comparison, and
# of the note on one of its two results: a page shows each of them.
MAX_NAME = 120
MAX_QUESTION = 1000
MAX_NOTE = 200


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class DemoRequest(Body):
    """A demo project of the catalogue (``GET /api/demos``). ``rows``, ``columns`` and
    ``fields`` are the plate of the engine test. With no ``name``, the name of the
    entry of the catalogue."""

    project: Literal["cardiomyocytes", "multiplexing", "engine"] = "engine"
    name: str | None = None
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
    names each node that the next run creates, and each node that it clears. With
    ``reasons_of``, the answer also holds the reason of the job that replaces the
    node, with no limit: ``reasons`` stops at a number of jobs. With ``jobs_of``, the
    id of a step, what the next run does with each primary node of the step."""

    workflow: dict[str, Any] | None = None
    new: bool = False
    reasons_of: NodeRef | None = None
    jobs_of: str | None = None


def _a_text(value: str) -> str:
    """A text that the database and an answer can hold. JSON can write half of a
    letter (``\\ud800``, a surrogate with no pair), which is no text: no answer
    could hold it again, and each read of its record would fail."""
    try:
        value.encode()
    except UnicodeEncodeError as error:
        raise ValueError("the text holds half of a letter: it is not valid Unicode") from error
    return value


Text = Annotated[str, AfterValidator(_a_text)]


def _a_name(value: str) -> str:
    """A name as a person types it, with no space around it. It is one line: no
    control character and no end of a line. A space that does not break is a
    letter of it: a keyboard writes one with the option key. A name shows: a mark
    with no width is no name by itself."""
    name = _a_text(value).strip()
    kinds = [unicodedata.category(letter) for letter in name]
    lines = any(kind in ("Cc", "Zl", "Zp") for kind in kinds)
    shows = any(kind[0] not in "CZ" for kind in kinds)
    if not shows or len(name) > MAX_NAME or lines:
        raise ValueError(f"a name is one line of at most {MAX_NAME} letters, and not empty")
    return name


class VersionRequest(Body):
    """A version of the workflow to save under a name: ``workflow``, or with none
    the workflow of the dataset as it is now."""

    name: Annotated[str, AfterValidator(_a_name)]
    workflow: dict[str, Any] | None = None


class Side(Body):
    """One of the two results of a comparison: the path of its label node, and a
    few words on it for the person who compares."""

    node: Text
    note: Annotated[Text, Field(max_length=MAX_NOTE)] = ""


class ComparisonRequest(Body):
    """A question to a person on two results that no number tells apart: ``image``
    is the path of an image node, and ``a`` and ``b`` are two labels of it."""

    question: Annotated[Text, Field(max_length=MAX_QUESTION)]
    image: Text
    a: Side
    b: Side


class ChoiceRequest(Body):
    """Which of the two results of a comparison the person chose."""

    choice: Literal["a", "b"]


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
