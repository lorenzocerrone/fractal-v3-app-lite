"""The story through HTTP."""

import copy
import json
import sys
import time
import urllib.error
import urllib.request
import uuid
from datetime import UTC, datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from fractal_app_lite.api import create_app
from fractal_app_lite.application import Application
from fractal_runner_local import LocalRunner


@pytest.fixture
def client(tmp_path):
    home = tmp_path / "home"
    runner = LocalRunner(home / "work", Path(sys.executable).parent)
    app = create_app(Application(home, runner))
    headers = {"X-Fractal-Token": app.state.token}
    with TestClient(app, base_url="http://127.0.0.1:8765", headers=headers) as client:
        yield client


def events(client, dataset: str) -> str:
    """The address of the events of a dataset, with the token of the client."""
    token = client.app.state.token
    return f"ws://127.0.0.1:8765/api/datasets/{dataset}/events?token={token}"


def wait(client, run):
    for _ in range(600):
        record = client.get(f"/api/runs/{run}").json()
        if record["state"] != "active":
            return record
        time.sleep(0.1)
    raise AssertionError("the run did not end")


def test_the_story_through_http(client):
    assert client.get("/api/health").json()["status"] == "ok"
    demo = client.post("/api/demo", json={"rows": "A", "columns": 2, "fields": 2}).json()
    name = demo["name"]
    assert name == "demo" and demo["busy"] is None and demo["last_run"] is None
    assert [one["package"] for one in client.get("/api/packages").json()] == ["example-tasks"]
    flow = client.get(f"/api/datasets/{name}/workflow").json()
    assert [step["id"] for step in flow["steps"]] == ["convert", "segment", "measure", "well_table"]

    # A refused request answers 422 with the reason.
    refused = client.post(f"/api/datasets/{name}/runs")
    assert refused.status_code == 422 and "has not probed" in refused.json()["detail"]
    body = {"name": name, "folder": "/x", "ome_zarr_version": "0.5"}
    again = client.post("/api/datasets", json=body)
    assert again.status_code == 422 and "a dataset with the name demo exists" in again.text
    assert client.get("/api/datasets/nothing").status_code == 404

    probes = client.post(f"/api/datasets/{name}/scan", json={"scans": ["convert_init"]}).json()
    assert probes[0]["state"] == "done" and len(probes[0]["result"]["new"]) == 1 + 2 + 4
    preview = client.post(f"/api/datasets/{name}/preview", json={}).json()
    assert preview["check"] == [] and preview["preview"]["steps"][0]["jobs"] == 4
    assert preview["counts"][2]["secondary"]["label"] == [{"none": 0, "one": 4, "many": 0}]
    assert len(preview["selected"]["convert"]["unit"]) == 4
    assert preview["readable"]["segment"] == ["image.name", "label_name"]

    with client.websocket_connect(events(client, name)) as socket:
        # The first message tells the page to read everything; then each run and
        # each job that changes comes as its record.
        first = socket.receive_json()
        assert first["resync"] and first["refresh"]
        run = client.post(f"/api/datasets/{name}/runs").json()
        assert run["state"] == "active" and run["number"] == 1
        states, jobs = [], {}
        while not states or states[-1] == "active":
            received = socket.receive_json()
            states += [one["state"] for one in received["runs"] if one["run"] == run["run"]]
            jobs |= {one["job"]: one["state"] for one in received["jobs"]}
        assert states[0] == "active" and states[-1] == "complete"
        assert len(jobs) == 4 + 4 + 4 + 2 and set(jobs.values()) == {"done"}
    record = wait(client, run["run"])
    assert record["state"] == "complete" and record["error"] is None
    assert len(record["jobs"]) == 4 + 4 + 4 + 2 and "to_apply" not in record["jobs"][0]
    assert client.get(f"/api/jobs/{record['jobs'][0]['job']}/log").status_code == 200
    nodes = client.get(f"/api/datasets/{name}/nodes").json()
    owners = {node["owner"] for node in nodes}
    assert owners == {None, "convert_init", "convert", "segment", "measure", "well_table"}

    # The preview of a draft reads the draft, and changes nothing.
    flow["steps"][1]["parameters"]["threshold"] = 0.3
    draft = client.post(f"/api/datasets/{name}/preview", json={"workflow": flow}).json()
    # the labels, their ROI tables, the tables of measure, the tables of the wells
    assert len(draft["preview"]["overwrite"]) == 4 + 4 + 4 + 2
    assert (
        client.post(f"/api/datasets/{name}/preview", json={}).json()["preview"]["overwrite"] == []
    )
    bad = client.post(f"/api/datasets/{name}/preview", json={"workflow": {"steps": [{}]}}).json()
    assert bad["error"].startswith("the workflow is not valid")
    assert client.put(f"/api/datasets/{name}/workflow", json=flow).json() == {"check": []}
    record = wait(client, client.post(f"/api/datasets/{name}/runs").json()["run"])
    assert record["deleted"] == 14 and record["workflow"]["steps"][1]["parameters"] == {
        "label_name": "nuclei",
        "threshold": 0.3,
    }
    assert [one["number"] for one in client.get(f"/api/datasets/{name}/runs").json()] == [2, 1]

    # A delete that a user starts: the nodes first, then the delete.
    body = {"nodes": [{"path": "plate.zarr/A/1/0/labels/nuclei"}], "dry": True}
    cascade = client.post(f"/api/datasets/{name}/delete", json=body).json()["nodes"]
    # The label, the ROI table that its job wrote with it, the table of measure and
    # the table of the well.
    assert sorted(one["path"] for one in cascade) == [
        "plate.zarr/A/1/0/labels/nuclei",
        "plate.zarr/A/1/0/tables/nuclei",
        "plate.zarr/A/1/0/tables/nuclei_ROI_table",
        "plate.zarr/A/1/tables/well",
    ]
    removed = client.post(f"/api/datasets/{name}/delete", json=body | {"dry": False}).json()
    assert len(removed["removed"]) == 4
    synced = client.post(f"/api/datasets/{name}/sync").json()
    assert synced == {"records": len(nodes) - 4, "missing": [], "unlisted": []}
    assert client.delete(f"/api/datasets/{name}").json() == {"forgotten": name}
    assert client.get("/api/datasets").json() == []


