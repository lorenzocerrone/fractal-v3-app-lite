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
    "PIL": "pillow",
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
    "image-processing-tasks",
    "cellpose-tasks",
}
# A task package imports the task library, and no other task package.
TASK_PACKAGES = {
    "example-tasks",
    "basic-analysis-tasks",
    "cellvoyager-converter",
    "image-processing-tasks",
    "cellpose-tasks",
}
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
    "image-processing-tasks": APP_SIDE
    | {"fractal-harness", "fractal-system-tasks"}
    | (TASK_PACKAGES - {"image-processing-tasks"}),
    "cellpose-tasks": APP_SIDE
    | {"fractal-harness", "fractal-system-tasks"}
    | (TASK_PACKAGES - {"cellpose-tasks"}),
    # The MCP server speaks to the app through its HTTP API only.
    "fractal-mcp": DISK_SIDE | APP_SIDE | {"fractal-hash", "fractal-predictor", "fractal-spec"},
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


# What reaches the place: programs, signals and files. The runner and the parts of the
# application beside it reach the place only through a ``Place`` (docs/roadmap.md, phase
# 4, item 3, step 2), so that a place of SSH needs no change to them.
THROUGH_THE_PLACE = [
    PACKAGES / "fractal-runner-local/src/fractal_runner_local/__init__.py",
    PACKAGES / "fractal-app-lite/src/fractal_app_lite/files.py",
    PACKAGES / "fractal-app-lite/src/fractal_app_lite/desktop.py",
    PACKAGES / "fractal-app-lite/src/fractal_app_lite/environments.py",
]
# The configuration of the application on its own machine, not the place: which
# environments the variables and the pixi folders name.
OF_THE_APPLICATION = {"task_environments"}
CALLS = {
    "Popen",
    "run",
    "call",
    "check_output",
    "kill",
    "killpg",
    "system",
    "open",
    "read_text",
    "read_bytes",
    "write_text",
    "write_bytes",
    "mkdir",
    "unlink",
    "rename",
    "replace",
    "stat",
    "exists",
    "is_file",
    "is_dir",
    "iterdir",
    "glob",
    "rglob",
    "scandir",
}


def _is_place(node: ast.expr) -> bool:
    """``place``, ``self.place``, or a name of the runner that is one."""
    if isinstance(node, ast.Name):
        return node.id == "place"
    return isinstance(node, ast.Attribute) and node.attr == "place"


def test_the_runner_and_the_parts_of_the_application_reach_the_place_through_it():
    found = []
    for file in THROUGH_THE_PLACE:
        tree = ast.parse(file.read_text())
        skipped = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.FunctionDef) and node.name in OF_THE_APPLICATION:
                skipped |= {id(inner) for inner in ast.walk(node)}
        for node in ast.walk(tree):
            if id(node) in skipped or not isinstance(node, ast.Call):
                continue
            function = node.func
            if isinstance(function, ast.Name) and function.id == "open":
                found.append(f"{file.name}:{node.lineno} open")
            elif isinstance(function, ast.Attribute) and function.attr in CALLS:
                # A process that the place started can be killed.
                started = isinstance(function.value, ast.Name) and function.value.id == "process"
                if not _is_place(function.value) and not (function.attr == "kill" and started):
                    found.append(f"{file.name}:{node.lineno} {function.attr}")
    assert found == []


def test_the_disk_side_reaches_a_version_through_its_layout():
    """Phase 4, item 1: the harness, the system tasks and the task library take the
    layout of the version that their input names, and no package names the module of
    one version, apart from the registry of the layouts."""
    found = []
    for file in PACKAGES.glob("*/src/**/*.py"):
        if file.name in ("layout.py", "v05.py") and file.parent.name == "fractal_disk":
            continue
        for node in ast.walk(ast.parse(file.read_text())):
            names = []
            if isinstance(node, ast.ImportFrom) and node.module:
                names = [node.module] + [f"{node.module}.{alias.name}" for alias in node.names]
            elif isinstance(node, ast.Import):
                names = [alias.name for alias in node.names]
            if any(name.endswith("v05") or ".v05." in name for name in names):
                found.append(f"{file.relative_to(PACKAGES)}:{node.lineno}")
    assert found == []
