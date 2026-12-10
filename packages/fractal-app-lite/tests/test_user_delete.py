"""A delete that a user starts and that the system task refuses, A1 of docs/bugs.md,
and the apply of the waiting job results before that delete (docs/server.md).
The runner is of the test: it starts no process. The home folder is below ``tmp_path``."""

import pytest
from fractal_app_lite import Application, Refused, application
from fractal_engine import FrameworkFailed
from fractal_hash import DATASET_HASH
from fractal_spec.models.sync.common import SyncResult


class Failed(Exception):
    def __init__(self, text: str, code: int):
        super().__init__(text)
        self.code = code


class Runner:
    """Each delete ends with the exit code ``code``."""

    code = 2

    def folders(self, path=None, hidden=False) -> dict:
        """Every folder is there, and empty."""
        return {"exists": True, "folder": True, "dataset": False, "entries": 0, "error": None}

    def system_task(self, dataset, name, document) -> str:
        if name == "delete":
            raise Failed("the delete failed: Fractal is not the path of a node", self.code)
        root = {"path": ".", "type": "collection", "name": dataset.name, "hash": DATASET_HASH}
        return SyncResult(
            records=[root], jobs=[], scans=[], missing=[], unlisted=[]
        ).model_dump_json()


@pytest.fixture
def app(tmp_path):
    runner = Runner()
    app = Application(tmp_path / "home", runner, desktop=runner)
    app.register_dataset("screen", str(tmp_path / "screen"))
    return app


def test_a1_a_delete_that_the_system_task_refuses_is_not_left_stored(app):
    with pytest.raises(Refused, match="not the path of a node"):
        app.delete_nodes("screen", [{"path": "Fractal"}])
    assert app.store.stored_deletes("screen") == []


def test_a1_a_delete_that_failed_in_the_middle_stays_stored(app):
    """The next run finishes it: the delete can have written a part."""
    app.runner.code = 1
    with pytest.raises(Refused):
        app.delete_nodes("screen", [{"path": "plate.zarr"}])
    assert [one.nodes[0].path for one in app.store.stored_deletes("screen")] == ["plate.zarr"]


def test_the_apply_of_the_waiting_job_results_comes_before_a_delete_of_a_user(app, monkeypatch):
    """A run that stopped left a job result: the server applies it, then deletes."""
    waiting, order = [object()], []
    monkeypatch.setattr(app.store, "unapplied", lambda dataset: waiting)
    monkeypatch.setattr(
        application,
        "apply_results",
        lambda database, runner, dataset, records: order.append(("apply", records)),
    )
    cascade = app.nodes_to_delete
    monkeypatch.setattr(
        app, "nodes_to_delete", lambda *args: order.append(("nodes", None)) or cascade(*args)
    )
    app.runner.code = 1
    with pytest.raises(Refused):
        app.delete_nodes("screen", [{"path": "plate.zarr"}])
    # The engine returns the nodes to delete after the apply.
    assert order == [("apply", waiting), ("nodes", None)]


def test_an_apply_that_fails_stops_the_delete_of_a_user(app, monkeypatch):
    def fails(database, runner, dataset, records):
        raise FrameworkFailed("the apply failed")

    monkeypatch.setattr(application, "apply_results", fails)
    with pytest.raises(Refused, match="the apply before the delete failed"):
        app.delete_nodes("screen", [{"path": "plate.zarr"}])
    assert app.store.stored_deletes("screen") == []
    assert app.busy("screen") is None
