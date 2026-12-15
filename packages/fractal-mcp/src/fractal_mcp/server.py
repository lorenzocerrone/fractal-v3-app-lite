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
reasons; set_workflow with the revision you read; save_version before an experiment, and
restore_version to undo it; ask_to_compare when only the person can tell which
result is better; never start a run that the person did not ask for. Create a project
with create_project when the person asks for one. Never remove a project that the
person did not ask to remove, in words; delete_project makes the app forget the
project, and leaves the files of its folder. When the person set "Hands off" on a
project, a write, a restore and a run are refused with the reason, and an edit and a
removal of the project: stop, and tell the person."""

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
        the workflow in numbers, and "hands_off" when the person asked that you do not
        write the workflow, start a run, or edit or remove the project. With no
        dataset: the projects of the app."""
        return tools.describe_dataset(the_app, dataset)

    @tool
    def create_project(
        folder: Annotated[
            str,
            Field(
                description="The absolute path of the folder of the dataset: a new folder "
                "(its parent exists), an empty one, or one that holds a dataset."
            ),
        ],
        title: Annotated[str, Field(description="The title of the project, one line.")],
        description: Annotated[
            str, Field(description="A few words on the project, for the person.")
        ] = "",
        name: Annotated[
            str | None,
            Field(description="The name of the dataset; with none, the app makes it of the title."),
        ] = None,
        check_only: Annotated[
            bool,
            Field(description="Only say what the request would do: nothing is written."),
        ] = False,
    ) -> dict[str, Any]:
        """Create a project on a folder, when the person asks for one. It starts with
        no step: build its workflow with the other tools. The app makes the same
        checks as for a person, and a refusal says each reason. A folder with other
        content is refused: this tool never adopts one, the person does it in the
        page. The answer holds the name of the dataset, which the other tools take."""
        return tools.create_project(the_app, folder, title, description, name, check_only)

    @tool
    def edit_project(
        dataset: Dataset,
        title: Annotated[str | None, Field(description="The new title, one line.")] = None,
        description: Annotated[str | None, Field(description="The new description.")] = None,
    ) -> dict[str, Any]:
        """Change the title or the description of a project: one of the two at least.
        The name of the dataset stays. The page of the person says that you changed
        it. Refused while the person set "Hands off": stop, and tell the person."""
        return tools.edit_project(the_app, dataset, title, description)

    @tool
    def delete_project(dataset: Dataset) -> dict[str, Any]:
        """Remove a project from the app: its workflow, its versions and its runs are
        gone for good. Only when the person asked, in words, to remove this project.
        The folder of the dataset stays, with its files: the answer says its path.
        Refused while a run of the project goes on, and while the person set "Hands
        off": stop, and tell the person."""
        return tools.delete_project(the_app, dataset)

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
        draft before: a write changes what the next run does. Refused while the person
        set "Hands off": stop, and tell the person."""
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
        primary argument of its steps: there is no run of a part. Refused while the
        person set "Hands off": stop, and tell the person."""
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

    @tool
    def save_version(
        dataset: Dataset,
        name: Annotated[str, Field(description="A name for the person, e.g. before the trials.")],
        workflow: Annotated[
            dict | None,
            Field(description="The workflow to keep; with none, the stored one."),
        ] = None,
    ) -> dict[str, Any]:
        """Keep the workflow under a name, with you as its author, to come back to it.
        Save one before an experiment. The answer holds its id."""
        return tools.save_version(the_app, dataset, name, workflow)

    @tool
    def list_versions(dataset: Dataset) -> dict[str, Any]:
        """The versions of the workflow, the newest first: the ones that a person or an
        agent saved, and the copy of each run, each with its id, name, time and
        author."""
        return tools.list_versions(the_app, dataset)

    @tool
    def restore_version(
        dataset: Dataset,
        version: Annotated[str, Field(description="The id of the version: v3, or run-<id>.")],
        revision: Annotated[
            str, Field(description="The revision that get_workflow or set_workflow gave.")
        ],
    ) -> dict[str, Any]:
        """Write the workflow of a version back. A restore is a write: it needs the
        revision you read, it is refused when someone wrote the workflow since, and it
        changes what the next run does. Preview after it. Refused while the person set
        "Hands off": stop, and tell the person."""
        return tools.restore_version(the_app, dataset, version, revision)

    @tool
    def ask_to_compare(
        dataset: Dataset,
        question: Annotated[str, Field(description="The question for the person, in words.")],
        image: Annotated[str, Field(description="The path of the image node.")],
        a: Annotated[str, Field(description="The path of the first label node of the image.")],
        b: Annotated[str, Field(description="The path of the second label node of the image.")],
        a_note: Annotated[str, Field(description="A few words on a, e.g. its threshold.")] = "",
        b_note: Annotated[str, Field(description="A few words on b.")] = "",
    ) -> dict[str, Any]:
        """Ask the person which of two labels of one image is the better one, when no
        number tells them apart: the page shows them side by side, and the person
        chooses. Then wait_for_choice."""
        return tools.ask_to_compare(the_app, dataset, question, image, a, b, a_note, b_note)

    @tool
    def wait_for_choice(
        dataset: Dataset,
        comparison: Annotated[str, Field(description="The id that ask_to_compare gave.")],
        wait: Annotated[
            float,
            Field(
                description="Seconds to wait for the choice, up to 120.",
                ge=0,
                le=tools.MAX_CHOICE_WAIT,
            ),
        ] = tools.MAX_CHOICE_WAIT,
    ) -> dict[str, Any]:
        """The choice of the person on a comparison: "a" or "b", and the chosen node.
        After the wait with no choice, the comparison is "open": ask again."""
        return tools.wait_for_choice(the_app, dataset, comparison, wait)

    return server


def main() -> None:
    create_server().run()


if __name__ == "__main__":
    main()
