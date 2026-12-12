"""The converter with no framework. The tests that read an acquisition need
``FRACTAL_REAL_DATA``, the folder of one CellVoyager acquisition: the repository holds
no raw data. ``tests/test_real_plate.py`` runs the converter in the whole story."""

import os
from pathlib import Path

import pytest
from cellvoyager_converter import package
from fractal_task_lib import ParametersNotValid

RAW = os.environ.get("FRACTAL_REAL_DATA")
real = pytest.mark.skipif(not RAW, reason="FRACTAL_REAL_DATA names no acquisition")


def node(dataset, path, **more):
    return {
        "path": path,
        "dataset_folder": str(dataset),
        "absolute_path": str(dataset / path),
        **more,
    }


def scan(dataset, **parameters):
    parameters = {"acquisition_path": RAW, "plate_name": "plate"} | parameters
    return package.run(
        "convert_cellvoyager_init", {"dataset_folder": str(dataset), "parameters": parameters}
    )


def test_the_manifest():
    manifest = package.manifest()
    assert [task.name for task in manifest.scan_tasks] == ["convert_cellvoyager_init"]
    assert [task.name for task in manifest.tasks] == ["convert_cellvoyager_compute"]
    compute = manifest.tasks[0]
    assert compute.command == "cellvoyager-converter convert_cellvoyager_compute"
    # The tables of the regions of an image are nodes with no output of the definition.
    assert compute.other_outputs and list(compute.outputs) == ["image"]
    assert manifest.scan_tasks[0].parameters["required"] == ["acquisition_path", "plate_name"]


def test_each_parameter_has_a_description():
    """The page shows the description under the field of each parameter."""
    manifest = package.manifest()
    for task in [*manifest.scan_tasks, *manifest.tasks]:
        for name, one in task.parameters["properties"].items():
            assert one.get("description"), f"{task.name}: {name} has no description"
    levels = manifest.tasks[0].parameters["properties"]["levels"]
    assert (levels["minimum"], levels["maximum"]) == (1, 10)


def test_a_folder_that_is_no_acquisition_gives_no_plate(tmp_path):
    dataset = tmp_path / "screen"
    dataset.mkdir()
    with pytest.raises(ValueError, match="is not a CellVoyager acquisition"):
        scan(dataset, acquisition_path=str(tmp_path / "absent"))
    assert list(dataset.iterdir()) == []
    for bad in ({"image_extension": ".jpg"}, {"acquisition_id": -1}, {"plate_name": 3}):
        with pytest.raises(ParametersNotValid):
            scan(dataset, acquisition_path=str(tmp_path), **bad)


def test_a_unit_with_no_value_and_an_acquisition_that_changed(tmp_path):
    dataset = tmp_path / "screen"
    well = node(dataset, "plate.zarr/C/02")
    for value, text in ((None, "has no value"), ({}, "KeyError")):
        task_input = {
            "primary": {"name": "unit", "node": node(dataset, "plate.zarr/C/02", id="unit/0")},
            "secondary": {"well": well},
            "parameters": {},
        }
        if value is not None:
            task_input["primary"]["node"]["value"] = value
        with pytest.raises((ValueError, KeyError)) as error:
            package.run("convert_cellvoyager_compute", task_input)
        assert text in f"{type(error.value).__name__}: {error.value}"
    assert not dataset.exists()


@real
def test_the_scan_gives_the_same_units_each_time_and_writes_empty_lists(tmp_path):
    import ngio

    dataset = tmp_path / "screen"
    dataset.mkdir()
    first = scan(dataset)
    kinds = [one["type"] for one in first["changesets"]]
    assert kinds[0] == "add_plate" and set(kinds[1:]) == {"add_well", "add_value"}
    assert kinds.count("add_value") >= kinds.count("add_well") >= 1
    # The lists are of the apply: the plate names no well, and a well no image.
    plate = ngio.open_ome_zarr_plate(dataset / "plate.zarr", mode="r")
    assert plate.wells_paths() == []
    units = [one for one in first["changesets"] if one["type"] == "add_value"]
    for unit in units:
        assert unit["value"]["acquisition_path"] == RAW and unit["value"]["tiles"] > 0
        assert len(str(unit["value"])) < 1024  # far below the limit of a value
    assert scan(dataset) == first


