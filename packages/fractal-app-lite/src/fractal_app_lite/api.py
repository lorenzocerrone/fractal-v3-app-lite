"""The HTTP API of the application, and the UI as static files, on one port.

The routes are the requests of docs/server.md. A refused request answers 422 with
the reason.
"""

import asyncio
import os
from pathlib import Path

from fastapi import Body, FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from fractal_predictor import readable_names

from fractal_app_lite import demo
from fractal_app_lite.application import Application, Refused


def _json(model, **options):
    return model.model_dump(mode="json", by_alias=True, **options)


def ui_folder() -> Path:
    if os.environ.get("FRACTAL_LITE_UI"):
        return Path(os.environ["FRACTAL_LITE_UI"])
    return Path(__file__).resolve().parents[2] / "ui" / "build"


def create_app(application: Application | None = None) -> FastAPI:
    core = application or Application()
    api = FastAPI(title="Fractal v3 app lite")
    api.state.application = core

    @api.exception_handler(Refused)
    async def refused(_, error: Refused):
        return JSONResponse({"detail": str(error)}, status_code=422)

    @api.exception_handler(KeyError)
    async def missing(_, error: KeyError):
        return JSONResponse({"detail": str(error.args[0])}, status_code=404)

    @api.get("/api/health")
    def health():
        return {"status": "ok", "home": str(core.home)}

    # The datasets -----------------------------------------------------------------

    def summary(record) -> dict:
        runs = core.store.runs(record.name)
        return _json(record) | {
            "busy": core.busy(record.name),
            "changes": core.changes.get(record.name, 0),
            "last_run": _run(runs[0], workflow=False) if runs else None,
        }

    @api.get("/api/datasets")
    def datasets():
        return [summary(record) for record in core.store.datasets()]

    @api.post("/api/datasets")
    def register_dataset(body: dict = Body(...)):
        record = core.register_dataset(
            body.get("name", ""), body.get("folder", ""), body.get("ome_zarr_version", "0.5")
        )
        return summary(record)

    @api.get("/api/datasets/{dataset}")
    def dataset(dataset: str):
        return summary(core.store.dataset(dataset))

    @api.delete("/api/datasets/{dataset}")
    def forget(dataset: str):
        core.store.dataset(dataset)
        core.forget_dataset(dataset)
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

    @api.post("/api/datasets/{dataset}/delete")
    def delete(dataset: str, body: dict = Body(...)):
        core.store.dataset(dataset)
        if body.get("dry"):
            return {
                "nodes": [
                    _json(ref) for ref in core.nodes_to_delete(dataset, body.get("nodes", []))
                ]
            }
        return _json(core.delete_nodes(dataset, body.get("nodes", [])))

    # The task packages ------------------------------------------------------------

    @api.get("/api/packages")
    def packages():
        return [_json(manifest, exclude_none=True) for manifest in core.store.manifests()]

    @api.post("/api/packages")
    def register_package(body: dict = Body(...)):
        if "command" in body:
            return _json(core.register_command(body["command"]), exclude_none=True)
        return _json(core.register_manifest(body.get("manifest", body)), exclude_none=True)

    # The workflow, the preview and the selection counts ---------------------------

    @api.get("/api/datasets/{dataset}/workflow")
    def workflow(dataset: str):
        core.store.dataset(dataset)
        return core.store.workflow(dataset)

    @api.put("/api/datasets/{dataset}/workflow")
    def write_workflow(dataset: str, body: dict = Body(...)):
        core.write_workflow(dataset, body)
        return {"check": core.check(dataset)}

    @api.post("/api/datasets/{dataset}/preview")
    def preview(dataset: str, body: dict = Body(default={})):
        """The preview and the selection counts of the workflow, or of a draft that the
        body holds. It changes nothing."""
        record = core.store.dataset(dataset)
        draft = body.get("workflow")
        try:
            analysis = core.analysis(dataset, draft)
        except Refused as reason:
            return {"error": str(reason), "check": [str(reason)]}
        definitions = core.store.definitions(record.ome_zarr_version)
        readable = {}
        for step in analysis.workflow.steps:
            task = definitions.get((step.task.package, step.task.name, step.task.version))
            readable[step.id] = readable_names(task) if task else []
        return {
            "check": core.check(dataset, draft),
            "preview": _json(analysis.preview()),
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

    # The scans --------------------------------------------------------------------

    @api.post("/api/datasets/{dataset}/scan")
    def scan(dataset: str, body: dict = Body(default={})):
        return [_json(probe) for probe in core.scan(dataset, body.get("scans"))]

    @api.get("/api/datasets/{dataset}/probes")
    def probes(dataset: str):
        core.store.dataset(dataset)
        return [_json(probe) for probe in core.store.probes(dataset)]

    # The runs ---------------------------------------------------------------------

    def _run(found: dict, workflow: bool = True) -> dict:
        record = _json(found["record"], exclude=None if workflow else {"workflow"})
        return record | {"number": found["number"], "error": found["error"]}

    @api.post("/api/datasets/{dataset}/runs")
    def start_run(dataset: str):
        record = core.start_run(dataset)
        return _run(core.store.run(record.run))

    @api.get("/api/datasets/{dataset}/runs")
    def runs(dataset: str):
        core.store.dataset(dataset)
        return [_run(found, workflow=False) for found in core.store.runs(dataset)]

    @api.get("/api/runs/{run}")
    def run(run: str):
        found = core.store.run(run)
        if found is None:
            raise HTTPException(404, f"no run {run}")
        jobs = [_json(job, exclude={"to_apply"}) for job in core.store.job_records(run)]
        return _run(found) | {"jobs": jobs}

    @api.post("/api/runs/{run}/stop")
    def stop(run: str):
        core.stop_run(run)
        return {"stopping": run}

    @api.get("/api/jobs/{job}/log", response_class=PlainTextResponse)
    def log(job: str):
        dataset = core.store.dataset_of_job(job)
        if dataset is None:
            raise HTTPException(404, f"no job {job}")
        return core.runner.log(dataset, job)

    @api.post("/api/demo")
    def create_demo(body: dict = Body(default={})):
        name = demo.create(
            core,
            body.get("name", "demo"),
            body.get("rows", "ABC"),
            int(body.get("columns", 4)),
            int(body.get("fields", 2)),
        )
        return summary(core.store.dataset(name))

    @api.websocket("/api/datasets/{dataset}/events")
    async def events(socket: WebSocket, dataset: str):
        """One message each time a record of the dataset changes."""
        await socket.accept()
        seen = None
        try:
            while True:
                now = (core.changes.get(dataset, 0), core.busy(dataset))
                if now != seen:
                    seen = now
                    await socket.send_json({"changes": now[0], "busy": now[1]})
                # The handler reads, so it sees the end of the connection and the
                # end of the server at once, and not at its next message (A9).
                try:
                    message = await asyncio.wait_for(socket.receive(), 0.3)
                except TimeoutError:
                    continue
                if message["type"] == "websocket.disconnect":
                    return
        except (WebSocketDisconnect, RuntimeError):
            return

    # The UI -----------------------------------------------------------------------

    folder = ui_folder()
    if (folder / "index.html").exists():
        api.mount("/_app", StaticFiles(directory=folder / "_app"), name="assets")

        @api.get("/{path:path}", include_in_schema=False)
        def ui(path: str):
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
