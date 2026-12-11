"""The named versions of the workflow: the ones that a person or an agent saves, and
the copy that each run holds, in one list. The contract of docs/demo-plan.md, "The
versions". The runner is of the test: it starts no process. The home folder is below
``tmp_path``."""

import sqlite3
import threading
from datetime import datetime

import pytest
from fastapi.testclient import TestClient
from fractal_app_lite.api import create_app
from fractal_app_lite.application import Application, numbered
from fractal_app_lite.store import Store
from fractal_hash import DATASET_HASH
from fractal_spec.models.sync.common import SyncResult

NAME = "screen"
WORKFLOW = f"/api/datasets/{NAME}/workflow"
VERSIONS = f"/api/datasets/{NAME}/versions"
PERSON = {"kind": "person"}
CLAUDE = {"kind": "agent", "name": "Claude"}
AS_CLAUDE = {"x-fractal-author": "Claude"}
JSON = {"content-type": "application/json"}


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


def in_utc(time: str) -> bool:
    """Whether a time of an answer is ISO 8601 in UTC, in the form of every answer."""
    return time.endswith("+00:00") and datetime.fromisoformat(time).utcoffset().total_seconds() == 0


# In the application ----------------------------------------------------------------


def test_a_version_keeps_the_workflow_under_a_name(app):
    assert app.versions(NAME) == []
    app.write_workflow(NAME, flow("segment"))
    first = app.save_version(NAME, "before the trials", author="Claude")
    assert set(first) == {"id", "name", "time", "author"}
    assert (first["id"], first["name"], first["author"]) == ("v1", "before the trials", CLAUDE)
    assert in_utc(first["time"])

    # The workflow goes on; the version holds the one of its time.
    app.write_workflow(NAME, flow("segment", "trial"))
    assert app.version(NAME, "v1") == first | {"workflow": flow("segment")}
    # A version of a workflow that the request gives: stored as it is, as a write
    # of the workflow is. The workflow of the dataset stays.
    draft = {"steps": [{}], "note": 1.0}
    second = app.save_version(NAME, "a draft", draft)
    assert (second["id"], second["author"]) == ("v2", PERSON)
    assert app.version(NAME, "v2")["workflow"] == draft
    assert type(app.version(NAME, "v2")["workflow"]["note"]) is float
    assert app.store.workflow_revision(NAME) == (flow("segment", "trial"), 3)

    # Two versions can have one name: the id names a version.
    third = app.save_version(NAME, "before the trials")
    assert third["id"] == "v3" and app.version(NAME, "v3")["workflow"] == flow("segment", "trial")
    # The newest first, each with no workflow.
    assert app.versions(NAME) == [third, second, first]


def test_the_id_of_a_version_names_one_version(app):
    app.save_version(NAME, "one")
    # ``v\u0661`` holds a digit of another script: a digit, and no number of an id.
    bad = ("v0", "v01", "v2", "V1", "1", "v", "v1 ", "v-1", "v\u0661", "c1", "run-", "run-x", "")
    for id in bad:
        with pytest.raises(KeyError, match="has no version"):
            app.version(NAME, id)
    with pytest.raises(KeyError, match="has no version"):
        app.version(NAME, "v" + "9" * 40)  # no number of the database
    with pytest.raises(KeyError, match="no dataset nothing"):
        app.versions("nothing")
    with pytest.raises(KeyError, match="no dataset nothing"):
        app.version("nothing", "v1")
    with pytest.raises(KeyError, match="no dataset nothing"):
        app.save_version("nothing", "one")
    assert numbered("v", "v12") == 12 and numbered("c", "c7") == 7
    assert numbered("v", "c7") is None and numbered("v", "v") is None


