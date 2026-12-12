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
from fractal_app_lite.errors import Refused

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


def entry(project: str) -> dict:
    """The entry of the catalogue with this id."""
    for one in CATALOGUE:
        if one["id"] == project:
            return one
    raise Refused(f"no demo project {project!r}")


def missing(application, project: str) -> list[str]:
    """The task packages of a demo project whose command no environment of the runner
    holds: the project cannot be created before they are installed."""
    runner = application.runner
    return [
        package
        for package in entry(project)["packages"]
        if not runner.place.is_file(runner.bin_with(package) / package)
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
    absent = missing(application, project)
    if absent:
        raise Refused(
            f"the demo project needs the task packages {' and '.join(absent)}: install "
            f"their environments with pixi install {' '.join(f'-e {a}' for a in absent)}"
        )
    if project == "cardiomyocytes":
        return _cardiomyocytes(application, name)
    unique = _unique(application, name)
    folder = Path(application.home) / "demo" / unique
    raw = folder / "raw"
    application.runner.command([PACKAGE, "make-raw", str(raw), rows, str(columns), str(fields)])
    application.register_command(PACKAGE)
    application.register_dataset(unique, str(folder / "data"))
    application.write_workflow(unique, workflow(str(raw)))
    return unique


def _cardiomyocytes(application, name: str) -> str:
    found = entry("cardiomyocytes")
    unique = _unique(application, name)
    folder = Path(application.home) / "demo" / unique
    raw = folder / "raw"
    # The packages first: a package that does not register leaves no raw data behind.
    for package in found["packages"]:
        application.register_command(package)
    command = CONVERTER["package"]
    try:
        application.runner.command([command, "make-sample", str(raw), "BC", "4", "4"])
    except Exception as error:
        raise Refused(f"the sample plate could not be written: {error}") from error
    application.register_dataset(
        unique,
        str(folder / "data"),
        title=found["title"] if unique == found["name"] else f"{found['title']} ({unique})",
        description=found["description"],
    )
    application.write_workflow(
        unique,
        cardiomyocytes_workflow(str(raw / "acquisition"), str(raw / "conditions.csv")),
    )
    return unique
