"""The demo projects: each one writes its raw data in the folder of the application,
registers the task packages it needs, and starts a project with its workflow.

- ``cardiomyocytes``: a small plate made from a real image of nuclei, converted,
  segmented and measured by the real tasks (cellvoyager-converter and
  basic-analysis-tasks).
- ``engine``: synthetic blobs and the example task package, the running example of
  the specification: for a test of the engine, not for people. The default of the
  API, so a test or an agent that asks for "the demo" gets the small and quick one.
"""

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


CONVERTER = {"package": "cellvoyager-converter", "version": "0.1.0"}
ANALYSIS = {"package": "basic-analysis-tasks", "version": "0.1.0"}


def cardiomyocytes_workflow(acquisition: str, conditions: str) -> dict:
    """Convert, segment the nuclei, measure them, and join the tables of the plate."""
    images = {"from": [{"step": "convert", "output": "image"}]}
    return {
        "scans": [
            {
                "id": "convert_init",
                "task": {**CONVERTER, "name": "convert_cellvoyager_init"},
                "parameters": {
                    "acquisition_path": acquisition,
                    "plate_name": "plate",
                    "condition_table_path": conditions,
                },
            }
        ],
        "steps": [
            {
                "id": "convert",
                "name": "Convert",
                "task": {**CONVERTER, "name": "convert_cellvoyager_compute"},
                "parameters": {"levels": 3},
                "primary": {"from": [{"scan": "convert_init", "output": "unit"}]},
            },
            {
                "id": "segment",
                "name": "Segment nuclei",
                "task": {**ANALYSIS, "name": "threshold_segmentation"},
                "parameters": {"label_name": "nuclei", "channel": {"label": "DAPI"}},
                "primary": images,
            },
            {
                "id": "measure",
                "name": "Measure",
                "task": {**ANALYSIS, "name": "measure_features"},
                "parameters": {"table_name": "nuclei_features"},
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
                "id": "plate_table",
                "name": "Plate table",
                "task": {**ANALYSIS, "name": "plate_table"},
                "parameters": {"table_name": "nuclei_plate"},
                "primary": {"from": [{"scan": "convert_init", "output": "plate"}]},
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


# What the page offers, in its order. ``name`` is the name of the dataset it creates.
CATALOGUE = [
    {
        "id": "cardiomyocytes",
        "name": "cardiomyocytes",
        "title": "Nuclei of cardiomyocytes",
        "description": "A plate of 8 wells, 4 fields each, made from a real DAPI image "
        "of hiPSC-derived cardiomyocytes. A compound takes away nuclei as its dose grows. "
        "The workflow converts the CellVoyager acquisition, segments the nuclei, measures "
        "them, and joins the tables of the plate.",
        "packages": [CONVERTER["package"], ANALYSIS["package"]],
    },
    {
        "id": "engine",
        "name": "demo",
        "title": "Engine test",
        "description": "Synthetic blobs on a plate of 12 wells, with the example task "
        "package: a quick test of the engine, not an analysis.",
        "packages": [PACKAGE],
    },
]


def _unique(application, name: str) -> str:
    check_name(name)
    names = {record.name for record in application.store.datasets()}
    unique, number = name, 1
    while unique in names:
        number += 1
        unique = f"{name}-{number}"
    return unique


def create(
    application,
    name: str = "demo",
    rows: str = "ABC",
    columns: int = 4,
    fields: int = 2,
    project: str = "engine",
) -> str:
    """Create a demo project, and return the name of its dataset. The name is checked
    before the first write: the folder of the demo holds it. ``rows``, ``columns`` and
    ``fields`` are the plate of the engine test; the cardiomyocytes have their own."""
    if project == "cardiomyocytes":
        return _cardiomyocytes(application, name)
    if project != "engine":
        raise ValueError(f"no demo project {project!r}")
    unique = _unique(application, name)
    folder = Path(application.home) / "demo" / unique
    raw = folder / "raw"
    application.runner.command([PACKAGE, "make-raw", str(raw), rows, str(columns), str(fields)])
    application.register_command(PACKAGE)
    application.register_dataset(unique, str(folder / "data"))
    application.write_workflow(unique, workflow(str(raw)))
    return unique


def _cardiomyocytes(application, name: str) -> str:
    entry = CATALOGUE[0]
    unique = _unique(application, name)
    folder = Path(application.home) / "demo" / unique
    raw = folder / "raw"
    command = CONVERTER["package"]
    application.runner.command([command, "make-sample", str(raw), "BC", "4", "4"])
    for package in entry["packages"]:
        application.register_command(package)
    application.register_dataset(
        unique,
        str(folder / "data"),
        title=entry["title"] if unique == entry["name"] else f"{entry['title']} ({unique})",
        description=entry["description"],
    )
    application.write_workflow(
        unique,
        cardiomyocytes_workflow(str(raw / "acquisition"), str(raw / "conditions.csv")),
    )
    return unique