def test_a_dataset_is_a_project_and_the_list_says_how_big_it_is(client):
    name = client.post("/api/demo", json={"rows": "A", "columns": 2, "fields": 1}).json()["name"]
    listed = client.get("/api/datasets").json()[0]
    project = listed["project"]
    assert project["title"] == "demo" and project["description"] == ""
    assert project["created"] and project["edited"] and project["opened"] is None
    package = {"package": "example-tasks", "version": "1.0.0", "registered": True}
    assert listed["workflow"] == {"steps": 4, "scans": 1, "packages": [package]}
    assert listed["nodes"] == {"total": 1, "no_data": 0, "by_type": {"collection": 1}}
    client.post(f"/api/datasets/{name}/scan", json={"scans": ["convert_init"]})
    by_type = {"collection": 1, "plate": 1, "well": 2, "auxiliary": 2}
    one = client.get(f"/api/datasets/{name}").json()
    assert one["nodes"] == {"total": 6, "no_data": 0, "by_type": by_type}
    assert client.get("/api/datasets").json()[0]["nodes"] == one["nodes"]

    # A title and a description change. The name is the identity, and it stays.
    body = {"title": "  Plate 12 ", "description": "DAPI and GFP\nsecond line"}
    changed = client.patch(f"/api/datasets/{name}", json=body).json()
    assert changed["name"] == name and changed["project"]["title"] == "Plate 12"
    assert changed["project"]["description"] == body["description"]
    assert changed["project"]["created"] == project["created"]
    only = client.patch(f"/api/datasets/{name}", json={"description": ""}).json()["project"]
    assert only["title"] == "Plate 12" and only["description"] == ""
    for body in ({}, {"title": ""}, {"title": "a\nb"}, {"title": 5}, {"name": "other"}):
        answer = client.patch(f"/api/datasets/{name}", json=body)
        assert answer.status_code == 422, body
        assert isinstance(answer.json()["detail"], str) and answer.json()["detail"]
    assert client.patch("/api/datasets/nothing", json={"title": "x"}).status_code == 404
    no_token = client.patch(
        f"/api/datasets/{name}", json={"title": "x"}, headers={"X-Fractal-Token": ""}
    )
    assert no_token.status_code == 401
    assert client.get(f"/api/datasets/{name}").json()["project"]["title"] == "Plate 12"

    opened = client.post(f"/api/datasets/{name}/open").json()
    assert opened["project"]["opened"] and opened["project"]["title"] == "Plate 12"
    assert client.post("/api/datasets/nothing/open").status_code == 404

    assert client.delete(f"/api/datasets/{name}").json() == {"forgotten": name}
    again = client.post("/api/demo", json={"rows": "A", "columns": 1, "fields": 1}).json()
    assert again["name"] == name and again["project"]["title"] == "demo"


def test_an_edit_and_a_removal_of_a_project_with_and_without_an_author(client, tmp_path):
    """``PATCH`` and ``DELETE`` read who asks, as a write of the workflow does: the
    pages hear the edit of an agent as the action ``project``, and "Hands off"
    refuses the edit and the removal of an agent, never the ones of a person."""
    folder = tmp_path / "plate-12"
    body = {"title": "Plate 12", "folder": str(folder), "ome_zarr_version": "0.5"}
    name = client.post("/api/datasets", json=body).json()["name"]
    path = f"/api/datasets/{name}"
    claude = {"x-fractal-author": "Claude"}

    def title() -> str:
        return client.get(path).json()["project"]["title"]

    with client.websocket_connect(events(client, name)) as socket:
        assert socket.receive_json()["resync"]

        def heard() -> list[dict]:
            """The actions of the messages up to the preview of an agent of the test."""
            client.post(f"{path}/preview", json={}, headers={"x-fractal-author": "test"})
            found, refresh = [], False
            while not found or found[-1]["author"]["name"] != "test":
                message = socket.receive_json()
                found += message["activity"]
                refresh = refresh or message["refresh"]
            return [{"refresh": refresh}, *found[:-1]]

        # Without an author, a person: the page reads again, and hears no action.
        assert client.patch(path, json={"title": "Plate 13"}).status_code == 200
        assert heard() == [{"refresh": True}]

        # With an author: one more action, with what changed, and the page reads
        # again as for a person, so the title in its bar changes.
        both = {"title": "Plate 14", "description": "DAPI and GFP"}
        changed = client.patch(path, json=both, headers=claude)
        assert changed.status_code == 200 and changed.json()["project"]["title"] == "Plate 14"
        refresh, action = heard()
        assert refresh == {"refresh": True}
        assert action["action"] == "project" and action["detail"] == {
            "changed": ["title", "description"]
        }
        assert action["author"] == {"kind": "agent", "name": "Claude"} and action["time"]
        client.patch(path, json={"title": "Plate 15"}, headers=claude)
        assert [one["detail"] for one in heard()[1:]] == [{"changed": ["title"]}]

        # "Hands off": the edit and the removal of an agent are refused with 409 and
        # the text that says what, and the pages hear nothing.
        client.put(f"{path}/hands-off", json={"on": True})
        heard()
        refused = client.patch(path, json={"title": "Mine"}, headers=claude)
        assert refused.status_code == 409
        assert refused.json()["detail"] == (
            'refused, nothing was changed: the person set "Hands off" on the project '
            f"{name}. While it is on you may read and preview, not change the title or "
            "the description of the project. Stop, and tell the person: they set it off "
            "in the page when you may go on"
        )
        removed = client.delete(path, headers=claude)
        assert removed.status_code == 409 and "not remove the project" in removed.json()["detail"]
        assert heard() == [{"refresh": False}]
        assert title() == "Plate 15"
        assert [one["name"] for one in client.get("/api/datasets").json()] == [name]
        # A person is not refused.
        assert client.patch(path, json={"title": "Plate 16"}).status_code == 200
        assert title() == "Plate 16"

    # The name of an author that is no name is refused, as for a write.
    long = {"x-fractal-author": "x" * 65}
    assert client.patch(path, json={"title": "x"}, headers=long).status_code == 422
    assert client.delete(path, headers=long).status_code == 422
    # A project that is not there, for an agent as for a person.
    assert (
        client.patch("/api/datasets/nothing", json={"title": "x"}, headers=claude).status_code
        == 404
    )
    assert client.delete("/api/datasets/nothing", headers=claude).status_code == 404

    # Off: the removal of an agent forgets the project, and the folder stays.
    client.put(f"{path}/hands-off", json={"on": False})
    assert client.delete(path, headers=claude).json() == {"forgotten": name}
    assert client.get(path).status_code == 404 and client.get("/api/datasets").json() == []
    assert (folder / "fractal_dataset.json").is_file()
    # And a person removes one, with no author.
    again = client.post("/api/datasets", json=body).json()["name"]
    assert client.delete(f"/api/datasets/{again}").json() == {"forgotten": again}
    assert folder.is_dir()


def test_the_dry_request_of_an_agent_checks_the_title_and_the_description(client, tmp_path):
    """The tool of an agent sends the whole request at once: its ``dry`` holds the
    reason that the real request is refused with. The ``dry`` of the page, sent
    while the person types, is as it was."""
    folder = str(tmp_path / "plate-12")
    claude = {"x-fractal-author": "Claude"}
    base = {"folder": folder, "ome_zarr_version": "0.5", "dry": True}
    cases = [
        {"title": "two\nlines", "name": "p12"},
        {"title": "x" * 200},
        {"title": "Plate 12", "description": "x" * 20_000},
    ]
    for case in cases:
        page = client.post("/api/datasets", json=base | case).json()
        assert page["reasons"] == [] and page["state"] == "new", case
        agent = client.post("/api/datasets", json=base | case, headers=claude).json()
        real = client.post("/api/datasets", json=base | case | {"dry": False})
        assert real.status_code == 422
        assert agent["reasons"] == [real.json()["detail"]], case
        assert agent | {"reasons": []} == page
    # A request that is not refused has no reason, for the two.
    good = base | {"title": "Plate 12", "description": "DAPI"}
    assert client.post("/api/datasets", json=good, headers=claude).json() == (
        client.post("/api/datasets", json=good).json()
    )
    assert client.get("/api/datasets").json() == [] and not Path(folder).exists()


