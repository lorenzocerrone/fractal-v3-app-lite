"""The demo projects of the catalogue, through HTTP. The cardiomyocytes run the real
tasks: the test needs them in the environment of the test (the environment dev), and
is skipped otherwise."""

import shutil
import sys
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from fractal_app_lite.api import create_app
from fractal_app_lite.application import Application
from fractal_runner_local import LocalRunner

BIN = Path(sys.executable).parent
REAL = all((BIN / name).is_file() for name in ("cellvoyager-converter", "basic-analysis-tasks"))


@pytest.fixture
def client(tmp_path):
    home = tmp_path / "home"
    app = create_app(Application(home, LocalRunner(home / "work", BIN)))
    headers = {"X-Fractal-Token": app.state.token}
    with TestClient(app, base_url="http://127.0.0.1:8765", headers=headers) as client:
        yield client


def test_the_catalogue_lists_the_demo_projects(client):
    demos = client.get("/api/demos").json()
    assert [demo["id"] for demo in demos] == ["cardiomyocytes", "engine"]
    assert all(demo["title"] and demo["description"] for demo in demos)
    assert demos[0]["packages"] == ["cellvoyager-converter", "basic-analysis-tasks"]
    # What is missing is what the environment of the test does not hold.
    for demo in demos:
        absent = [name for name in demo["packages"] if not (BIN / name).is_file()]
        assert demo["missing"] == absent


def test_a_demo_project_whose_packages_are_missing_is_refused_and_writes_nothing(tmp_path):
    home = tmp_path / "home"
    empty = tmp_path / "bin"
    empty.mkdir()
    app = create_app(Application(home, LocalRunner(home / "work", empty)))
    headers = {"X-Fractal-Token": app.state.token}
    with TestClient(app, base_url="http://127.0.0.1:8765", headers=headers) as client:
        demos = client.get("/api/demos").json()
        assert demos[0]["missing"] == ["cellvoyager-converter", "basic-analysis-tasks"]
        assert demos[1]["missing"] == ["example-tasks"]
        answer = client.post("/api/demo", json={"project": "cardiomyocytes"})
        assert answer.status_code == 422
        assert "pixi install -e cellvoyager-converter -e basic-analysis-tasks" in answer.text
        assert client.get("/api/datasets").json() == []
    assert not (home / "demo").exists()


def test_a_demo_project_that_is_not_in_the_catalogue_is_refused(client):
    answer = client.post("/api/demo", json={"project": "zebrafish"})
    assert answer.status_code == 422


@pytest.mark.skipif(not REAL, reason="the real task packages are not in this environment")
def test_the_cardiomyocytes_from_the_sample_to_the_plate_table(client):
    record = client.post("/api/demo", json={"project": "cardiomyocytes"}).json()
    assert record["name"] == "cardiomyocytes"
    assert record["project"]["title"] == "Nuclei of cardiomyocytes"
    again = client.post("/api/demo", json={"project": "cardiomyocytes"}).json()
    assert again["name"] == "cardiomyocytes-2"
    assert again["project"]["title"] == "Nuclei of cardiomyocytes (cardiomyocytes-2)"

    scans = client.post("/api/datasets/cardiomyocytes/scan", json={"scans": ["convert_init"]})
    assert [job["state"] for job in scans.json()] == ["done"]
    run = client.post("/api/datasets/cardiomyocytes/runs").json()["run"]
    for _ in range(1200):
        found = client.get(f"/api/runs/{run}").json()
        if found["state"] != "active":
            break
        time.sleep(0.1)
    counts = {step["step"]: (step["done"], step["failed"]) for step in found["counts"]}
    assert counts == {
        "convert": (8, 0),
        "segment": (8, 0),
        "measure": (8, 0),
        "plate_table": (1, 0),
    }
    folder = Path(record["folder"])
    assert (folder / "plate.zarr" / "tables" / "nuclei_plate" / "table.parquet").is_file()
    shutil.rmtree(folder.parent, ignore_errors=True)