@real
def test_one_image_with_the_tables_of_its_regions(tmp_path):
    import ngio

    dataset = tmp_path / "screen"
    dataset.mkdir()
    unit = next(one for one in scan(dataset)["changesets"] if one["type"] == "add_value")
    well = unit["parent"]["path"]
    output = package.run(
        "convert_cellvoyager_compute",
        {
            "primary": {
                "name": "unit",
                "node": node(dataset, well, id=f"unit/{unit['key']}", value=unit["value"]),
            },
            "secondary": {"well": node(dataset, well)},
            "parameters": {"levels": 2},
        },
    )
    image, *tables = output["changesets"]
    assert (image["type"], image["path"]) == ("add_image", f"{well}/{unit['key']}")
    assert image["values"] == {"acquisition": 0}
    assert tables and all(one["type"] == "add_table" for one in tables)
    folder = Path(dataset / image["path"])
    container = ngio.open_ome_zarr_container(folder, mode="r")
    assert container.meta.version == "0.5" and container.levels == 2
    # The task wrote the nodes, and no list: the well names no image, and the image
    # no table.
    assert ngio.open_ome_zarr_well(dataset / well, mode="r").paths() == []
    assert container.list_tables() == []
    for table in tables:
        assert (dataset / table["path"] / "zarr.json").is_file()


def test_a_condition_table_that_does_not_exist(tmp_path):
    dataset = tmp_path / "screen"
    dataset.mkdir()
    with pytest.raises(ValueError, match=r"the condition table .* does not exist"):
        scan(dataset, acquisition_path=str(tmp_path), condition_table_path=str(tmp_path / "x.csv"))
    assert not (dataset / "plate.zarr").exists()


def convert(dataset, unit, **parameters):
    well = unit["parent"]["path"]
    return package.run(
        "convert_cellvoyager_compute",
        {
            "primary": {
                "name": "unit",
                "node": node(dataset, well, id=f"unit/{unit['key']}", value=unit["value"]),
            },
            "secondary": {"well": node(dataset, well)},
            "parameters": {"levels": 1, **parameters},
        },
    )


@real
def test_the_conditions_of_the_wells_in_a_condition_table_of_each_image(tmp_path):
    import ngio
    from ngio.tables import open_table

    dataset = tmp_path / "screen"
    dataset.mkdir()
    units = [one for one in scan(dataset)["changesets"] if one["type"] == "add_value"]
    # With no condition table, a unit holds nothing of one: its hash stays.
    assert not any("condition_table_path" in unit["value"] for unit in units)
    wells = sorted({(unit["value"]["row"], unit["value"]["column"]) for unit in units})
    csv = tmp_path / "conditions.csv"
    lines = ["row,col,drug,dose"]
    lines += [
        f"{row},{int(column)},drug {k},{10 * (k + 1)}" for k, (row, column) in enumerate(wells)
    ]
    csv.write_text("\n".join(lines) + "\n")

    units = [
        one
        for one in scan(dataset, condition_table_path=str(csv))["changesets"]
        if one["type"] == "add_value"
    ]
    assert all(unit["value"]["condition_table_path"] == str(csv) for unit in units)
    assert all(unit["value"]["condition_table_size"] == csv.stat().st_size for unit in units)
    for unit in units[:2]:
        image, *tables = convert(dataset, unit)["changesets"]
        paths = {one["path"].split("/")[-1]: one["path"] for one in tables}
        assert "condition_table" in paths
        table = open_table(dataset / paths["condition_table"], mode="r")
        assert table.table_type() == "condition_table"
        frame = table.dataframe
        k = wells.index((unit["value"]["row"], unit["value"]["column"]))
        assert list(frame["drug"]) == [f"drug {k}"]
        assert list(frame["dose"]) == [10 * (k + 1)]
        # The image is still an image of ngio.
        assert ngio.open_ome_zarr_container(dataset / image["path"], mode="r").levels == 1