def test_a_new_project_in_a_folder_that_the_user_chooses(client, tmp_path):
    place = tmp_path / "place"
    (place / "screens").mkdir(parents=True)
    (place / "raw").mkdir()
    (place / "raw" / "image.tif").write_text("x")
    (place / "notes.txt").write_text("x")

    # The folders of the machine, to choose one.
    listed = client.get("/api/fs", params={"path": str(place)}).json()
    assert listed["path"] == str(place) and listed["parent"] == str(tmp_path)
    assert [one["name"] for one in listed["folders"]] == ["raw", "screens"]
    assert listed["entries"] == 3 and not listed["dataset"]
    assert client.get("/api/fs").json()["path"] == client.get("/api/fs").json()["home"]
    for path in ("relative", f"{place}/../x"):
        assert client.get("/api/fs", params={"path": path}).status_code == 422
    assert client.get("/api/fs", params={"path": str(place / "none")}).json()["exists"] is False

    # What the request does, with nothing written: the name comes from the title.
    body = {"title": "Plate 12", "folder": str(place / "screens" / "plate-12")}
    body |= {"ome_zarr_version": "0.5"}
    plan = client.post("/api/datasets", json=body | {"dry": True}).json()
    assert plan == {
        "name": "Plate-12",
        "title": "Plate 12",
        "folder": body["folder"],
        "state": "new",
        "entries": 0,
        "reasons": [],
        "warnings": [],
    }
    assert client.get("/api/datasets").json() == [] and not Path(body["folder"]).exists()

    created = client.post("/api/datasets", json=body | {"description": "DAPI"}).json()
    assert created["name"] == "Plate-12" and created["folder"] == body["folder"]
    assert created["project"]["title"] == "Plate 12" and created["project"]["description"] == "DAPI"
    assert (Path(body["folder"]) / "fractal_dataset.json").is_file()
    marks = client.get("/api/fs", params={"path": str(place / "screens")}).json()["folders"]
    assert marks == [{"name": "plate-12", "dataset": True, "zarr": False}]

    # A path with a mistake creates no tree of folders, and two projects share no file.
    refusals = [
        (str(place / "scrents" / "plate-13"), "does not exist"),
        (body["folder"], "is the folder of the project Plate-12"),
        (str(place / "screens"), "holds the folder of the project Plate-12"),
        (str(place / "raw"), "holds 1 entries and no dataset"),
        (str(place / "notes.txt"), "is a file"),
    ]
    for folder, reason in refusals:
        answer = client.post("/api/datasets", json=body | {"folder": folder})
        assert answer.status_code == 422 and reason in answer.json()["detail"], folder
        dry = client.post("/api/datasets", json=body | {"folder": folder, "dry": True}).json()
        assert any(reason in one for one in dry["reasons"]) and dry["name"] == "Plate-12-2"
    assert not (place / "scrents").exists()
    assert not (place / "raw" / "fractal_dataset.json").exists()
    assert [one["name"] for one in client.get("/api/datasets").json()] == ["Plate-12"]

    # A folder with other content becomes a dataset when the user asks for it.
    adopted = client.post(
        "/api/datasets", json=body | {"folder": str(place / "raw"), "adopt": True}
    )
    assert adopted.status_code == 200 and adopted.json()["name"] == "Plate-12-2"
    assert (place / "raw" / "image.tif").read_text() == "x"
    for bad in ({"folder": str(place / "x"), "ome_zarr_version": "0.5"}, body | {"title": " "}):
        assert client.post("/api/datasets", json=bad).status_code == 422


def test_a_project_goes_to_a_file_and_a_new_project_starts_from_it(client, tmp_path):
    name = client.post("/api/demo", json={"rows": "A", "columns": 1, "fields": 1}).json()["name"]
    client.patch(f"/api/datasets/{name}", json={"title": "Demo plate", "description": "four steps"})
    answer = client.get(f"/api/datasets/{name}/export")
    assert f'filename="{name}.fractal-project.json"' in answer.headers["content-disposition"]
    file = answer.json()
    flow = client.get(f"/api/datasets/{name}/workflow").json()
    assert file == {
        "format": "fractal-lite-project/1",
        "title": "Demo plate",
        "description": "four steps",
        "ome_zarr_version": "0.5",
        "workflow": flow,
        "packages": [{"package": "example-tasks", "version": "1.0.0"}],
    }
    assert client.get("/api/datasets/nothing/export").status_code == 404

    # A new project from the file: its title, its description and its workflow.
    body = {"folder": str(tmp_path / "copy"), "ome_zarr_version": "0.5", "project": file}
    dry = client.post("/api/datasets", json=body | {"dry": True}).json()
    assert dry["name"] == "Demo-plate" and dry["reasons"] == [] and dry["warnings"] == []
    made = client.post("/api/datasets", json=body).json()
    assert made["name"] == "Demo-plate" and made["warnings"] == []
    assert (
        made["project"]["title"] == "Demo plate" and made["project"]["description"] == "four steps"
    )
    assert made["workflow"]["steps"] == 4 and made["nodes"]["total"] == 1
    assert client.get("/api/datasets/Demo-plate/workflow").json() == flow
    # No scan of the new project has probed: its dataset is new.
    check = client.post("/api/datasets/Demo-plate/preview", json={}).json()["check"]
    assert check == ["the scan convert_init has not probed: send a scan request"]

    # The request names the project when it gives a title or a name.
    named = body | {"folder": str(tmp_path / "named"), "title": "Another", "name": "another"}
    other = client.post("/api/datasets", json=named).json()
    assert other["name"] == "another" and other["project"]["title"] == "Another"
    assert other["project"]["description"] == "four steps"

    # A package that is not registered refuses nothing: the answer says what to do.
    later = copy.deepcopy(file)
    later["packages"] = [{"package": "example-tasks", "version": "9.0.0"}]
    for step in later["workflow"]["steps"]:
        step["task"]["version"] = "9.0.0"
    body = {"folder": str(tmp_path / "later"), "ome_zarr_version": "0.5", "project": later}
    answer = client.post("/api/datasets", json=body | {"title": "Later"})
    assert answer.status_code == 200
    warnings = answer.json()["warnings"]
    assert warnings[0].startswith("the task package example-tasks 9.0.0 is not registered")
    assert sum("names a task that no manifest has" in one for one in warnings) == 4
    assert answer.json()["workflow"]["packages"][1] == {
        "package": "example-tasks",
        "version": "9.0.0",
        "registered": False,
    }

    # A workflow alone, with the format, is a project file; the request names it.
    bare = {"format": "fractal-lite-project/1", "workflow": flow}
    body = {"folder": str(tmp_path / "bare"), "ome_zarr_version": "0.5", "project": bare}
    assert client.post("/api/datasets", json=body).status_code == 422
    assert client.post("/api/datasets", json=body | {"title": "Bare"}).json()["name"] == "Bare"

    # What is no project file is refused, and nothing is written.
    before = [one["name"] for one in client.get("/api/datasets").json()]
    refused = [
        (file | {"format": "other/1"}, "the project file is not valid"),
        (file | {"other": 1}, "the project file is not valid"),
        ({"format": "fractal-lite-project/1"}, "the project file is not valid"),
        (file | {"ome_zarr_version": "1.0"}, "is for OME-Zarr 1.0"),
        (file | {"workflow": {"steps": [{"id": "x"}]}}, "the workflow of the project file"),
        (file | {"workflow": {}}, "the workflow of the project file"),
    ]
    for document, reason in refused:
        body = {"folder": str(tmp_path / "bad"), "ome_zarr_version": "0.5", "project": document}
        for more in ({}, {"dry": True}):
            answer = client.post("/api/datasets", json=body | {"title": "Bad"} | more)
            assert answer.status_code == 422 and reason in answer.json()["detail"], document
    assert [one["name"] for one in client.get("/api/datasets").json()] == before
    assert not (tmp_path / "bad").exists()


