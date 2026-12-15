"""The project of a dataset: a title, a description and three times beside the
dataset record, and what the list of the projects says about each one.
The runner, the data service and the desktop are of the test: they start no
process. The home folder is below ``tmp_path``."""

import json
import sqlite3
from datetime import datetime
from pathlib import Path

import pytest
from fractal_app_lite.application import Application, Busy, Refused
from fractal_app_lite.projects import ProjectRecord, name_of, unique
from fractal_app_lite.store import Store
from fractal_hash import DATASET_HASH
from fractal_spec.models.node.db import DatasetRecord
from fractal_spec.models.sync.common import SyncResult

DATASET_DOCUMENT = "fractal_dataset.json"  # the disk side names it so, in 0.5


class Runner:
    """A sync finds a dataset with no node. It is also the data service and the
    desktop of the application."""

    def __init__(self):
        self.stopped: list[str] = []  # the datasets whose file server was asked to end
        self.served: list[tuple] = []

    def folders(self, path=None, hidden=False) -> dict:
        """Every folder is there, and empty."""
        return {"exists": True, "folder": True, "dataset": False, "entries": 0, "error": None}

    def address(self, dataset, origins=()) -> str:
        self.served.append((dataset.name, dataset.folder, tuple(origins)))
        return "http://127.0.0.1:4321/token"

    def stop(self, dataset) -> bool:
        self.stopped.append(dataset if isinstance(dataset, str) else dataset.name)
        return True

    def system_task(self, dataset, name, document) -> str:
        root = {"path": ".", "type": "collection", "name": dataset.name, "hash": DATASET_HASH}
        return SyncResult(
            records=[root], jobs=[], scans=[], missing=[], unlisted=[]
        ).model_dump_json()


@pytest.fixture
def app(tmp_path):
    return of(tmp_path, Runner())


def of(tmp_path, runner):
    return Application(tmp_path / "home", runner, files=runner, desktop=runner)


def test_a_name_for_the_dataset_of_a_title():
    assert name_of("Plate 12, DAPI / GFP") == "Plate-12-DAPI-GFP"
    assert name_of("  screen_2026.12  ") == "screen_2026.12"
    assert name_of("../..") == "project" and name_of("é è") == "project"
    assert len(name_of("x" * 300)) == 64
    assert unique("screen", {"other"}) == "screen"
    assert unique("screen", {"screen", "screen-2"}) == "screen-3"


def test_a_new_dataset_is_a_project(app, tmp_path):
    app.register_dataset("screen", str(tmp_path / "screen"))
    project = app.store.project("screen")
    assert project.title == "screen" and project.description == ""
    assert isinstance(project.created, datetime) and project.opened is None
    assert project.edited is None

    app.register_dataset("other", str(tmp_path / "other"), title="Plate 12", description="DAPI")
    assert app.store.project("other").title == "Plate 12"
    assert app.store.project("other").description == "DAPI"
    for title in ("", "   ", "two\nlines", "x" * 121):
        with pytest.raises(Refused, match="the project is not valid"):
            app.register_dataset("third", str(tmp_path / "third"), title=title or " ")
    assert [one.name for one in app.store.datasets()] == ["other", "screen"]
    assert not (tmp_path / "third").exists()


def test_a_title_and_a_description_change_and_the_name_stays(app, tmp_path):
    app.register_dataset("screen", str(tmp_path / "screen"))
    created = app.store.project("screen").created
    changed = app.change_project("screen", title="  Plate 12  ")
    assert changed.title == "Plate 12" and changed.created == created
    app.change_project("screen", description="two\nlines are a description")
    project = app.store.project("screen")
    assert project.title == "Plate 12" and project.description.startswith("two\nlines")
    with pytest.raises(Refused, match="one line"):
        app.change_project("screen", title="two\nlines")
    with pytest.raises(KeyError):
        app.change_project("nothing", title="x")
    assert [one.name for one in app.store.datasets()] == ["screen"]


def told(app, dataset: str) -> list[dict]:
    """What the application told the pages that follow the dataset of an agent."""
    return [event[1] for event in app.events.since(dataset, 0)[0] if event[0] == "activity"]


