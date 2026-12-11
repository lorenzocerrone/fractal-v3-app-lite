"""The comparisons: an agent or a person asks which of two labels of one image is the
better one, a person chooses, and the one that asked waits for the choice. The
contract of docs/demo-plan.md, "The comparisons".

The disk is the ``World`` of the tests of the engine: records only. Two trials of the
segmentation ran on one image, as in the story of the demo. The runner of the
application reads the records with a sync, and starts no process."""

import http.client
import importlib.util
import json
import socket
import threading
import time
from pathlib import Path

import pytest
import uvicorn
from fastapi.testclient import TestClient
from fractal_app_lite import api as routes
from fractal_app_lite.api import create_app
from fractal_app_lite.application import Application
from fractal_app_lite.errors import Refused
from fractal_spec.models.sync.common import SyncResult


def _world():
    """The world of records of the tests of the engine, read from its file: the two
    packages share no test module."""
    file = Path(__file__).resolve().parents[2] / "fractal-engine" / "tests" / "world.py"
    spec = importlib.util.spec_from_file_location("engine_world", file)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


world = _world()
NAME = "screen"
COMPARISONS = f"/api/datasets/{NAME}/comparisons"
VERSIONS = f"/api/datasets/{NAME}/versions"
WORKFLOW = f"/api/datasets/{NAME}/workflow"
IMAGE = "plate.zarr/A/1/0"
OTHER = "plate.zarr/A/2/0"
A, B = f"{IMAGE}/labels/trial_a", f"{IMAGE}/labels/trial_b"
PERSON = {"kind": "person"}
CLAUDE = {"kind": "agent", "name": "Claude"}
AS_CLAUDE = {"x-fractal-author": "Claude"}
ASKED = {
    "question": "Which threshold finds the nuclei better?",
    "image": IMAGE,
    "a": {"node": A, "note": "threshold 0.3"},
    "b": {"node": B, "note": "threshold 0.7"},
}


def trial(name: str, threshold: float) -> dict:
    """A trial of the segmentation: the same task with its own label, on one image."""
    one_image = {"type": "equals", "attribute": "path", "value": IMAGE}
    return {
        "id": f"trial_{name}",
        "name": f"Trial {name}",
        "task": world.task("segment"),
        "parameters": {"label_name": f"trial_{name}", "threshold": threshold},
        "primary": {"from": world.IMAGES["from"], "where": one_image},
    }


def document(flow) -> dict:
    return flow.model_dump(mode="json", by_alias=True)


class Runner:
    """A sync reads the records of the world. It is also the desktop of the
    application."""

    def __init__(self, disk):
        self.disk = disk

    def folders(self, path=None, hidden=False) -> dict:
        return {"exists": True, "folder": True, "dataset": False, "entries": 0, "error": None}

    def system_task(self, dataset, name, document) -> str:
        records = list(self.disk.records.values())
        return SyncResult(
            records=records, jobs=[], scans=[], missing=[], unlisted=[]
        ).model_dump_json()


@pytest.fixture
def disk():
    """One well with two images, and the workflow with two trials run on it: every
    image has its label ``nuclei``, and the first one the two labels of the trials."""
    disk = world.World(rows="A", columns=[1, 2], fields=1)
    disk.run(world.workflow(extra=[trial("a", 0.3), trial("b", 0.7)]))
    assert {(A, None), (B, None), (f"{OTHER}/labels/nuclei", None)} <= set(disk.records)
    assert (f"{OTHER}/labels/trial_a", None) not in disk.records
    return disk


@pytest.fixture
def app(tmp_path, disk):
    runner = Runner(disk)
    app = Application(tmp_path / "home", runner, desktop=runner)
    app.register_dataset(NAME, disk.dataset.folder)
    return app


@pytest.fixture
def client(app):
    api = create_app(app)
    headers = {"X-Fractal-Token": api.state.token}
    with TestClient(api, base_url="http://127.0.0.1:8765", headers=headers) as client:
        yield client


def ask(client, headers=None, **change) -> str:
    """Open the comparison of the two trials, and return its id."""
    answer = client.post(COMPARISONS, json=ASKED | change, headers=headers or {})
    assert answer.status_code == 200 and set(answer.json()) == {"id"}
    return answer.json()["id"]


# The comparison and its choice -----------------------------------------------------


