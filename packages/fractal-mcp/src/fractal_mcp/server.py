"""The MCP server of the app: the tools of an agent over the HTTP API (C1 of
docs/demo-plan.md). Claude Code starts it from ``.mcp.json``, on stdio; the app runs
apart. Each tool is a function of ``tools.py``; a request that the app refuses is a
tool error with the text of the app, which the agent reads.
"""

from collections.abc import Callable
from functools import wraps
from typing import Annotated, Any

from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from pydantic import Field

from fractal_mcp import tools
from fractal_mcp.client import App, AppError

INSTRUCTIONS = """\
The tools of fractal-app-lite, a local app that runs image analysis workflows on an
OME-Zarr dataset. A person uses the same app in a browser: what you write shows in
their page, with your name. Read the skill fractal-workflow before you change a
workflow. In short: describe_dataset, then list_tasks and describe_task; get_workflow
gives the workflow and its revision; preview a draft after each change, and read its
reasons; set_workflow with the revision you read; never start a run that the person
did not ask for."""

Dataset = Annotated[str, Field(description="The name of the dataset (of the project).")]


def create_server(app: App | None = None) -> MCPServer:
    the_app = app or App()
    server = MCPServer("fractal", instructions=INSTRUCTIONS)

    def tool(function: Callable[..., dict]) -> Callable[..., dict]:
        """A tool: a refusal of the app is a tool error with its text."""

        @wraps(function)
        def call(*args: Any, **kwargs: Any) -> dict[str, Any]:
            try:
                return function(*args, **kwargs)
            except AppError as error:
                raise ToolError(str(error)) from None

        return server.tool(structured_output=True)(call)

    @tool
    def describe_dataset(
        dataset: Annotated[
            str | None, Field(description="The dataset; with none, the list of the projects.")
        ] = None,
    ) -> dict[str, Any]:
        """The dataset: how many nodes of each type, the plate (rows, columns, wells,
        images per well), the names of its labels and tables, what each step made, and
        the workflow in numbers. With no dataset: the projects of the app."""
        return tools.describe_dataset(the_app, dataset)

    @tool
    def list_tasks() -> dict[str, Any]:
        """The registered task packages and their tasks: what each one does, what it
        takes as its primary argument, and its outputs. A task with no primary argument
        is a scan."""
        return tools.list_tasks(the_app)

    @tool
    def describe_task(
        name: Annotated[str, Field(description="The name of the task.")],
        package: Annotated[
            str | None, Field(description="The package, when two packages have the name.")
        ] = None,
        version: Annotated[str | None, Field(description="The version of the package.")] = None,
    ) -> dict[str, Any]:
        """One task: the reference that a step names in "task", its description, its
        primary and secondary arguments (with the default binding of each), its
        outputs, and the JSON Schema of its parameters."""
        return tools.describe_task(the_app, name, package, version)

    @tool
    def get_workflow(dataset: Dataset) -> dict[str, Any]:
        """The workflow of the dataset as the specification has it (scans and steps),
        with its revision. Keep the revision: set_workflow needs it."""
        return tools.get_workflow(the_app, dataset)

    @tool
    def set_workflow(
        dataset: Dataset,
        workflow: Annotated[
            dict, Field(description="The whole workflow: {scans: [...], steps: [...]}.")
        ],
        revision: Annotated[
            str, Field(description="The revision that get_workflow or set_workflow gave.")
        ],
    ) -> dict[str, Any]:
        """Store the whole workflow. Refused, and nothing stored, when someone else
        wrote it since the revision: read it again, and make the change on it. The
        answer holds the new revision, and the check of the workflow. Preview the
        draft before: a write changes what the next run does."""
        return tools.set_workflow(the_app, dataset, workflow, revision)

    @tool
    def preview(
        dataset: Dataset,
        workflow: Annotated[
            dict | None,
            Field(description="A draft of the whole workflow; with none, the stored one."),
        ] = None,
    ) -> dict[str, Any]:
        """What the next run of the workflow (or of a draft) does, in seconds and with
        no change to any data: the jobs of each step now and the ones that wait for
        them, the nodes it creates, creates again and deletes, and each blocked or
        refused candidate with its reason. "summary" says it in one sentence."""
        return tools.preview(the_app, dataset, workflow)

    @tool
    def run(dataset: Dataset) -> dict[str, Any]:
        """Start a run of the stored workflow, on the whole dataset. Only when the
        person asked for it. A run of a part is a workflow with a "where" on the
        primary argument of its steps: there is no run of a part."""
        return tools.run(the_app, dataset)

    @tool
    def run_status(
        run: Annotated[str | None, Field(description="The id of the run.")] = None,
        dataset: Annotated[
            str | None, Field(description="With no run: the last run of this dataset.")
        ] = None,
        wait: Annotated[
            float,
            Field(description="Seconds to wait for the end of an active run, up to 60."),
        ] = 0,
    ) -> dict[str, Any]:
        """A run: its state, its jobs by step and by state, and the error of each
        failed job."""
        return tools.run_status(the_app, run, dataset, wait)

    return server


def main() -> None:
    create_server().run()


if __name__ == "__main__":
    main()
