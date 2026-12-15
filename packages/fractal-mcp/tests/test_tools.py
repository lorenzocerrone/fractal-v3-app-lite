"""The tools of the agent on a real app: the demo project, through the HTTP API."""

import asyncio
import copy
import json
import math
import sys
import threading
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from fractal_app_lite.api import create_app
from fractal_app_lite.application import Application
from fractal_mcp import tools
from fractal_mcp.client import App, AppError
from fractal_mcp.server import create_server
from fractal_runner_local import LocalRunner
from mcp import Client

URL = "http://127.0.0.1:8765"


@pytest.fixture
def home(tmp_path):
    return tmp_path / "home"


@pytest.fixture
def server(home):
    runner = LocalRunner(home / "work", Path(sys.executable).parent)
    api = create_app(Application(home, runner))
    with TestClient(api, base_url=URL) as http:
        yield http


@pytest.fixture
def app(server, home):
    """The app as the agent sees it: the token from the file of the home folder."""
    return App(URL, home, http=server)


@pytest.fixture
def demo(server, app):
    """The demo project with two wells of one image each, scanned."""
    headers = {"x-fractal-token": app.token()}
    body = {"rows": "A", "columns": 2, "fields": 1}
    name = server.post("/api/demo", json=body, headers=headers).json()["name"]
    server.post(f"/api/datasets/{name}/scan", json={"scans": ["convert_init"]}, headers=headers)
    return name


def application(server) -> Application:
    return server.app.state.application


def test_the_dataset_its_plate_and_the_projects(app, demo):
    projects = tools.describe_dataset(app)["projects"]
    assert [(one["dataset"], one["steps"], one["last_run"]) for one in projects] == [
        ("demo", 4, None)
    ]
    found = tools.describe_dataset(app, demo)
    assert found["dataset"] == "demo" and found["busy"] is None
    assert found["nodes"]["by_type"]["well"] == 2
    [plate] = found["plates"]
    assert plate["path"] == "plate.zarr" and plate["rows"] == ["A"]
    assert plate["columns"] == ["1", "2"] and plate["wells"] == ["A/1", "A/2"]
    # Before the first run, the wells have no image: the scan made the plate, its wells
    # and their units.
    assert plate["images"] == 0 and found["made_by"] == {"convert_init": 5}
    with pytest.raises(AppError, match="nothing"):
        tools.describe_dataset(app, "nothing")


def test_the_tasks_and_the_schema_of_their_parameters(app, demo):
    [package] = tools.list_tasks(app)["packages"]
    tasks = {task["name"]: task for task in package["tasks"]}
    assert tasks["convert_init"]["scan"] is True
    assert tasks["segment"]["primary"] == "image"
    assert tasks["segment"]["outputs"] == {"label": "label", "roi_table": "table"}
    assert tasks["segment"]["what"].startswith("Segment the bright objects")

    segment = tools.describe_task(app, "segment")
    assert segment["task"] == {"package": "example-tasks", "name": "segment", "version": "1.0.0"}
    assert segment["parameters"]["required"] == ["label_name"]
    assert segment["parameters"]["properties"]["threshold"]["exclusiveMaximum"] == 1
    measure = tools.describe_task(app, "measure", package="example-tasks")
    assert measure["secondary"]["label"]["accepts"] == "label"
    assert measure["secondary"]["label"]["optional"] is False
    with pytest.raises(AppError, match="no registered task"):
        tools.describe_task(app, "segment", version="9")


