"""The boundaries of the package table in README.md: each package imports only
what its pyproject declares, and never what the table below forbids."""

import ast
import sys
import tomllib
from pathlib import Path

import pytest

PACKAGES = Path(__file__).resolve().parent.parent / "packages"
# The Python packages: a folder with a pyproject. `fractal-roi-viewer` is a page (npm),
# with no Python and no row here.
MODULE_OF = {
    path.name: path.name.replace("-", "_")
    for path in PACKAGES.iterdir()
    if (path / "pyproject.toml").is_file()
}
DIST_OF = {module: dist for dist, module in MODULE_OF.items()} | {
    "fractal_spec": "fractal-spec",
    "skimage": "scikit-image",
}

# Where the dataset is, and the part of the server. Neither side imports the other.
DISK_SIDE = {
    "fractal-disk",
    "fractal-harness",
    "fractal-system-tasks",
    "fractal-task-lib",
    "example-tasks",
    "basic-analysis-tasks",
    "cellvoyager-converter",
}
# A task package imports the task library, and no other task package.
TASK_PACKAGES = {"example-tasks", "basic-analysis-tasks", "cellvoyager-converter"}
APP_SIDE = {"fractal-engine", "fractal-runner-local", "fractal-app-lite"}
FORBIDDEN = {
    "fractal-hash": DISK_SIDE | APP_SIDE | {"fractal-predictor"},
    "fractal-predictor": DISK_SIDE | APP_SIDE,
    "fractal-engine": DISK_SIDE | {"fractal-runner-local", "fractal-app-lite", "fastapi"},
    "fractal-runner-local": DISK_SIDE | {"fractal-engine", "fractal-app-lite"},
    "fractal-app-lite": DISK_SIDE,
    "fractal-disk": APP_SIDE | {"fractal-predictor", "fractal-harness", "fractal-system-tasks"},
    "fractal-harness": APP_SIDE | {"fractal-predictor", "fractal-system-tasks", "example-tasks"},
    "fractal-system-tasks": APP_SIDE | {"fractal-predictor", "fractal-harness", "example-tasks"},
    "fractal-task-lib": APP_SIDE | {"fractal-harness", "fractal-system-tasks", "example-tasks"},
    "example-tasks": APP_SIDE | {"fractal-harness", "fractal-system-tasks"},
    "basic-analysis-tasks": APP_SIDE
    | {"fractal-harness", "fractal-system-tasks"}
    | (TASK_PACKAGES - {"basic-analysis-tasks"}),
    "cellvoyager-converter": APP_SIDE
    | {"fractal-harness", "fractal-system-tasks"}
    | (TASK_PACKAGES - {"cellvoyager-converter"}),
}


def imports(package: str) -> set[str]:
    """The top-level name of each module that the source of the package imports."""
    found = set()
    for file in (PACKAGES / package / "src").rglob("*.py"):
        for node in ast.walk(ast.parse(file.read_text())):
            if isinstance(node, ast.Import):
                found |= {alias.name.split(".")[0] for alias in node.names}
            elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
                found.add(node.module.split(".")[0])
    return found - {MODULE_OF[package]}


def declared(package: str) -> set[str]:
    project = tomllib.loads((PACKAGES / package / "pyproject.toml").read_text())["project"]
    names = set()
    for dependency in project["dependencies"]:
        for end in "[<>=! ;":
            dependency = dependency.split(end)[0]
        names.add(dependency.lower())
    return names


def test_every_package_has_a_row():
    assert set(FORBIDDEN) == set(MODULE_OF)


@pytest.mark.parametrize("package", sorted(MODULE_OF))
def test_imports(package):
    used = imports(package)
    dists = {DIST_OF.get(module, module.replace("_", "-").lower()) for module in used}
    dists -= set(sys.stdlib_module_names)
    assert not dists & FORBIDDEN[package], f"{package} imports what it must not"
    assert dists <= declared(package), f"{package} imports what it does not declare"


def test_e7_the_local_runner_has_each_method_of_the_protocol():
    """E7 of docs/bugs.md: the protocol names what the engine and the server call on
    a runner, and the local runner takes the same arguments."""
    import inspect

    from fractal_engine import Runner
    from fractal_runner_local import LocalRunner

    names = [
        name
        for name, value in vars(Runner).items()
        if inspect.isfunction(value) and not name.startswith("_")
    ]
    assert names == [
        "run",
        "system_task",
        "state",
        "cancel",
        "log",
        "log_part",
        "command",
        "refuses",
    ]
    for name in names:
        wanted = list(inspect.signature(getattr(Runner, name)).parameters)
        given = list(inspect.signature(getattr(LocalRunner, name)).parameters)
        assert given[: len(wanted)] == wanted, name


def test_the_runner_runs_jobs_and_nothing_else():
    """The application and the server share the runner (docs/roadmap.md, phase 4,
    item 3). What only the application needs is in parts of the application beside
    it, and the runner names none of them: the environments that the application
    writes, the data service, napari and the folders of the place."""
    import inspect

    from fractal_runner_local import LocalRunner

    public = {
        name
        for name, value in vars(LocalRunner).items()
        if inspect.isfunction(value) and not name.startswith("_")
    }
    assert public == {
        "work",
        "bin_of",
        "bin_with",
        "is_command",
        "refuses",
        "command",
        "job_folder",
        "result_file",
        "state",
        "cancel",
        "run",
        "log_part",
        "log",
        "system_task",
    }, "a new method of the runner: is it of the jobs, or of the application only?"
