"""The "Hands off" of a dataset: a person asks that no agent change it. While it is
on, the application refuses the writes of the workflow, the restores and the runs of
an agent, and its edit and its removal of the project, with the reason; the agent
still reads, previews, saves a version and opens a comparison. Step S6 of
docs/centre-pane-plan.md, and step 5 of docs/follow-ups-plan.md. The runner is of the test: it
starts no process. The home folder is below ``tmp_path``."""

import threading
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from fractal_app_lite import application as module
from fractal_app_lite.api import create_app
from fractal_app_lite.application import Application
from fractal_app_lite.errors import HandsOff, Refused
from fractal_hash import DATASET_HASH
from fractal_spec.models.run.common import RunRequest
from fractal_spec.models.run.db import RunRecord
from fractal_spec.models.sync.common import SyncResult

NAME = "screen"
DATASET = f"/api/datasets/{NAME}"
WORKFLOW = f"{DATASET}/workflow"
VERSIONS = f"{DATASET}/versions"
RUNS = f"{DATASET}/runs"
HANDS_OFF = f"{DATASET}/hands-off"
AS_CLAUDE = {"x-fractal-author": "Claude"}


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
    """A workflow with one step for each name. No package has its task: the
    application stores it as it is, and a run of it is refused."""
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


def hands_off(client, on: bool, headers=None):
    return client.put(HANDS_OFF, json={"on": on}, headers=headers or {})


def is_the_reason(answer, what: str) -> None:
    """A refusal of "Hands off": 409, with a reason that says the person asked for it
    and what the agent may not do, and no revision (it is no stale write)."""
    assert answer.status_code == 409, answer.text
    body = answer.json()
    assert '"Hands off"' in body["detail"] and "the person" in body["detail"]
    assert what in body["detail"] and "tell the person" in body["detail"]
    assert body["reasons"] == [body["detail"]] and "revision" not in body


# The flag ----------------------------------------------------------------------------


def test_a_person_sets_it_and_an_agent_cannot(client, app, tmp_path):
    assert client.get(DATASET).json()["hands_off"] is False
    assert hands_off(client, True).json() == {"hands_off": True}
    # Of the project, not of the window: each read of the dataset says it.
    assert client.get(DATASET).json()["hands_off"] is True
    assert [one["hands_off"] for one in client.get("/api/datasets").json()] == [True]
    assert hands_off(client, True).json() == {"hands_off": True}  # once more: the same

    # An agent can set it neither off nor on.
    refused = hands_off(client, False, AS_CLAUDE)
    assert refused.status_code == 422 and "a person's" in refused.json()["detail"]
    assert app.hands_off(NAME)
    hands_off(client, False)
    assert hands_off(client, True, AS_CLAUDE).status_code == 422
    assert client.get(DATASET).json()["hands_off"] is False

    # The body says on or off; a dataset that is not there is not found.
    assert client.put(HANDS_OFF, json={}).status_code == 422
    # Only true and false: no text, no number.
    for value in ("maybe", "off", "no", "true", "1", 0, 1, None):
        answer = client.put(HANDS_OFF, json={"on": value})
        assert answer.status_code == 422, value
    assert client.get(DATASET).json()["hands_off"] is False
    assert client.put("/api/datasets/other/hands-off", json={"on": True}).status_code == 404
    # A request with no token is refused by the guard, as each change.
    no_token = {"x-fractal-token": ""}
    assert client.put(HANDS_OFF, json={"on": True}, headers=no_token).status_code == 401

    # It is of the project: a new start of the server on the same home has it.
    hands_off(client, True)
    again = Application(tmp_path / "home", Runner(), desktop=Runner())
    assert again.hands_off(NAME)
    with pytest.raises(HandsOff):
        again.write_workflow(NAME, flow(), author="Claude")
    assert not again.hands_off("other")


