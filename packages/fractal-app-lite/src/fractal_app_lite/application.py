"""The part of the server: the requests of a user. See docs/server.md.

The application holds no logic of a run. The engine decides which jobs run, and the
runner reaches the disk: the application opens no file of a dataset.
"""

import json
import os
import re
import shlex
import threading
import time
import uuid
from collections.abc import Collection, Sequence
from datetime import UTC, datetime
from pathlib import Path, PurePath
from urllib.parse import quote

import jsonschema
from fractal_engine import (
    FrameworkFailed,
    Loop,
    RecordsNotValid,
    analyse,
    apply_results,
    delete_cascade,
)
from fractal_hash import provenance_hash
from fractal_predictor import Refused as PredictRefused
from fractal_predictor import predict_scan
from fractal_runner_local import LocalPlace, LocalRunner
from fractal_spec.models.apply.common import ApplyInput, ApplyResult, JobToApply
from fractal_spec.models.changeset.common import JobProvenance, ProbeProvenance
from fractal_spec.models.delete.common import DeleteInput, DeleteResult
from fractal_spec.models.node.common import NodeRef
from fractal_spec.models.node.db import DatasetRecord
from fractal_spec.models.run.common import RunRequest
from fractal_spec.models.run.db import JobUpdate, ProbeRecord, RunRecord, StoredDelete
from fractal_spec.models.selection.common import (
    DatasetEntry,
    RelatedSelection,
    ScanEntry,
    SourceEntry,
    StepEntry,
)
from fractal_spec.models.sync.common import SyncInput, SyncResult
from fractal_spec.models.task.common import Manifest, ProbeJob
from fractal_spec.models.workflow.common import Workflow
from pydantic import ValidationError

from fractal_app_lite import authors
from fractal_app_lite.desktop import Desktop
from fractal_app_lite.environments import LocalEnvironments
from fractal_app_lite.errors import Busy, HandsOff, Refused
from fractal_app_lite.events import Events
from fractal_app_lite.files import LocalFiles
from fractal_app_lite.projects import FORMAT, ProjectFile, ProjectRecord, name_of, unique
from fractal_app_lite.store import Store

ATTEND_EVERY = 0.5  # seconds between two questions to the runner about a job
# What "Hands off" refuses to an agent, in the words of its reason.
WRITE = "write the workflow or restore a version"
RUN = "start a run"
EDIT = "change the title or the description of the project"
REMOVE = "remove the project"
COLOUR = re.compile(r"[a-z0-9-]{1,32}")  # a name of the palette of the page
REFUSED = 2  # the exit code of a system task that refuses its input before a write


def home_folder() -> Path:
    return Path(os.environ.get("FRACTAL_LITE_HOME") or Path.home() / ".fractal-v3-lite")


def tasks_environment() -> Path:
    """The folder ``bin`` of the environment of the place: where the harness, the
    system tasks and the task packages are."""
    if os.environ.get("FRACTAL_LITE_TASKS_BIN"):
        return Path(os.environ["FRACTAL_LITE_TASKS_BIN"])
    for start in [Path.cwd(), *Path(__file__).resolve().parents]:
        candidate = start / ".pixi" / "envs" / "tasks" / "bin"
        if (candidate / "fractal-harness").exists():
            return candidate
    raise Refused("no environment of the tasks: set FRACTAL_LITE_TASKS_BIN")


def viewer_environment() -> Path | None:
    """The folder ``bin`` of the environment of the viewer: ``FRACTAL_LITE_VIEWER_BIN``,
    or the pixi environment ``viewer`` beside the code. None when there is none."""
    if os.environ.get("FRACTAL_LITE_VIEWER_BIN"):
        return Path(os.environ["FRACTAL_LITE_VIEWER_BIN"])
    for start in [Path.cwd(), *Path(__file__).resolve().parents]:
        candidate = start / ".pixi" / "envs" / "viewer" / "bin"
        if (candidate / "napari").exists():
            return candidate
    return None


def check_name(name: object) -> None:
    """The name of a dataset is the name of its work folder: one name of a folder."""
    bad = not isinstance(name, str) or name in ("", ".", "..")
    if bad or any(letter in "/\\" or ord(letter) < 32 for letter in str(name)):
        raise Refused(f"{name!r} is not a name for a dataset")


def reasons_of(error: ValidationError) -> str:
    parts = [f"{'.'.join(map(str, one['loc']))}: {one['msg']}" for one in error.errors()[:5]]
    return "; ".join(parts)


def numbered(letter: str, id: str) -> int | None:
    """The number of an id as an answer holds it: ``v3`` is the third version that
    was saved in its dataset, ``c3`` its third comparison. None when the id has no
    such form: each number has one id."""
    digits = id[1:]
    plain = digits.isascii() and digits.isdigit() and digits[0] != "0" and len(digits) <= 18
    return int(digits) if id[:1] == letter and plain else None