def test_the_preview_says_the_next_run_in_one_sentence(app, demo):
    found = tools.preview(app, demo)
    assert found["check"] == []
    assert found["summary"] == (
        "Next run: 2 Convert; then 2 Segment nuclei, 2 Measure, 2 Well table."
        " Creates 10 nodes, deletes nothing. Nothing blocked, nothing refused."
    )
    assert found["totals"] == {"jobs": 2, "waiting": 6, "blocked": 0, "refused": 0}
    assert found["creates"]["by_step"]["segment"] == {"label": 2, "table": 2}

    # A Measure with no label: each image is blocked, with the reason in words.
    flow = tools.get_workflow(app, demo)["workflow"]
    draft = copy.deepcopy(flow)
    del draft["steps"][2]["secondary"]
    blocked = tools.preview(app, demo, draft)
    # Each image is blocked in Measure, and so each well in Well table.
    assert blocked["totals"]["blocked"] == 4
    assert blocked["blocked"] == [
        {
            "step": "measure",
            "reason": "label gets no node",
            "count": 2,
            "examples": ["plate.zarr/A/1/0", "plate.zarr/A/2/0"],
        },
        {
            "step": "well_table",
            "reason": "tables gets no node",
            "count": 2,
            "examples": ["plate.zarr/A/1", "plate.zarr/A/2"],
        },
    ]
    assert "4 blocked, 0 refused: read the reasons." in blocked["summary"]
    # The preview of a draft changes nothing.
    assert tools.get_workflow(app, demo)["workflow"] == flow

    bad = tools.preview(app, demo, {"steps": [{}]})
    assert bad["error"].startswith("the workflow is not valid")


def test_a_write_names_its_revision_and_a_stale_one_is_refused(server, app, demo):
    read = tools.get_workflow(app, demo)
    flow, revision = read["workflow"], read["revision"]
    flow["steps"][1]["parameters"]["threshold"] = 0.3
    written = tools.set_workflow(app, demo, flow, revision)
    assert written["stored"] and written["check"] == []
    assert written["revision"] != revision
    # The app keeps the author of the write.
    last = application(server).last_write(demo)
    assert last["revision"] == written["revision"]
    assert last["author"] == {"kind": "agent", "name": "Claude"}

    # A write on the revision that was read before is refused, and stores nothing.
    flow["steps"][1]["parameters"]["threshold"] = 0.7
    with pytest.raises(AppError, match="refused, nothing was stored") as refused:
        tools.set_workflow(app, demo, flow, revision)
    assert f"revision {written['revision']} now" in str(refused.value)
    stored = tools.get_workflow(app, demo)
    assert stored["workflow"]["steps"][1]["parameters"]["threshold"] == 0.3
    assert stored["revision"] == written["revision"]


def test_a_run_and_its_status_and_a_step_that_goes(app, demo):
    started = tools.run(app, demo)
    assert started["number"] == 1
    done = tools.run_status(app, started["run"], wait=60)
    assert done["state"] == "complete" and done["failed"] == []
    assert done["author"] == {"kind": "agent", "name": "Claude"}
    assert done["jobs"] == {"done": 8} and done["by_step"]["segment"] == {"done": 2}
    assert tools.run_status(app, dataset=demo)["run"] == started["run"]

    # Nothing to do after the run; without the last step its tables go.
    found = tools.preview(app, demo)
    assert found["totals"]["jobs"] == 0 and found["deletes"]["count"] == 0
    assert "Convert, Segment nuclei, Measure, Well table kept" in found["summary"]
    read = tools.get_workflow(app, demo)
    draft = read["workflow"]
    del draft["steps"][3]
    gone = tools.preview(app, demo, draft)
    assert gone["deletes"] == {
        "count": 2,
        "examples": ["plate.zarr/A/1/tables/well", "plate.zarr/A/2/tables/well"],
    }
    assert "deletes 2 nodes" in gone["summary"]

    # A dataset with no run yet says so.
    with pytest.raises(AppError, match="name a run"):
        tools.run_status(app)


def test_a_run_that_the_app_refuses_says_why(app, server, home):
    headers = {"x-fractal-token": app.token()}
    server.post("/api/demo", json={"rows": "A", "columns": 1, "fields": 1}, headers=headers)
    with pytest.raises(AppError, match="has not probed") as refused:
        tools.run(app, "demo")
    assert refused.value.status == 422