def test_an_edit_of_an_agent_tells_the_pages_what_changed(app, tmp_path):
    app.register_dataset("screen", str(tmp_path / "screen"))
    # The edit of a person tells no action: the person did it in a page.
    app.change_project("screen", title="Plate 12", description="DAPI")
    assert told(app, "screen") == []

    app.change_project("screen", title="Plate 13", author="Claude")
    app.change_project("screen", description="DAPI and GFP", author="Claude")
    app.change_project("screen", title="Plate 14", description="", author="Claude")
    found = told(app, "screen")
    assert [(one["action"], one["detail"]) for one in found] == [
        ("project", {"changed": ["title"]}),
        ("project", {"changed": ["description"]}),
        ("project", {"changed": ["title", "description"]}),
    ]
    assert all(one["author"] == {"kind": "agent", "name": "Claude"} for one in found)
    assert all(one["time"] for one in found)

    # What changed is what is not as before: the same title again is no change, and
    # an edit that changes nothing tells nothing.
    app.change_project("screen", title="Plate 14", description="one more", author="Claude")
    assert told(app, "screen")[-1]["detail"] == {"changed": ["description"]}
    app.change_project("screen", title=" Plate 14 ", author="Claude")
    assert len(told(app, "screen")) == 4
    # An edit that is refused tells nothing either.
    with pytest.raises(Refused, match="one line"):
        app.change_project("screen", title="two\nlines", author="Claude")
    assert len(told(app, "screen")) == 4
    project = app.store.project("screen")
    assert (project.title, project.description) == ("Plate 14", "one more")


def test_an_agent_removes_a_project_and_not_one_with_a_run_that_goes_on(app, tmp_path):
    for name in ("screen", "other"):
        app.register_dataset(name, str(tmp_path / name))
        (tmp_path / name).mkdir()
    # A request that changes the dataset now, as a run does: refused, for an agent
    # as for a person.
    app._take("screen", "a run")
    try:
        for author in (None, "Claude"):
            with pytest.raises(Busy, match="a run changes the dataset screen now"):
                app.forget_dataset("screen", author=author)
    finally:
        app._release("screen")
    assert [one.name for one in app.store.datasets()] == ["other", "screen"]

    app.forget_dataset("screen", author="Claude")
    assert [one.name for one in app.store.datasets()] == ["other"]
    # The folder stays, and the file server of the project is asked to end.
    assert (tmp_path / "screen").is_dir() and app.runner.stopped == ["screen"]
    with pytest.raises(KeyError):
        app.store.project("screen")


def test_the_times_of_a_project(app, tmp_path):
    app.register_dataset("screen", str(tmp_path / "screen"))
    app.open_project("screen")
    opened = app.store.project("screen").opened
    assert isinstance(opened, datetime) and app.store.project("screen").edited is None

    # A write that changes the workflow is an edit; the same workflow again is none.
    app.write_workflow("screen", {"steps": [], "filters": {}})
    edited = app.store.project("screen").edited
    assert isinstance(edited, datetime)
    app.write_workflow("screen", {"steps": [], "filters": {}})
    assert app.store.project("screen").edited == edited
    app.write_workflow("screen", {"steps": []})
    assert app.store.project("screen").edited > edited
    assert app.store.project("screen").opened == opened


def test_the_size_of_the_workflow(app, tmp_path):
    app.register_dataset("screen", str(tmp_path / "screen"))
    assert app.workflow_summary("screen") == {"steps": 0, "scans": 0, "packages": []}
    task = {"package": "example-tasks", "version": "1.0.0", "name": "x"}
    flow = {
        "scans": [{"id": "find", "task": task}],
        "steps": [
            {"id": "a", "task": task},
            {"id": "b", "task": {"package": "other", "version": "2", "name": "y"}},
            # A draft that is not a workflow is read as it is, and nothing is checked.
            "not a step",
            {"id": "c", "task": None},
            {"id": "d", "task": {"package": 5}},
        ],
    }
    app.write_workflow("screen", flow)
    assert app.workflow_summary("screen", {("example-tasks", "1.0.0")}) == {
        "steps": 4,
        "scans": 1,
        "packages": [
            {"package": "example-tasks", "version": "1.0.0", "registered": True},
            {"package": "other", "version": "2", "registered": False},
        ],
    }
    assert app.workflow_summary("screen")["packages"][0]["registered"] is False
    app.write_workflow("screen", {"steps": "none"})
    assert app.workflow_summary("screen") == {"steps": 0, "scans": 0, "packages": []}


