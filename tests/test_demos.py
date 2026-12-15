"""The demo projects of the catalogue, through HTTP. The cardiomyocytes and the two
cycles run the real tasks: each test needs them in the environment of the test (the
environment dev), and is skipped otherwise."""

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
CYCLES = REAL and (BIN / "image-processing-tasks").is_file()


@pytest.fixture
def client(tmp_path):
    home = tmp_path / "home"
    app = create_app(Application(home, LocalRunner(home / "work", BIN)))
    headers = {"X-Fractal-Token": app.state.token}
    with TestClient(app, base_url="http://127.0.0.1:8765", headers=headers) as client:
        yield client


def test_the_catalogue_lists_the_demo_projects(client):
    demos = client.get("/api/demos").json()
    assert [demo["id"] for demo in demos] == ["cardiomyocytes", "multiplexing", "engine"]
    assert all(demo["title"] and demo["description"] for demo in demos)
    assert demos[0]["packages"] == ["cellvoyager-converter", "basic-analysis-tasks"]
    assert demos[1]["packages"] == [
        "cellvoyager-converter",
        "basic-analysis-tasks",
        "image-processing-tasks",
    ]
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
        assert demos[1]["missing"] == demos[1]["packages"]
        assert demos[2]["missing"] == ["example-tasks"]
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


@pytest.mark.skipif(not CYCLES, reason="the real task packages are not in this environment")
def test_the_two_cycles_from_the_sample_to_the_plate_table(client):
    import pandas as pd
    from cellvoyager_converter.sample import PIXEL, plate, shift
    from ngio.tables import open_table

    record = client.post("/api/demo", json={"project": "multiplexing"}).json()
    assert record["name"] == "multiplexing"
    assert record["project"]["title"] == "Two cycles of one plate"
    address = "/api/datasets/multiplexing"

    scans = client.post(f"{address}/scan", json={"scans": ["cycle0_init", "cycle1_init"]})
    assert [job["state"] for job in scans.json()] == ["done", "done"]

    # The plan before the first run. The steps select a cycle by the name of its image,
    # which the manifests promise: each count up to the registration is the one of the
    # run. The three steps on the registered images count no job yet, and are not
    # asserted (docs/bugs.md, E11).
    found = client.post(f"{address}/preview", json={}).json()
    assert found["check"] == []
    planned = {step["step"]: step["jobs"] + step["waiting"] for step in found["preview"]["steps"]}
    assert (planned["convert"], planned["shift"], planned["consensus"]) == (16, 8, 8)
    assert (planned["apply"], planned["plate_table"]) == (16, 1)

    run = client.post(f"{address}/runs").json()["run"]
    for _ in range(3000):
        found = client.get(f"/api/runs/{run}").json()
        if found["state"] != "active":
            break
        time.sleep(0.1)
    counts = {step["step"]: (step["done"], step["failed"]) for step in found["counts"]}
    assert counts == {
        "convert": (16, 0),
        "shift": (8, 0),
        "consensus": (8, 0),
        "apply": (16, 0),
        "segment": (8, 0),
        "measure_cycle0": (8, 0),
        "measure_cycle1": (8, 0),
        "plate_table": (1, 0),
    }

    # The registration finds the shift that the sample wrote: the translation of each
    # field brings the second cycle back on the first, so it is the opposite, exactly.
    folder = Path(record["folder"])
    for index, well in enumerate(plate("BC", 4)):
        place = folder / "plate.zarr" / well.row / f"{well.column:02d}"
        assert sorted(p.name for p in place.iterdir() if p.name[0] in "01") == [
            "0",
            "0_registered",
            "1",
            "1_registered",
        ]
        table = open_table(place / "1" / "tables" / "registration", mode="r").dataframe
        dy, dx = shift(index)
        assert len(table) == 2
        assert table["translation_y"].tolist() == pytest.approx([-dy * PIXEL] * 2)
        assert table["translation_x"].tolist() == pytest.approx([-dx * PIXEL] * 2)

    # The plate table holds both cycles by rows, with the same nuclei in each, and the
    # marker of the second cycle follows the dose.
    table = pd.read_parquet(folder / "plate.zarr" / "tables" / "nuclei_plate" / "table.parquet")
    by_cycle = table.groupby("path_in_well").size().to_dict()
    assert set(by_cycle) == {"0_registered", "1_registered"}
    assert by_cycle["0_registered"] == by_cycle["1_registered"] > 0
    second = table[table["path_in_well"] == "1_registered"]
    marker = second.groupby("column")["Marker_intensity_mean"].mean().tolist()
    assert marker == sorted(marker) and marker[-1] > 2 * marker[0]
    shutil.rmtree(folder.parent, ignore_errors=True)
