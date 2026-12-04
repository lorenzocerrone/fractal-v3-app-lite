"""The story through HTTP."""

import sys
import time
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
    with TestClient(create_app(Application(home, runner))) as client:
        yield client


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
    assert client.post("/api/datasets", json={"name": name, "folder": "/x"}).status_code == 422
    assert client.get("/api/datasets/nothing").status_code == 404

    probes = client.post(f"/api/datasets/{name}/scan", json={}).json()
    assert probes[0]["state"] == "done" and len(probes[0]["result"]["new"]) == 1 + 2 + 4
    preview = client.post(f"/api/datasets/{name}/preview", json={}).json()
    assert preview["check"] == [] and preview["preview"]["steps"][0]["jobs"] == 4
    assert preview["counts"][2]["secondary"]["label"] == [{"none": 0, "one": 4, "many": 0}]
    assert len(preview["selected"]["convert"]["unit"]) == 4
    assert preview["readable"]["segment"] == ["image.name", "label_name"]

    with client.websocket_connect(f"/api/datasets/{name}/events") as socket:
        first = socket.receive_json()
        run = client.post(f"/api/datasets/{name}/runs").json()
        assert run["state"] == "active" and run["number"] == 1
        assert socket.receive_json()["changes"] >= first["changes"]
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
    assert len(draft["preview"]["overwrite"]) == 4 + 4 + 2
    assert (
        client.post(f"/api/datasets/{name}/preview", json={}).json()["preview"]["overwrite"] == []
    )
    bad = client.post(f"/api/datasets/{name}/preview", json={"workflow": {"steps": [{}]}}).json()
    assert bad["error"].startswith("the workflow is not valid")
    assert client.put(f"/api/datasets/{name}/workflow", json=flow).json() == {"check": []}
    record = wait(client, client.post(f"/api/datasets/{name}/runs").json()["run"])
    assert record["deleted"] == 10 and record["workflow"]["steps"][1]["parameters"] == {
        "label_name": "nuclei",
        "threshold": 0.3,
    }
    assert [one["number"] for one in client.get(f"/api/datasets/{name}/runs").json()] == [2, 1]

    # A delete that a user starts: the nodes first, then the delete.
    body = {"nodes": [{"path": "plate.zarr/A/1/0/labels/nuclei"}], "dry": True}
    cascade = client.post(f"/api/datasets/{name}/delete", json=body).json()["nodes"]
    assert len(cascade) == 3
    removed = client.post(f"/api/datasets/{name}/delete", json=body | {"dry": False}).json()
    assert len(removed["removed"]) == 3
    synced = client.post(f"/api/datasets/{name}/sync").json()
    assert synced == {"records": len(nodes) - 3, "missing": [], "unlisted": []}
    assert client.delete(f"/api/datasets/{name}").json() == {"forgotten": name}
    assert client.get("/api/datasets").json() == []