def test_what_the_application_does_now_for_every_project(client):
    assert client.get("/api/activity").json() == {"runs": [], "busy": []}
    first = client.post("/api/demo", json={"name": "first", "rows": "A", "columns": 1}).json()
    second = client.post("/api/demo", json={"name": "second", "rows": "A", "columns": 1}).json()
    client.patch("/api/datasets/second", json={"title": "The second one"})
    for name in (first["name"], second["name"]):
        client.post(f"/api/datasets/{name}/scan", json={"scans": ["convert_init"]})
    assert client.get("/api/activity").json() == {"runs": [], "busy": []}

    runs = []
    for name in ("first", "second", "first"):
        run = client.post(f"/api/datasets/{name}/runs").json()
        assert wait(client, run["run"])["state"] == "complete"
        runs.append(run["run"])
    found = client.get("/api/activity").json()
    assert found["busy"] == []
    # The newest first, with the title of the project and the jobs that ended.
    assert [one["run"] for one in found["runs"]] == runs[::-1]
    assert [one["title"] for one in found["runs"]] == ["first", "The second one", "first"]
    assert [one["number"] for one in found["runs"]] == [2, 1, 1]
    last, _, earliest = found["runs"]
    assert earliest["state"] == "complete" and earliest["done"] == 2 * 3 + 1
    assert earliest["failed"] == 0 and earliest["started"] and earliest["ended"]
    assert last["done"] == 0 and last["error_kind"] is None  # the second run found nothing to do
    assert set(last) == {
        "run", "dataset", "title", "number", "state", "error_kind", "started", "ended",
        "done", "failed",
    }  # fmt: skip


def test_the_preview_names_each_node_that_the_next_run_creates(client):
    name = client.post("/api/demo", json={"rows": "A", "columns": 2, "fields": 1}).json()["name"]
    plain = client.post(f"/api/datasets/{name}/preview", json={}).json()
    assert "new" not in plain and "cleared" not in plain
    empty = client.post(f"/api/datasets/{name}/preview", json={"new": True}).json()
    assert empty["new"] == [] and empty["new_more"] == 0 and empty["cleared"] == []
    assert empty["gone"] == []
    client.post(f"/api/datasets/{name}/scan", json={"scans": ["convert_init"]})

    # Before the first run: an image, a label, its ROI table and a table for each of
    # the two units, and a table for each well. The image is of a job that starts now; the others
    # wait for it.
    found = client.post(f"/api/datasets/{name}/preview", json={"new": True}).json()
    new = {one["path"]: one for one in found["new"]}
    assert sorted(new) == [
        "plate.zarr/A/1/0",
        "plate.zarr/A/1/0/labels/nuclei",
        "plate.zarr/A/1/0/tables/nuclei",
        "plate.zarr/A/1/0/tables/nuclei_ROI_table",
        "plate.zarr/A/1/tables/well",
        "plate.zarr/A/2/0",
        "plate.zarr/A/2/0/labels/nuclei",
        "plate.zarr/A/2/0/tables/nuclei",
        "plate.zarr/A/2/0/tables/nuclei_ROI_table",
        "plate.zarr/A/2/tables/well",
    ]
    assert new["plate.zarr/A/1/0"] == {
        "path": "plate.zarr/A/1/0",
        "id": None,
        "type": "image",
        "name": "0",
        "role": "image",
        "parent": {"path": "plate.zarr/A/1", "id": None},
        "output": "image",
        "step": "convert",
        "ready": True,
        "replaces": False,
    }
    label = new["plate.zarr/A/1/0/labels/nuclei"]
    assert (label["type"], label["step"], label["ready"]) == ("label", "segment", False)
    assert label["parent"] == {"path": "plate.zarr/A/1/0", "id": None}
    assert new["plate.zarr/A/1/tables/well"]["step"] == "well_table"
    assert found["new_more"] == 0 and found["unpredicted"] == [] and found["cleared"] == []
    assert found["preview"] == plain["preview"] | found["preview"]  # the preview is the same one

    run = client.post(f"/api/datasets/{name}/runs").json()
    assert wait(client, run["run"])["state"] == "complete"
    after = client.post(f"/api/datasets/{name}/preview", json={"new": True}).json()
    assert after["new"] == [] and after["cleared"] == []

    # A new threshold: the run creates the labels again, and what comes from them.
    flow = client.get(f"/api/datasets/{name}/workflow").json()
    flow["steps"][1]["parameters"]["threshold"] = 0.3
    draft = client.post(
        f"/api/datasets/{name}/preview", json={"workflow": flow, "new": True}
    ).json()
    again = {one["path"]: one for one in draft["new"]}
    assert "plate.zarr/A/1/0" not in again
    assert again["plate.zarr/A/1/0/labels/nuclei"]["replaces"] is True
    assert again["plate.zarr/A/1/0/labels/nuclei"]["ready"] is True
    assert again["plate.zarr/A/1/0/tables/nuclei"]["ready"] is False
    assert again["plate.zarr/A/1/0/tables/nuclei_ROI_table"]["step"] == "segment"
    assert len(again) == 2 + 2 + 2 + 2
    assert {one["path"] for one in draft["preview"]["overwrite"]} == set(again)
    assert draft["gone"] == []

    # The same with no last step. The tables of the wells come from nodes that the
    # run creates again, so the preview has them in the same group, and no job
    # creates them again: the answer names them, for the user.
    del flow["steps"][3]
    draft = client.post(
        f"/api/datasets/{name}/preview", json={"workflow": flow, "new": True}
    ).json()
    wells = [
        {"path": "plate.zarr/A/1/tables/well", "id": None},
        {"path": "plate.zarr/A/2/tables/well", "id": None},
    ]
    assert draft["preview"]["deleted"] == []
    assert all(one in draft["preview"]["overwrite"] for one in wells)
    assert draft["gone"] == wells
    assert {one["path"] for one in draft["new"]} == set(again) - {one["path"] for one in wells}
    # With no other change, the preview says it itself.
    flow["steps"][1]["parameters"]["threshold"] = 0.5
    draft = client.post(
        f"/api/datasets/{name}/preview", json={"workflow": flow, "new": True}
    ).json()
    assert draft["preview"]["deleted"] == wells and draft["gone"] == []

    # A temporary step: the run clears the data of its nodes when no job needs it.
    flow = client.get(f"/api/datasets/{name}/workflow").json()
    flow["steps"][1]["temporary"] = True
    draft = client.post(
        f"/api/datasets/{name}/preview", json={"workflow": flow, "new": True}
    ).json()
    # Each node of the step: the labels, and their ROI tables.
    assert draft["clears"] == 4 and sorted(draft["cleared"], key=lambda one: one["path"]) == [
        {"path": "plate.zarr/A/1/0/labels/nuclei", "id": None},
        {"path": "plate.zarr/A/1/0/tables/nuclei_ROI_table", "id": None},
        {"path": "plate.zarr/A/2/0/labels/nuclei", "id": None},
        {"path": "plate.zarr/A/2/0/tables/nuclei_ROI_table", "id": None},
    ]
    assert client.post(f"/api/datasets/{name}/preview", json={"new": "yes"}).status_code == 422