def test_an_agent_asks_and_a_person_chooses(client):
    assert client.get(COMPARISONS).json() == []
    assert ask(client, AS_CLAUDE) == "c1"
    opened = ASKED | {"id": "c1", "author": CLAUDE, "state": "open", "choice": None}
    assert client.get(f"{COMPARISONS}/c1").json() == opened
    assert client.get(COMPARISONS, params={"state": "open"}).json() == [opened]
    assert client.get(COMPARISONS, params={"state": "chosen"}).json() == []

    chose = client.post(f"{COMPARISONS}/c1/choice", json={"choice": "b"})
    chosen = opened | {"state": "chosen", "choice": "b"}
    assert chose.status_code == 200 and chose.json() == chosen
    assert client.get(f"{COMPARISONS}/c1").json() == chosen
    assert client.get(COMPARISONS, params={"state": "open"}).json() == []
    assert client.get(COMPARISONS, params={"state": "chosen"}).json() == [chosen]

    # A person opens one from the page, with no agent and no note: the second of
    # the dataset. With no state, the list holds both, in the order of their opening.
    body = {"question": "", "image": IMAGE, "a": {"node": B}, "b": {"node": A}}
    assert client.post(COMPARISONS, json=body).json() == {"id": "c2"}
    second = client.get(f"{COMPARISONS}/c2").json()
    assert second["author"] == PERSON and second["state"] == "open"
    assert second["a"] == {"node": B, "note": ""} and second["b"] == {"node": A, "note": ""}
    assert client.get(COMPARISONS).json() == [chosen, second]
    assert client.get(COMPARISONS, params={"state": "open"}).json() == [second]


def test_a_comparison_is_chosen_one_time(client, app):
    ask(client, AS_CLAUDE)
    choice = f"{COMPARISONS}/c1/choice"
    # The choice is a person's: the agent that asked cannot give it.
    refused = client.post(choice, json={"choice": "a"}, headers=AS_CLAUDE)
    assert refused.status_code == 422 and "a person's" in refused.json()["detail"]
    assert client.get(f"{COMPARISONS}/c1").json()["state"] == "open"
    for body in ({}, {"choice": "c"}, {"choice": "A"}, {"choice": None}, {"choice": "a", "x": 1}):
        assert client.post(choice, json=body).status_code == 422, body
    assert client.get(f"{COMPARISONS}/c1").json()["choice"] is None

    assert client.post(choice, json={"choice": "a"}).json()["choice"] == "a"
    # The same choice again changes nothing; the other one is refused, since the
    # agent can have read the first.
    assert client.post(choice, json={"choice": "a"}).json()["state"] == "chosen"
    other = client.post(choice, json={"choice": "b"})
    assert other.status_code == 422
    assert other.json()["detail"] == "the comparison c1 has its choice: a"
    assert client.get(f"{COMPARISONS}/c1").json()["choice"] == "a"
    with pytest.raises(Refused, match="is a or b"):
        app.choose(NAME, "c1", "both")

    for id in ("c2", "c0", "c01", "v1", "1", "c" + "9" * 40):
        assert client.get(f"{COMPARISONS}/{id}").status_code == 404, id
        assert client.post(f"{COMPARISONS}/{id}/choice", json={"choice": "a"}).status_code == 404
    missing = client.get(f"{COMPARISONS}/c2").json()
    assert missing == {"detail": "the dataset screen has no comparison c2"}
    for request in (
        client.get("/api/datasets/nothing/comparisons"),
        client.get("/api/datasets/nothing/comparisons/c1"),
        client.post("/api/datasets/nothing/comparisons", json=ASKED),
        client.post("/api/datasets/nothing/comparisons/c1/choice", json={"choice": "a"}),
    ):
        assert request.status_code == 404
        assert request.json() == {"detail": "no dataset nothing"}