def test_the_token_is_read_again_after_a_new_start(server, app, home, demo):
    app._token = "a token of an old start"
    assert tools.get_workflow(app, demo)["revision"]  # a read needs no token
    flow = tools.get_workflow(app, demo)
    tools.set_workflow(app, demo, flow["workflow"], flow["revision"])
    assert app._token == (home / "token").read_text()


def test_an_app_that_is_not_there(tmp_path):
    with pytest.raises(AppError, match="no token of the app"):
        tools.list_tasks(App(URL, tmp_path))
    (tmp_path / "token").write_text("x")
    with pytest.raises(AppError, match=r"does not answer at http://127\.0\.0\.1:9"):
        tools.list_tasks(App("http://127.0.0.1:9", tmp_path))


def test_the_server_gives_the_tools_and_a_refusal_as_its_text(app, demo):
    async def story():
        async with Client(create_server(app)) as client:
            listed = await client.list_tools()
            names = [tool.name for tool in listed.tools]
            found = await client.call_tool("preview", {"dataset": demo})
            stale = await client.call_tool(
                "set_workflow", {"dataset": demo, "workflow": {"steps": []}, "revision": "0"}
            )
            return names, found, stale

    names, found, stale = asyncio.run(story())
    assert names == [
        "describe_dataset",
        "list_tasks",
        "describe_task",
        "get_workflow",
        "set_workflow",
        "preview",
        "run",
        "run_status",
        "save_version",
        "list_versions",
        "restore_version",
        "ask_to_compare",
        "wait_for_choice",
    ]
    assert not found.is_error
    assert json.loads(found.content[0].text)["totals"]["jobs"] == 2
    assert found.structured_content["totals"]["jobs"] == 2
    assert stale.is_error and "refused, nothing was stored" in stale.content[0].text


def test_a_trial_on_one_image_is_a_step_with_a_where_on_its_path(app, demo):
    """The trial of the skill: a second segmentation, limited to one image, gives one
    job, and the later steps do not see it."""
    flow = tools.get_workflow(app, demo)["workflow"]
    trial = copy.deepcopy(flow["steps"][1])
    trial["id"], trial["name"] = "segment_trial", "Segment nuclei, trial"
    trial["parameters"] = {"label_name": "nuclei_trial", "threshold": 0.3}
    trial["primary"]["where"] = {"type": "equals", "attribute": "path", "value": "plate.zarr/A/1/0"}
    flow["steps"].insert(2, trial)
    found = tools.preview(app, demo, flow)
    assert found["totals"]["blocked"] == 0
    [step] = [one for one in found["steps"] if one["step"] == "segment_trial"]
    assert step["waiting"] == 1
    assert found["creates"]["by_step"]["segment_trial"] == {"label": 1, "table": 1}
    assert found["creates"]["by_step"]["measure"] == {"table": 2}


def test_the_nodes_of_a_removed_trial_are_deleted_and_not_created_again(app, demo):
    """Step 4 of the demo story: the trials ran, then the workflow from before them
    comes back with a new threshold. The trial shares the task of the kept step, so
    the preview has its nodes in "overwrite"; no step creates them again, so the tool
    counts them as deleted, as the Run button does."""
    read = tools.get_workflow(app, demo)
    before = copy.deepcopy(read["workflow"])
    flow = read["workflow"]
    trial = copy.deepcopy(flow["steps"][1])
    trial["id"], trial["name"] = "segment_trial", "Segment nuclei, trial"
    trial["parameters"] = {"label_name": "nuclei_trial", "threshold": 0.3}
    trial["primary"]["where"] = {"type": "equals", "attribute": "path", "value": "plate.zarr/A/1/0"}
    flow["steps"].insert(2, trial)
    tools.set_workflow(app, demo, flow, read["revision"])
    assert tools.run_status(app, tools.run(app, demo)["run"], wait=60)["state"] == "complete"

    before["steps"][1]["parameters"]["threshold"] = 0.3
    found = tools.preview(app, demo, before)
    trial_nodes = [
        "plate.zarr/A/1/0/labels/nuclei_trial",
        "plate.zarr/A/1/0/tables/nuclei_trial_ROI_table",
    ]
    assert sorted(found["deletes"]["examples"]) == trial_nodes
    assert found["deletes"]["count"] == 2
    again = found["created_again"]
    assert not set(trial_nodes) & set(again["examples"])
    # The labels, their ROI tables, the tables of measure and of the wells.
    assert again["count"] == 2 + 2 + 2 + 2
    assert "creates 8 again, deletes 2 nodes." in found["summary"]


