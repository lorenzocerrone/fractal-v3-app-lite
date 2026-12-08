"""Small tasks for the tests, with no library: ``python mini_tasks.py <task>
<task input> <task output>``. Each one follows the contract of docs/task.md, 0.5."""

import json
import sys
from pathlib import Path


def group(folder: Path, ome: dict) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    document = {"zarr_format": 3, "node_type": "group", "attributes": {"ome": ome}}
    (folder / "zarr.json").write_text(json.dumps(document))


def scan(task_input: dict) -> list[dict]:
    dataset, parameters = Path(task_input["dataset_folder"]), task_input["parameters"]
    plate = f"{parameters['plate_name']}.zarr"
    if not (dataset / plate / "zarr.json").exists():
        group(dataset / plate, {"version": "0.5", "plate": {"name": parameters["plate_name"]}})
    changes = [
        {
            "type": "add_plate",
            "output": "plate",
            "name": parameters["plate_name"],
            "path": plate,
            "parent": {"path": "."},
        }
    ]
    for well in parameters["wells"]:
        row, column = well.split("/")
        if not (dataset / plate / well / "zarr.json").exists():
            group(dataset / plate / well, {"version": "0.5", "well": {}})
        changes.append(
            {
                "type": "add_well",
                "output": "well",
                "name": well,
                "path": f"{plate}/{well}",
                "parent": {"path": plate},
                "values": {"row": row, "column": column},
            }
        )
        changes.append(
            {
                "type": "add_value",
                "output": "unit",
                "key": "0",
                "parent": {"path": f"{plate}/{well}"},
                "fractal": {"role": "unit"},
                "value": {"well": well, "stamp": parameters.get("stamp", "t0")},
            }
        )
    return changes


def plate_at(task_input: dict) -> list[dict]:
    """A scan that returns one plate at the path of its parameter, as it is."""
    dataset, path = Path(task_input["dataset_folder"]), task_input["parameters"]["path"]
    if not (dataset / path / "zarr.json").exists():
        group(dataset / path, {"version": "0.5", "plate": {}})
    return [
        {"type": "add_plate", "output": "plate", "name": "p", "path": path, "parent": {"path": "."}}
    ]


def twice(task_input: dict) -> list[dict]:
    """A scan that returns its plate two times, the second time with another name."""
    first = plate_at(task_input)[0]
    return [first, first | {"name": task_input["parameters"].get("second", first["name"])}]


def convert(task_input: dict) -> list[dict]:
    unit, well = task_input["primary"]["node"], task_input["secondary"]["well"]
    name = unit["id"].split("/")[1]
    ome = {"version": "0.5", "multiscales": [{"name": name}]}
    group(Path(well["absolute_path"]) / name, ome)
    return [
        {
            "type": "add_image",
            "output": "image",
            "name": name,
            "path": f"{well['path']}/{name}",
            "parent": {"path": well["path"]},
            "values": {"acquisition": 0},
        }
    ]


def segment(task_input: dict) -> list[dict]:
    image, parameters = task_input["primary"]["node"], task_input["parameters"]
    if image["path"] == parameters.get("fail_on"):
        raise ValueError(f"the image {image['path']} has no channel DAPI")
    name = parameters["label_name"]
    ome = {"version": "0.5", "multiscales": [{"name": name}], "image-label": {}}
    group(Path(image["absolute_path"]) / "labels" / name, ome)
    return [
        {
            "type": "add_label",
            "output": "label",
            "name": name,
            "path": f"{image['path']}/labels/{name}",
            "parent": {"path": image["path"]},
        }
    ]


def measure(task_input: dict) -> list[dict]:
    image = task_input["primary"]["node"]
    group(Path(image["absolute_path"]) / "tables" / "nuclei", {})
    return [
        {
            "type": "add_table",
            "output": "table",
            "name": "nuclei",
            "path": f"{image['path']}/tables/nuclei",
            "parent": {"path": image["path"]},
        }
    ]


if __name__ == "__main__":
    task, input_file, output_file = sys.argv[1:4]
    changesets = globals()[task](json.loads(Path(input_file).read_text()))
    Path(output_file).write_text(json.dumps({"changesets": changesets}))