def test_the_nodes_of_each_dataset_are_counted_by_one_query(app, tmp_path):
    app.register_dataset("screen", str(tmp_path / "screen"))
    app.register_dataset("empty", str(tmp_path / "empty"))
    one = {"total": 1, "no_data": 0, "by_type": {"collection": 1}}
    assert app.store.node_counts() == {"screen": one, "empty": one}
    nodes = [("plate.zarr", "plate", "data"), ("plate.zarr/A/1", "well", "data")]
    nodes += [(f"plate.zarr/A/1/{field}", "image", "data") for field in range(3)]
    nodes += [(f"plate.zarr/A/1/{field}/tables/t", "table", "no_data") for field in range(2)]
    for path, kind, state in nodes:
        document = json.dumps({"path": path, "type": kind, "state": state})
        app.store.db.execute("insert into nodes values ('screen', ?, '', ?)", (path, document))
    assert app.store.node_counts("screen") == {
        "screen": {
            "total": 8,
            "no_data": 2,
            "by_type": {"collection": 1, "plate": 1, "well": 1, "image": 3, "table": 2},
        }
    }
    assert app.store.node_counts()["empty"] == one
    assert app.store.node_counts("nothing") == {}


def test_a_database_with_no_projects_gets_one_for_each_dataset(tmp_path):
    file = tmp_path / "db.sqlite"
    store = Store(file)
    store.add_dataset(DatasetRecord(name="old", folder="/data/old", ome_zarr_version="0.5"))
    store.add_dataset(
        DatasetRecord(name="new", folder="/data/new", ome_zarr_version="0.5"),
        ProjectRecord(title="A new one"),
    )
    store.db.close()
    # The database of a version with no projects.
    db = sqlite3.connect(file)
    db.execute("delete from projects where dataset = 'old'")
    db.commit()
    db.close()

    again = Store(file)
    assert again.project("old") == ProjectRecord(title="old")
    assert again.project("new").title == "A new one"
    again.remove_dataset("old")
    with pytest.raises(KeyError):
        again.project("old")


# The folder of a new dataset -------------------------------------------------------


class OnDisk(Runner):
    """The folders are the ones of the disk, as the program ``folders`` reads them:
    the part of its answer that the application reads. The sync creates the folder
    of a new dataset, as the system task does."""

    def __init__(self, tmp_path):
        super().__init__()

    def folders(self, path=None, hidden=False) -> dict:
        place = Path(path)
        answer = {"exists": place.exists(), "folder": place.is_dir(), "error": None}
        names = [one.name for one in place.iterdir()] if place.is_dir() else []
        return answer | {
            "dataset": DATASET_DOCUMENT in names,
            "entries": len([name for name in names if not name.startswith(".")]),
        }

    def system_task(self, dataset, name, document) -> str:
        Path(dataset.folder).mkdir(exist_ok=True)
        (Path(dataset.folder) / DATASET_DOCUMENT).write_text("{}")
        return super().system_task(dataset, name, document)


@pytest.fixture
def disk(tmp_path):
    return of(tmp_path, OnDisk(tmp_path))


def test_a_dataset_with_no_name_takes_one_from_its_title(disk, tmp_path):
    plan = disk.plan_dataset(None, str(tmp_path / "a"), title="Plate 12, DAPI")
    assert plan["name"] == "Plate-12-DAPI" and plan["title"] == "Plate 12, DAPI"
    assert plan["state"] == "new" and plan["reasons"] == []
    assert disk.store.datasets() == [] and not (tmp_path / "a").exists()

    first = disk.register_dataset(None, str(tmp_path / "a"), title="Plate 12, DAPI")
    assert first.name == "Plate-12-DAPI" and (tmp_path / "a").is_dir()
    assert disk.store.project(first.name).title == "Plate 12, DAPI"
    second = disk.register_dataset(None, str(tmp_path / "b"), title="Plate 12, DAPI")
    assert second.name == "Plate-12-DAPI-2"
    # A name that the request gives is taken as it is, or refused.
    with pytest.raises(Refused, match="a dataset with the name Plate-12-DAPI exists"):
        disk.register_dataset("Plate-12-DAPI", str(tmp_path / "c"))
    with pytest.raises(Refused, match="is not a name for a dataset"):
        disk.register_dataset("a/b", str(tmp_path / "c"))
    assert not (tmp_path / "c").exists()