def test_a_version_is_saved_listed_and_restored_with_the_revision(server, app, demo):
    read = tools.get_workflow(app, demo)
    before = read["workflow"]
    saved = tools.save_version(app, demo, "before the trials")
    assert saved["version"]["id"] == "v1"
    assert saved["version"]["author"] == {"kind": "agent", "name": "Claude"}
    assert saved["version"]["name"] == "before the trials"

    flow = copy.deepcopy(before)
    flow["steps"][1]["parameters"]["threshold"] = 0.3
    written = tools.set_workflow(app, demo, flow, read["revision"])
    draft = copy.deepcopy(flow)
    draft["steps"][1]["parameters"]["threshold"] = 0.9
    assert tools.save_version(app, demo, "a draft", draft)["version"]["id"] == "v2"
    found = tools.list_versions(app, demo)["versions"]
    assert [(one["id"], one["name"]) for one in found] == [
        ("v2", "a draft"),
        ("v1", "before the trials"),
    ]

    # A restore on an old revision is refused, and stores nothing.
    with pytest.raises(AppError, match="refused, nothing was stored"):
        tools.restore_version(app, demo, "v1", read["revision"])
    assert tools.get_workflow(app, demo)["workflow"] == flow

    restored = tools.restore_version(app, demo, "v1", written["revision"])
    assert restored["restored"]["id"] == "v1" and restored["check"] == []
    now = tools.get_workflow(app, demo)
    assert now["workflow"] == before and now["revision"] == restored["revision"]
    assert application(server).last_write(demo)["author"] == {"kind": "agent", "name": "Claude"}
    assert tools.restore_version(app, demo, "v2", now["revision"])["stored"]
    assert tools.get_workflow(app, demo)["workflow"] == draft

    with pytest.raises(AppError, match="no version v9"):
        tools.restore_version(app, demo, "v9", now["revision"])


def test_the_copy_of_a_run_is_a_version(app, demo):
    started = tools.run(app, demo)
    tools.run_status(app, started["run"], wait=60)
    [copy_of_run] = tools.list_versions(app, demo)["versions"]
    assert copy_of_run["id"] == f"run-{started['run']}"
    assert copy_of_run["author"] == {"kind": "run", "name": "run 1"}
    read = tools.get_workflow(app, demo)
    assert tools.restore_version(app, demo, copy_of_run["id"], read["revision"])["stored"]


@pytest.fixture
def trials(app, demo):
    """The demo after a run with a trial segmentation of one image: two labels on it."""
    read = tools.get_workflow(app, demo)
    flow = read["workflow"]
    trial = copy.deepcopy(flow["steps"][1])
    trial["id"], trial["name"] = "segment_trial", "Segment nuclei, trial"
    trial["parameters"] = {"label_name": "nuclei_trial", "threshold": 0.3}
    trial["primary"]["where"] = {"type": "equals", "attribute": "path", "value": "plate.zarr/A/1/0"}
    flow["steps"].insert(2, trial)
    tools.set_workflow(app, demo, flow, read["revision"])
    assert tools.run_status(app, tools.run(app, demo)["run"], wait=60)["state"] == "complete"
    return demo