class Application:
    def __init__(
        self,
        home: str | Path | None = None,
        runner=None,
        max_workers: int = 4,
        *,
        environments: LocalEnvironments | None = None,
        files: LocalFiles | None = None,
        desktop: Desktop | None = None,
    ):
        """The runner runs the jobs, and is the part that the server shares. Beside
        it, the parts of the application only: ``environments`` (the map that the
        runner reads, and what the environments hold), ``files`` (the data service)
        and ``desktop`` (napari and the folders of the place). With no runner, the
        application makes each one for this machine. With a runner and no part, it
        makes each part from the default environment of the runner, when it has
        one: such environments cannot be read again."""
        self.home = Path(home) if home else home_folder()
        self.home.mkdir(parents=True, exist_ok=True)
        self.store = Store(self.home / "db.sqlite")
        work = self.home / "work"
        if runner is None:
            default = tasks_environment()
            environments = environments or LocalEnvironments.of_place(default, LocalPlace())
            runner = LocalRunner(
                work, default, max_workers, environments=environments, place=environments.place
            )
        default = getattr(runner, "default", None)
        # One place for the runner and the parts beside it: where the datasets are.
        place = getattr(runner, "place", None) or LocalPlace()
        if environments is None:
            given = getattr(runner, "environments", None)
            if isinstance(given, LocalEnvironments):
                environments = given
            elif default is not None:
                environments = LocalEnvironments(default, place=place)
        if files is None and default is not None:
            files = LocalFiles(work, default, place=place)
        self.runner = runner
        self.environments = environments
        self.data = files
        self.desktop = desktop or Desktop(runner, work, viewer_environment(), place)
        self._lock = threading.Lock()
        self._busy: dict[str, str] = {}  # the request that changes each dataset now
        self._stops: dict[uuid.UUID, threading.Event] = {}
        self._threads: dict[uuid.UUID, threading.Thread] = {}
        # What changed in each dataset, for the pages that follow it: the store
        # tells each write, and a change of what holds a dataset is ``changed``.
        self.events = Events()
        self.store.observer = self.events.add
        self._recover()

    # One request changes a dataset at one time -------------------------------------

    def _take(self, dataset: str, what: str) -> None:
        with self._lock:
            if dataset in self._busy:
                raise Busy(f"{self._busy[dataset]} changes the dataset {dataset} now")
            if self.store.runs(dataset, state="active"):
                raise Busy(f"a run of the dataset {dataset} is active")
            if any(
                probe.state in ("submitted", "running")
                or (probe.state == "done" and not probe.applied)
                for probe in self.store.probes(dataset)
            ):
                raise Busy(f"a probe of the dataset {dataset} has not ended")
            self._busy[dataset] = what

    def _release(self, dataset: str) -> None:
        with self._lock:
            self._busy.pop(dataset, None)
        self._changed(dataset)

    def _changed(self, dataset: str) -> None:
        self.events.add(dataset, ("changed",))

    def busy(self, dataset: str) -> str | None:
        if dataset in self._busy:
            return self._busy[dataset]
        return "a run" if self.store.runs(dataset, state="active") else None

    def _recover(self) -> None:
        """The application starts again: no loop holds an active run, and a job
        outlives the application. docs/server.md: the server ends such a run when
        each of its jobs has ended. A run with a job that still runs stays active,
        and a thread asks the runner for its jobs until they end. The same for a
        probe: its dataset is busy until it ends."""
        for found in self.store.runs(state="active"):
            record = found["record"]
            dataset = self.store.dataset(record.dataset)
            if self._left(dataset, self.store.job_records(record.run)):
                stop = self._stops[record.run] = threading.Event()
                thread = threading.Thread(
                    target=self._attend, args=(record, dataset, stop), daemon=True
                )
                self._threads[record.run] = thread
                thread.start()
            else:
                self._end_left(record.run)
        for dataset in self.store.datasets():
            for probe in self.store.probes(dataset.name):
                if probe.state not in ("submitted", "running"):
                    self._end_probe(probe.job)
                elif self._left(dataset, [probe]):
                    threading.Thread(
                        target=self._attend_probe, args=(dataset, probe.job), daemon=True
                    ).start()
                else:
                    self._end_probe(probe.job)

    def _left(self, dataset: DatasetRecord, jobs, cancel: bool = False) -> bool:
        """Ask the runner for each job that has not ended, or cancel it, and write
        its state. True when a job still runs."""
        left = False
        for job in jobs:
            if job.state not in ("submitted", "running"):
                continue
            ask = self.runner.cancel if cancel else self.runner.state
            update = ask(dataset, job.run, job.job)
            left = left or update.state == "running"
            if update.state != job.state:
                self.store.update_job(update)
                self._changed(dataset.name)
        return left

    def _end_left(self, run: uuid.UUID, error: str | None = None) -> None:
        text = error or "the application stopped during the run"
        self.store.end_run(run, "stopped", datetime.now(UTC), text, "application")

    def _attend(self, record: RunRecord, dataset: DatasetRecord, stop: threading.Event) -> None:
        """Wait for the jobs of a run that the application left, and end the run."""
        error = None
        try:
            while self._left(dataset, self.store.job_records(record.run), stop.is_set()):
                stop.wait(ATTEND_EVERY)
        except Exception as problem:  # a mistake of the application, not of a job
            error = f"{type(problem).__name__}: {problem}"
        finally:
            self._end_left(record.run, error)
            self._stops.pop(record.run, None)
            self._changed(dataset.name)

    def _attend_probe(self, dataset: DatasetRecord, job: uuid.UUID) -> None:
        try:
            while self._left(dataset, [self.store.job(job)]):
                time.sleep(ATTEND_EVERY)
            self._end_probe(job)
        except Exception as problem:
            self._fail(job, f"{type(problem).__name__}: {problem}")
        finally:
            self._changed(dataset.name)

    def _end_probe(self, job: uuid.UUID, text: str = "the application stopped") -> None:
        """A probe that is done and not applied holds its dataset: its scan request
        ended in the middle, and the user sends it again."""
        probe = self.store.job(job)
        if probe is not None and (
            probe.state in ("submitted", "running") or (probe.state == "done" and not probe.applied)
        ):
            self._fail(job, f"{text} before the apply")

    def _fail(self, job: uuid.UUID, text: str) -> None:
        update = JobUpdate(job=job, state="failed", ended=datetime.now(UTC), error=text)
        self.store.update_job(update)

    # The datasets -----------------------------------------------------------------

    def folders(self, path: str | None = None, hidden: bool = False) -> dict:
        """The folders inside a folder of the place, from the desktop: for a user
        who chooses the folder of a dataset."""
        try:
            return self.desktop.folders(path or None, hidden)
        except Exception as error:
            raise Refused(str(error)) from error

    def plan_dataset(
        self,
        name: str | None,
        folder: str,
        ome_zarr_version: str = "0.5",
        title: str | None = None,
        adopt: bool = False,
    ) -> dict:
        """What a request for a new dataset does, and each reason why it is refused.
        Nothing is written.

        A new dataset with no name takes one from its title. The folder is the
        folder of no other dataset, holds none and is inside none: two datasets
        never share files. A folder that does not exist is created, and its parent
        is there: a path with a mistake creates no tree of folders. A folder that
        holds something and no dataset becomes a dataset only with ``adopt``."""
        reasons: list[str] = []
        names = {one.name for one in self.store.datasets()}
        if name is None:
            name = unique(name_of(title or ""), names)
        else:
            try:
                check_name(name)
            except Refused as reason:
                reasons.append(str(reason))
            if name in names:
                reasons.append(f"a dataset with the name {name} exists")
        answer = {"name": name, "title": title or name, "folder": folder, "state": None}
        answer |= {"entries": 0, "reasons": reasons}
        if ome_zarr_version != "0.5":
            reasons.append("this application works on OME-Zarr 0.5 only")
        place = PurePath(folder)
        if not place.is_absolute() or ".." in place.parts:
            reasons.append(f"the folder of a dataset is absolute and has no .., not {folder}")
            return answer
        answer["folder"] = folder = str(place)
        for other in self.store.datasets():
            theirs = PurePath(other.folder)
            if place == theirs:
                reasons.append(f"the folder is the folder of the project {other.name}")
            elif theirs in place.parents:
                reasons.append(f"the folder is inside the folder of the project {other.name}")
            elif place in theirs.parents:
                reasons.append(f"the folder holds the folder of the project {other.name}")
        found = self.folders(folder, hidden=True)
        answer["entries"] = found["entries"]
        if found["error"]:
            reasons.append(f"the folder {folder} cannot be read: {found['error']}")
        elif not found["exists"]:
            answer["state"] = "new"
            parent = self.folders(str(place.parent))
            if not parent["folder"]:
                reasons.append(
                    f"the folder {place.parent} does not exist: the application creates "
                    f"the folder of a dataset, and not the folders above it"
                )
        elif not found["folder"]:
            reasons.append(f"{folder} is a file, and not a folder")
        elif found["dataset"]:
            answer["state"] = "dataset"
        elif found["entries"] == 0:
            answer["state"] = "empty"
        else:
            answer["state"] = "content"
            if not adopt:
                reasons.append(
                    f"the folder {folder} holds {found['entries']} entries and no dataset: "
                    "choose an empty folder or a new one, or ask to adopt it"
                )
        return answer

    @staticmethod
    def _new_project(title: str, description: str) -> ProjectRecord:
        """The record of a new project, or the refusal of a title or a description
        that is none."""
        try:
            return ProjectRecord(title=title, description=description, created=datetime.now(UTC))
        except ValidationError as error:
            raise Refused(f"the project is not valid: {reasons_of(error)}") from error

    def plan_project(
        self,
        name: str | None,
        folder: str,
        ome_zarr_version: str = "0.5",
        title: str | None = None,
        description: str = "",
        adopt: bool = False,
    ) -> dict:
        """``plan_dataset`` for a request that sends everything at once, as the tool
        of an agent does: its reasons, and the one of a title or a description that
        the request for the dataset refuses, in its words. So the plan with no
        reason is a request that is not refused. The dialog of the page asks for
        ``plan_dataset`` while the person types, and does not get this reason."""
        plan = self.plan_dataset(name, folder, ome_zarr_version, title, adopt)
        try:
            self._new_project(title or str(plan["name"]), description)
        except Refused as reason:
            plan["reasons"].append(str(reason))
        return plan

    def register_dataset(
        self,
        name: str | None,
        folder: str,
        ome_zarr_version: str = "0.5",
        title: str | None = None,
        description: str = "",
        adopt: bool = False,
        workflow: dict | None = None,
    ):
        """A new dataset, and so a new project: its title is its name when the
        request gives none, and its name comes from its title when it gives none.
        See ``plan_dataset`` for what is refused. With ``workflow``, the project
        starts with it, and with no step otherwise."""
        plan = self.plan_dataset(name, folder, ome_zarr_version, title, adopt)
        if plan["reasons"]:
            raise Refused(plan["reasons"][0], plan["reasons"])
        name, folder = str(plan["name"]), str(plan["folder"])
        # The plan refused every other version.
        record = DatasetRecord(name=name, folder=folder, ome_zarr_version="0.5")
        project = self._new_project(title or name, description)
        self.store.add_dataset(record, project, workflow)
        try:
            self.sync(name)
        except Exception:
            self.store.remove_dataset(name)
            raise
        return record

    # The projects -----------------------------------------------------------------

    def change_project(
        self,
        dataset: str,
        title: str | None = None,
        description: str | None = None,
        *,
        author: str | None = None,
    ) -> ProjectRecord:
        """A new title or a new description. The name of the dataset does not change:
        it is the name of its work folder, and each record holds it.

        ``author``: the name of the agent that asks, or None for a person. While
        "Hands off" is on, the edit of an agent is refused as ``HandsOff``: first, so
        that the agent reads this reason and not another, and again in the
        transaction of the write. An edit of an agent tells the pages that follow
        the dataset the action ``project``, with what changed in ``changed``:
        ``title``, ``description``, or the two. An edit that changes neither tells
        nothing."""
        project = self.store.project(dataset)
        if author is not None and self.hands_off(dataset):
            raise HandsOff(dataset, EDIT)
        change = {"title": title, "description": description}
        try:
            changed = ProjectRecord.model_validate(
                project.model_dump()
                | {name: value for name, value in change.items() if value is not None}
            )
        except ValidationError as error:
            raise Refused(f"the project is not valid: {reasons_of(error)}") from error
        self.store.write_project(dataset, changed, author, EDIT)
        self._changed(dataset)
        what = [name for name in change if getattr(changed, name) != getattr(project, name)]
        if what:
            self.tell(dataset, author, "project", {"changed": what})
        return changed

    def open_project(self, dataset: str) -> None:
        """A user opened the project in the page: the list of the projects shows the
        last ones first."""
        self.store.dataset(dataset)
        self.store.project_opened(dataset, datetime.now(UTC))

    def export_project(self, dataset: str) -> dict:
        """The project as a file: its title, its description, its workflow as it is
        stored, and the task packages that the workflow names. No data, no folder and
        no run."""
        record, project = self.store.dataset(dataset), self.store.project(dataset)
        packages = self.workflow_summary(dataset)["packages"]
        return {
            "format": FORMAT,
            "title": project.title,
            "description": project.description,
            "ome_zarr_version": record.ome_zarr_version,
            "workflow": self.store.workflow(dataset),
            "packages": [
                {"package": one["package"], "version": one["version"]} for one in packages
            ],
        }

    def project_file(self, document: dict, ome_zarr_version: str) -> tuple[ProjectFile, list[str]]:
        """Read a project file for a new project, and what a user should know before
        the first run: each task that no registered package has, and each parameter
        that its task does not accept. The file is refused when it is no project
        file, when its workflow is no workflow, and when it is for another version
        of OME-Zarr. A package that is not registered refuses nothing: the user
        registers it later."""
        try:
            file = ProjectFile.model_validate(document)
        except ValidationError as error:
            raise Refused(f"the project file is not valid: {reasons_of(error)}") from error
        if file.ome_zarr_version != ome_zarr_version:
            raise Refused(
                f"the project file is for OME-Zarr {file.ome_zarr_version}, and the "
                f"new dataset is for {ome_zarr_version}"
            )
        try:
            workflow = Workflow.model_validate(file.workflow)
        except ValidationError as error:
            raise Refused(
                f"the workflow of the project file is not valid: {reasons_of(error)}"
            ) from error
        registered = self.store.packages()
        warnings = [
            f"the task package {one.package} {one.version} is not registered: "
            "register it in Tasks before a run"
            for one in file.packages
            if (one.package, one.version) not in registered
        ]
        return file, warnings + self._check(workflow, ome_zarr_version, None)

    def activity(self, limit: int = 8) -> dict:
        """What the application does now, for every project: the runs that are
        active and the last runs, and each dataset that another request changes."""
        with self._lock:
            busy = dict(self._busy)
        titles = {name: self.store.project(name).title for name in busy}
        return {
            "runs": self.store.activity(limit),
            "busy": [
                {"dataset": name, "title": titles[name], "what": what}
                for name, what in sorted(busy.items())
            ],
        }

    def workflow_summary(self, dataset: str, registered: set | None = None) -> dict:
        """The size of the workflow as it is stored, and the task packages that it
        names. The workflow of a user can be a draft that is not valid: this reads
        what is there, and checks nothing."""
        flow = self.store.workflow(dataset)

        def items(name: str) -> list[dict]:
            found = flow.get(name) if isinstance(flow, dict) else None
            return (
                [one for one in found if isinstance(one, dict)] if isinstance(found, list) else []
            )

        steps, scans = items("steps"), items("scans")
        registered = self.store.packages() if registered is None else registered
        named = set()
        for one in [*scans, *steps]:
            task = one.get("task")
            if isinstance(task, dict):
                package, version = task.get("package"), task.get("version")
                if isinstance(package, str) and isinstance(version, str):
                    named.add((package, version))
        return {
            "steps": len(steps),
            "scans": len(scans),
            "packages": [
                {
                    "package": package,
                    "version": version,
                    "registered": (package, version) in registered,
                }
                for package, version in sorted(named)
            ],
        }

    def sync(self, dataset: str) -> SyncResult:
        record = self.store.dataset(dataset)
        self._take(dataset, "a sync")
        try:
            text = self.runner.system_task(record, "sync", SyncInput(dataset=record))
            result = SyncResult.model_validate_json(text)
            self.store.sync(dataset, result)
            return result
        except Refused:
            raise
        except Exception as error:
            raise Refused(str(error)) from error
        finally:
            self._release(dataset)

    def forget_dataset(self, dataset: str, *, author: str | None = None) -> None:
        """Forget a dataset, and so remove its project: its workflow, its versions and
        its runs. Its folder stays as it is. A dataset with a run that goes on is
        refused as ``Busy``, for a person and for an agent.

        ``author``: the name of the agent that asks, or None for a person. While
        "Hands off" is on, the removal of an agent is refused as ``HandsOff``: first,
        so that the agent reads this reason and not another, and again in the
        transaction of the removal."""
        if author is not None and self.hands_off(dataset):
            raise HandsOff(dataset, REMOVE)
        self._take(dataset, "a request")
        try:
            self.store.remove_dataset(dataset, author, REMOVE)
            # No page looks at a project that is gone.
            if self.data is not None:
                self.data.stop(dataset)
        finally:
            self._release(dataset)

    # The task packages ------------------------------------------------------------

    def register_manifest(self, manifest: dict | str) -> Manifest:
        try:
            if isinstance(manifest, str):
                parsed = Manifest.model_validate_json(manifest)
            else:
                parsed = Manifest.model_validate(manifest)
        except ValidationError as error:
            raise Refused(f"the manifest is not valid: {reasons_of(error)}") from error
        # The command of a task starts a program of the environment of the tasks, and
        # no other: the harness starts what the manifest names. The same for a scan
        # task, which the runner starts for a probe.
        for task in [*parsed.tasks, *parsed.scan_tasks]:
            refused = self.runner.refuses(task.command, parsed)
            if refused is not None:
                raise Refused(f"the task {task.name}: {refused}")
        # A manifest with the name and the version of a registered one takes its
        # place. Not while a run or a probe uses the one that is there. The same
        # manifest again changes nothing: the demo registers its package each time.
        for known in self.store.manifests():
            if (known.package, known.version) == (parsed.package, parsed.version):
                if known == parsed:
                    return parsed
                self._users_not_busy(parsed.package, parsed.version, "replace")
        self.store.add_manifest(parsed)
        return parsed

    def users_of(self, package: str, version: str) -> list[str]:
        """The datasets whose workflow, as it is stored, names the task package."""
        return [
            record.name
            for record in self.store.datasets()
            if any(
                (one["package"], one["version"]) == (package, version)
                for one in self.workflow_summary(record.name, set())["packages"]
            )
        ]

    def _users_not_busy(self, package: str, version: str, what: str) -> list[str]:
        """The datasets that use a task package. Busy when a request changes one of
        them now: a run reads the manifest while it plans."""
        users = self.users_of(package, version)
        for name in users:
            busy = self.busy(name)
            if busy is not None:
                raise Busy(
                    f"cannot {what} the task package {package} {version}: the project "
                    f"{name} uses it, and {busy} changes its dataset now"
                )
        return users

    def unregister_package(self, package: str, version: str, force: bool = False) -> dict:
        """Remove the manifest of a task package from the application. Its
        environment stays: the application installs nothing and removes nothing.
        The nodes that its tasks created stay too. A workflow that names the package
        is refused by the next run request, so the request is refused while a
        project uses the package, unless ``force`` says to go on."""
        if (package, version) not in self.store.packages():
            raise KeyError(f"no registered task package {package} {version}")
        users = self._users_not_busy(package, version, "remove")
        if users and not force:
            reasons = [
                f"the workflow of the project {name} names the task package {package} {version}"
                for name in users
            ]
            raise Refused(reasons[0], reasons)
        self.store.remove_manifest(package, version)
        for name in users:
            self._changed(name)
        return {"package": package, "version": version, "used_by": users}

    def packages_status(self) -> dict:
        """What a person who manages the task packages needs: for each registered
        package its environment, the problems of that environment and the projects
        that use it; the environments that hold a package with no manifest
        (``found``); and the packages that a workflow names and that are not
        registered (``missing``). Nothing is started to find it."""
        manifests = self.store.manifests()
        pairs = [(manifest.package, manifest.version) for manifest in manifests]
        if self.environments is None:
            raise Refused("the application knows no environment of the task packages")
        try:
            places = self.environments.status(pairs)
        except Exception as error:
            raise Refused(f"the environments cannot be read: {error}") from error
        uses: dict[tuple[str, str], list[dict]] = {}
        for record in self.store.datasets():
            title = self.store.project(record.name).title
            for one in self.workflow_summary(record.name, set())["packages"]:
                uses.setdefault((one["package"], one["version"]), []).append(
                    {"dataset": record.name, "title": title}
                )
        packages = []
        for manifest, place in zip(manifests, places["packages"], strict=True):
            problems, commands = [], {}
            for task in [*manifest.tasks, *manifest.scan_tasks]:
                try:
                    first = shlex.split(task.command)[0]
                except (ValueError, IndexError):
                    first = task.command
                commands.setdefault(first, []).append(task)
            if not place["exists"]:
                problems.append(f"the environment {place['bin']} does not exist")
            else:
                for first, tasks in commands.items():
                    if self.runner.refuses(tasks[0].command, manifest) is not None:
                        problems.append(
                            f"{first} is not a command of the environment {place['bin']}: "
                            f"{len(tasks)} of its tasks cannot start"
                        )
            state = "ok" if not problems else "broken" if place["exists"] else "missing"
            packages.append(
                {
                    "package": manifest.package,
                    "version": manifest.version,
                    "tasks": len(manifest.tasks),
                    "scan_tasks": len(manifest.scan_tasks),
                    "environment": {
                        "bin": place["bin"],
                        "source": place["source"],
                        "exists": place["exists"],
                        "state": state,
                    },
                    "commands": sorted(commands),
                    "problems": problems,
                    "used_by": uses.get((manifest.package, manifest.version), []),
                }
            )
        # A command that prints a manifest, and no registered package has its name
        # or starts its tasks with it from the same environment.
        names = {manifest.package for manifest in manifests}
        started = {
            (one["environment"]["bin"], command) for one in packages for command in one["commands"]
        }
        return {
            "default": places["default"],
            "packages": packages,
            "found": [
                one
                for one in places["found"]
                if one["command"]
                and one["name"] not in names
                and (one["bin"], one["command"]) not in started
            ],
            "missing": [
                {"package": package, "version": version, "used_by": users}
                for (package, version), users in sorted(uses.items())
                if (package, version) not in set(pairs)
            ],
            "reload": self.environments.reloadable,
        }

    def reload_environments(self) -> dict:
        """Read again which environment each task package has: a user installed one
        while the application runs. The application installs none."""
        if self.environments is None or not self.environments.reloadable:
            raise Refused(
                "the application did not choose the environments of this runner, "
                "and cannot read them again"
            )
        # A job can start now: it sees the old map or the new one.
        self.environments.reload()
        return self.packages_status()

    def register_command(self, command: str) -> Manifest:
        """Register the package of an environment of the place whose command prints
        its manifest: ``<command> manifest``. The runner looks for the command in the
        default environment, and then in the one of each task package."""
        try:
            return self.register_manifest(self.runner.command([command, "manifest"]))
        except Refused:
            raise
        except Exception as error:
            raise Refused(str(error)) from error

    # The workflow -----------------------------------------------------------------

    def write_workflow(
        self,
        dataset: str,
        workflow: dict,
        *,
        author: str | None = None,
        expect: Collection[str] | None = None,
    ) -> str:
        """Store the workflow as the user sends it, and return its revision after the
        write. A run request checks it.

        ``author``: the name of the agent that writes, or None for a person.
        ``expect``: the revisions that the sender wrote from; when the last revision
        is none of them, another request wrote the workflow since, and the write is
        refused as ``Stale`` with nothing stored. With None the write is on any
        revision. While "Hands off" is on, the write of an agent is refused as
        ``HandsOff``, in the transaction of the write."""
        self.store.dataset(dataset)
        revision, changed = self.store.write_workflow(
            dataset, workflow, datetime.now(UTC), author, expect, WRITE
        )
        self._changed(dataset)
        self.tell(dataset, author, "write", {"revision": str(revision), "changed": changed})
        return str(revision)

    def last_write(self, dataset: str) -> dict | None:
        """The last write of the workflow, for a page that follows the dataset: the
        revision that it made, its author and its time. The time is None for a
        workflow that no request wrote since a version of the application with no
        revisions. None when the application has no such dataset."""
        found = self.store.last_write(dataset)
        if found is None:
            return None
        return {
            "revision": str(found["revision"]),
            "author": authors.author(found["author"]),
            "time": found["time"],
        }

    def tell(self, dataset: str, author: str | None, action: str, detail: dict) -> None:
        """Tell the pages that follow a dataset what an agent did there: ``action``
        is ``write``, ``preview``, ``version``, ``run``, ``comparison`` or
        ``project``, and ``detail`` holds its numbers. The request of a person tells nothing: the
        person did it in a page."""
        if author is None:
            return
        entry = {
            "author": authors.author(author),
            "action": action,
            "time": authors.now(),
            "detail": detail,
        }
        self.events.add(dataset, ("activity", entry))

    # "Hands off" -------------------------------------------------------------------

    def hands_off(self, dataset: str) -> bool:
        """Whether the person asked that no agent change the dataset: see
        ``set_hands_off``. False for a dataset that the application does not have."""
        return self.store.hands_off(dataset)

    def set_hands_off(self, dataset: str, on: bool, *, author: str | None = None) -> bool:
        """Set "Hands off" on a dataset, or off again: while it is on, an agent reads and
        previews, saves a version and opens a comparison, and the application refuses
        its writes of the workflow, its restores (a restore is a write) and its runs,
        see ``Store.write_workflow`` and ``Store.start_run``, and its edit and its
        removal of the project, see ``change_project`` and ``forget_dataset``. A run that goes on is
        not stopped. Only a person sets it: ``author``, the name of an agent, is
        refused. The pages that follow the dataset hear the change. The flag is in
        the project, in the database: a reload, a second window and a new start of
        the server show it."""
        self.store.dataset(dataset)
        if author is not None:
            raise Refused('"Hands off" is a person\'s: an agent cannot set it, on or off')
        self.store.set_hands_off(dataset, on)
        return on

    # The colours of the steps ------------------------------------------------------

    def colours(self, dataset: str) -> dict[str, str]:
        """The colour that a person picked for a step or a scan, by its id: see
        ``set_colour``."""
        return self.store.colours(dataset)

    def set_colour(self, dataset: str, id: str, colour: str | None) -> dict[str, str]:
        """Pick the colour of a step or of a scan of the workflow, or none again
        (``None``: the page then gives it a colour by its order), and return the
        colours of the dataset. ``colour`` is a name of the palette of the page; the
        application keeps the name and knows no palette. The colours are of the
        project, in the database, and not of the workflow: a write of the workflow, a
        version, a restore and the file of an export do not hold them. The colour of
        an id that the workflow no longer has is dropped here. The pages that follow
        the dataset hear the change."""
        self.store.dataset(dataset)
        workflow = self.store.workflow(dataset)
        known = {one["id"] for kind in ("scans", "steps") for one in workflow.get(kind, [])}
        if id not in known:
            raise Refused(f"the workflow has no step and no scan {id}")
        if colour is not None and not COLOUR.fullmatch(colour):
            raise Refused("a colour is a name of the palette: small letters, digits and -")
        return self.store.set_colour(dataset, id, colour, known)

    # The versions of the workflow --------------------------------------------------

    @staticmethod
    def _saved(found: dict) -> dict:
        """A version that was saved, as an answer holds it."""
        return {
            "id": f"v{found['number']}",
            "name": found["name"],
            "time": found["time"],
            "author": authors.author(found["author"]),
        }

    @staticmethod
    def _copy_of_run(run: str, number: int, started: datetime | str) -> dict:
        """The copy of the workflow that a run holds, as a version: its name and its
        author are the run, and its time is the start of the run."""
        return {
            "id": f"run-{run}",
            "name": f"run {number}",
            "time": authors.utc(started),
            "author": authors.of_run(number),
        }

    def save_version(
        self, dataset: str, name: str, workflow: dict | None = None, *, author: str | None = None
    ) -> dict:
        """Keep a workflow under a name, to come back to it: ``workflow``, or the
        workflow of the dataset as it is now. It is stored as it is, like a write of
        the workflow: a run request checks a workflow. The id names the version, and
        two versions can have one name. To restore a version is to write its
        workflow.

        ``author``: the name of the agent that saves, or None for a person."""
        found = self._saved(self.store.save_version(dataset, name, workflow, author))
        self._changed(dataset)
        self.tell(dataset, author, "version", {"id": found["id"], "name": found["name"]})
        return found

    def versions(self, dataset: str) -> list[dict]:
        """The versions of the workflow of a dataset, the newest first, each with no
        workflow: the ones that a person or an agent saved, and the copy that each
        run holds."""
        self.store.dataset(dataset)
        found = [self._saved(one) for one in self.store.versions(dataset)]
        found += [self._copy_of_run(*one) for one in self.store.run_starts(dataset)]
        return sorted(found, key=lambda one: datetime.fromisoformat(one["time"]), reverse=True)

    def version(self, dataset: str, id: str) -> dict:
        """One version with its workflow: ``v<number>`` is one that was saved, and
        ``run-<id of the run>`` the copy of a run, as the record of the run holds
        it. ``KeyError`` when the dataset has no such version."""
        self.store.dataset(dataset)
        if id.startswith("run-"):
            run = self.store.run(id.removeprefix("run-"))
            if run is not None and run["record"].dataset == dataset:
                record = run["record"]
                copy = self._copy_of_run(str(record.run), run["number"], record.started)
                return copy | {"workflow": record.workflow.model_dump(mode="json", by_alias=True)}
        elif (number := numbered("v", id)) is not None:
            saved = self.store.version(dataset, number)
            if saved is not None:
                return self._saved(saved) | {"workflow": saved["workflow"]}
        raise KeyError(f"the dataset {dataset} has no version {id}")

    # The comparisons ---------------------------------------------------------------

    @staticmethod
    def _comparison(found: dict) -> dict:
        """A comparison as an answer holds it."""
        return {
            "id": f"c{found['number']}",
            "question": found["question"],
            "image": found["image"],
            "a": found["a"],
            "b": found["b"],
            "author": authors.author(found["author"]),
            "state": found["state"],
            "choice": found["choice"],
        }

    def open_comparison(
        self,
        dataset: str,
        question: str,
        image: str,
        a: dict,
        b: dict,
        *,
        author: str | None = None,
    ) -> dict:
        """Ask a person which of two results is the better one, when no number says
        it: two labels of one image, which a page shows side by side. ``a`` and
        ``b`` each hold ``node``, the path of a label of the image, and ``note``, a
        few words on it for the person. The nodes are records of the dataset: the
        application opens no file of them.

        ``author``: the name of the agent that asks, or None for a person. The
        pages that follow the dataset get the id of the comparison."""
        self.store.dataset(dataset)
        reasons = []
        found = self.store.node(dataset, image)
        if found is None:
            reasons.append(f"the dataset {dataset} has no node {image}")
        elif found["type"] != "image":
            reasons.append(
                f"a comparison is on an image: the node {image} has the type {found['type']}"
            )
        is_image = not reasons
        for path in (a["node"], b["node"]):
            found = self.store.node(dataset, path)
            if found is None:
                reasons.append(f"the dataset {dataset} has no node {path}")
            elif found["type"] != "label":
                reasons.append(
                    f"a comparison is of two labels: the node {path} has the type {found['type']}"
                )
            elif is_image and found["parent"] != image:
                reasons.append(
                    f"a comparison is of two labels of one image: {path} is no label of {image}"
                )
        if a["node"] == b["node"]:
            reasons.append("a comparison is of two labels: a and b name the same node")
        if reasons:
            reasons = list(dict.fromkeys(reasons))
            raise Refused(reasons[0], reasons)
        document = {
            "question": question,
            "image": image,
            "a": {"node": a["node"], "note": a.get("note", "")},
            "b": {"node": b["node"], "note": b.get("note", "")},
        }
        opened = self._comparison(self.store.open_comparison(dataset, document, author))
        self.events.add(dataset, ("comparison", opened["id"]))
        self.tell(dataset, author, "comparison", {"id": opened["id"], "question": question})
        return opened

    def comparisons(self, dataset: str, state: str | None = None) -> list[dict]:
        """The comparisons of a dataset, in the order in which they were opened. With
        ``state``, the ones that are ``open`` or the ones that are ``chosen``."""
        self.store.dataset(dataset)
        return [self._comparison(one) for one in self.store.comparisons(dataset, state)]

    def comparison(self, dataset: str, id: str) -> dict:
        """One comparison: what it asks, who asks, its state (``open`` or
        ``chosen``) and its choice (``a``, ``b`` or None). ``KeyError`` when the
        dataset has no such comparison."""
        self.store.dataset(dataset)
        number = numbered("c", id)
        found = self.store.comparison(dataset, number) if number is not None else None
        if found is None:
            raise KeyError(f"the dataset {dataset} has no comparison {id}")
        return self._comparison(found)

    def choose(self, dataset: str, id: str, choice: str, *, author: str | None = None) -> dict:
        """Record which of the two results a person chose: ``a`` or ``b``. The
        choice is a person's: an agent asks, and waits for it. A comparison is
        chosen one time, since the one that asked can have read the choice; the
        same choice again changes nothing."""
        self.store.dataset(dataset)
        if author is not None:
            raise Refused(
                "the choice of a comparison is a person's: an agent asks, and waits for it"
            )
        if choice not in ("a", "b"):
            raise Refused(f"the choice of a comparison is a or b, and not {choice!r}")
        number = numbered("c", id)
        found, changed = (
            self.store.choose(dataset, number, choice) if number is not None else (None, False)
        )
        if found is None:
            raise KeyError(f"the dataset {dataset} has no comparison {id}")
        if found["choice"] != choice:
            raise Refused(f"the comparison {id} has its choice: {found['choice']}")
        if changed:
            self._changed(dataset)
        return self._comparison(found)

    def _workflow(self, dataset: str, draft: dict | None = None) -> Workflow:
        try:
            return Workflow.model_validate(self.store.workflow(dataset) if draft is None else draft)
        except ValidationError as error:
            raise Refused(f"the workflow is not valid: {reasons_of(error)}") from error

    def check(self, dataset: str, draft: dict | None = None) -> list[str]:
        """The reasons why a run request is refused for the workflow, except that
        another request changes the dataset."""
        record = self.store.dataset(dataset)
        try:
            workflow = self._workflow(dataset, draft)
        except Refused as reason:
            return [str(reason)]
        probes = {one.scan: one.probe.provenance for one in self.store.scan_lists(dataset)}
        return self._check(workflow, record.ome_zarr_version, probes)

    def _check(self, workflow: Workflow, version: str, probes: dict | None) -> list[str]:
        """The reasons for a workflow and a version of OME-Zarr. ``probes`` holds the
        provenance of the last probe of each scan; with None, a workflow of no
        dataset is checked, and no scan has to have probed."""
        reasons = []
        definitions, scan_tasks = self.store.definitions(version), self.store.scan_tasks(version)
        declared: dict[str, tuple[set[str], bool]] = {}
        for scan in workflow.scans:
            task = scan_tasks.get((scan.task.package, scan.task.name, scan.task.version))
            if task is None:
                reasons.append(
                    f"the scan {scan.id} names a scan task that no manifest has for "
                    f"OME-Zarr {version}: {scan.task.package} {scan.task.name} "
                    f"{scan.task.version}"
                )
                continue
            declared[scan.id] = (set(task.outputs), task.other_outputs)
            reasons += self._parameters(f"the scan {scan.id}", task, scan.parameters)
        for step in workflow.steps:
            task = definitions.get((step.task.package, step.task.name, step.task.version))
            if task is None:
                reasons.append(
                    f"the step {step.id} names a task that no manifest has for "
                    f"OME-Zarr {version}: {step.task.package} {step.task.name} "
                    f"{step.task.version}"
                )
                continue
            declared[step.id] = (set(task.outputs), task.other_outputs)
            reasons += self._parameters(f"the step {step.id}", task, step.parameters)

        # An entry of ``from`` names an output that its task declares.
        def entries_of(selection):
            parts = selection.related if isinstance(selection, RelatedSelection) else [selection]
            for part in parts:
                for entry in part.from_:
                    if isinstance(entry, SourceEntry):
                        yield from workflow.sources.get(entry.source, ())
                    else:
                        yield entry

        for step in workflow.steps:
            for selection in [step.primary, *step.secondary.values()]:
                for entry in entries_of(selection):
                    if isinstance(entry, DatasetEntry):
                        continue
                    name = entry.scan if isinstance(entry, ScanEntry) else entry.step
                    output = entry.output
                    if name in declared and output and output not in declared[name][0]:
                        reasons.append(
                            f"the step {step.id} names the output {output}, which "
                            f"{name} does not declare"
                        )
        # A scan has probed since its id, its task or its parameters changed.
        if probes is None:
            return list(dict.fromkeys(reasons))
        for scan in workflow.scans:
            last = probes.get(scan.id)
            if last is None or last.task != scan.task or last.parameters != scan.parameters:
                reasons.append(f"the scan {scan.id} has not probed: send a scan request")
        return list(dict.fromkeys(reasons))

    @staticmethod
    def _parameters(what: str, task, parameters: dict) -> list[str]:
        try:
            jsonschema.validate(parameters, task.parameters)
        except jsonschema.ValidationError as error:
            return [f"the parameters of {what}: {error.message}"]
        except jsonschema.SchemaError as error:
            return [f"the schema of the task {task.name} is not valid: {error.message}"]
        return []

    def analysis(self, dataset: str, draft: dict | None = None):
        """One reading of the workflow, or of a draft, on the records as they are now.
        It changes nothing."""
        try:
            return analyse(self.store, dataset, self._workflow(dataset, draft))
        except RecordsNotValid as error:
            raise Refused(str(error)) from None

    MAX_NEW = 2000  # the most predicted nodes in one answer

    def effect(self, analysis, version: str) -> dict:
        """What the next run does to the nodes, beside what the preview of the
        specification says: each node that a job of the run creates, as the predictor
        gives it before the job runs; the outputs that no one can predict; and the
        nodes whose data the run removes.

        ``new``: the node of each exact output of a job that is not applied, with
        its step, whether its job starts now (``ready``) or waits for another job,
        and whether a node with its path exists now (``replaces``). ``new_more``:
        how many the answer leaves out. ``unpredicted``: for a step with jobs, each
        output that its task promises as ``maybe``: the task says which nodes when
        it runs. ``cleared``: the nodes of a temporary step that the run clears.

        ``gone``: the nodes of a job that the preview names as "overwrite", "maybe
        overwrite" or "not seen", and that no step of the workflow can create again.
        The preview finds the group of a node by its task, and gives a node that a
        job created from a node of a group the same group. So the node of a step
        that the user removed is "overwrite" when another step has its task and
        takes the same primary node, or when a node that it comes from is
        "overwrite": the run deletes it, and no job creates it again. A user must
        know that such a node does not come back.

        A node comes back when the workflow requires its job: the run deletes each
        node of the job, and the job runs again. It comes back too when another job
        that the workflow requires names its place as an exact output. When the plan
        cannot name the place, the answer is by the step: see ``_can_come``.

        ``reasons``: why the run has each job, or each job that waits, see
        ``JobReason`` of the engine; ``reasons_more``: how many the answer leaves
        out. ``step_reasons``: the same in groups, for each step with jobs. The page
        cannot compute them: a record holds the parameters with the defaults filled
        in, and the workflow holds them as they are written."""
        starts = {job.hash for job in analysis.jobs}
        there = {(record.path, record.id) for record in analysis.index.all}
        new = []
        for record in analysis.predicted.values():
            job = analysis.index.job_of.get(record.hash, "")
            parent = record.parent
            new.append(
                {
                    "path": record.path,
                    "id": record.id,
                    "type": record.type,
                    "name": record.name,
                    "role": record.fractal.role,
                    "parent": {"path": parent.path, "id": parent.id} if parent else None,
                    "output": record.output,
                    "step": analysis.required.get(job),
                    "ready": job in starts,
                    "replaces": (record.path, record.id) in there,
                }
            )
        new.sort(key=lambda one: (one["path"], one["id"] or ""))
        definitions = self.store.definitions(version)
        unpredicted = []
        for work in analysis.steps.values():
            task = work.step.task
            definition = definitions.get((task.package, task.name, task.version))
            jobs = work.jobs + work.waiting
            if definition is None or not jobs:
                continue
            for name, output in definition.outputs.items():
                if output.promise == "maybe":
                    unpredicted.append(
                        {"step": work.step.id, "output": name, "type": output.type, "jobs": jobs}
                    )
        # The place of each exact output of each job that the workflow requires, as
        # the predictor names it: the job has run, or runs in the next run.
        again = set()
        for outputs in analysis.outputs.values():
            for name, node in outputs.items():
                if node.path is None:  # an auxiliary node: its parent and its id
                    again.add((node.parent.path, f"{name}/{node.name}"))
                else:
                    again.add((node.path, None))
        gone, known = [], {}
        for ref, group in analysis.groups.items():
            record = analysis.index.by_ref[ref]
            if group == 0 or not isinstance(record.provenance, JobProvenance):
                continue
            if analysis.index.job_of.get(record.hash) in analysis.required or ref in again:
                continue
            if not self._can_come(analysis, definitions, record, known):
                gone.append(ref)
        gone.sort(key=lambda ref: (ref[0], ref[1] or ""))
        reasons = [self._reason(one) for one in analysis.reasons()]
        return {
            "new": new[: self.MAX_NEW],
            "new_more": max(0, len(new) - self.MAX_NEW),
            "unpredicted": unpredicted,
            "cleared": [{"path": path, "id": node_id} for path, node_id in analysis.clears],
            "gone": [{"path": path, "id": node_id} for path, node_id in gone],
            "reasons": reasons[: self.MAX_NEW],
            "reasons_more": max(0, len(reasons) - self.MAX_NEW),
            "step_reasons": self._step_reasons(analysis, reasons),
        }

    @staticmethod
    def _reason(reason) -> dict:
        """The reason of one job of the next run, see ``JobReason``."""
        task = reason.task
        return {
            "step": reason.step,
            "primary": {"path": reason.primary.path, "id": reason.primary.id},
            "kind": reason.kind,
            "nodes": [{"path": one.path, "id": one.id} for one in reason.nodes],
            "task": {"before": task[0], "now": task[1]} if task else None,
            "parameters": reason.parameters,
            "inputs": [{"name": name, "after": after} for name, after in reason.inputs.items()],
        }

    def reasons_of_node(self, analysis, node: NodeRef) -> list[dict]:
        """The reason whose job of before made the node, in a list, with no limit
        of the answer: a job of before answers for one job. An empty list for a node
        that is current, or that no job of the run replaces."""
        ref = (node.path, node.id)
        return [
            self._reason(one)
            for one in analysis.reasons()
            if any((made.path, made.id) == ref for made in one.nodes)
        ]

    MAX_GROUPS = 20  # the most groups of one kind for a step

    def _step_reasons(self, analysis, reasons: list[dict]) -> list[dict]:
        """The reasons of the jobs of each step, in groups, for a step with jobs: how
        many jobs are ``new``, ``changed`` or ``again``; each change of the version of
        the task, each change of a parameter with its two values, and each node
        argument with the steps after which it runs, with the count of its jobs. The
        groups with the most jobs come first; ``more`` counts the ones left out.

        A job that waits blind (a selection of the step waits for another step, and
        the plan does not know the job yet) has no reason: a step whose jobs all
        wait blind has no entry, while the preview counts them as waiting."""
        steps: dict[str, dict] = {}
        for reason in reasons:
            step = steps.setdefault(
                reason["step"],
                {"kinds": {}, "task": {}, "parameters": {}, "inputs": {}},
            )
            step["kinds"][reason["kind"]] = step["kinds"].get(reason["kind"], 0) + 1
            groups = [("task", reason["task"])] if reason["task"] else []
            groups += [("parameters", one) for one in reason["parameters"]]
            groups += [("inputs", one) for one in reason["inputs"]]
            for kind, group in groups:
                key = json.dumps(group, sort_keys=True)
                step[kind][key] = step[kind].get(key, 0) + 1
        found = []
        for step_id in analysis.steps:
            if step_id not in steps:
                continue
            step = steps[step_id]
            one = {"step": step_id} | {
                kind: step["kinds"].get(kind, 0) for kind in ("new", "changed", "again")
            }
            more = 0
            for kind in ("task", "parameters", "inputs"):
                groups = sorted(step[kind].items(), key=lambda item: -item[1])
                one[kind] = [json.loads(key) | {"jobs": jobs} for key, jobs in groups]
                more += max(0, len(groups) - self.MAX_GROUPS)
                one[kind] = one[kind][: self.MAX_GROUPS]
            found.append(one | {"more": more})
        return found

    def _can_come(self, analysis, definitions: dict, record, known: dict[str, bool]) -> bool:
        """Whether a step of the workflow can create the node of a job again, at a
        place that the plan does not name. Such a step has the task of the job, and:

        - it takes the primary node of the job, and the plan does not know its job
          yet (a selection of the step waits for another step); or
        - it does not take that node, and the plan does not know each job that the
          step still gets, see ``_jobs_known``; or
        - it has a job to run, on that node or on another one, and the node is of an
          output that the task promises as ``maybe``, or of no output when the task
          has other outputs: the task says which nodes when it runs.

        A step whose job on that node is blocked or refused creates nothing. A step
        whose job on that node is applied has its nodes already, and this node is
        none of them. A step whose jobs to come the plan knows creates their exact
        outputs at the places that the caller has. So the node of a trial is gone
        when the step before it runs again: the segmentation waits for the new
        images, and the plan names its labels.

        ``known`` keeps the answer of ``_jobs_known`` for each step, for one preview."""
        provenance = record.provenance
        for work in analysis.steps.values():
            task = work.step.task
            if (task.package, task.name) != (provenance.task.package, provenance.task.name):
                continue
            kind = work.outcome.get(provenance.primary.node)
            if kind == "blind":
                return True
            if kind is None:
                if not self._jobs_known(analysis, definitions, work.step.id, known):
                    return True
                runs = bool(work.jobs or work.waiting)
            else:
                runs = kind in ("jobs", "waiting")
            definition = definitions.get((task.package, task.name, task.version))
            if runs and definition is not None:
                declared = definition.outputs.get(record.output) if record.output else None
                if declared is None and definition.other_outputs:
                    return True
                if declared is not None and declared.promise == "maybe":
                    return True
        return False

    def _jobs_known(self, analysis, definitions: dict, step: str, known: dict[str, bool]) -> bool:
        """Whether the plan knows each job that a step still gets. Then each exact
        output of its jobs to come is a predicted node of the plan.

        The engine has this answer for a whole step, and only for a task whose
        outputs are all exact (``Resolver.known``, set in ``Analysis._step``). Here
        it is by output: a step that takes the exact output of a task with other
        outputs gets only candidates that the plan names. A real converter is such
        a task.

        The plan knows the jobs of a step that is closed, and of a step with no
        registered task: none comes. Else it knows them when:

        - no candidate of the step waits for an answer that is not final, and no
          ``has_derived`` of its primary selection names a step that is not closed;
        - no condition of its primary selection or of its task reads a free value
          while a step that it names is not closed: a node to come has none yet;
        - each entry of its primary selection gives only nodes that exist or that
          the plan predicts: the dataset, a scan, a step that is closed, or a step
          whose jobs the plan knows, for an output that its task promises as
          ``exact`` (with no output in the entry: for every output, and no other).

        A case that this does not name counts as not known: the node "can come"."""
        if step in known:
            return known[step]
        known[step] = False  # an entry names an earlier step: this ends a workflow that does not
        work = analysis.steps.get(step)
        if work is not None:
            known[step] = self._knows_jobs(analysis, definitions, work, known)
        return known[step]

    def _knows_jobs(self, analysis, definitions: dict, work, known: dict[str, bool]) -> bool:
        def definition_of(one):
            task = one.step.task
            return definitions.get((task.package, task.name, task.version))

        resolver, definition = analysis.resolver, definition_of(work)
        if work.closed or definition is None:
            return True
        if work.blind or work.primary_waits:
            return False
        primary = work.step.primary
        free = resolver.reads_free(primary.where) or any(
            resolver.reads_free(argument.accepts.where)
            for argument in [definition.primary, *definition.secondary.values()]
        )
        if free and not work.can_close:
            return False
        for entry in resolver.expand(primary.from_):
            if not isinstance(entry, StepEntry):
                continue  # the dataset, or a scan: a run starts no probe
            before = analysis.steps.get(entry.step)
            if before is None:
                return False
            source = definition_of(before)
            if before.closed or source is None:
                continue  # no node of it comes
            if entry.output is None:
                exact = not source.other_outputs and all(
                    output.promise == "exact" for output in source.outputs.values()
                )
            else:
                # An output that the task does not declare gives no node.
                declared = source.outputs.get(entry.output)
                exact = declared is None or declared.promise == "exact"
            if not exact or not self._jobs_known(analysis, definitions, entry.step, known):
                return False
        return True

    # The scan request -------------------------------------------------------------

    def scan(self, dataset: str, scans: list[str] | None = None) -> list[ProbeRecord]:
        """Start a probe of each scan, apply it, and return the probe records."""
        record = self.store.dataset(dataset)
        workflow = self._workflow(dataset)
        by_id = {scan.id: scan for scan in workflow.scans}
        scan_tasks = self.store.scan_tasks(record.ome_zarr_version)
        todo = []
        for name in scans if scans is not None else list(by_id):
            if name not in by_id:
                raise Refused(f"the workflow has no scan {name}")
            scan = by_id[name]
            task = scan_tasks.get((scan.task.package, scan.task.name, scan.task.version))
            if task is None:
                raise Refused(
                    f"no registered scan task {scan.task.package} {scan.task.name} "
                    f"{scan.task.version} for OME-Zarr {record.ome_zarr_version}"
                )
            for reason in self._parameters(f"the scan {name}", task, scan.parameters):
                raise Refused(reason)
            try:
                outputs = predict_scan(task, scan.parameters)
            except PredictRefused as reason:
                raise Refused(str(reason)) from reason
            todo.append((scan, task, outputs))
        self._take(dataset, "a scan request")
        try:
            request = uuid.uuid4()
            done = []
            for scan, task, outputs in todo:
                provenance = ProbeProvenance(
                    scheme=1, scan=scan.id, task=scan.task, parameters=scan.parameters
                )
                job = ProbeJob(
                    run=request,
                    job=uuid.uuid4(),
                    hash=provenance_hash(provenance),
                    scan=scan.id,
                    ome_zarr_version=record.ome_zarr_version,
                    dataset_folder=record.folder,
                    task=scan.task,
                    command=task.command,
                    exact=tuple(
                        name for name, output in task.outputs.items() if output.promise == "exact"
                    ),
                    parameters=scan.parameters,
                )
                self.store.add_jobs(
                    [
                        ProbeRecord(
                            run=request,
                            job=job.job,
                            hash=job.hash,
                            state="submitted",
                            dataset=dataset,
                            scan=scan,
                        )
                    ]
                )
                try:
                    for update in self.runner.run(record, [job], lambda: False):
                        self.store.update_job(update)
                        self._changed(dataset)
                    ended = self.store.job(job.job)
                    if ended is not None and ended.state == "done":
                        document = ApplyInput(
                            dataset=record, jobs=(JobToApply(job=job, outputs=outputs),)
                        )
                        try:
                            text = self.runner.system_task(record, "apply", document)
                        except Exception as error:
                            self._fail(job.job, str(error))
                            raise Refused(str(error)) from error
                        result = ApplyResult.model_validate_json(text)
                        self.store.end_apply(dataset, result, [job.job])
                        self._records_of_same_nodes(record, result)
                        if result.refused:
                            texts = "; ".join(one.text for one in result.refused[:3])
                            raise Refused(f"the apply refused the probe of {scan.id}: {texts}")
                finally:
                    # A probe that has not ended, or is done and not applied, holds
                    # the dataset: no error leaves one behind (A10).
                    self._end_probe(job.job, "the scan request failed")
                done.append(self.store.job(job.job))
            return done
        finally:
            self._release(dataset)

    def _records_of_same_nodes(self, record: DatasetRecord, result: ApplyResult) -> None:
        """An apply result holds no record of a node that the probe returns and that
        the ledger holds already. The server has that record from the apply that
        wrote the node, unless that apply stopped before its answer: the node is on
        the disk and in the ledger, and no later apply returns its record. So when
        the job line of a probe names a node that has no record, the application
        takes the records from a sync."""
        known = {one.hash for one in self.store.node_records(record.name)}
        if all(hash_ in known for line in result.jobs for hash_ in line.nodes):
            return
        text = self.runner.system_task(record, "sync", SyncInput(dataset=record))
        self.store.sync(record.name, SyncResult.model_validate_json(text))

    # The viewer -------------------------------------------------------------------

    VIEWABLE = ("plate", "well", "image", "label")

    def view(self, dataset: str, path: str) -> dict:
        """Open a node in napari, on the desktop. The node is one of the
        records of the dataset, of a type that the viewer reads; the application
        opens no file of it."""
        record = self.store.dataset(dataset)
        found = [one for one in self.store.node_records(dataset) if one.path == path]
        if not found:
            raise Refused(f"the dataset {dataset} has no node {path}")
        if found[0].type not in self.VIEWABLE:
            raise Refused(
                f"the viewer opens a {', '.join(self.VIEWABLE)}: {path} is a {found[0].type}"
            )
        try:
            pid = self.desktop.open_viewer(record, path)
        except Exception as error:  # napari cannot start
            raise Refused(str(error)) from error
        return {"opened": path, "process": pid}

    def files(self, dataset: str, origins: Sequence[str] = (), path: str | None = None) -> dict:
        """Where a viewer in a page reads the files of a dataset. The application
        opens no file of a dataset, and so it serves none: its data service starts
        a read-only server of them at the place of the dataset, and this is its
        address, with a token. Only a page of ``origins`` reads an answer of it.

        With ``path``, the node is one of the records of the dataset, of a type that
        a viewer reads, and the answer holds its address too."""
        record = self.store.dataset(dataset)
        answer: dict = {}
        if path is not None:
            found = [one for one in self.store.node_records(dataset) if one.path == path]
            if not found:
                raise Refused(f"the dataset {dataset} has no node {path}")
            if found[0].type not in self.VIEWABLE:
                raise Refused(
                    f"the viewer opens a {', '.join(self.VIEWABLE)}: {path} is a {found[0].type}"
                )
            answer = {"path": path, "type": found[0].type}
        if self.data is None:
            raise Refused("the application has no data service")
        try:
            address = self.data.address(record, origins)
        except Exception as error:  # the data service cannot start
            raise Refused(str(error)) from error
        if path is not None:
            answer["node"] = f"{address}/{quote(path)}"
        return {"url": address} | answer

    def stop_files(self, dataset: str) -> dict:
        """End the server of the files of a dataset: no page looks at it."""
        self.store.dataset(dataset)
        return {"stopped": bool(self.data is not None and self.data.stop(dataset))}

    # The run ----------------------------------------------------------------------

    def start_run(self, dataset: str, author: str | None = None) -> RunRecord:
        """``author``: the name of the agent that starts the run, or None for a
        person. While "Hands off" is on, the run of an agent is refused as
        ``HandsOff``: first, so that the agent reads this reason and not another, and
        again in the transaction that stores the run."""
        self.store.dataset(dataset)
        if author is not None and self.hands_off(dataset):
            raise HandsOff(dataset, RUN)
        reasons = self.check(dataset)
        if reasons:
            raise Refused(reasons[0], reasons)
        self._take(dataset, "a run")
        try:
            # A request can write the workflow between the check and the take. The
            # run uses the workflow that it reads now, one time, and checks that one.
            stored = self.store.workflow(dataset)
            reasons = self.check(dataset, stored)
            if reasons:
                raise Refused(reasons[0], reasons)
            record = RunRecord(
                run=uuid.uuid4(),
                dataset=dataset,
                request=RunRequest(dataset=dataset),
                workflow=self._workflow(dataset, stored),
                state="active",
                started=datetime.now(UTC),
            )
            number = self.store.start_run(record, author, RUN)
        except BaseException:
            self._release(dataset)
            raise
        self.tell(dataset, author, "run", {"run": str(record.run), "number": number})
        stop = self._stops[record.run] = threading.Event()
        # Each write of the loop is an event of the store: the loop tells no more.
        loop = Loop(self.store, self.runner, record, stop.is_set)

        def work() -> None:
            try:
                loop.run()  # it writes its error with the end of the run
            except Exception as error:  # a mistake of the application, not of a job
                self.store.end_run(
                    record.run,
                    "stopped",
                    datetime.now(UTC),
                    f"{type(error).__name__}: {error}",
                    "application",
                )
            finally:
                self._stops.pop(record.run, None)
                self._release(dataset)

        thread = self._threads[record.run] = threading.Thread(target=work, daemon=True)
        thread.start()
        return record

    def stop_run(self, run: uuid.UUID | str) -> None:
        stop = self._stops.get(uuid.UUID(str(run)))
        if stop is None:
            raise Refused("the run is not active")
        stop.set()

    def wait(self, run: uuid.UUID | str, timeout: float | None = None) -> RunRecord:
        """Wait for the end of a run, and return its record."""
        thread = self._threads.pop(uuid.UUID(str(run)), None)
        if thread is not None:
            thread.join(timeout)
        found = self.store.run(run)
        if found is None:
            raise KeyError(f"no run {run}")
        return found["record"]

    def run(self, dataset: str) -> RunRecord:
        """A run from its start to its end."""
        return self.wait(self.start_run(dataset).run)

    # The delete that a user starts ------------------------------------------------

    def nodes_to_delete(self, dataset: str, nodes: Sequence[dict | NodeRef]) -> list[NodeRef]:
        refs = [NodeRef.model_validate(node) for node in nodes]
        return delete_cascade(self.store.node_records(dataset), refs)

    def delete_nodes(self, dataset: str, nodes: Sequence[dict | NodeRef]) -> DeleteResult:
        record = self.store.dataset(dataset)
        self._take(dataset, "a delete")
        try:
            # docs/server.md: a run that stopped can leave waiting job results. The
            # records do not hold their nodes, so the apply comes before the delete.
            # When the apply fails, the delete does not start.
            try:
                apply_results(self.store, self.runner, record, self.store.unapplied(dataset))
            except FrameworkFailed as error:
                raise Refused(f"the apply before the delete failed: {error}") from error
            stored = StoredDelete(
                dataset=dataset,
                system_task="delete",
                nodes=tuple(self.nodes_to_delete(dataset, nodes)),
            )
            self.store.store_delete(stored)
            document = DeleteInput(dataset=record, nodes=stored.nodes)
            try:
                text = self.runner.system_task(record, "delete", document)
            except Exception as error:
                if getattr(error, "code", None) == REFUSED:
                    # The delete refused its input and changed nothing: a delete that
                    # stays stored would start again, and fail again, in each run.
                    self.store.remove_delete(stored)
                raise Refused(str(error)) from error
            result = DeleteResult.model_validate_json(text)
            self.store.end_delete(stored, result)
            return result
        finally:
            self._release(dataset)
