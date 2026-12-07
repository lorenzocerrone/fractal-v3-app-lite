"""A delete that a user starts and that the system task refuses, A1 of docs/bugs.md.
The runner is of the test: it starts no process. The home folder is below ``tmp_path``."""

import pytest
from fractal_app_lite import Application, Refused
from fractal_hash import DATASET_HASH
from fractal_spec.models.sync.common import SyncResult


class Failed(Exception):
    def __init__(self, text: str, code: int):
        super().__init__(text)
        self.code = code


class Runner:
    """Each delete ends with the exit code ``code``."""

    code = 2

    def system_task(self, dataset, name, document) -> str:
        if name == "delete":
            raise Failed("the delete failed: Fractal is not the path of a node", self.code)
        root = {"path": ".", "type": "collection", "name": dataset.name, "hash": DATASET_HASH}
        return SyncResult(
            records=[root], jobs=[], scans=[], missing=[], unlisted=[]
        ).model_dump_json()


@pytest.fixture
def app(tmp_path):
    app = Application(tmp_path / "home", Runner())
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