IMAGE = "plate.zarr/A/1/0"
NUCLEI, TRIAL = f"{IMAGE}/labels/nuclei", f"{IMAGE}/labels/nuclei_trial"


def test_a_comparison_waits_for_the_choice_of_the_person(server, app, trials):
    asked = tools.ask_to_compare(
        app, trials, "Which one finds the nuclei?", IMAGE, NUCLEI, TRIAL, "0.5", "0.3"
    )
    id = asked["comparison"]
    assert asked["state"] == "open"

    # No choice yet: after the wait, the comparison is still open.
    found = tools.wait_for_choice(app, trials, id, wait=0)
    assert found["state"] == "open" and found["choice"] is None and found["chosen"] is None
    assert found["next"].startswith("still open")
    assert found["a"] == {"node": NUCLEI, "note": "0.5"}
    assert found["author"] == {"kind": "agent", "name": "Claude"}

    # The agent cannot choose: the choice is the person's, from the page.
    with pytest.raises(AppError, match="is a person's"):
        app.post(f"/api/datasets/{trials}/comparisons/{id}/choice", {"choice": "a"})

    # The person chooses while the agent waits.
    answers = []

    def person():
        time.sleep(0.5)
        answers.append(
            server.post(
                f"/api/datasets/{trials}/comparisons/{id}/choice",
                json={"choice": "b"},
                headers={"x-fractal-token": app.token()},
            )
        )

    chooses = threading.Thread(target=person)
    chooses.start()
    started = time.monotonic()
    found = tools.wait_for_choice(app, trials, id, wait=20)
    chooses.join()
    [answer] = answers
    assert answer.status_code == 200, answer.text
    assert time.monotonic() - started < 5
    assert found["state"] == "chosen" and found["choice"] == "b" and found["chosen"] == TRIAL


def test_a_comparison_that_the_app_refuses_says_why(app, trials):
    with pytest.raises(AppError, match="two labels of one image"):
        tools.ask_to_compare(app, trials, "?", IMAGE, NUCLEI, "plate.zarr/A/2/0/labels/nuclei")
    with pytest.raises(AppError, match="no comparison c9"):
        tools.wait_for_choice(app, trials, "c9", wait=0)


# "Hands off" --------------------------------------------------------------------------


def test_hands_off_refuses_a_write_a_restore_and_a_run_with_the_reason(server, app, trials):
    """The person sets "Hands off" in the page: the tools that change are refused with
    the text of the app as it is; the others work."""
    read = tools.get_workflow(app, trials)
    before = tools.save_version(app, trials, "before")["version"]["id"]
    headers = {"x-fractal-token": app.token()}
    path = f"/api/datasets/{trials}/hands-off"
    assert server.put(path, json={"on": True}, headers=headers).json() == {"hands_off": True}
    # The agent cannot set it off.
    with pytest.raises(AppError, match="a person's"):
        app.send("PUT", path, {"on": False})
    assert tools.describe_dataset(app, trials)["hands_off"] is True
    assert [one["hands_off"] for one in tools.describe_dataset(app)["projects"]] == [True]

    # The text of the app, as it is: the same as a request of an agent gets.
    def reason(method: str, url: str, body=None) -> str:
        sent = {**headers, "x-fractal-author": "Claude"}
        answer = server.request(method, url, json=body, headers=sent)
        assert answer.status_code == 409
        return answer.json()["detail"]

    workflow = f"/api/datasets/{trials}/workflow"
    with pytest.raises(AppError) as written:
        tools.set_workflow(app, trials, read["workflow"], read["revision"])
    assert str(written.value) == reason("PUT", workflow, read["workflow"])
    assert '"Hands off"' in str(written.value) and "tell the person" in str(written.value)
    with pytest.raises(AppError) as restored:
        tools.restore_version(app, trials, before, read["revision"])
    assert str(restored.value) == str(written.value)
    with pytest.raises(AppError) as started:
        tools.run(app, trials)
    assert str(started.value) == reason("POST", f"/api/datasets/{trials}/runs")
    assert "start a run" in str(started.value)
    assert tools.get_workflow(app, trials)["revision"] == read["revision"]
    assert tools.run_status(app, dataset=trials)["number"] == 1  # the run of the fixture

    # Reads, previews, a version and a comparison still work.
    assert tools.preview(app, trials)["totals"]["jobs"] == 0
    assert tools.save_version(app, trials, "a draft")["version"]["id"] == "v2"
    assert tools.list_versions(app, trials)["versions"][0]["name"] == "a draft"
    asked = tools.ask_to_compare(app, trials, "Which one?", IMAGE, NUCLEI, TRIAL)
    assert tools.wait_for_choice(app, trials, asked["comparison"], wait=0)["state"] == "open"

    # Through the server of the tools: a tool error with the same text.
    async def story():
        async with Client(create_server(app)) as client:
            return await client.call_tool("run", {"dataset": trials})

    refused = asyncio.run(story())
    assert refused.is_error
    assert refused.content[0].text == f"Error executing tool run: {started.value}"

    # Off again: the agent writes.
    server.put(path, json={"on": False}, headers=headers)
    assert tools.set_workflow(app, trials, read["workflow"], read["revision"])["stored"]