def test_a2_a_package_command_is_a_name_in_the_bin_of_the_tasks(client, tmp_path):
    """A2 of docs/bugs.md: the request starts no program that is outside the ``bin``."""
    script, marker = tmp_path / "any-program", tmp_path / "it-ran"
    script.write_text(f"#!{sys.executable}\nopen({str(marker)!r}, 'w').close()\n")
    script.chmod(0o755)
    for command in (str(script), "../any-program", "/bin/echo"):
        answer = client.post("/api/packages", json={"command": command})
        assert answer.status_code == 422
        assert "is not a command of the environment" in answer.json()["detail"]
    assert not marker.exists()
    assert client.post("/api/packages", json={"command": "example-tasks"}).status_code == 200


def test_a14_the_command_of_a_task_of_a_manifest_is_a_name_in_the_bin(client):
    """A14 of docs/bugs.md: a manifest that is registered as a document names no
    program outside the ``bin`` of the tasks."""
    assert client.post("/api/packages", json={"command": "example-tasks"}).status_code == 200
    manifest = client.get("/api/packages").json()[0]
    for command in ("/bin/sh -c 'echo x'", "../any-program", "sh -c x", ""):
        changed = manifest | {"package": "other", "tasks": [dict(manifest["tasks"][0])]}
        changed["tasks"][0]["command"] = command
        answer = client.post("/api/packages", json={"manifest": changed})
        assert answer.status_code == 422, command
        assert "is not a command of the environment" in answer.json()["detail"]
    assert [one["package"] for one in client.get("/api/packages").json()] == ["example-tasks"]
    # The command of a scan task starts a probe: the same rule (A20).
    changed = manifest | {"package": "other", "scan_tasks": [dict(manifest["scan_tasks"][0])]}
    changed["scan_tasks"][0]["command"] = "/bin/sh -c 'echo x'"
    answer = client.post("/api/packages", json={"manifest": changed})
    assert answer.status_code == 422
    assert "the task convert_init" in answer.json()["detail"]
    again = manifest | {"package": "other"}
    assert client.post("/api/packages", json={"manifest": again}).status_code == 200


def test_the_task_packages_are_managed_through_http(client):
    """The application says where each package runs and what uses it, and removes
    the manifest of a package. It installs nothing and removes no environment."""
    status = client.get("/api/packages/status").json()
    assert status["packages"] == [] and status["missing"] == []
    default = str(Path(sys.executable).parent)
    assert status["default"] == {"bin": default, "exists": True}
    # The command of the environment that prints a manifest, before a manifest is there.
    found = {one["name"]: one for one in status["found"]}
    assert found["example-tasks"] == {
        "name": "example-tasks",
        "command": "example-tasks",
        "environment": "default",
        "bin": default,
        "exists": True,
    }
    assert client.post("/api/packages", json={"command": "example-tasks"}).status_code == 200
    name = client.post("/api/demo", json={"rows": "A", "columns": 1, "fields": 1}).json()["name"]

    status = client.get("/api/packages/status").json()
    assert "example-tasks" not in [one["name"] for one in status["found"]]
    (package,) = status["packages"]
    assert (package["package"], package["version"]) == ("example-tasks", "1.0.0")
    assert package["environment"] == {
        "bin": default,
        "source": "default",
        "exists": True,
        "state": "ok",
    }
    assert package["commands"] == ["example-tasks"] and package["problems"] == []
    assert package["tasks"] >= 4 and package["scan_tasks"] == 1
    assert package["used_by"] == [{"dataset": name, "title": "demo"}]

    # A project uses the package: the request says which, and removes nothing.
    address = "/api/packages/example-tasks/1.0.0"
    refused = client.delete(address)
    assert refused.status_code == 422
    assert refused.json()["reasons"] == [
        f"the workflow of the project {name} names the task package example-tasks 1.0.0"
    ]
    # Not while a request changes the dataset of such a project, with ``force`` too.
    core = client.app.state.application
    core._take(name, "a sync")
    try:
        busy = client.delete(address, params={"force": True})
        assert busy.status_code == 409 and "a sync changes its dataset now" in busy.json()["detail"]
        # The same manifest again changes nothing. Another one for the version does.
        manifest = client.get("/api/packages").json()[0]
        assert client.post("/api/packages", json={"manifest": manifest}).status_code == 200
        assert client.post("/api/demo", json={"name": "second"}).status_code == 200
        changed = manifest | {"tasks": manifest["tasks"][:-1]}
        assert client.post("/api/packages", json={"manifest": changed}).status_code == 409
    finally:
        core._release(name)
    assert len(client.get("/api/packages").json()) == 1

    removed = client.delete(address, params={"force": True})
    assert removed.status_code == 200
    assert removed.json() == {
        "package": "example-tasks",
        "version": "1.0.0",
        "used_by": [name, "second"],
    }
    assert client.get("/api/packages").json() == []
    assert Path(default, "example-tasks").is_file()  # the environment is as it was
    status = client.get("/api/packages/status").json()
    assert status["packages"] == []
    assert status["missing"] == [
        {
            "package": "example-tasks",
            "version": "1.0.0",
            "used_by": [
                {"dataset": name, "title": "demo"},
                {"dataset": "second", "title": "second"},
            ],
        }
    ]
    assert "example-tasks" in [one["name"] for one in status["found"]]
    # The next run request of the project says what it misses.
    refused = client.post(f"/api/datasets/{name}/runs")
    assert refused.status_code == 422 and "example-tasks" in refused.json()["detail"]
    assert client.delete(address).status_code == 404
    assert client.delete("/api/packages/example-tasks").status_code in (404, 405)
    # The test gave the runner: the application did not choose its environments.
    assert status["reload"] is False
    assert client.post("/api/packages/reload").status_code == 422
    assert client.delete(address, headers={"X-Fractal-Token": "wrong"}).status_code == 401


def test_a3_and_a4_the_name_of_a_dataset_is_checked_before_a_write(client, tmp_path):
    """A3: the demo wrote raw data outside the home folder. A4: the name ``..``."""
    home = tmp_path / "home"
    before = sorted(path.name for path in tmp_path.iterdir())
    for name in ("../../escape", "..", ".", "a/b", "a\\b", "a\nb", ""):
        answer = client.post("/api/demo", json={"name": name, "rows": "A", "columns": 1})
        assert answer.status_code == 422, name
        assert "is not a name for a dataset" in answer.json()["detail"]
        body = {"name": name, "folder": str(tmp_path / "data"), "ome_zarr_version": "0.5"}
        answer = client.post("/api/datasets", json=body)
        assert answer.status_code == 422, name
        assert isinstance(answer.json()["detail"], str)
    assert sorted(path.name for path in tmp_path.iterdir()) == before
    assert not (home / "demo").exists() and not (tmp_path / "data").exists()
    assert client.get("/api/datasets").json() == []


