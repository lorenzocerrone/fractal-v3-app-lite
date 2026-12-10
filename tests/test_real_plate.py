"""The done check of phase 2 of docs/roadmap.md: one real plate goes from raw files to
a table of measurements, and a second run does nothing.

The plate is not in the repository. ``FRACTAL_REAL_DATA`` names the folder of one
CellVoyager acquisition, and the test is skipped with no variable::

    FRACTAL_REAL_DATA=<folder with MeasurementData.mlf> pixi run -e dev real

The test runs two times: with each package in the environment of the test, and with
the environment of each task package of pixi.toml, when they are installed.
"""

import os
import sys
from pathlib import Path

import pytest
from fractal_app_lite import Application
from fractal_app_lite.environments import LocalEnvironments
from fractal_runner_local import LocalRunner

from tests.helpers.ome import open_each_node

RAW = os.environ.get("FRACTAL_REAL_DATA")
pytestmark = pytest.mark.skipif(not RAW, reason="FRACTAL_REAL_DATA names no acquisition")

ENVS = Path(__file__).resolve().parent.parent / ".pixi" / "envs"
PACKAGES = ("cellvoyager-converter", "basic-analysis-tasks")
CONVERTER = {"package": "cellvoyager-converter", "version": "0.1.0"}
ANALYSIS = {"package": "basic-analysis-tasks", "version": "0.1.0"}
IMAGES = {"from": [{"step": "convert", "output": "image"}]}


def workflow(threshold=None):
    return {
        "scans": [
            {
                "id": "convert_init",
                "task": CONVERTER | {"name": "convert_cellvoyager_init"},
                "parameters": {"acquisition_path": RAW, "plate_name": "plate"},
            }
        ],
        "steps": [
            {
                "id": "convert",
                "name": "Convert",
                "task": CONVERTER | {"name": "convert_cellvoyager_compute"},
                "parameters": {"levels": 3},
                "primary": {"from": [{"scan": "convert_init", "output": "unit"}]},
            },
            {
                "id": "segment",
                "name": "Segment",
                "task": ANALYSIS | {"name": "threshold_segmentation"},
                "parameters": {
                    "label_name": "objects",
                    "channel": {"index": 0},
                    "threshold": threshold,
                },
                "primary": IMAGES,
            },
            {
                "id": "measure",
                "name": "Measure",
                "task": ANALYSIS | {"name": "measure_features"},
                "parameters": {"table_name": "features"},
                "primary": IMAGES,
                "secondary": {
                    "label": {
                        "related": [
                            {
                                "type": "derived_from",
                                "from": [{"step": "segment", "output": "label"}],
                            }
                        ]
                    }
                },
            },
        ],
    }


@pytest.fixture(params=["one environment", "an environment for each package"])
def story(tmp_path, request):
    home = tmp_path / "home"
    if request.param == "one environment":
        runner = LocalRunner(home / "work", Path(sys.executable).parent)
    else:
        bins = {name: ENVS / name / "bin" for name in PACKAGES}
        default = ENVS / "tasks" / "bin"
        if not all((folder / name).is_file() for name, folder in bins.items()):
            pytest.skip("the environments of the task packages are not installed")
        if not (default / "fractal-harness").is_file():
            pytest.skip("the environment tasks is not installed")
        environments = LocalEnvironments(default, bins)
        runner = LocalRunner(home / "work", default, environments=environments)
    app = Application(home, runner)
    for name in PACKAGES:
        app.register_command(name)
    app.register_dataset("screen", str(tmp_path / "screen"))
    return app, tmp_path / "screen"


def counts(record):
    return {one.step: (one.done, one.failed, one.exist, one.closed) for one in record.counts}


def kinds(app):
    found = {}
    for record in app.store.node_records("screen"):
        found[record.type] = found.get(record.type, 0) + 1
    return found


def test_a_real_plate_from_raw_files_to_a_table_of_measurements(story):
    import ngio
    from ngio.tables import open_table

    app, folder = story
    app.write_workflow("screen", workflow())
    probe = app.scan("screen")[0]
    assert probe.error is None, probe.error
    records = app.store.node_records("screen")
    wells = sorted(record.path for record in records if record.type == "well")
    assert wells and app.check("screen") == []
    images = len(wells)  # one image for each well of this kind of acquisition

    record = app.run("screen")
    failed = [one.error for one in app.store.job_records(record.run) if one.state == "failed"]
    assert record.state == "complete", app.store.run(record.run)["error"] or failed
    assert counts(record) == {
        "convert": (images, 0, images, True),
        "segment": (images, 0, images, True),
        "measure": (images, 0, images, True),
    }

    # The OME-Zarr: ngio opens each node, and each list names what is on disk.
    found = open_each_node(folder)
    assert found["plate"] == ["plate.zarr"] and found["well"] == wells
    assert len(found["image"]) == len(found["label"]) == images
    plate = ngio.open_ome_zarr_plate(folder / "plate.zarr", mode="r")
    assert sorted(f"plate.zarr/{path}" for path in plate.wells_paths()) == wells
    assert plate.acquisition_ids == [0]
    for path in found["image"]:
        container = ngio.open_ome_zarr_container(folder / path, mode="r")
        assert container.is_3d and container.levels == 3 and container.num_channels >= 1
        assert container.list_labels() == ["objects"]
        assert "features" in container.list_tables()
        label = container.get_label("objects")
        table = open_table(folder / path / "tables" / "features", mode="r").dataframe
        # One row for each object of the label.
        assert len(table) == int(label.get_as_numpy().max()) > 0
        assert f"{container.channel_labels[0]}_intensity_mean" in table.columns

    # After a complete run, a second run starts no job and deletes no node.
    nodes = kinds(app)
    record = app.run("screen")
    assert record.state == "complete" and record.deleted == 0
    assert not app.store.job_records(record.run)
    before = app.store.node_records("screen")
    result = app.sync("screen")
    assert app.store.node_records("screen") == before
    assert not result.missing and not result.unlisted
    assert app.scan("screen")[0].result.new == ()

    # A new threshold: the segmentation and the measurement run again, and no convert.
    app.write_workflow("screen", workflow(threshold=3000.0))
    preview = app.analysis("screen").preview()
    # The jobs of the measurement are known when the new labels exist.
    assert [one.jobs for one in preview.steps] == [0, images, 0]
    assert len(preview.overwrite) == 2 * images
    record = app.run("screen")
    assert record.state == "complete" and record.deleted == 2 * images
    assert counts(record)["convert"] == (0, 0, images, True)
    assert kinds(app) == nodes
    open_each_node(folder)