def test_it_is_kept_beside_the_project_and_not_in_its_file(client, app):
    hands_off(client, True)
    # A new title keeps it; the project of an answer does not hold it.
    changed = client.patch(DATASET, json={"title": "A screen"}).json()
    assert changed["hands_off"] is True and "hands_off" not in changed["project"]
    assert changed["project"]["title"] == "A screen"
    client.post(f"{DATASET}/open")
    assert app.hands_off(NAME) and app.store.project(NAME).title == "A screen"
    # The file of the project does not hold it: a new project from it starts with it off.
    assert "hands_off" not in client.get(f"{DATASET}/export").json()
    hands_off(client, False)
    assert client.get(DATASET).json()["hands_off"] is False


def test_a_project_that_is_forgotten_and_made_again_has_it_off(client, app, tmp_path):
    hands_off(client, True)
    client.delete(DATASET)
    app.register_dataset(NAME, str(tmp_path / NAME))
    assert client.get(DATASET).json()["hands_off"] is False


# What an agent may not do ------------------------------------------------------------


def test_an_agent_cannot_write_restore_or_run_while_it_is_on(client, app):
    client.put(WORKFLOW, json=flow("segment"))
    saved = client.post(VERSIONS, json={"name": "one step"}).json()
    client.put(WORKFLOW, json=flow("segment", "measure"))
    read = client.get(WORKFLOW)
    revision = read.headers["etag"]
    hands_off(client, True)

    # A write, with the last revision and with none.
    written = client.put(WORKFLOW, json=flow(), headers=AS_CLAUDE | {"if-match": revision})
    is_the_reason(written, "write the workflow")
    is_the_reason(client.put(WORKFLOW, json=flow(), headers=AS_CLAUDE), "write the workflow")
    # A write on an old revision: the reason is "Hands off", not the revision.
    stale = client.put(WORKFLOW, json=flow(), headers=AS_CLAUDE | {"if-match": '"1"'})
    is_the_reason(stale, "write the workflow")
    # A restore is a write of the workflow of a version.
    old = client.get(f"{VERSIONS}/{saved['id']}").json()["workflow"]
    restored = client.put(WORKFLOW, json=old, headers=AS_CLAUDE | {"if-match": revision})
    is_the_reason(restored, "restore a version")
    # A run, with a workflow that a run would refuse for another reason too.
    is_the_reason(client.post(RUNS, headers=AS_CLAUDE), "start a run")

    # Nothing changed: the workflow, its revision and its author, and no run.
    after = client.get(WORKFLOW)
    assert after.json() == read.json() and after.headers["etag"] == revision
    assert app.last_write(NAME)["author"] == {"kind": "person"}
    assert client.get(RUNS).json() == []

    # In the application, the same refusal.
    with pytest.raises(HandsOff, match="Hands off"):
        app.write_workflow(NAME, flow(), author="Claude")
    with pytest.raises(HandsOff, match="Hands off"):
        app.start_run(NAME, "Claude")
    assert issubclass(HandsOff, Refused)
    # The store refuses in the transaction of the write and of the start: a request
    # that read the flag off just before the person set it is refused there.
    with pytest.raises(HandsOff, match="restore a version"):
        app.store.write_workflow(NAME, flow(), author="Claude", refused="restore a version")
    run = RunRecord.model_validate(
        {
            "run": "00000000-0000-0000-0000-000000000001",
            "dataset": NAME,
            "request": RunRequest(dataset=NAME).model_dump(),
            "workflow": {"steps": []},
            "state": "active",
            "started": datetime.now(UTC).isoformat(),
        }
    )
    with pytest.raises(HandsOff, match="start a run"):
        app.store.start_run(run, "Claude")
    assert app.store.runs(NAME) == []

    # Off again: the agent writes.
    hands_off(client, False)
    again = client.put(WORKFLOW, json=flow(), headers=AS_CLAUDE | {"if-match": revision})
    assert again.status_code == 200
    assert app.last_write(NAME)["author"] == {"kind": "agent", "name": "Claude"}


