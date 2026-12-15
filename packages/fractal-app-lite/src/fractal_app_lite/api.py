"""The HTTP API of the application, and the UI as static files, on one port.

The routes are the requests of docs/server.md. A refused request answers 422 with
the reason as a text, and 409 when the reason is that the dataset is busy now, or
that the person set "Hands off" on it. A body or a path that is not valid answers 422
too, before the application reads it.

Each request passes the guard first, see ``guard.py``: 403 for a request of another
page, 401 for a change with no token.

The workflow of a dataset has a revision, which each answer of ``/workflow`` holds as
its ``ETag``. A write with ``If-Match`` is refused with 409 when another request wrote
the workflow since that revision. A request of an agent says its name in
``X-Fractal-Author``, see ``authors.py``. While the person set "Hands off" on a
dataset, the writes of the workflow and the runs of an agent are refused, and its
edit and its removal of the project, see ``Application.set_hands_off``.

A workflow has versions: the ones that a person or an agent saved under a name, and
the copy that each run holds. To restore one is to write its workflow. A comparison
asks a person which of two labels of one image is the better one; the one that asks
waits for the choice with ``?wait=``.
"""

import asyncio
import os
import time
import uuid
from pathlib import Path
from typing import Annotated, Literal

from fastapi import Body, FastAPI, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fractal_engine.plan import StepJob
from fractal_predictor import readable_names
from fractal_spec.models.run.common import ScanRequest
from pydantic import StrictBool, ValidationError

from fractal_app_lite import authors, demo
from fractal_app_lite.application import Application, Busy, Refused, reasons_of
from fractal_app_lite.errors import HandsOff, Stale
from fractal_app_lite.guard import Guard, new_token
from fractal_app_lite.requests import (
    ChoiceRequest,
    ComparisonRequest,
    DeleteRequest,
    DemoRequest,
    FilesRequest,
    PackageRequest,
    PreviewRequest,
    ProjectChange,
    ProjectRequest,
    VersionRequest,
    ViewRequest,
)

# The websocket of a dataset looks for new events this often, in seconds; a message
# with more jobs than this tells the page to read everything again.
EVENTS_EVERY = 0.2
MAX_JOBS_IN_A_MESSAGE = 500
# The runs of a dataset come in pages of this size, and at most the second number.
RUNS_PAGE = 50
MAX_RUNS_PAGE = 1000
# A request waits at most so many seconds for the choice of a comparison, and looks
# for it this often.
MAX_WAIT = 25.0
CHOICE_EVERY = 0.2


def _json(model, **options):
    return model.model_dump(mode="json", by_alias=True, **options)


def _step_job(job: StepJob) -> dict:
    """What the next run does with one primary node of a step: a node, its outcome,
    and for ``blocked`` and ``refused`` the text of why."""
    found = {"primary": {"path": job.primary.path, "id": job.primary.id}, "outcome": job.outcome}
    return found | ({"text": job.text} if job.text is not None else {})


def etag(revision: int | str) -> str:
    """The revision of a workflow as the header ``ETag`` holds it."""
    return f'"{revision}"'


def revisions_of(value: str | None) -> set[str] | None:
    """The revisions that the header ``If-Match`` of a write names: each one as an
    ``ETag`` gave it, or with no quotes. None when the write is on any revision: the
    request has no such header, or the header is ``*``. A tag that something on the
    way marked as weak (``W/"7"``) names the same revision: the server gives each
    revision one tag."""
    if value is None:
        return None
    names = {part.strip().removeprefix("W/").strip('"') for part in value.split(",")}
    return None if "*" in names else names


def author_of(request: Request) -> str | None:
    """The name of the agent that sends the request, or None for a person."""
    return authors.agent_name(request.headers.get(authors.HEADER))


def ui_folder() -> Path:
    if os.environ.get("FRACTAL_LITE_UI"):
        return Path(os.environ["FRACTAL_LITE_UI"])
    return Path(__file__).resolve().parents[2] / "ui" / "build"


def explorer_folder() -> Path:
    """The build of the explorer of feature tables (``packages/fractal-explorer``), which
    the app serves under ``/explorer/``: on the origin of the app, the data service of
    a dataset answers it."""
    if os.environ.get("FRACTAL_LITE_EXPLORER"):
        return Path(os.environ["FRACTAL_LITE_EXPLORER"])
    return Path(__file__).resolve().parents[3] / "fractal-explorer" / "dist"