class Clock:
    """The clock of the tools in these tests: a sleep moves it and takes no time, so
    the requests of a wait do not depend on how fast the machine is."""

    def __init__(self):
        self.now = 0.0

    def monotonic(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.now += seconds


@pytest.fixture
def clock(monkeypatch):
    clock = Clock()
    monkeypatch.setattr(tools, "time", clock)
    return clock


class Polled:
    """An app that is never chosen, and counts the requests of the waits for a choice.
    ``early``: it answers at once, as the app does when the sender left; otherwise it
    waits as long as it is asked, as the app does."""

    def __init__(self, clock: Clock, early: bool):
        self.clock, self.early, self.waits = clock, early, []

    def get(self, path, **params):
        self.waits.append(params["wait"])
        if not self.early:
            self.clock.sleep(params["wait"])
        found = {"id": "c1", "question": "?", "image": IMAGE, "author": None}
        found |= {"a": {"node": NUCLEI}, "b": {"node": TRIAL}, "state": "open", "choice": None}
        return type("Answer", (), {"json": lambda self: found})()


@pytest.mark.parametrize("early", [False, True])
@pytest.mark.parametrize("wait", [0, 0.44, 1.04])
def test_the_wait_for_a_choice_never_spins(clock, wait, early):
    """An app that waits as asked gets one request, its wait rounded up. An app that
    answers at once gets the same request, then a wait of the tool, then one last
    read: a choice made in the meantime is not lost. A wait of 0 is one request."""
    polled = Polled(clock, early)
    found = tools.wait_for_choice(polled, "demo", "c1", wait=wait)
    assert found["state"] == "open" and found["next"].startswith("still open")
    asked = math.ceil(wait * 10) / 10
    if early and wait:
        assert polled.waits == [asked, 0] and clock.now == wait
    else:
        assert polled.waits == [asked] and clock.now == asked


@pytest.mark.parametrize("early", [False, True])
def test_a_long_wait_for_a_choice_is_several_bounded_requests(monkeypatch, clock, early):
    """Three whole requests, then one for what is left, rounded up. The numbers are
    exact in binary, so the sums of the clock are exact too."""
    monkeypatch.setattr(tools, "CHOICE_POLL", 0.5)
    polled = Polled(clock, early)
    tools.wait_for_choice(polled, "demo", "c1", wait=1.75)
    assert polled.waits[:4] == [0.5, 0.5, 0.5, 0.3]
    assert polled.waits[4:] == ([0] if early else [])
    assert clock.now == (1.75 if early else 1.8)