def test_of_many_choices_at_once_one_is_recorded(client, app):
    ask(client)
    done, refused = [], []

    def choose(choice: str) -> None:
        try:
            done.append(app.choose(NAME, "c1", choice)["choice"])
        except Refused as error:
            refused.append(str(error))

    threads = [threading.Thread(target=choose, args=("ab"[number % 2],)) for number in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    choice = app.comparison(NAME, "c1")["choice"]
    # The four requests of the choice that was first are answered with it.
    assert done == [choice] * 4
    assert refused == [f"the comparison c1 has its choice: {choice}"] * 4


def test_a_comparison_is_of_two_labels_of_one_image(client, app):
    def refused(**change) -> list[str]:
        answer = client.post(COMPARISONS, json=ASKED | change)
        assert answer.status_code == 422
        assert answer.json()["detail"] == answer.json()["reasons"][0]
        return answer.json()["reasons"]

    nuclei, table = f"{IMAGE}/labels/nuclei", f"{IMAGE}/tables/nuclei"
    assert refused(image="plate.zarr/A/9/0") == ["the dataset screen has no node plate.zarr/A/9/0"]
    assert refused(image="plate.zarr/A/1") == [
        "a comparison is on an image: the node plate.zarr/A/1 has the type well"
    ]
    # Each reason at once: the one that asks reads them all.
    assert refused(image=OTHER, a={"node": table, "note": ""}) == [
        f"a comparison is of two labels: the node {table} has the type table",
        f"a comparison is of two labels of one image: {B} is no label of {OTHER}",
    ]
    assert refused(a={"node": f"{IMAGE}/labels/none", "note": ""}) == [
        f"the dataset screen has no node {IMAGE}/labels/none"
    ]
    assert refused(a={"node": table, "note": ""}) == [
        f"a comparison is of two labels: the node {table} has the type table"
    ]
    # The label of another image, and the image itself.
    assert refused(b={"node": f"{OTHER}/labels/nuclei", "note": ""}) == [
        f"a comparison is of two labels of one image: {OTHER}/labels/nuclei is no label of {IMAGE}"
    ]
    assert refused(b={"node": IMAGE, "note": ""}) == [
        f"a comparison is of two labels: the node {IMAGE} has the type image"
    ]
    assert refused(b=ASKED["a"]) == ["a comparison is of two labels: a and b name the same node"]
    # The label of the plate beside the label of a trial is a comparison.
    assert ask(client, a={"node": nuclei, "note": "the plate"}) == "c1"
    assert app.comparisons(NAME)[0]["a"] == {"node": nuclei, "note": "the plate"}

    # A body that is not the one of the contract.
    for body in (
        {key: value for key, value in ASKED.items() if key != "question"},
        {key: value for key, value in ASKED.items() if key != "b"},
        ASKED | {"a": A},
        ASKED | {"a": {"note": "no node"}},
        ASKED | {"a": {"node": A, "note": "x" * 201}},
        ASKED | {"question": "x" * 1001},
        ASKED | {"question": None},
        ASKED | {"choice": "a"},
    ):
        answer = client.post(COMPARISONS, json=body)
        assert answer.status_code == 422 and answer.json()["detail"], body
    # Half of a letter, as JSON can write it, is no text in any place of the body:
    # an answer could not hold the comparison again. The body is sent as it is.
    half = "\ud800"
    for body in (
        ASKED | {"question": f"which{half}?"},
        ASKED | {"image": IMAGE + half},
        ASKED | {"a": {"node": A + half, "note": ""}},
        ASKED | {"b": {"node": B, "note": half}},
    ):
        raw = json.dumps(body).encode()
        answer = client.post(COMPARISONS, content=raw, headers={"content-type": "application/json"})
        assert answer.status_code == 422 and "not valid Unicode" in answer.json()["detail"], body
    assert client.get(COMPARISONS, params={"state": "closed"}).status_code == 422
    assert [one["id"] for one in client.get(COMPARISONS).json()] == ["c1"]


def test_a_dataset_that_is_forgotten_takes_its_comparisons(client, app, disk):
    ask(client)
    client.post(f"{COMPARISONS}/c1/choice", json={"choice": "a"})
    app.forget_dataset(NAME)
    assert client.get(f"{COMPARISONS}/c1").status_code == 404
    app.register_dataset(NAME, disk.dataset.folder)
    assert client.get(COMPARISONS).json() == []
    assert ask(client) == "c1" and client.get(f"{COMPARISONS}/c1").json()["state"] == "open"


# The wait for a choice -------------------------------------------------------------


def test_the_one_that_asks_waits_for_the_choice(client, app):
    ask(client, AS_CLAUDE)
    # With no wait, and with a wait that ends: the comparison, still open.
    assert client.get(f"{COMPARISONS}/c1").json()["state"] == "open"
    start = time.monotonic()
    still = client.get(f"{COMPARISONS}/c1", params={"wait": 0.5}).json()
    assert still["state"] == "open" and still["choice"] is None
    assert 0.4 < time.monotonic() - start < 5

    # The person chooses while the agent waits: the answer comes then, with the choice.
    person = threading.Timer(0.3, app.choose, (NAME, "c1", "b"))
    person.start()
    start = time.monotonic()
    answer = client.get(f"{COMPARISONS}/c1", params={"wait": 20}, headers=AS_CLAUDE).json()
    person.join()
    assert (answer["state"], answer["choice"]) == ("chosen", "b")
    assert 0.2 < time.monotonic() - start < 10
    # A comparison that is chosen is answered at once.
    start = time.monotonic()
    assert client.get(f"{COMPARISONS}/c1", params={"wait": 20}).json()["choice"] == "b"
    assert time.monotonic() - start < 5

    for bad in ("-1", "soon", "nan"):
        assert client.get(f"{COMPARISONS}/c1", params={"wait": bad}).status_code == 422, bad
    assert client.get(f"{COMPARISONS}/c9", params={"wait": 20}).status_code == 404


def test_a_wait_is_of_25_seconds_at_most(client, monkeypatch):
    assert routes.MAX_WAIT == 25
    monkeypatch.setattr(routes, "MAX_WAIT", 0.3)
    ask(client)
    start = time.monotonic()
    answer = client.get(f"{COMPARISONS}/c1", params={"wait": 8})
    assert answer.status_code == 200 and answer.json()["state"] == "open"
    assert 0.2 < time.monotonic() - start < 5


def test_a_wait_ends_when_the_dataset_is_forgotten(client, app):
    ask(client)
    threading.Timer(0.3, app.forget_dataset, (NAME,)).start()
    start = time.monotonic()
    assert client.get(f"{COMPARISONS}/c1", params={"wait": 20}).status_code == 404
    assert time.monotonic() - start < 10


# The wait on a real server ---------------------------------------------------------


def until(holds, seconds: float = 10) -> None:
    end = time.monotonic() + seconds
    while not holds():
        assert time.monotonic() < end, "it did not come"
        time.sleep(0.02)


@pytest.fixture
def served(app):
    """The application behind a real server, on a free port of this machine: a
    client here can leave in the middle of a request, and many can wait at once,
    which the test client cannot do. With the port, the times of the reads of a
    comparison: a request that waits reads it again and again."""
    reads, read = [], app.comparison
    app.comparison = lambda *given: (reads.append(time.monotonic()), read(*given))[1]
    with socket.socket() as free:
        free.bind(("127.0.0.1", 0))
        port = free.getsockname()[1]
    config = uvicorn.Config(create_app(app), host="127.0.0.1", port=port, log_level="error")
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    until(lambda: server.started)
    yield port, reads
    server.should_exit = True
    thread.join(10)
    assert not thread.is_alive()


def waiting(port: int, seconds: float) -> http.client.HTTPConnection:
    """A client that asked for the first comparison, and has not read the answer."""
    client = http.client.HTTPConnection("127.0.0.1", port, timeout=30)
    client.request("GET", f"{COMPARISONS}/c1?wait={seconds}")
    return client


def test_a_wait_ends_when_its_client_leaves(served, app):
    port, reads = served
    app.open_comparison(NAME, **ASKED)
    client = waiting(port, 20)
    until(lambda: len(reads) >= 2)
    client.close()
    # The server sees it at its next look, and reads the comparison no more. A
    # wait that went on would read it five times a second, for twenty seconds.
    until(lambda: time.monotonic() - reads[-1] > 0.8)
    assert app.store.comparison(NAME, 1)["state"] == "open"


def test_the_requests_that_wait_keep_no_thread(served, app):
    """More waits than the threads that answer the other requests: a wait that
    kept one would leave none for a request that changes something."""
    port, reads = served
    app.open_comparison(NAME, **ASKED)
    clients = [waiting(port, 20) for _ in range(60)]
    until(lambda: len(reads) >= 60)
    start = time.monotonic()
    other = http.client.HTTPConnection("127.0.0.1", port, timeout=30)
    other.request("GET", f"{COMPARISONS}?state=open")
    assert len(json.loads(other.getresponse().read())) == 1
    other.close()
    assert time.monotonic() - start < 2
    # The person chooses: each one that waits has the choice soon after.
    app.choose(NAME, "c1", "b")
    for client in clients:
        answer = client.getresponse()
        assert answer.status == 200 and json.loads(answer.read())["choice"] == "b"
        client.close()
    assert time.monotonic() - start < 10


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


def test_the_websocket_names_a_comparison_that_was_opened(client):
    with client.websocket_connect(events(client)) as socket:
        socket.receive_json()
        # An agent asks: the id for the page to offer the comparison, and what it did.
        first = ask(client, AS_CLAUDE)
        found = told(client, socket)
        assert found["comparisons"] == [first]
        (entry,) = found["activity"]
        assert set(entry) == {"author", "action", "time", "detail"}
        assert (entry["author"], entry["action"]) == (CLAUDE, "comparison")
        assert entry["detail"] == {"id": first, "question": ASKED["question"]}
        # The page reads the comparison by its id, and nothing else again.
        assert not found["refresh"] and found["workflow"] is None

        # A person asks from another page: the id, and no agent did it.
        second = ask(client)
        found = told(client, socket)
        assert found["comparisons"] == [second] and found["activity"] == []
        assert not found["refresh"]

        # A choice: the pages read the open comparisons again.
        client.post(f"{COMPARISONS}/{first}/choice", json={"choice": "a"})
        found = told(client, socket)
        assert found["refresh"] and found["comparisons"] == [] and found["activity"] == []

        # What changes nothing tells nothing: the same choice again, a choice and a
        # comparison that are refused, a read and a wait.
        client.post(f"{COMPARISONS}/{first}/choice", json={"choice": "a"})
        client.post(f"{COMPARISONS}/{first}/choice", json={"choice": "b"})
        client.post(f"{COMPARISONS}/{second}/choice", json={"choice": "a"}, headers=AS_CLAUDE)
        client.post(COMPARISONS, json=ASKED | {"image": "nowhere"}, headers=AS_CLAUDE)
        client.get(COMPARISONS, headers=AS_CLAUDE)
        client.get(f"{COMPARISONS}/{second}", params={"wait": 0.1}, headers=AS_CLAUDE)
        found = told(client, socket)
        assert not found["refresh"] and found["comparisons"] == [] and found["activity"] == []


# The story of the demo -------------------------------------------------------------


def test_the_story_of_the_trials(client, app, disk):
    """Claude saves the version from before the trials, adds the trials, asks the
    person, and restores the version with the threshold that the person chose."""
    plate = document(world.workflow())
    trials = document(world.workflow(extra=[trial("a", 0.3), trial("b", 0.7)]))
    client.put(WORKFLOW, json=plate)
    before = client.post(VERSIONS, json={"name": "before the trials"}, headers=AS_CLAUDE).json()
    client.put(WORKFLOW, json=trials, headers=AS_CLAUDE)
    trial_version = client.post(VERSIONS, json={"name": "trial"}, headers=AS_CLAUDE).json()

    asked = ask(client, AS_CLAUDE)
    # The agent polls; the person looks at the two labels and keeps the first.
    assert client.get(f"{COMPARISONS}/{asked}", params={"wait": 0.2}).json()["state"] == "open"
    client.post(f"{COMPARISONS}/{asked}/choice", json={"choice": "a"})
    answer = client.get(f"{COMPARISONS}/{asked}", params={"wait": 20}).json()
    assert (answer["state"], answer["choice"]) == ("chosen", "a")
    assert answer[answer["choice"]] == {"node": A, "note": "threshold 0.3"}

    # The workflow from before the trials, with the threshold of the choice.
    chosen = client.get(f"{VERSIONS}/{before['id']}").json()["workflow"]
    assert chosen == plate
    for step in chosen["steps"]:
        if step["id"] == "segment":
            step["parameters"]["threshold"] = 0.3
    revision = client.get(WORKFLOW).headers["etag"]
    wrote = client.put(WORKFLOW, json=chosen, headers=AS_CLAUDE | {"if-match": revision})
    assert wrote.status_code == 200
    last = client.post(VERSIONS, json={"name": "chosen"}, headers=AS_CLAUDE).json()

    # The versions show the story, the newest first.
    found = client.get(VERSIONS).json()
    assert [(one["name"], one["author"]) for one in found] == [
        ("chosen", CLAUDE),
        ("trial", CLAUDE),
        ("before the trials", CLAUDE),
    ]
    assert client.get(f"{VERSIONS}/{last['id']}").json()["workflow"] == chosen
    assert client.get(f"{VERSIONS}/{trial_version['id']}").json()["workflow"] == trials
    # The comparison stays as a record of the question, with its choice.
    assert client.get(COMPARISONS, params={"state": "chosen"}).json() == [answer]