def test_what_a_new_dataset_finds_in_its_folder(disk, tmp_path):
    def plan(folder, **more):
        return disk.plan_dataset("screen", str(folder), **more)

    # A folder that is not there is created, and the folders above it are not.
    assert plan(tmp_path / "new")["state"] == "new" and plan(tmp_path / "new")["reasons"] == []
    deep = plan(tmp_path / "typo" / "new")
    assert deep["state"] == "new" and len(deep["reasons"]) == 1
    assert f"the folder {tmp_path / 'typo'} does not exist" in deep["reasons"][0]
    with pytest.raises(Refused, match="does not exist"):
        disk.register_dataset("screen", str(tmp_path / "typo" / "new"))
    assert not (tmp_path / "typo").exists() and disk.store.datasets() == []

    (tmp_path / "empty").mkdir()
    (tmp_path / "empty" / ".DS_Store").write_text("")
    assert plan(tmp_path / "empty") | {"folder": 0} == {
        "name": "screen",
        "title": "screen",
        "folder": 0,
        "state": "empty",
        "entries": 0,
        "reasons": [],
    }

    # A folder with something in it and no dataset: only when the user asks.
    (tmp_path / "used").mkdir()
    (tmp_path / "used" / "notes.txt").write_text("x")
    (tmp_path / "used" / "raw").mkdir()
    used = plan(tmp_path / "used")
    assert used["state"] == "content" and used["entries"] == 2
    assert "holds 2 entries and no dataset" in used["reasons"][0]
    assert plan(tmp_path / "used", adopt=True)["reasons"] == []
    with pytest.raises(Refused, match="no dataset"):
        disk.register_dataset("screen", str(tmp_path / "used"))
    assert not (tmp_path / "used" / DATASET_DOCUMENT).exists()

    # A folder that holds a dataset: the project opens it.
    (tmp_path / "there").mkdir()
    (tmp_path / "there" / DATASET_DOCUMENT).write_text("{}")
    (tmp_path / "there" / "plate.zarr").mkdir()
    there = plan(tmp_path / "there")
    assert there["state"] == "dataset" and there["reasons"] == []

    (tmp_path / "file").write_text("x")
    assert "is a file, and not a folder" in plan(tmp_path / "file")["reasons"][0]
    for folder in ("relative", "./here", f"{tmp_path}/a/../b"):
        refused = plan(folder)
        assert "is absolute and has no .." in refused["reasons"][0], folder
    assert "OME-Zarr 0.5 only" in plan(tmp_path / "new", ome_zarr_version="0.4")["reasons"][0]
    assert plan(f"{tmp_path}/new/")["folder"] == str(tmp_path / "new")


def test_two_datasets_never_share_a_folder(disk, tmp_path):
    (tmp_path / "data").mkdir()
    disk.register_dataset("first", str(tmp_path / "data" / "first"))

    def reason(folder):
        return disk.plan_dataset("second", str(folder))["reasons"]

    assert reason(tmp_path / "data" / "first") == ["the folder is the folder of the project first"]
    assert reason(tmp_path / "data" / "first" / "inside") == [
        "the folder is inside the folder of the project first"
    ]
    # The folder above holds the dataset, and other entries: two reasons.
    above = reason(tmp_path / "data")
    assert above[0] == "the folder holds the folder of the project first" and len(above) == 2
    assert reason(tmp_path / "data" / "first-2") == []
    with pytest.raises(Refused) as refused:
        disk.register_dataset("second", str(tmp_path / "data"))
    assert refused.value.reasons == above
    assert [one.name for one in disk.store.datasets()] == ["first"]

    # A dataset that the application forgot leaves its folder free.
    disk.forget_dataset("first")
    assert reason(tmp_path / "data" / "first") == []
    again = disk.plan_dataset("second", str(tmp_path / "data" / "first"))
    assert again["state"] == "dataset"


def test_a_viewer_in_the_page_reads_the_files_through_the_runner(app, tmp_path):
    """The application opens no file of a dataset: it asks the runner for the address
    of a server of them, and checks the node that the page names."""
    app.register_dataset("screen", str(tmp_path / "screen"))
    here = "http://127.0.0.1:8765"
    assert app.files("screen", [here]) == {"url": "http://127.0.0.1:4321/token"}
    assert app.data.served == [("screen", str(tmp_path / "screen"), (here,))]
    # The node of the page is a record of the dataset, of a type that a viewer reads.
    with pytest.raises(Refused, match=r"the dataset screen has no node plate\.zarr"):
        app.files("screen", [here], "plate.zarr")
    with pytest.raises(Refused, match=r"the viewer opens a plate, well, image, label: \. is a"):
        app.files("screen", [here], ".")
    with pytest.raises(KeyError):
        app.files("nothing", [here])
    assert len(app.data.served) == 1

    # A runner that cannot start it: a refusal with its reason.
    def broken(dataset, origins=()):
        raise RuntimeError("no environment of the system tasks")

    app.data.address = broken
    with pytest.raises(Refused, match="no environment of the system tasks"):
        app.files("screen", [here])

    # The page closes its viewer, and a project that is removed has no reader.
    assert app.stop_files("screen") == {"stopped": True}
    with pytest.raises(KeyError):
        app.stop_files("nothing")
    app.forget_dataset("screen")
    assert app.data.stopped == ["screen", "screen"]
