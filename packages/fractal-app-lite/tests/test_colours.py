"""The colours that a person picks for the steps and the scans of a project: by id,
in the project of the application and not in the workflow. A write of the workflow, a
version and the file of an export do not hold them. The runner is of the test: it
starts no process. The home folder is below ``tmp_path``."""

import pytest
from fastapi.testclient import TestClient
from fractal_app_lite.api import create_app
from fractal_app_lite.application import Application
from fractal_hash import DATASET_HASH
from fractal_spec.models.sync.common import SyncResult

NAME = "screen"
DATASET = f"/api/datasets/{NAME}"
WORKFLOW = f"{DATASET}/workflow"
COLOURS = f"{DATASET}/colours"


class Runner:
    """A sync finds a dataset with no node. It is also the desktop of the application."""

    def folders(self, path=None, hidden=False) -> dict:
        return {"exists": True, "folder": True, "dataset": False, "entries": 0, "error": None}

    def system_task(self, dataset, name, document) -> str:
        root = {"path": ".", "type": "collection", "name": dataset.name, "hash": DATASET_HASH}
        return SyncResult(
            records=[root], jobs=[], scans=[], missing=[], unlisted=[]
        ).model_dump_json()


def flow(*steps: str) -> dict:
    return {
        "scans": [],
        "steps": [
            {
                "id": name,
                "name": name.title(),
                "task": {"package": "segmenters", "name": "segment", "version": "1.0.0"},
                "parameters": {},
                "primary": {"from": [{"dataset": True}]},
            }
            for name in steps
        ],
    }


@pytest.fixture
def app(tmp_path):
    runner = Runner()
    app = Application(tmp_path / "home", runner, desktop=runner)
    app.register_dataset(NAME, str(tmp_path / NAME))
    app.write_workflow(NAME, flow("segment", "measure"))
    return app


@pytest.fixture
def client(app):
    api = create_app(app)
    headers = {"X-Fractal-Token": api.state.token}
    with TestClient(api, base_url="http://127.0.0.1:8765", headers=headers) as client:
        yield client


def pick(client, id: str, colour: str | None):
    return client.put(COLOURS, json={"id": id, "colour": colour})


def test_a_colour_is_of_the_project_and_each_read_says_it(client, app):
    assert client.get(DATASET).json()["colours"] == {}
    assert pick(client, "segment", "ochre").json() == {"colours": {"segment": "ochre"}}
    assert pick(client, "measure", "plum").json()["colours"] == {
        "segment": "ochre",
        "measure": "plum",
    }
    assert client.get(DATASET).json()["colours"] == {"segment": "ochre", "measure": "plum"}
    assert client.get("/api/datasets").json()[0]["colours"]["segment"] == "ochre"
    # No colour again: the page gives one by the order.
    assert pick(client, "segment", None).json() == {"colours": {"measure": "plum"}}


def test_what_is_refused(client):
    unknown = pick(client, "nothing", "ochre")
    assert unknown.status_code == 422 and "no step and no scan" in unknown.json()["detail"]
    assert pick(client, "segment", "#ff0000").status_code == 422
    assert pick(client, "segment", "").status_code == 422
    missing = client.put("/api/datasets/none/colours", json={"id": "a", "colour": "b"})
    assert missing.status_code == 404
    assert client.get(DATASET).json()["colours"] == {}


def test_the_workflow_the_export_and_the_title_do_not_touch_it(client, app):
    pick(client, "segment", "ochre")
    before = app.store.workflow_revision(NAME)
    pick(client, "measure", "plum")
    # A colour is no write of the workflow.
    assert app.store.workflow_revision(NAME) == before
    assert "colour" not in str(app.store.workflow(NAME))
    assert "ochre" not in str(client.get(f"{DATASET}/export").json())
    # A write of the project record keeps the colours, and the record does not hold them.
    record = app.store.project(NAME)
    app.store.write_project(NAME, record.model_copy(update={"title": "Another"}))
    assert app.colours(NAME) == {"segment": "ochre", "measure": "plum"}
    assert "colours" not in app.store.project(NAME).model_dump()


def test_the_colour_of_a_step_that_is_gone_is_dropped_at_the_next_pick(client, app):
    pick(client, "segment", "ochre")
    pick(client, "measure", "plum")
    app.write_workflow(NAME, flow("measure", "other"))
    assert app.colours(NAME) == {"segment": "ochre", "measure": "plum"}
    assert pick(client, "other", "sage").json() == {"colours": {"measure": "plum", "other": "sage"}}


def test_a_pick_tells_the_pages_and_asks_no_refresh(client, app):
    last = app.events.last(NAME)
    pick(client, "segment", "ochre")
    pick(client, "segment", "ochre")  # the same again: no event
    events, _, _ = app.events.since(NAME, last)
    assert [event[0] for event in events] == ["colours"]