def test_a6_a_body_or_a_path_that_is_not_valid_is_refused_with_a_text(client, tmp_path):
    data = str(tmp_path / "data")
    record = {"name": "screen", "folder": data, "ome_zarr_version": "0.5"}
    requests = [
        ("/api/demo", {"columns": "x"}),
        ("/api/demo", {"columns": 0}),
        ("/api/demo", {"rows": "abc"}),
        ("/api/demo", {"other": 1}),
        ("/api/demo", []),
        ("/api/datasets", record | {"name": 5}),
        ("/api/datasets", {"name": "screen", "folder": data}),
        ("/api/datasets", record | {"folder": "relative"}),
        ("/api/datasets", record | {"ome_zarr_version": "0.4"}),
        ("/api/datasets", record | {"other": 1}),
        ("/api/packages", {"command": 5}),
        ("/api/packages", {"command": "example-tasks", "manifest": {}}),
        ("/api/packages", {"manifest": "text"}),
        ("/api/packages", {}),
        ("/api/runs/not-a-uuid/stop", None),
    ]
    for path, body in requests:
        answer = client.post(path, json=body)
        assert answer.status_code == 422, (path, body, answer.text)
        assert isinstance(answer.json()["detail"], str) and answer.json()["detail"]
    assert client.get("/api/runs/not-a-uuid").status_code == 422
    assert client.get("/api/jobs/not-a-uuid/log").status_code == 422
    unknown = "00000000-0000-4000-8000-000000000000"
    assert client.get(f"/api/runs/{unknown}").status_code == 404
    assert client.post(f"/api/runs/{unknown}/stop").status_code == 404
    assert client.get(f"/api/jobs/{unknown}/log").status_code == 404
    assert client.get("/api/datasets").json() == [] and not Path(data).exists()

    name = client.post("/api/demo", json={"rows": "A", "columns": 1, "fields": 1}).json()["name"]
    for body in ({"nodes": ["x"]}, {"nodes": "x"}, {}, {"nodes": [], "dry": "yes"}, {"nodes": [5]}):
        answer = client.post(f"/api/datasets/{name}/delete", json=body)
        assert answer.status_code == 422, (body, answer.text)
        assert isinstance(answer.json()["detail"], str)
    assert client.post(f"/api/datasets/{name}/preview", json={"workflow": 5}).status_code == 422
    assert client.post(f"/api/datasets/{name}/preview").status_code == 200


def test_a7_a_scan_request_names_its_scans(client):
    name = client.post("/api/demo", json={"rows": "A", "columns": 1, "fields": 1}).json()["name"]
    for body in ({}, {"scans": []}, {"scans": "convert_init"}, {"scans": [5]}, {"other": 1}):
        answer = client.post(f"/api/datasets/{name}/scan", json=body)
        assert answer.status_code == 422, (body, answer.text)
        assert isinstance(answer.json()["detail"], str)
    assert client.get(f"/api/datasets/{name}/probes").json() == []
    answer = client.post(f"/api/datasets/{name}/scan", json={"scans": ["no_such_scan"]})
    assert answer.status_code == 422 and "the workflow has no scan no_such_scan" in answer.text
    assert client.post("/api/datasets/nothing/scan", json={"scans": ["a"]}).status_code == 404
    answer = client.post(f"/api/datasets/{name}/scan", json={"scans": ["convert_init"]})
    assert answer.status_code == 200 and answer.json()[0]["state"] == "done"


def test_a8_a_busy_dataset_answers_409_and_a_refused_run_gives_each_reason(client):
    name = client.post("/api/demo", json={"rows": "A", "columns": 1, "fields": 1}).json()["name"]
    refused = client.post(f"/api/datasets/{name}/runs")
    assert refused.status_code == 422
    assert refused.json()["reasons"][0] == refused.json()["detail"]
    good = client.get(f"/api/datasets/{name}/workflow").json()
    flow = copy.deepcopy(good)
    flow["steps"][1]["parameters"]["threshold"] = "high"
    flow["steps"][2]["parameters"]["table_name"] = 5
    client.put(f"/api/datasets/{name}/workflow", json=flow)
    refused = client.post(f"/api/datasets/{name}/runs")
    assert refused.status_code == 422 and len(refused.json()["reasons"]) >= 2
    # Another request changes the dataset now: 409, for each request that changes it.
    client.put(f"/api/datasets/{name}/workflow", json=good)
    client.post(f"/api/datasets/{name}/scan", json={"scans": ["convert_init"]})
    core = client.app.state.application
    core._take(name, "a sync")
    try:
        for method, path, body in (
            ("post", "/runs", None),
            ("post", "/sync", None),
            ("post", "/scan", {"scans": ["convert_init"]}),
            ("post", "/delete", {"nodes": [{"path": "plate.zarr"}]}),
        ):
            answer = getattr(client, method)(f"/api/datasets/{name}{path}", json=body)
            assert (answer.status_code, answer.json()["detail"]) == (
                409,
                f"a sync changes the dataset {name} now",
            ), path
    finally:
        core._release(name)


def test_a2_a_request_of_another_page_is_refused(client, tmp_path):
    """A2 and A14: a page of another site that the user opens reaches the port."""
    token = client.app.state.token
    here = "http://127.0.0.1:8765"
    assert client.get("/api/session").json() == {"token": token}
    assert (tmp_path / "home" / "token").read_text() == token
    assert (tmp_path / "home" / "token").stat().st_mode & 0o777 == 0o600
    body = {"command": "example-tasks"}

    def post(**headers):
        return client.post("/api/packages", json=body, headers=headers)

    # A name that is not this machine: a page that points its name to 127.0.0.1.
    for host in ("evil.example", "evil.example:8765", "127.0.0.1.evil.example", "", "a b"):
        for answer in (post(Host=host), client.get("/api/session", headers={"Host": host})):
            assert answer.status_code == 403, host
            assert "is not a name of this machine" in answer.json()["detail"]
    # A page of another origin, also one of this machine on another port.
    for origin in ("http://evil.example", "http://127.0.0.1:9999", "http://localhost:8765", "null"):
        for answer in (post(Origin=origin), client.get("/api/session", headers={"Origin": origin})):
            assert answer.status_code == 403, origin
            assert "not from this application" in answer.json()["detail"]
    # A change with no token, or with another token.
    for value in ("", "x", token + "x"):
        answer = post(**{"X-Fractal-Token": value})
        assert answer.status_code == 401 and "holds no token" in answer.json()["detail"]
    for path in ("/api/demo", "/api/datasets/x/runs", "/api/datasets/x/preview", "/no/such"):
        assert client.post(path, headers={"X-Fractal-Token": ""}).status_code == 401
    assert client.delete("/api/datasets/x", headers={"X-Fractal-Token": ""}).status_code == 401
    assert (
        client.put("/api/datasets/x/workflow", headers={"X-Fractal-Token": ""}).status_code == 401
    )
    assert client.get("/api/packages").json() == []
    # The page of the application, and each name of this machine.
    assert post(Origin=here).status_code == 200
    for host in ("localhost:8765", "[::1]:8765", "LOCALHOST:8765"):
        assert client.get("/api/datasets", headers={"Host": host}).status_code == 200


