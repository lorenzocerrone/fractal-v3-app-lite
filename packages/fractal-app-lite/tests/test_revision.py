"""The revision of the workflow, the author of a request, and what the websocket of
a dataset says about them: the contracts of docs/demo-plan.md. The runner is of the
test: it starts no process. The home folder is below ``tmp_path``."""

import sqlite3
import threading
from datetime import datetime

import pytest
from fastapi.testclient import TestClient
from fractal_app_lite.api import create_app, etag, revisions_of
from fractal_app_lite.application import Application
from fractal_app_lite.errors import Stale
from fractal_app_lite.store import Store
from fractal_hash import DATASET_HASH
from fractal_spec.models.node.db import DatasetRecord
from fractal_spec.models.sync.common import SyncResult

NAME = "screen"
WORKFLOW = f"/api/datasets/{NAME}/workflow"
PERSON = {"kind": "person"}
CLAUDE = {"kind": "agent", "name": "Claude"}
AS_CLAUDE = {"x-fractal-author": "Claude"}
# Every message of the websocket holds every key: the three new ones never come alone.
KEYS = {
    "busy",
    "hands_off",
    "colours",
    "resync",
    "refresh",
    "runs",
    "jobs",
    "workflow",
    "activity",
    "comparisons",
}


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
    """A workflow with one step for each name. No package has its task: a run of it
    is refused, and the application stores it as it is."""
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
    return app


@pytest.fixture
def client(app):
    api = create_app(app)
    headers = {"X-Fractal-Token": api.state.token}
    with TestClient(api, base_url="http://127.0.0.1:8765", headers=headers) as client:
        yield client


def events(client) -> str:
    token = client.app.state.token
    return f"ws://127.0.0.1:8765/api/datasets/{NAME}/events?token={token}"


def read(socket, until) -> dict:
    """The messages of the socket as one, until ``until`` holds for it: the events of
    one request can come in two messages."""
    found = {"workflow": None, "activity": [], "comparisons": [], "refresh": False, "runs": []}
    while True:
        message = socket.receive_json()
        assert set(message) == KEYS
        found["workflow"] = message["workflow"] or found["workflow"]
        found["refresh"] = found["refresh"] or message["refresh"]
        for key in ("activity", "comparisons", "runs"):
            found[key] += message[key]
        if until(found):
            return found


# The revision ----------------------------------------------------------------------


def test_the_revision_counts_the_writes_that_change_the_workflow(app):
    assert app.store.workflow_revision(NAME) == ({"steps": []}, 1)
    assert app.write_workflow(NAME, flow("segment")) == "2"
    # The same workflow again, with its keys in another order: the same revision,
    # and the document of that revision as it was stored.
    again = dict(reversed(flow("segment").items()))
    assert list(again) == ["steps", "scans"] and app.write_workflow(NAME, again) == "2"
    assert list(app.store.workflow(NAME)) == ["scans", "steps"]
    assert app.write_workflow(NAME, flow("segment", "measure")) == "3"
    assert app.store.workflow_revision(NAME) == (flow("segment", "measure"), 3)


def test_one_revision_is_one_document(app):
    """``1``, ``1.0`` and ``true`` are equal in Python, and three values in JSON: a
    task gets what the workflow holds."""

    def with_threshold(value) -> dict:
        document = flow("segment")
        document["steps"][0]["parameters"] = {"threshold": value}
        return document

    revisions = [app.write_workflow(NAME, with_threshold(value)) for value in (1, 1.0, True, 1)]
    assert revisions == ["2", "3", "4", "5"]
    stored = app.store.workflow(NAME)["steps"][0]["parameters"]["threshold"]
    assert stored == 1 and type(stored) is int
    assert app.write_workflow(NAME, with_threshold(1)) == "5"


def test_a_write_on_a_revision_that_is_not_the_last_one_stores_nothing(app):
    app.write_workflow(NAME, flow("segment"), expect={"1"})
    edited = app.store.project(NAME).edited
    with pytest.raises(Stale, match="its last revision is 2") as refused:
        app.write_workflow(NAME, flow("measure"), expect={"1"})
    assert refused.value.revision == 2
    assert app.store.workflow_revision(NAME) == (flow("segment"), 2)
    assert app.store.project(NAME).edited == edited
    # A stale write of the workflow that is there is refused too: the sender reads again.
    with pytest.raises(Stale):
        app.write_workflow(NAME, flow("segment"), expect={"1"})
    assert app.write_workflow(NAME, flow("measure"), expect={"1", "2"}) == "3"
    assert app.write_workflow(NAME, flow()) == "4"  # with no revision: on any


