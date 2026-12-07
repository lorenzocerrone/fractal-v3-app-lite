"""The demo: synthetic raw data, a dataset and the workflow of the running example,
with the example task package of the environment of the place."""

from pathlib import Path

from fractal_app_lite.application import check_name

PACKAGE = "example-tasks"
VERSION = "1.0.0"


def _task(name: str) -> dict:
    return {"package": PACKAGE, "name": name, "version": VERSION}


def workflow(raw: str) -> dict:
    images = {"from": [{"step": "convert", "output": "image"}]}
    return {
        "scans": [
            {
                "id": "convert_init",
                "task": _task("convert_init"),
                "parameters": {"raw_path": raw, "plate_name": "plate"},
            }
        ],
        "steps": [
            {
                "id": "convert",
                "name": "Convert",
                "task": _task("convert_compute"),
                "parameters": {},
                "primary": {"from": [{"scan": "convert_init", "output": "unit"}]},
            },
            {
                "id": "segment",
                "name": "Segment nuclei",
                "task": _task("segment"),
                "parameters": {"label_name": "nuclei", "threshold": 0.5},
                "primary": images,
            },
            {
                "id": "measure",
                "name": "Measure",
                "task": _task("measure"),
                "parameters": {"table_name": "nuclei"},
                "primary": images,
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
            {
                "id": "well_table",
                "name": "Well table",
                "task": _task("well_table"),
                "parameters": {"table_name": "well"},
                "primary": {"from": [{"scan": "convert_init", "output": "well"}]},
                "secondary": {
                    "tables": {
                        "related": [
                            {
                                "type": "descendant_of",
                                "from": [{"step": "measure", "output": "table"}],
                            }
                        ]
                    }
                },
            },
        ],
    }


def create(
    application, name: str = "demo", rows: str = "ABC", columns: int = 4, fields: int = 2
) -> str:
    """Create the demo dataset, and return its name. The name is checked before the
    first write: the folder of the demo holds it."""
    check_name(name)
    names = {record.name for record in application.store.datasets()}
    unique, number = name, 1
    while unique in names:
        number += 1
        unique = f"{name}-{number}"
    folder = Path(application.home) / "demo" / unique
    raw = folder / "raw"
    application.runner.command([PACKAGE, "make-raw", str(raw), rows, str(columns), str(fields)])
    application.register_command(PACKAGE)
    application.register_dataset(unique, str(folder / "data"))
    application.write_workflow(unique, workflow(str(raw)))
    return unique