def test_a2_the_websocket_is_guarded(client):
    from starlette.websockets import WebSocketDisconnect

    good = events(client, "none")
    with client.websocket_connect(good, headers={"Origin": "http://127.0.0.1:8765"}) as socket:
        first = socket.receive_json()
        assert first == {"busy": None, "resync": True, "refresh": True, "runs": [], "jobs": []} | {
            "workflow": None,
            "activity": [],
            "comparisons": [],
            "hands_off": False,
            "colours": {},
        }
    refused = [
        (good.split("?")[0], {}),
        (good.split("?")[0] + "?token=x", {}),
        (good, {"Origin": "http://evil.example"}),
        (good.replace("127.0.0.1", "evil.example"), {}),
    ]
    for url, headers in refused:
        with pytest.raises(WebSocketDisconnect), client.websocket_connect(url, headers=headers):
            pass


def test_a_failure_of_the_framework_and_a_stop_of_the_user_are_told_apart(client):
    name = client.post("/api/demo", json={"rows": "A", "columns": 1, "fields": 1}).json()["name"]
    client.post(f"/api/datasets/{name}/scan", json={"scans": ["convert_init"]})
    runner = client.app.state.application.runner
    real = runner.system_task

    def broken(dataset, task, document):
        if task == "apply":
            raise RuntimeError("the disk went away")
        return real(dataset, task, document)

    runner.system_task = broken
    run = client.post(f"/api/datasets/{name}/runs").json()
    record = wait(client, run["run"])
    assert record["state"] == "stopped" and record["error_kind"] == "framework"
    assert "the disk went away" in record["error"]
    listed = client.get(f"/api/datasets/{name}/runs").json()[0]
    assert listed["error_kind"] == "framework"
    # A stop of the user is no error.
    runner.system_task = real
    run = client.post(f"/api/datasets/{name}/runs").json()
    client.post(f"/api/runs/{run['run']}/stop")
    record = wait(client, run["run"])
    assert record["state"] in ("stopped", "complete")  # a fast run can end first
    assert record["error"] is None and record["error_kind"] is None


def test_a_node_opens_in_napari_from_the_desktop(client, tmp_path):
    name = client.post("/api/demo", json={"rows": "A", "columns": 1, "fields": 1}).json()["name"]
    client.post(f"/api/datasets/{name}/scan", json={"scans": ["convert_init"]})
    wait(client, client.post(f"/api/datasets/{name}/runs").json()["run"])
    nodes = {
        node["path"]: node["type"] for node in client.get(f"/api/datasets/{name}/nodes").json()
    }
    desktop = client.app.state.application.desktop
    view = f"/api/datasets/{name}/view"
    # No environment of the viewer: a refusal that says how to install it.
    desktop.viewer = None
    answer = client.post(view, json={"path": "plate.zarr"})
    assert answer.status_code == 422 and "pixi install -e viewer" in answer.json()["detail"]
    viewer = tmp_path / "viewer"
    viewer.mkdir()
    (viewer / "napari").write_text('#!/bin/sh\necho "$@" > "$(dirname "$0")/args"\n')
    (viewer / "napari").chmod(0o755)
    desktop.viewer = viewer
    label = next(path for path, kind in nodes.items() if kind == "label")
    answer = client.post(view, json={"path": label})
    assert answer.status_code == 200 and answer.json()["opened"] == label
    for _ in range(100):
        if (viewer / "args").exists():
            break
        time.sleep(0.05)
    folder = client.get(f"/api/datasets/{name}").json()["folder"]
    assert (viewer / "args").read_text().split()[-1] == f"{folder}/{label}"
    # A node that the dataset does not have, and a node that the viewer cannot read.
    for path in ("plate.zarr/Z/9", "../../etc"):
        answer = client.post(view, json={"path": path})
        assert answer.status_code == 422 and "has no node" in answer.json()["detail"]
    table = next(path for path, kind in nodes.items() if kind not in Application.VIEWABLE)
    answer = client.post(view, json={"path": table})
    assert answer.status_code == 422 and "the viewer opens" in answer.json()["detail"]


def test_a_viewer_in_the_page_reads_the_files_of_a_dataset(client, tmp_path):
    """The application serves no file of a dataset. It asks the runner, which starts
    the read-only server of the system tasks, and gives its address to the page."""
    name = client.post("/api/demo", json={"rows": "A", "columns": 1, "fields": 1}).json()["name"]
    client.post(f"/api/datasets/{name}/scan", json={"scans": ["convert_init"]})
    wait(client, client.post(f"/api/datasets/{name}/runs").json()["run"])
    nodes = client.get(f"/api/datasets/{name}/nodes").json()
    image = next(node["path"] for node in nodes if node["type"] == "image")
    table = next(node["path"] for node in nodes if node["type"] == "table")
    here = "http://127.0.0.1:8765"
    files = f"/api/datasets/{name}/files"
    try:
        answer = client.post(files, json={"path": image}, headers={"Origin": here})
        assert answer.status_code == 200, answer.text
        found = answer.json()
        base = found["url"]
        assert base.startswith("http://127.0.0.1:") and found["type"] == "image"
        assert found["node"] == f"{base}/{image}" and found["path"] == image

        def get(address: str, **headers) -> tuple[int, dict, bytes]:
            request = urllib.request.Request(address, headers=headers)
            try:
                with urllib.request.urlopen(request, timeout=10) as reply:
                    return reply.status, dict(reply.headers), reply.read()
            except urllib.error.HTTPError as error:
                return error.code, dict(error.headers), error.read()

        # The metadata of the image, as the task wrote it, for the page of the app.
        status, headers, body = get(f"{found['node']}/zarr.json", Origin=here)
        assert status == 200 and headers["Access-Control-Allow-Origin"] == here
        assert "multiscales" in json.loads(body)["attributes"]["ome"]
        # Another page gets no name in the answer, and so cannot read it.
        status, headers, _ = get(f"{found['node']}/zarr.json", Origin="http://evil.example")
        assert "Access-Control-Allow-Origin" not in headers
        # Not the ledger, nothing outside, and nothing with another token.
        assert get(f"{base}/fractal/ledger.jsonl")[0] == 404
        assert get(f"{base}/../token")[0] == 404
        assert get(f"{base}x/{image}/zarr.json")[0] == 404

        # One server for the dataset: the next question finds it.
        again = client.post(files, headers={"Origin": here}).json()
        assert again == {"url": base}
        # A node that a viewer does not read, and one that the dataset does not have.
        for path, reason in ((table, "the viewer opens"), ("plate.zarr/Z/9", "has no node")):
            refused = client.post(files, json={"path": path})
            assert refused.status_code == 422 and reason in refused.json()["detail"]
        assert client.post("/api/datasets/nothing/files").status_code == 404
        assert client.post(files, json={"path": 5}).status_code == 422
        assert client.post(files, headers={"X-Fractal-Token": "x"}).status_code == 401

        # The page closes its viewer: the server ends, and the address answers no more.
        assert client.delete(files).json() == {"stopped": True}
        with pytest.raises(urllib.error.URLError):
            urllib.request.urlopen(f"{found['node']}/zarr.json", timeout=5)
        assert client.delete(files).json() == {"stopped": False}
        # A project that is removed has no reader.
        base = client.post(files).json()["url"]
        assert get(f"{base}/{image}/zarr.json")[0] == 200
        assert client.delete(f"/api/datasets/{name}").status_code == 200
        with pytest.raises(urllib.error.URLError):
            urllib.request.urlopen(f"{base}/{image}/zarr.json", timeout=5)
    finally:
        client.app.state.application.data.stop(name)