def test_of_many_writes_from_one_revision_one_is_stored(app):
    done, refused = [], []

    def write(number: int) -> None:
        try:
            done.append(app.write_workflow(NAME, flow(f"step_{number}"), expect={"1"}))
        except Stale as error:
            refused.append(error.revision)

    threads = [threading.Thread(target=write, args=(number,)) for number in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert done == ["2"] and refused == [2] * 7
    assert app.store.workflow_revision(NAME)[1] == 2


def test_a_database_of_an_older_version_gets_the_revision(tmp_path):
    file = tmp_path / "db.sqlite"
    db = sqlite3.connect(file)
    db.execute("create table workflows (dataset text primary key, document text not null)")
    db.execute("insert into workflows values ('screen', '{\"steps\": []}')")
    db.execute(
        "create table runs (run text primary key, dataset text, state text,"
        " number integer, error text, document text not null)"
    )
    db.commit()
    db.close()
    store = Store(file)
    assert store.workflow_revision(NAME) == ({"steps": []}, 1)
    assert store.last_write(NAME) == {"revision": 1, "author": None, "time": None}
    assert store.write_workflow(NAME, flow("segment"), author="Claude") == (2, True)
    last = store.last_write(NAME)
    assert (last["revision"], last["author"]) == (2, "Claude")
    assert datetime.fromisoformat(last["time"]).utcoffset().total_seconds() == 0
    assert store.runs(NAME) == [] and store.last_write("nothing") is None
    # The database is opened again: the columns are there.
    store.db.close()
    assert Store(file).last_write(NAME) == last


def test_the_workflow_of_a_new_project_has_the_time_of_the_project(app, tmp_path):
    last = app.store.last_write(NAME)
    assert last["revision"] == 1 and last["author"] is None
    assert datetime.fromisoformat(last["time"]) == app.store.project(NAME).created
    # A dataset that the store gets with no project: the time of now.
    store = Store()
    store.add_dataset(DatasetRecord(name=NAME, folder=str(tmp_path), ome_zarr_version="0.5"))
    assert store.project(NAME).created is None
    assert datetime.fromisoformat(store.last_write(NAME)["time"]).utcoffset().total_seconds() == 0


# The revision through HTTP ---------------------------------------------------------


def test_the_header_of_a_revision():
    assert etag(7) == '"7"'
    assert revisions_of('"7"') == revisions_of("7") == {"7"}
    assert revisions_of('"7", "8"') == {"7", "8"}
    assert revisions_of(None) is None and revisions_of("*") is None
    # A tag that was marked as weak on the way names the same revision.
    assert revisions_of('W/"7"') == {"7"} and revisions_of('W/"7", "8"') == {"7", "8"}
    # No tag at all is the revision of no workflow.
    assert revisions_of("") == {""}


def test_the_workflow_comes_with_its_revision_and_a_write_names_one(client):
    answer = client.get(WORKFLOW)
    assert answer.json() == {"steps": []} and answer.headers["etag"] == '"1"'
    assert answer.headers["cache-control"] == "no-cache"

    # A write with the revision that the sender read: the answer holds the next one.
    wrote = client.put(WORKFLOW, json=flow("segment"), headers={"if-match": '"1"'})
    assert wrote.status_code == 200 and wrote.headers["etag"] == '"2"'
    assert list(wrote.json()) == ["check"]

    # A write from the revision before: 409, with the last revision, and nothing stored.
    late = client.put(WORKFLOW, json=flow("measure"), headers={"if-match": '"1"'})
    assert late.status_code == 409 and late.headers["etag"] == '"2"'
    assert late.json() == {
        "detail": "the workflow of screen changed since it was read: its last revision is 2",
        "reasons": ["the workflow of screen changed since it was read: its last revision is 2"],
        "revision": "2",
    }
    answer = client.get(WORKFLOW)
    assert answer.json() == flow("segment") and answer.headers["etag"] == '"2"'

    # The revision as the 409 gave it in its body, with no quotes.
    wrote = client.put(WORKFLOW, json=flow("measure"), headers={"if-match": "2"})
    assert wrote.status_code == 200 and wrote.headers["etag"] == '"3"'
    # A write with no revision still works, and so does a write on any revision.
    assert client.put(WORKFLOW, json=flow()).headers["etag"] == '"4"'
    assert client.put(WORKFLOW, json=flow("check"), headers={"if-match": "*"}).status_code == 200
    # The same workflow again keeps the revision.
    same = client.put(WORKFLOW, json=flow("check"), headers={"if-match": '"5"'})
    assert same.status_code == 200 and same.headers["etag"] == '"5"'
    for bad in ('"4"', 'W/"4"', "", "five"):
        assert client.put(WORKFLOW, json=flow(), headers={"if-match": bad}).status_code == 409
    assert client.get(WORKFLOW).json() == flow("check")
    weak = client.put(WORKFLOW, json=flow(), headers={"if-match": 'W/"5"'})
    assert weak.status_code == 200 and weak.headers["etag"] == '"6"'
    assert client.put("/api/datasets/nothing/workflow", json=flow()).status_code == 404


def test_the_check_of_a_write_is_of_the_workflow_that_was_written(client):
    wrote = client.put(WORKFLOW, json=flow("segment"))
    assert wrote.json() == {
        "check": [
            "the step segment names a task that no manifest has for OME-Zarr 0.5: "
            "segmenters segment 1.0.0"
        ]
    }
    assert (
        client.put(WORKFLOW, json={"steps": [{}]})
        .json()["check"][0]
        .startswith("the workflow is not valid")
    )


# The author ------------------------------------------------------------------------


def test_the_server_keeps_the_author_of_each_write(client, app):
    client.put(WORKFLOW, json=flow("segment"), headers=AS_CLAUDE)
    last = app.last_write(NAME)
    assert (last["revision"], last["author"]) == ("2", CLAUDE)
    assert datetime.fromisoformat(last["time"]).utcoffset().total_seconds() == 0
    # The same workflow from a person changes nothing: the last write is the agent's.
    client.put(WORKFLOW, json=flow("segment"))
    assert app.last_write(NAME) == last
    client.put(WORKFLOW, json=flow("measure"), headers={"x-fractal-author": "  "})
    assert app.last_write(NAME)["author"] == PERSON
    # A write that is refused keeps the author of the last one.
    client.put(WORKFLOW, json=flow(), headers=AS_CLAUDE | {"if-match": '"1"'})
    assert app.last_write(NAME)["author"] == PERSON


def test_the_name_of_an_author_is_one_short_line(client, app):
    for name in ("x" * 65, "two\tparts"):
        refused = client.put(WORKFLOW, json=flow(), headers={"x-fractal-author": name})
        assert refused.status_code == 422 and "the name of an author" in refused.json()["detail"]
        assert (
            client.post(
                f"/api/datasets/{NAME}/preview", json={}, headers={"x-fractal-author": name}
            ).status_code
            == 422
        )
    assert app.store.workflow_revision(NAME)[1] == 1
    assert client.put(WORKFLOW, json=flow(), headers={"x-fractal-author": "x" * 64}).is_success


def test_a_run_has_its_author(client, app):
    client.put(WORKFLOW, json=flow())
    with client.websocket_connect(events(client)) as socket:
        socket.receive_json()
        first = client.post(f"/api/datasets/{NAME}/runs", headers=AS_CLAUDE).json()
        assert first["author"] == CLAUDE and first["number"] == 1
        told = read(socket, lambda found: found["activity"])
        assert [(one["author"], one["action"], one["detail"]) for one in told["activity"]] == [
            (CLAUDE, "run", {"run": first["run"], "number": 1})
        ]
    assert app.wait(first["run"], 30).state == "complete"
    second = client.post(f"/api/datasets/{NAME}/runs").json()
    assert second["author"] == PERSON
    app.wait(second["run"], 30)
    assert client.get(f"/api/runs/{first['run']}").json()["author"] == CLAUDE
    found = client.get(f"/api/datasets/{NAME}/runs").json()
    assert [(one["number"], one["author"]) for one in found] == [(2, PERSON), (1, CLAUDE)]
    assert client.get(f"/api/datasets/{NAME}").json()["last_run"]["author"] == PERSON


# The websocket ---------------------------------------------------------------------


def test_the_websocket_says_who_wrote_the_workflow(client, app):
    with client.websocket_connect(events(client)) as socket:
        # The first message: the page reads everything, and the last write is there.
        first = socket.receive_json()
        assert set(first) == KEYS and first["resync"]
        assert first["workflow"] == app.last_write(NAME)
        assert first["workflow"]["revision"] == "1" and first["workflow"]["author"] == PERSON
        assert first["activity"] == [] and first["comparisons"] == []

        # An agent writes: the revision and the author of the write, and what it did.
        wrote = client.put(WORKFLOW, json=flow("segment"), headers=AS_CLAUDE)
        told = read(socket, lambda found: found["workflow"] and found["activity"])
        assert told["workflow"]["revision"] == "2" and wrote.headers["etag"] == '"2"'
        assert told["workflow"]["author"] == CLAUDE and told["refresh"]
        assert told["workflow"] == app.last_write(NAME)
        (entry,) = told["activity"]
        assert set(entry) == {"author", "action", "time", "detail"}
        assert (entry["author"], entry["action"]) == (CLAUDE, "write")
        assert entry["detail"] == {"revision": "2", "changed": True}
        assert datetime.fromisoformat(entry["time"]).utcoffset().total_seconds() == 0

        # A person writes: the page of another person takes the workflow, and the
        # activity of the agents says nothing.
        client.put(WORKFLOW, json=flow("segment", "measure"))
        told = read(socket, lambda found: found["workflow"])
        assert told["workflow"]["revision"] == "3" and told["workflow"]["author"] == PERSON
        assert told["activity"] == []

        # The same workflow from the agent: no new revision, and the write is told.
        client.put(WORKFLOW, json=flow("segment", "measure"), headers=AS_CLAUDE)
        told = read(socket, lambda found: found["activity"])
        assert told["workflow"] is None
        assert told["activity"][0]["detail"] == {"revision": "3", "changed": False}

        # A write that is refused tells nothing; the preview after it is the next message.
        client.put(WORKFLOW, json=flow(), headers=AS_CLAUDE | {"if-match": '"1"'})
        client.post(f"/api/datasets/{NAME}/preview", json={}, headers=AS_CLAUDE)
        told = read(socket, lambda found: found["activity"])
        assert [one["action"] for one in told["activity"]] == ["preview"]


def test_the_websocket_says_what_an_agent_previewed(client, app):
    client.put(WORKFLOW, json=flow("segment", "measure"))
    with client.websocket_connect(events(client)) as socket:
        socket.receive_json()
        # The preview of a person tells nothing: the one of the agent is the next message.
        client.post(f"/api/datasets/{NAME}/preview", json={})
        answer = client.post(f"/api/datasets/{NAME}/preview", json={}, headers=AS_CLAUDE).json()
        message = socket.receive_json()
        assert set(message) == KEYS
        # A preview changes nothing: the page reads nothing again.
        assert not message["refresh"] and message["workflow"] is None
        (entry,) = message["activity"]
        assert (entry["author"], entry["action"]) == (CLAUDE, "preview")
        # The numbers of the agent are the numbers of the answer: two steps, and no
        # package has their task.
        steps = answer["preview"]["steps"]
        assert entry["detail"] == {
            "draft": False,
            "jobs": sum(step["jobs"] for step in steps),
            "waiting": sum(step["waiting"] for step in steps),
            "blocked": sum(step["blocked"] for step in steps),
            "refused": sum(step["refused"] for step in steps),
        }
        assert entry["detail"]["refused"] == 2

        # The preview of a draft, and of a draft that is no workflow.
        body = {"workflow": flow("segment"), "new": True}
        client.post(f"/api/datasets/{NAME}/preview", json=body, headers=AS_CLAUDE)
        entry = socket.receive_json()["activity"][0]
        assert entry["detail"]["draft"] is True and entry["detail"]["refused"] == 1
        body = {"workflow": {"steps": [{}]}}
        client.post(f"/api/datasets/{NAME}/preview", json=body, headers=AS_CLAUDE)
        detail = socket.receive_json()["activity"][0]["detail"]
        assert detail["draft"] is True and detail["error"].startswith("the workflow is not valid")


def test_the_websocket_names_the_comparisons_that_were_opened(client, app):
    """The event that the application tells when it opens a comparison, each id one
    time in a message: test_comparisons.py opens one through HTTP."""
    with client.websocket_connect(events(client)) as socket:
        socket.receive_json()
        app.events.add(NAME, ("comparison", "c1"))
        app.events.add(NAME, ("comparison", "c1"))
        app.events.add(NAME, ("comparison", "c2"))
        told = read(socket, lambda found: "c2" in found["comparisons"])
        assert sorted(set(told["comparisons"])) == ["c1", "c2"]
        assert not told["refresh"] and told["workflow"] is None and told["activity"] == []