def test_the_versions_of_many_requests_at_once_have_each_their_number(app):
    def save(number: int) -> None:
        app.save_version(NAME, f"version {number}", flow(f"step_{number}"))

    threads = [threading.Thread(target=save, args=(number,)) for number in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    found = app.versions(NAME)
    assert sorted(one["id"] for one in found) == [f"v{number}" for number in range(1, 9)]
    # Each version holds the workflow that came with its name.
    for one in found:
        step = app.version(NAME, one["id"])["workflow"]["steps"][0]["id"]
        assert one["name"] == f"version {step.removeprefix('step_')}"


def test_a_dataset_that_is_forgotten_takes_its_versions(app, tmp_path):
    app.save_version(NAME, "one")
    app.register_dataset("other", str(tmp_path / "other"))
    app.save_version("other", "of the other")
    app.forget_dataset(NAME)
    app.register_dataset(NAME, str(tmp_path / NAME))
    assert app.versions(NAME) == []
    assert app.save_version(NAME, "one again")["id"] == "v1"
    assert [one["name"] for one in app.versions("other")] == ["of the other"]
    # A version of a dataset has the number of no other dataset's.
    with pytest.raises(KeyError):
        app.version("other", "v2")


def test_a_database_of_an_older_version_gets_the_versions(tmp_path):
    file = tmp_path / "db.sqlite"
    db = sqlite3.connect(file)
    db.execute("create table datasets (name text primary key, document text not null)")
    db.execute("insert into datasets values ('screen', '{}')")
    db.execute("create table workflows (dataset text primary key, document text not null)")
    db.execute("insert into workflows values ('screen', '{\"steps\": []}')")
    db.commit()
    db.close()
    store = Store(file)
    assert store.versions(NAME) == [] and store.comparisons(NAME) == []
    saved = store.save_version(NAME, "one", author="Claude")
    assert (saved["number"], saved["author"]) == (1, "Claude")
    # The database is opened again: the version is there.
    store.db.close()
    assert Store(file).version(NAME, 1) == saved | {"workflow": {"steps": []}}


# Through HTTP ----------------------------------------------------------------------


def test_the_versions_through_http(client):
    assert client.get(VERSIONS).json() == []
    client.put(WORKFLOW, json=flow("segment"))

    # With no workflow: the workflow of now. The answer is the version, with none.
    saved = client.post(VERSIONS, json={"name": "  before the trials "}, headers=AS_CLAUDE)
    assert saved.status_code == 200
    first = saved.json()
    assert set(first) == {"id", "name", "time", "author"}
    assert (first["id"], first["name"], first["author"]) == ("v1", "before the trials", CLAUDE)
    assert in_utc(first["time"])
    second = client.post(VERSIONS, json={"name": "mine", "workflow": flow("measure")}).json()
    assert (second["id"], second["author"]) == ("v2", PERSON)

    assert client.get(VERSIONS).json() == [second, first]
    assert client.get(f"{VERSIONS}/v1").json() == first | {"workflow": flow("segment")}
    assert client.get(f"{VERSIONS}/v2").json() == second | {"workflow": flow("measure")}
    # To save a version writes no workflow.
    assert client.get(WORKFLOW).headers["etag"] == '"2"'

    missing = client.get(f"{VERSIONS}/v3")
    assert missing.status_code == 404
    assert missing.json() == {"detail": "the dataset screen has no version v3"}
    assert client.get("/api/datasets/nothing/versions").status_code == 404
    assert client.get("/api/datasets/nothing/versions/v1").status_code == 404
    assert client.post("/api/datasets/nothing/versions", json={"name": "x"}).status_code == 404


def test_a_version_needs_a_name(client, app):
    for body in (
        {},
        {"name": ""},
        {"name": "   "},
        {"name": "x" * 121},
        {"name": "two\nlines"},
        {"name": "two\u2028lines"},
        {"name": "a\ttab"},
        {"name": 3},
        {"name": "one", "workflow": []},
        {"name": "one", "restore": True},
    ):
        refused = client.post(VERSIONS, json=body)
        assert refused.status_code == 422 and refused.json()["detail"], body
    assert "a name is one line" in client.post(VERSIONS, json={"name": " "}).json()["detail"]
    # The name of an author is checked as for every request.
    bad = client.post(VERSIONS, json={"name": "one"}, headers={"x-fractal-author": "x" * 65})
    assert bad.status_code == 422 and "the name of an author" in bad.json()["detail"]
    assert app.versions(NAME) == []
    assert client.post(VERSIONS, json={"name": "x" * 120}).status_code == 200
    # A mark with no width is no name by itself. Half of a letter, as JSON can
    # write it, is no text: the body is sent as it is, since no client writes it.
    for raw in ('{"name": "\u200b"}', '{"name": "\u00a0"}', r'{"name": "a\ud800b"}'):
        refused = client.post(VERSIONS, content=raw.encode(), headers=JSON)
        assert refused.status_code == 422 and refused.json()["detail"], raw
    assert [one["name"] for one in app.versions(NAME)] == ["x" * 120]
    # A space that does not break, as the option key writes it, is a letter of a name.
    spaced = client.post(VERSIONS, json={"name": "avant\u00a0les essais\u202f!"})
    assert spaced.status_code == 200 and spaced.json()["name"] == "avant\u00a0les essais\u202f!"
    # A change needs the token of the application, and a read does not.
    with TestClient(client.app, base_url="http://127.0.0.1:8765") as other:
        assert other.post(VERSIONS, json={"name": "one"}).status_code == 401
        assert len(other.get(VERSIONS).json()) == 2


def test_to_restore_a_version_is_to_write_its_workflow(client, app):
    client.put(WORKFLOW, json=flow("segment"))
    before = client.post(VERSIONS, json={"name": "before the trials"}).json()
    client.put(WORKFLOW, json=flow("segment", "trial_a", "trial_b"), headers=AS_CLAUDE)
    assert client.get(WORKFLOW).headers["etag"] == '"3"'

    kept = client.get(f"{VERSIONS}/{before['id']}").json()["workflow"]
    wrote = client.put(WORKFLOW, json=kept, headers=AS_CLAUDE | {"if-match": '"3"'})
    assert wrote.status_code == 200 and wrote.headers["etag"] == '"4"'
    assert client.get(WORKFLOW).json() == flow("segment")
    assert app.last_write(NAME)["author"] == CLAUDE
    # The version stays, and the workflow that it took the place of is in no version.
    assert [one["id"] for one in client.get(VERSIONS).json()] == ["v1"]


# The copy of a run -----------------------------------------------------------------


def test_the_copy_of_a_run_is_in_the_list(client, app, tmp_path):
    client.put(WORKFLOW, json={"steps": []})
    saved = client.post(VERSIONS, json={"name": "empty"}).json()
    first = client.post(f"/api/datasets/{NAME}/runs", headers=AS_CLAUDE).json()
    assert app.wait(first["run"], 30).state == "complete"
    second = client.post(f"/api/datasets/{NAME}/runs").json()
    app.wait(second["run"], 30)
    # The workflow goes on after the runs: their copies stay as they were.
    client.put(WORKFLOW, json=flow("segment"))
    last = client.post(VERSIONS, json={"name": "with a step"}).json()

    found = client.get(VERSIONS).json()
    ids = [f"run-{second['run']}", f"run-{first['run']}"]
    assert [one["id"] for one in found] == [last["id"], *ids, saved["id"]]
    assert all(set(one) == {"id", "name", "time", "author"} for one in found)
    # The run is the author of its copy, whoever started it; the time is its start.
    assert [(one["name"], one["author"]) for one in found[1:3]] == [
        ("run 2", {"kind": "run", "name": "run 2"}),
        ("run 1", {"kind": "run", "name": "run 1"}),
    ]
    run = client.get(f"/api/runs/{first['run']}").json()
    assert in_utc(found[2]["time"])
    assert datetime.fromisoformat(found[2]["time"]) == datetime.fromisoformat(run["started"])

    # The copy is the workflow as the record of the run holds it.
    copy = client.get(f"{VERSIONS}/{ids[1]}").json()
    assert copy == found[2] | {"workflow": run["workflow"]}
    assert copy["workflow"]["steps"] == []
    assert client.put(WORKFLOW, json=copy["workflow"]).status_code == 200

    # A run of another dataset is no version of this one.
    app.register_dataset("other", str(tmp_path / "other"))
    assert client.get(f"/api/datasets/other/versions/{ids[1]}").status_code == 404
    assert client.get("/api/datasets/other/versions").json() == []
    assert client.get(f"{VERSIONS}/run-{'0' * 8}-0000-0000-0000-{'0' * 12}").status_code == 404


# The websocket ---------------------------------------------------------------------


def events(client) -> str:
    token = client.app.state.token
    return f"ws://127.0.0.1:8765/api/datasets/{NAME}/events?token={token}"


def told(client, socket) -> dict:
    """What the socket said since it was read last, as one message. An agent of the
    test previews first, and the entry of its preview ends the read: a test of an
    event that does not come fails, and waits for no message."""
    client.post(f"/api/datasets/{NAME}/preview", json={}, headers={"x-fractal-author": "test"})
    found = {"workflow": None, "activity": [], "comparisons": [], "refresh": False}
    while True:
        message = socket.receive_json()
        found["workflow"] = message["workflow"] or found["workflow"]
        found["refresh"] = found["refresh"] or message["refresh"]
        for key in ("activity", "comparisons"):
            found[key] += message[key]
        if found["activity"] and found["activity"][-1]["author"]["name"] == "test":
            found["activity"].pop()
            return found


def test_the_websocket_says_that_a_version_was_saved(client):
    with client.websocket_connect(events(client)) as socket:
        socket.receive_json()
        # An agent saves: what it did, and the pages read their lists again.
        saved = client.post(VERSIONS, json={"name": "before the trials"}, headers=AS_CLAUDE).json()
        found = told(client, socket)
        (entry,) = found["activity"]
        assert set(entry) == {"author", "action", "time", "detail"}
        assert (entry["author"], entry["action"]) == (CLAUDE, "version")
        assert entry["detail"] == {"id": saved["id"], "name": "before the trials"}
        assert in_utc(entry["time"])
        # No write of the workflow: the page keeps its own.
        assert found["refresh"] and found["workflow"] is None and found["comparisons"] == []

        # A person saves in another page: the lists are read again, and no agent did it.
        client.post(VERSIONS, json={"name": "mine"})
        found = told(client, socket)
        assert found["refresh"] and found["activity"] == [] and found["workflow"] is None

        # A version that is refused, and a read of the versions, tell nothing.
        client.post(VERSIONS, json={"name": ""}, headers=AS_CLAUDE)
        client.get(VERSIONS, headers=AS_CLAUDE)
        client.get(f"{VERSIONS}/v1", headers=AS_CLAUDE)
        found = told(client, socket)
        assert not found["refresh"] and found["activity"] == []