def test_an_agent_cannot_edit_or_remove_the_project_while_it_is_on(client, app, tmp_path):
    client.patch(DATASET, json={"title": "Plate 12", "description": "DAPI"})
    before = client.get(DATASET).json()["project"]
    hands_off(client, True)
    last = app.events.last(NAME)

    edit = "change the title or the description of the project"
    is_the_reason(client.patch(DATASET, json={"title": "Mine"}, headers=AS_CLAUDE), edit)
    is_the_reason(client.patch(DATASET, json={"description": ""}, headers=AS_CLAUDE), edit)
    # An edit that the application would refuse for another reason too.
    is_the_reason(client.patch(DATASET, json={"title": "two\nlines"}, headers=AS_CLAUDE), edit)
    is_the_reason(client.delete(DATASET, headers=AS_CLAUDE), "remove the project")

    # Nothing changed, and no page heard of it: the project keeps its title and stays
    # in the list, and no request holds it.
    assert client.get(DATASET).json()["project"] == before
    assert [one["name"] for one in client.get("/api/datasets").json()] == [NAME]
    assert app.events.last(NAME) == last and app.busy(NAME) is None

    # In the application, the same refusal.
    with pytest.raises(HandsOff, match=edit):
        app.change_project(NAME, title="Mine", author="Claude")
    with pytest.raises(HandsOff, match="remove the project"):
        app.forget_dataset(NAME, author="Claude")
    # The store refuses in the transaction of the write and of the removal: a request
    # that read the flag off just before the person set it is refused there.
    with pytest.raises(HandsOff, match="change the project"):
        app.store.write_project(NAME, app.store.project(NAME), "Claude")
    with pytest.raises(HandsOff, match="remove the project"):
        app.store.remove_dataset(NAME, "Claude")
    assert [one.name for one in app.store.datasets()] == [NAME]

    # A person is never refused by it, and the edit of a person keeps it on.
    changed = client.patch(DATASET, json={"title": "Plate 13"})
    assert changed.status_code == 200 and changed.json()["project"]["title"] == "Plate 13"
    assert changed.json()["hands_off"] is True

    # Off again: the agent edits, and removes.
    hands_off(client, False)
    again = client.patch(DATASET, json={"description": "DAPI and GFP"}, headers=AS_CLAUDE)
    assert again.status_code == 200 and again.json()["project"]["title"] == "Plate 13"
    assert client.delete(DATASET, headers=AS_CLAUDE).json() == {"forgotten": NAME}
    assert client.get("/api/datasets").json() == []


def test_a_person_removes_a_project_while_it_is_on(client, app):
    hands_off(client, True)
    assert client.delete(DATASET).json() == {"forgotten": NAME}
    assert client.get(DATASET).status_code == 404


def test_a_run_that_the_person_stops_while_it_starts_is_refused(client, app, monkeypatch):
    """The person sets "Hands off" after the application read the flag of a run
    request of the agent, and before the run is stored: the run is refused, and the
    dataset is free."""
    client.put(WORKFLOW, json={"steps": []})
    check = app.check

    def check_and_set(dataset, draft=None):
        app.set_hands_off(dataset, True)
        return check(dataset, draft)

    monkeypatch.setattr(app, "check", check_and_set)
    with pytest.raises(HandsOff, match="start a run"):
        app.start_run(NAME, "Claude")
    assert app.store.runs(NAME) == [] and app.busy(NAME) is None


def test_an_agent_still_reads_previews_and_saves_a_version(client):
    client.put(WORKFLOW, json=flow("segment"))
    hands_off(client, True)
    assert client.get(WORKFLOW, headers=AS_CLAUDE).status_code == 200
    assert client.get(DATASET, headers=AS_CLAUDE).json()["hands_off"] is True
    assert client.get(f"{DATASET}/nodes", headers=AS_CLAUDE).status_code == 200
    assert client.get(RUNS, headers=AS_CLAUDE).status_code == 200
    preview = client.post(f"{DATASET}/preview", json={"workflow": flow()}, headers=AS_CLAUDE)
    assert preview.status_code == 200 and "preview" in preview.json()
    assert client.post(f"{DATASET}/preview", json={}, headers=AS_CLAUDE).status_code == 200
    # A version that it saves changes nothing that the person has.
    saved = client.post(VERSIONS, json={"name": "a draft", "workflow": flow()}, headers=AS_CLAUDE)
    assert saved.status_code == 200
    assert saved.json()["author"] == {"kind": "agent", "name": "Claude"}
    assert client.get(VERSIONS, headers=AS_CLAUDE).json()[0]["id"] == saved.json()["id"]
    # (A comparison that it opens: see the tests of fractal-mcp, on the demo project.)