def create_app(application: Application | None = None) -> FastAPI:
    core = application or Application()
    api = FastAPI(title="Fractal v3 app lite")
    api.state.application = core
    api.state.token = new_token(core.home)
    api.add_middleware(Guard, token=api.state.token)

    @api.exception_handler(Refused)
    async def refused(_, error: Refused):
        code = 409 if isinstance(error, (Busy, HandsOff)) else 422
        return JSONResponse({"detail": str(error), "reasons": error.reasons}, status_code=code)

    @api.exception_handler(Stale)
    async def stale(_, error: Stale):
        """A write on a revision of the workflow that is not the last one. The answer
        holds the last one, in ``revision`` and as the ``ETag``: the sender reads the
        workflow again."""
        revision = str(error.revision)
        return JSONResponse(
            {"detail": str(error), "reasons": error.reasons, "revision": revision},
            status_code=409,
            headers={"etag": etag(revision)},
        )

    @api.exception_handler(RequestValidationError)
    async def not_valid(_, error: RequestValidationError):
        parts = [
            f"{'.'.join(str(part) for part in one['loc'])}: {one['msg']}"
            for one in error.errors()[:5]
        ]
        return JSONResponse({"detail": "; ".join(parts), "reasons": parts}, status_code=422)

    @api.exception_handler(ValidationError)
    async def not_a_model(_, error: ValidationError):
        return JSONResponse({"detail": reasons_of(error)}, status_code=422)

    @api.exception_handler(KeyError)
    async def missing(_, error: KeyError):
        return JSONResponse({"detail": str(error.args[0])}, status_code=404)

    @api.get("/api/session")
    def session():
        """The token of this start, for the page of the application. The guard gives
        it to no page of another origin."""
        return JSONResponse({"token": api.state.token}, headers={"cache-control": "no-store"})

    @api.get("/api/health")
    def health():
        return {"status": "ok", "home": str(core.home)}

    # The datasets -----------------------------------------------------------------

    NO_NODES = {"total": 0, "no_data": 0, "by_type": {}}

    def summary(record, counts: dict | None = None, registered: set | None = None) -> dict:
        """A dataset as the page lists it: its record, its project, the size of its
        workflow and of its nodes, its last run, and whether the person set "Hands
        off" on it."""
        name = record.name
        runs = core.store.runs(name, limit=1)
        counts = core.store.node_counts(name) if counts is None else counts
        return _json(record) | {
            "busy": core.busy(name),
            "hands_off": core.hands_off(name),
            "colours": core.colours(name),
            "changes": core.events.last(name),
            "last_run": _run(runs[0], workflow=False) if runs else None,
            "project": _json(core.store.project(name)),
            "workflow": core.workflow_summary(name, registered),
            "nodes": counts.get(name, NO_NODES),
        }

    @api.get("/api/datasets")
    def datasets():
        counts, registered = core.store.node_counts(), core.store.packages()
        return [summary(record, counts, registered) for record in core.store.datasets()]

    @api.post("/api/datasets")
    def register_dataset(body: ProjectRequest, request: Request):
        """A new dataset in a folder, and so a new project. With ``dry``, what the
        request does and why it is refused. The ``dry`` of an agent, which sends
        the whole request at once, also holds the reason of a title or a description
        that the request is refused for: see ``Application.plan_project``. The one
        of the page, sent while the person types, is as it was."""
        title, description, workflow, warnings = body.title, body.description, None, []
        if body.project is not None:
            file, warnings = core.project_file(body.project, body.ome_zarr_version)
            title, description = title or file.title, description or file.description
            workflow = file.workflow
        if body.dry and author_of(request) is not None:
            plan = core.plan_project(
                body.name, body.folder, body.ome_zarr_version, title, description, body.adopt
            )
            return plan | {"warnings": warnings}
        if body.dry:
            plan = core.plan_dataset(
                body.name, body.folder, body.ome_zarr_version, title, body.adopt
            )
            return plan | {"warnings": warnings}
        record = core.register_dataset(
            body.name,
            body.folder,
            body.ome_zarr_version,
            title=title,
            description=description,
            adopt=body.adopt,
            workflow=workflow,
        )
        return summary(record) | {"warnings": warnings}

    @api.get("/api/fs")
    def folders(path: str | None = None, hidden: bool = False):
        """The folders inside a folder of the place, for a user who chooses the
        folder of a dataset: the program ``fractal-system-task folders``, which the
        runner starts. With no ``path``: the home folder."""
        return core.folders(path, hidden)

    @api.get("/api/datasets/{dataset}")
    def dataset(dataset: str):
        return summary(core.store.dataset(dataset))

    @api.patch("/api/datasets/{dataset}")
    def change_project(dataset: str, request: Request, body: ProjectChange):
        """A new title or a new description of the project. The name stays. The edit
        of an agent is refused with 409 while the person set "Hands off"; otherwise
        the pages that follow the dataset hear it as the action ``project``."""
        record = core.store.dataset(dataset)
        core.change_project(dataset, body.title, body.description, author=author_of(request))
        return summary(record)

    @api.post("/api/datasets/{dataset}/open")
    def open_project(dataset: str):
        """A user opened the project in the page."""
        core.open_project(dataset)
        return summary(core.store.dataset(dataset))

    @api.put("/api/datasets/{dataset}/hands-off")
    def hands_off(dataset: str, request: Request, on: Annotated[StrictBool, Body(embed=True)]):
        """Set "Hands off" on or off: the body is ``{"on": true}``. Only a person sets
        it: the request of an agent is refused. The pages that follow the dataset hear
        it in ``hands_off`` of the events."""
        return {"hands_off": core.set_hands_off(dataset, on, author=author_of(request))}

    @api.put("/api/datasets/{dataset}/colours")
    def colour(
        dataset: str,
        id: Annotated[str, Body(embed=True)],
        colour: Annotated[str | None, Body(embed=True)] = None,
    ):
        """Pick the colour of a step or a scan: the body is ``{"id": "segment",
        "colour": "ochre"}``, and ``"colour": null`` for no colour of its own. The
        answer is the colours of the dataset, by id. The pages that follow the
        dataset hear it in ``colours`` of the events."""
        return {"colours": core.set_colour(dataset, id, colour)}

    @api.get("/api/datasets/{dataset}/export")
    def export_project(dataset: str):
        """The project as a file, to keep or to start another project from."""
        name = f"{dataset}.fractal-project.json".replace('"', "")
        headers = {"content-disposition": f'attachment; filename="{name}"'}
        return JSONResponse(core.export_project(dataset), headers=headers)

    @api.delete("/api/datasets/{dataset}")
    def forget(dataset: str, request: Request):
        """Forget the dataset, and so remove its project. Its folder stays. The
        removal of an agent is refused with 409 while the person set "Hands off"."""
        core.store.dataset(dataset)
        core.forget_dataset(dataset, author=author_of(request))
        return {"forgotten": dataset}

    @api.post("/api/datasets/{dataset}/sync")
    def sync(dataset: str):
        result = core.sync(dataset)
        return {
            "records": len(result.records),
            "missing": _json(result)["missing"],
            "unlisted": list(result.unlisted),
        }

    @api.get("/api/datasets/{dataset}/nodes")
    def nodes(dataset: str):
        core.store.dataset(dataset)
        try:
            owners = core.analysis(dataset).owners()
        except Refused:
            owners = {}
        return [
            _json(record) | {"owner": owners.get((record.path, record.id))}
            for record in core.store.node_records(dataset)
        ]

    @api.get("/api/datasets/{dataset}/nodes/runs")
    def node_runs(dataset: str, path: str, id: str | None = None):
        """The runs that made a node, the newest first, each with its jobs of the step
        that made the node on the same primary node: see ``Store.node_runs``.
        ``in_workflow`` says whether the workflow now has a step of the id ``step``:
        when not, the step was renamed or removed after the run. It is None when
        ``step`` is: a node that no step made. ``other_ids`` names
        the runs that most likely ran the step under another id, which ``runs`` does
        not hold."""
        core.store.dataset(dataset)
        found = core.store.node_runs(dataset, path, id)
        steps = core.store.workflow(dataset).get("steps", [])
        runs = [
            one
            | {
                "author": authors.author(one["author"]),
                "jobs": [_json(job, exclude={"to_apply"}) for job in one["jobs"]],
            }
            for one in found["runs"]
        ]
        in_workflow = any(
            isinstance(step, dict) and step.get("id") == found["step"] for step in steps
        )
        return found | {
            "node": {"path": path, "id": id or None},
            "in_workflow": in_workflow if found["step"] is not None else None,
            "runs": runs,
        }

    @api.post("/api/datasets/{dataset}/view")
    def view(dataset: str, body: ViewRequest):
        """Open a node in napari, on the machine of the application."""
        return core.view(dataset, body.path)

    @api.post("/api/datasets/{dataset}/files")
    def files(dataset: str, request: Request, body: FilesRequest | None = None):
        """Where a viewer in the page reads the files of the dataset: the address of
        a read-only server that the data service starts, with a token. The page that asks
        is the one that reads its answers: the guard checked its origin."""
        origin = request.headers.get("origin")
        return core.files(dataset, [origin] if origin else [], body.path if body else None)

    @api.delete("/api/datasets/{dataset}/files")
    def stop_files(dataset: str):
        return core.stop_files(dataset)

    @api.post("/api/datasets/{dataset}/delete")
    def delete(dataset: str, body: DeleteRequest):
        core.store.dataset(dataset)
        if body.dry:
            return {"nodes": [_json(ref) for ref in core.nodes_to_delete(dataset, body.nodes)]}
        return _json(core.delete_nodes(dataset, body.nodes))

    # The task packages ------------------------------------------------------------

    @api.get("/api/packages")
    def packages():
        return [_json(manifest, exclude_none=True) for manifest in core.store.manifests()]

    @api.post("/api/packages")
    def register_package(body: dict = Body(...)):
        """The body is ``{"command": ...}``, ``{"manifest": ...}`` or a manifest."""
        if "command" in body or "manifest" in body:
            request = PackageRequest.model_validate(body)
        else:
            request = PackageRequest(manifest=body)
        if request.manifest is not None:
            return _json(core.register_manifest(request.manifest), exclude_none=True)
        return _json(core.register_command(request.command or ""), exclude_none=True)

    @api.get("/api/packages/status")
    def packages_status():
        """The environment of each registered package, the environments that hold a
        package with no manifest, and the packages that a workflow misses."""
        return core.packages_status()

    @api.post("/api/packages/reload")
    def reload_packages():
        """Read again which environment each task package has."""
        return core.reload_environments()

    @api.delete("/api/packages/{package}/{version}")
    def unregister_package(package: str, version: str, force: bool = False):
        """Remove a task package from the application; its environment stays. With
        no ``force``, refused while the workflow of a project names it."""
        return core.unregister_package(package, version, force)

    # The workflow, the preview and the selection counts ---------------------------

    @api.get("/api/datasets/{dataset}/workflow")
    def workflow(dataset: str):
        """The workflow as it is stored, with its revision as the ``ETag``. A browser
        asks again each time: the page never reads an old workflow from its cache."""
        core.store.dataset(dataset)
        flow, revision = core.store.workflow_revision(dataset)
        return JSONResponse(flow, headers={"etag": etag(revision), "cache-control": "no-cache"})

    @api.put("/api/datasets/{dataset}/workflow")
    def write_workflow(dataset: str, request: Request, body: dict = Body(...)):
        """Store the workflow. With ``If-Match``, only when the revision that it names
        is the last one: otherwise the answer is 409, see ``stale``, and nothing is
        stored. A write with no ``If-Match`` is on any revision. The answer holds the
        revision after the write as its ``ETag``."""
        revision = core.write_workflow(
            dataset,
            body,
            author=author_of(request),
            expect=revisions_of(request.headers.get("if-match")),
        )
        return JSONResponse({"check": core.check(dataset, body)}, headers={"etag": etag(revision)})

    def previewed(found, draft: bool) -> dict:
        """The numbers of a preview, for the pages that follow what an agent does:
        the jobs of every step, as the page counts them for the run button."""
        totals = {
            name: sum(getattr(step, name) for step in found.steps)
            for name in ("jobs", "waiting", "blocked", "refused")
        }
        return {"draft": draft} | totals

    @api.post("/api/datasets/{dataset}/preview")
    def preview(dataset: str, request: Request, body: PreviewRequest | None = None):
        """The preview and the selection counts of the workflow, or of a draft that the
        body holds. With ``new``, what the next run does to the nodes and the reason
        of each of its jobs, see ``Application.effect``; with ``reasons_of``, the
        reason of the job that replaces one node; with ``jobs_of``, what the next run
        does with each primary node of one step, see ``StepJob`` of the engine. It
        changes nothing."""
        record = core.store.dataset(dataset)
        author = author_of(request)
        draft = body.workflow if body else None
        try:
            analysis = core.analysis(dataset, draft)
        except Refused as reason:
            detail = {"draft": draft is not None, "error": str(reason)}
            core.tell(dataset, author, "preview", detail)
            return {"error": str(reason), "check": [str(reason)]}
        found = analysis.preview()
        core.tell(dataset, author, "preview", previewed(found, draft is not None))
        definitions = core.store.definitions(record.ome_zarr_version)
        readable = {}
        for step in analysis.workflow.steps:
            task = definitions.get((step.task.package, step.task.name, step.task.version))
            readable[step.id] = readable_names(task) if task else []
        effect = core.effect(analysis, record.ome_zarr_version) if body and body.new else {}
        if body and body.reasons_of is not None:
            effect = effect | {"reasons_of": core.reasons_of_node(analysis, body.reasons_of)}
        if body and body.jobs_of is not None:
            effect = effect | {
                "jobs_of": [_step_job(one) for one in analysis.jobs_of(body.jobs_of)]
            }
        return effect | {
            "check": core.check(dataset, draft),
            "preview": _json(found),
            "counts": [_json(one) for one in analysis.selection_counts()],
            "selected": {
                step: {
                    name: sorted([list(ref) for ref in refs], key=lambda r: (r[0], r[1] or ""))
                    for name, refs in work.selected.items()
                }
                for step, work in analysis.steps.items()
            },
            "clears": len(analysis.clears),
            "readable": readable,
        }

    # The versions of the workflow -------------------------------------------------

    @api.get("/api/datasets/{dataset}/versions")
    def versions(dataset: str):
        """The versions of the workflow, the newest first, each with no workflow:
        the ones that were saved, and the copy of each run."""
        return core.versions(dataset)

    @api.post("/api/datasets/{dataset}/versions")
    def save_version(dataset: str, request: Request, body: VersionRequest):
        """Save the workflow of the body under a name, or with none the workflow as
        it is stored now. The answer is the version, with no workflow."""
        return core.save_version(dataset, body.name, body.workflow, author=author_of(request))

    @api.get("/api/datasets/{dataset}/versions/{version}")
    def version(dataset: str, version: str):
        """One version, with its workflow. A write of that workflow restores it."""
        return core.version(dataset, version)

    # The comparisons --------------------------------------------------------------

    @api.post("/api/datasets/{dataset}/comparisons")
    def open_comparison(dataset: str, request: Request, body: ComparisonRequest):
        """Ask a person which of two labels of one image is the better one. The
        pages that follow the dataset get the id of the answer."""
        opened = core.open_comparison(
            dataset,
            body.question,
            body.image,
            body.a.model_dump(),
            body.b.model_dump(),
            author=author_of(request),
        )
        return {"id": opened["id"]}

    @api.get("/api/datasets/{dataset}/comparisons")
    def comparisons(dataset: str, state: Literal["open", "chosen"] | None = None):
        """The comparisons in the order in which they were opened: with ``state``,
        the ones that are open or the ones that are chosen."""
        return core.comparisons(dataset, state)

    @api.get("/api/datasets/{dataset}/comparisons/{comparison}")
    async def comparison(
        dataset: str, comparison: str, request: Request, wait: Annotated[float, Query(ge=0)] = 0
    ):
        """One comparison. With ``wait``, the answer comes when the person chose, or
        after so many seconds, ``MAX_WAIT`` at most, with the comparison still open:
        the one that waits asks again. A request that its sender left ends."""
        end = time.monotonic() + min(wait, MAX_WAIT)
        while True:
            found = await run_in_threadpool(core.comparison, dataset, comparison)
            left = end - time.monotonic()
            if found["state"] != "open" or left <= 0 or await request.is_disconnected():
                return found
            await asyncio.sleep(min(CHOICE_EVERY, left))

    @api.post("/api/datasets/{dataset}/comparisons/{comparison}/choice")
    def choose(dataset: str, comparison: str, request: Request, body: ChoiceRequest):
        """The choice of the person: ``a`` or ``b``. The answer is the comparison."""
        return core.choose(dataset, comparison, body.choice, author=author_of(request))

    # The scans --------------------------------------------------------------------

    @api.post("/api/datasets/{dataset}/scan")
    def scan(dataset: str, body: dict = Body(...)):
        """A scan request of the specification, with the dataset of the path: it
        names one scan or more."""
        core.store.dataset(dataset)
        request = ScanRequest.model_validate({"dataset": dataset} | body)
        return [_json(probe) for probe in core.scan(dataset, list(request.scans))]

    @api.get("/api/datasets/{dataset}/probes")
    def probes(dataset: str):
        core.store.dataset(dataset)
        return [_json(probe) for probe in core.store.probes(dataset)]

    # The runs ---------------------------------------------------------------------

    def _run(found: dict, workflow: bool = True) -> dict:
        record = _json(found["record"], exclude=None if workflow else {"workflow"})
        return record | {
            "number": found["number"],
            "error": found["error"],
            "error_kind": found.get("error_kind"),
            "author": authors.author(found.get("author")),
        }

    @api.post("/api/datasets/{dataset}/runs")
    def start_run(dataset: str, request: Request):
        record = core.start_run(dataset, author_of(request))
        return _run(core.store.run(record.run) or {"record": record, "number": None, "error": None})

    @api.get("/api/datasets/{dataset}/runs")
    def runs(dataset: str, limit: int = RUNS_PAGE, before: int | None = None):
        """The runs of a dataset, the newest first: at most ``limit``, and with
        ``before`` the runs with a smaller number, for the next page."""
        core.store.dataset(dataset)
        if not 1 <= limit <= MAX_RUNS_PAGE:
            raise HTTPException(422, f"limit is a number from 1 to {MAX_RUNS_PAGE}")
        found = core.store.runs(dataset, limit=limit, before=before)
        return [_run(one, workflow=False) for one in found]

    @api.get("/api/runs/{run}")
    def run(run: uuid.UUID, step: str | None = None):
        """A run with its jobs; with ``step``, the jobs of that step only."""
        found = core.store.run(run)
        if found is None:
            raise HTTPException(404, f"no run {run}")
        jobs = [_json(job, exclude={"to_apply"}) for job in core.store.job_records(run, step)]
        return _run(found) | {"jobs": jobs}

    @api.post("/api/runs/{run}/stop")
    def stop(run: uuid.UUID):
        if core.store.run(run) is None:
            raise HTTPException(404, f"no run {run}")
        core.stop_run(run)
        return {"stopping": str(run)}

    @api.get("/api/jobs/{job}/log", response_class=PlainTextResponse)
    def log(job: uuid.UUID):
        dataset = core.store.dataset_of_job(job)
        if dataset is None:
            raise HTTPException(404, f"no job {job}")
        return core.runner.log(dataset, job)

    @api.get("/api/jobs/{job}/log/part")
    def log_part(job: uuid.UUID, start: int | None = None):
        """A part of the log of a job, from the byte ``start``: with no ``start``,
        its last part. The page follows a job that runs with ``start`` set to the
        ``end`` of the last part."""
        dataset = core.store.dataset_of_job(job)
        if dataset is None:
            raise HTTPException(404, f"no job {job}")
        if start is not None and start < 0:
            raise HTTPException(422, "start is a number of bytes, 0 or more")
        return core.runner.log_part(dataset, job, start)

    @api.get("/api/activity")
    def activity():
        """What the application does now and did last, for every project: the page
        asks again every few seconds while it is on the screen."""
        return core.activity()

    @api.get("/api/demos")
    def demos():
        """The demo projects that the page offers, in their order: each one with its
        id, its title, its description, the task packages it registers, and
        ``missing``, the ones of them that are not installed (the page then says so
        and creates nothing)."""
        return [
            {key: one[key] for key in ("id", "title", "description", "packages")}
            | {"missing": demo.missing(core, one["id"])}
            for one in demo.CATALOGUE
        ]

    @api.post("/api/demo")
    def create_demo(body: DemoRequest | None = None):
        body = body or DemoRequest()
        found = demo.entry(body.project)
        name = demo.create(
            core,
            found["name"] if body.name is None else body.name,
            body.rows,
            body.columns,
            body.fields,
            body.project,
        )
        return summary(core.store.dataset(name))

    def message(dataset: str, events: list[tuple], missed: bool, busy) -> dict:
        """One message of the events of a dataset: the runs and the jobs that changed,
        as records, and ``refresh`` when the page reads everything again.

        ``hands_off`` says, in each message, whether the person set "Hands off" on
        the dataset: a change of it comes as a message of its own, with no refresh.
        ``colours`` says, in each message, the colours that a person picked for the
        steps and the scans, in the same way.

        Three more keys, each empty when nothing of it changed. ``workflow``: the
        last write of the workflow, as its revision, its author and its time, or
        None; with ``resync`` it is there too, since the page reads the workflow
        again. ``activity``: what an agent did, in order, each as its author, its
        action (``write``, ``preview``, ``version``, ``run``, ``comparison``, or
        ``project`` for an edit of the title or the description), its time and its
        detail. ``comparisons``: the ids of the
        comparisons that were opened."""
        runs = list(dict.fromkeys(event[1] for event in events if event[0] == "run"))
        jobs = list(dict.fromkeys(event[2] for event in events if event[0] == "job"))
        # What an agent did, a new comparison and "Hands off" come whole in the
        # message: the page reads nothing again for them.
        told = ("run", "job", "activity", "comparison", "hands_off", "colours")
        refresh = missed or any(event[0] not in told for event in events)
        wrote = missed or any(event[0] == "workflow" for event in events)
        opened = [event[1] for event in events if event[0] == "comparison"]
        if len(jobs) > MAX_JOBS_IN_A_MESSAGE:
            jobs, refresh = [], True
        found_runs = [core.store.run(run) for run in runs]
        found_jobs = [core.store.job(job) for job in jobs]
        return {
            "busy": busy,
            "hands_off": core.hands_off(dataset),
            "colours": core.colours(dataset),
            "resync": missed,
            "refresh": refresh,
            "runs": [_run(one, workflow=False) for one in found_runs if one is not None],
            "jobs": [_json(one, exclude={"to_apply"}) for one in found_jobs if one is not None],
            "workflow": core.last_write(dataset) if wrote else None,
            "activity": [event[1] for event in events if event[0] == "activity"],
            "comparisons": list(dict.fromkeys(opened)),
        }

    @api.websocket("/api/datasets/{dataset}/events")
    async def events(socket: WebSocket, dataset: str):
        """The events of a dataset, as they come. The first message is a ``resync``:
        the page reads everything once, and from then on puts each record in place."""
        await socket.accept()
        number = core.events.last(dataset)
        busy = core.busy(dataset)
        try:
            await socket.send_json(message(dataset, [], True, busy))
            while True:
                found, number, missed = core.events.since(dataset, number)
                now = core.busy(dataset)
                if found or missed or now != busy:
                    busy = now
                    await socket.send_json(message(dataset, found, missed, busy))
                # The handler reads, so it sees the end of the connection and the
                # end of the server at once, and not at its next message (A9).
                try:
                    received = await asyncio.wait_for(socket.receive(), EVENTS_EVERY)
                except TimeoutError:
                    continue
                if received["type"] == "websocket.disconnect":
                    return
        except (WebSocketDisconnect, RuntimeError):
            return

    # The explorer of feature tables -----------------------------------------------

    explorer = explorer_folder()

    @api.get("/explorer", include_in_schema=False)
    def explorer_root():
        return RedirectResponse("/explorer/")

    @api.get("/explorer/{path:path}", include_in_schema=False)
    def explorer_page(path: str):
        """The page of the explorer and its files. Its view is in the fragment of the
        address, which the browser does not send: each address is the one page."""
        if not (explorer / "index.html").is_file():
            raise HTTPException(
                404, "the explorer is not built: pixi run -e explorer explorer-build"
            )
        file = explorer / path
        if path and file.is_file() and explorer.resolve() in file.resolve().parents:
            return FileResponse(file)
        # A file of the build that is not there is an error, never the page: the page
        # would load HTML as a script.
        if path.startswith("assets/"):
            raise HTTPException(404, f"the explorer has no file {path}")
        return FileResponse(explorer / "index.html")

    # The UI -----------------------------------------------------------------------

    folder = ui_folder()
    if (folder / "index.html").exists():
        api.mount("/_app", StaticFiles(directory=folder / "_app"), name="assets")

        @api.get("/{path:path}", include_in_schema=False)
        def ui(path: str):
            # A request of the API that no route answers is an error for a program,
            # and not the page: the page would read HTML as an answer.
            if path == "api" or path.startswith("api/"):
                raise HTTPException(404, f"the API has no request GET /{path}")
            file = folder / path
            if path and file.is_file() and folder in file.resolve().parents:
                return FileResponse(file)
            return FileResponse(folder / "index.html")

    return api


def __getattr__(name: str):
    """``uvicorn fractal_app_lite.api:app`` creates the application when it starts."""
    if name == "app":
        return create_app()
    raise AttributeError(name)