def test_the_runs_come_in_pages(client):
    from fractal_spec.models.run.common import RunRequest
    from fractal_spec.models.run.db import RunRecord

    name = client.post("/api/demo", json={"rows": "A", "columns": 1, "fields": 1}).json()["name"]
    store = client.app.state.application.store
    for _ in range(120):
        store.start_run(
            RunRecord(
                run=uuid.uuid4(),
                dataset=name,
                request=RunRequest(dataset=name),
                workflow={"scans": [], "steps": []},
                state="complete",
                started=datetime.now(UTC),
            )
        )
    first = client.get(f"/api/datasets/{name}/runs").json()
    assert [one["number"] for one in first] == list(range(120, 70, -1))
    page = client.get(f"/api/datasets/{name}/runs?limit=100&before=71").json()
    assert [one["number"] for one in page] == list(range(70, 0, -1))
    assert client.get(f"/api/datasets/{name}/runs?limit=0").status_code == 422


def test_the_runs_that_made_a_node(client):
    """``GET /api/datasets/{d}/nodes/runs`` (docs/centre-pane-plan.md, S3): the runs
    of the step and of the primary node of the job that made a node, the newest
    first. A step that was renamed breaks the match, and the answer says so."""
    name = client.post("/api/demo", json={"rows": "A", "columns": 1, "fields": 1}).json()["name"]
    client.post(f"/api/datasets/{name}/scan", json={"scans": ["convert_init"]})
    label = {"path": "plate.zarr/A/1/0/labels/nuclei"}
    address = f"/api/datasets/{name}/nodes/runs"
    first = wait(client, client.post(f"/api/datasets/{name}/runs").json()["run"])
    found = client.get(address, params=label).json()
    assert found["node"] == label | {"id": None} and found["step"] == "segment"
    assert found["primary"] == {"path": "plate.zarr/A/1/0", "id": None}
    assert found["in_workflow"] and found["other_ids"] == []
    [run] = found["runs"]
    assert run["run"] == first["run"] and run["number"] == 1 and run["state"] == "complete"
    assert run["author"] == {"kind": "person"} and run["started"] and run["ended"]
    [job] = run["jobs"]
    assert job["step"] == "segment" and job["state"] == "done" and "to_apply" not in job

    # An agent runs the step again with another threshold.
    flow = client.get(f"/api/datasets/{name}/workflow").json()
    flow["steps"][1]["parameters"]["threshold"] = 0.3
    client.put(f"/api/datasets/{name}/workflow", json=flow)
    agent = {"X-Fractal-Author": "Claude"}
    wait(client, client.post(f"/api/datasets/{name}/runs", headers=agent).json()["run"])
    found = client.get(address, params=label).json()
    assert [one["number"] for one in found["runs"]] == [2, 1]
    assert found["runs"][0]["author"] == {"kind": "agent", "name": "Claude"}
    # A node that no job made, and a node that is not there.
    dataset = client.get(address, params={"path": ".", "id": ""}).json()
    assert dataset["runs"] == [] and dataset["step"] is None and dataset["in_workflow"] is None
    assert dataset["node"] == {"path": ".", "id": None}
    assert client.get(address, params={"path": "nowhere"}).status_code == 404

    # The step is renamed: the node was made under the old id, which the workflow
    # no longer has.
    flow["steps"][1]["id"] = "nuclei"

    def rename(value):
        if isinstance(value, dict) and value.get("step") == "segment":
            value["step"] = "nuclei"
        for one in value.values() if isinstance(value, dict) else value:
            if isinstance(one, dict | list):
                rename(one)

    rename([step["primary"] | step.get("secondary", {}) for step in flow["steps"]])
    assert client.put(f"/api/datasets/{name}/workflow", json=flow).json() == {"check": []}
    found = client.get(address, params=label).json()
    assert found["step"] == "segment" and not found["in_workflow"]
    # Made again under the new id: the runs of the old id are not in ``runs``, and
    # ``other_ids`` names them.
    flow["steps"][1]["parameters"]["threshold"] = 0.4
    client.put(f"/api/datasets/{name}/workflow", json=flow)
    wait(client, client.post(f"/api/datasets/{name}/runs").json()["run"])
    found = client.get(address, params=label).json()
    assert found["step"] == "nuclei" and found["in_workflow"]
    assert [one["number"] for one in found["runs"]] == [3]
    assert [(one["number"], one["step"]) for one in found["other_ids"]] == [
        (2, "segment"),
        (1, "segment"),
    ]


def test_an_unknown_request_of_the_api_is_not_the_page(tmp_path, monkeypatch):
    ui = tmp_path / "ui"
    (ui / "_app").mkdir(parents=True)
    (ui / "index.html").write_text("<!doctype html><title>the page</title>")
    monkeypatch.setenv("FRACTAL_LITE_UI", str(ui))
    home = tmp_path / "home"
    runner = LocalRunner(home / "work", Path(sys.executable).parent)
    app = create_app(Application(home, runner))
    with TestClient(app, base_url="http://127.0.0.1:8765") as client:
        # An address of the page that is no file answers the page: the page reads
        # the address.
        # The window of the viewer is one of them.
        pages = ("/", "/projects", "/projects/a%20name?step=convert", "/tasks/example-tasks")
        for path in (*pages, "/view/demo?node=plate.zarr"):
            answer = client.get(path)
            assert answer.status_code == 200 and "the page" in answer.text, path
        # A request of the API that no route answers is an error with a text, and
        # never the page.
        for path in ("/api", "/api/nothing", "/api/datasets/demo/nothing"):
            answer = client.get(path)
            assert answer.status_code == 404, path
            assert path in answer.json()["detail"]


def test_the_explorer_of_feature_tables_under_explorer(tmp_path, monkeypatch):
    explorer = tmp_path / "explorer"
    (explorer / "assets").mkdir(parents=True)
    (explorer / "index.html").write_text("<!doctype html><title>the explorer</title>")
    (explorer / "assets" / "index.js").write_text("export {};")
    monkeypatch.setenv("FRACTAL_LITE_EXPLORER", str(explorer))
    home = tmp_path / "home"
    runner = LocalRunner(home / "work", Path(sys.executable).parent)
    app = create_app(Application(home, runner))
    with TestClient(app, base_url="http://127.0.0.1:8765") as client:
        assert client.get("/explorer", follow_redirects=False).headers["location"] == "/explorer/"
        for path in ("/explorer/", "/explorer/index.html", "/explorer/anything"):
            answer = client.get(path)
            assert answer.status_code == 200 and "the explorer" in answer.text, path
        script = client.get("/explorer/assets/index.js")
        assert script.status_code == 200 and "javascript" in script.headers["content-type"]
        # A file of the build that is not there is not the page.
        assert client.get("/explorer/assets/gone.js").status_code == 404
        # A file outside the build is never served: the address is the page.
        (tmp_path / "secret.txt").write_text("not of the explorer")
        answer = client.get("/explorer/%2e%2e/secret.txt")
        assert "not of the explorer" not in answer.text
    # With no build, a text that says how to make one.
    monkeypatch.setenv("FRACTAL_LITE_EXPLORER", str(tmp_path / "none"))
    unbuilt = create_app(Application(home, runner))
    with TestClient(unbuilt, base_url="http://127.0.0.1:8765") as client:
        answer = client.get("/explorer/")
        assert answer.status_code == 404 and "explorer-build" in answer.json()["detail"]