def test_a_person_still_writes_and_runs(client, app):
    hands_off(client, True)
    assert client.put(WORKFLOW, json={"steps": []}).status_code == 200
    started = client.post(RUNS)
    assert started.status_code == 200, started.text
    assert app.wait(started.json()["run"], 30).state == "complete"


def test_a_run_of_the_agent_that_goes_on_is_not_stopped(client, app, monkeypatch):
    """The agent started a run before the person set "Hands off": the run goes on to
    its end, and the person can stop it as any run."""
    go, asked = threading.Event(), []

    class Loop:
        """A loop of the test: it waits for the test, then ends the run."""

        def __init__(self, store, runner, record, stopped):
            self.store, self.record, self.stopped = store, record, stopped

        def run(self):
            go.wait(10)
            asked.append(self.stopped())
            self.store.end_run(self.record.run, "complete", datetime.now(UTC))

    monkeypatch.setattr(module, "Loop", Loop)
    client.put(WORKFLOW, json={"steps": []})
    run = client.post(RUNS, headers=AS_CLAUDE).json()["run"]
    assert client.get(f"/api/runs/{run}").json()["state"] == "active"
    hands_off(client, True)
    assert client.get(f"/api/runs/{run}").json()["state"] == "active"
    assert app.busy(NAME) == "a run"
    go.set()
    assert app.wait(run, 10).state == "complete"
    assert asked == [False]  # no one asked the loop to stop
    found = client.get(f"/api/runs/{run}").json()
    assert found["author"] == {"kind": "agent", "name": "Claude"}


# The websocket -----------------------------------------------------------------------


def events(client) -> str:
    return f"ws://127.0.0.1:8765/api/datasets/{NAME}/events?token={client.app.state.token}"


def told(client, socket) -> list[dict]:
    """The messages of the socket since it was read last. An agent of the test
    previews first, and the entry of its preview ends the read."""
    client.post(f"{DATASET}/preview", json={}, headers={"x-fractal-author": "test"})
    found = []
    while True:
        found.append(socket.receive_json())
        activity = found[-1]["activity"]
        if activity and activity[-1]["author"]["name"] == "test":
            return found


def test_the_websocket_says_when_it_changes(client, app):
    hands_off(client, True)
    with client.websocket_connect(events(client)) as socket:
        # The first message says it: a page that enters the project knows it.
        first = socket.receive_json()
        assert first["resync"] and first["hands_off"] is True

        # The person sets it off in another window: a message says it, and the page
        # reads nothing again for it.
        hands_off(client, False)
        found = told(client, socket)
        assert found[0]["hands_off"] is False
        assert not any(one["refresh"] for one in found)
        assert all(one["hands_off"] is False for one in found)

        # On again: the same. The same value again is no event.
        hands_off(client, True)
        last = app.events.last(NAME)
        hands_off(client, True)
        assert app.events.last(NAME) == last
        found = told(client, socket)
        assert found[0]["hands_off"] is True and not any(one["refresh"] for one in found)

        # A refused write of an agent tells no action, and changes nothing.
        client.put(WORKFLOW, json=flow(), headers=AS_CLAUDE)
        client.post(RUNS, headers=AS_CLAUDE)
        found = told(client, socket)
        assert [one["action"] for m in found for one in m["activity"]] == ["preview"]
        assert all(m["workflow"] is None and m["runs"] == [] for m in found)
