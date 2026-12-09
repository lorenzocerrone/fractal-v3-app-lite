"""The project of a dataset: a title, a description and three times beside the
dataset record, and what the list of the projects says about each one.
The runner is of the test: it starts no process. The home folder is below ``tmp_path``."""

import json
import sqlite3
from datetime import datetime

import pytest
from fractal_app_lite.application import Application, Refused
from fractal_app_lite.projects import ProjectRecord, name_of, unique
from fractal_app_lite.store import Store
from fractal_hash import DATASET_HASH
from fractal_spec.models.node.db import DatasetRecord
from fractal_spec.models.sync.common import SyncResult


class Runner:
    """A sync finds a dataset with no node."""

    def system_task(self, dataset, name, document) -> str:
        root = {"path": ".", "type": "collection", "name": dataset.name, "hash": DATASET_HASH}
        return SyncResult(
            records=[root], jobs=[], scans=[], missing=[], unlisted=[]
        ).model_dump_json()


@pytest.fixture
def app(tmp_path):
    return Application(tmp_path / "home", Runner())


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
