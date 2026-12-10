"""The task packages of the application: a manifest is registered, replaced and
removed, and the application says where each package runs. The application installs
nothing. The runner is of the test: it starts no process."""

import pytest
from fractal_app_lite.application import Application, Busy, Refused
from fractal_hash import DATASET_HASH
from fractal_spec.models.sync.common import SyncResult


def manifest(package="segmenters", version="1.0.0", command="segmenters run", scan=None) -> dict:
    task = {
        "name": "segment",
        "command": command,
        "ome_zarr_version": "0.5",
        "parameters": {"type": "object", "properties": {}},
        "other_outputs": False,
        "primary": {"name": "image", "accepts": {"type": "image"}},
    }
    scans = []
    if scan is not None:
        scans = [
            {
                "name": "find",
                "command": scan,
                "ome_zarr_version": "0.5",
                "parameters": {},
                "other_outputs": False,
            }
        ]
    return {"package": package, "version": version, "tasks": [task], "scan_tasks": scans}


def workflow(package="segmenters", version="1.0.0") -> dict:
    step = {
        "id": "segment",
        "name": "Segment",
        "task": {"package": package, "name": "segment", "version": version},
        "parameters": {},
        "primary": {"from": [{"dataset": True}]},
    }
    return {"scans": [], "steps": [step]}


class Runner:
    """A runner with one default environment, and one for the package ``converter``.
    It is also the environments and the desktop of the application."""

    def __init__(self):
        self.commands = {"/envs/tasks/bin": {"segmenters", "other-tasks"}}
        self.environments = {"converter": "/envs/converter/bin"}
        self.gone: set[str] = set()  # the folders that do not exist

    def _bin(self, package) -> str:
        return self.environments.get(package, "/envs/tasks/bin")

    def folders(self, path=None, hidden=False) -> dict:
        return {"exists": True, "folder": True, "dataset": False, "entries": 0, "error": None}

    def system_task(self, dataset, name, document) -> str:
        root = {"path": ".", "type": "collection", "name": dataset.name, "hash": DATASET_HASH}
        return SyncResult(
            records=[root], jobs=[], scans=[], missing=[], unlisted=[]
        ).model_dump_json()

    def refuses(self, command, task=None) -> str | None:
        folder = self._bin(task.package if task is not None else None)
        first = command.split()[0] if command.split() else ""
        if folder not in self.gone and first in self.commands.get(folder, set()):
            return None
        return f"{first!r} is not a command of the environment {folder}"

    reloadable = False  # the environments are of the test: no map to read again

    def status(self, packages=()) -> dict:
        def place(folder):
            return {"bin": folder, "exists": folder not in self.gone}

        return {
            "default": place("/envs/tasks/bin"),
            "packages": [
                {
                    "package": package,
                    "version": version,
                    "source": "package" if package in self.environments else "default",
                }
                | place(self._bin(package))
                for package, version in packages
            ],
            "found": [
                {"name": "converter", "command": "converter", "environment": "own"}
                | place("/envs/converter/bin"),
                {"name": "planned", "command": None, "environment": "own"}
                | place("/envs/planned/bin"),
                {"name": "other-tasks", "command": "other-tasks", "environment": "default"}
                | place("/envs/tasks/bin"),
                {"name": "segmenters", "command": "segmenters", "environment": "default"}
                | place("/envs/tasks/bin"),
                # The command of a package that is registered with another name.
                {"name": "seg-cli", "command": "seg-cli", "environment": "default"}
                | place("/envs/tasks/bin"),
            ],
        }


@pytest.fixture
def app(tmp_path):
    runner = Runner()
    return Application(tmp_path / "home", runner, environments=runner, desktop=runner)


def project(app, tmp_path, name, flow=None):
    app.register_dataset(name, str(tmp_path / name), workflow=flow)


def test_a_manifest_names_only_commands_of_its_environment(app):
    app.register_manifest(manifest())
    assert app.store.packages() == {("segmenters", "1.0.0")}
    with pytest.raises(Refused, match="the task segment: 'rm' is not a command"):
        app.register_manifest(manifest("bad", command="rm -rf /"))
    # The command of a scan task is started for a probe: it is checked as well.
    with pytest.raises(Refused, match="the task find: 'curl' is not a command"):
        app.register_manifest(manifest("bad", scan="curl example.org"))
    app.register_manifest(manifest("good", scan="segmenters find"))
    assert app.store.packages() == {("segmenters", "1.0.0"), ("good", "1.0.0")}


def test_a_package_that_no_project_uses_is_removed(app, tmp_path):
    app.register_manifest(manifest())
    app.register_manifest(manifest(version="2.0.0"))
    project(app, tmp_path, "screen", workflow("segmenters", "2.0.0"))
    assert app.users_of("segmenters", "1.0.0") == []
    assert app.unregister_package("segmenters", "1.0.0") == {
        "package": "segmenters",
        "version": "1.0.0",
        "used_by": [],
    }
    assert app.store.packages() == {("segmenters", "2.0.0")}
    with pytest.raises(KeyError, match=r"no registered task package segmenters 1\.0\.0"):
        app.unregister_package("segmenters", "1.0.0")
    with pytest.raises(KeyError):
        app.unregister_package("nothing", "1")


def test_a_package_that_a_project_uses_is_removed_only_with_force(app, tmp_path):
    app.register_manifest(manifest())
    project(app, tmp_path, "screen", workflow())
    project(app, tmp_path, "second", workflow())
    project(app, tmp_path, "empty")
    assert app.users_of("segmenters", "1.0.0") == ["screen", "second"]
    with pytest.raises(Refused, match="the workflow of the project screen names") as refused:
        app.unregister_package("segmenters", "1.0.0")
    assert len(refused.value.reasons) == 2
    assert app.store.packages() == {("segmenters", "1.0.0")}

    found = app.unregister_package("segmenters", "1.0.0", force=True)
    assert found["used_by"] == ["screen", "second"]
    assert app.store.packages() == set()
    # The next run request of such a project says what is missing.
    assert any("segmenters" in reason for reason in app.check("screen"))


def test_no_change_of_a_package_while_a_project_that_uses_it_is_busy(app, tmp_path):
    app.register_manifest(manifest())
    project(app, tmp_path, "screen", workflow())
    project(app, tmp_path, "other")
    app._take("screen", "a run")
    with pytest.raises(
        Busy, match=r"cannot remove the task package segmenters 1\.0\.0: the project screen"
    ):
        app.unregister_package("segmenters", "1.0.0", force=True)
    # The same manifest again changes nothing, and is not refused. Another one is.
    app.register_manifest(manifest())
    with pytest.raises(Busy, match=r"cannot replace the task package segmenters 1\.0\.0"):
        app.register_manifest(manifest(scan="segmenters find"))
    # Another version is another package, and a project that does not use it is free.
    app.register_manifest(manifest(version="2.0.0"))
    app._release("screen")
    app._take("other", "a scan")
    app.register_manifest(manifest(scan="segmenters find"))
    assert app.unregister_package("segmenters", "1.0.0", force=True)["used_by"] == ["screen"]


def test_the_status_of_the_packages(app, tmp_path):
    app.register_manifest(manifest())
    app.runner.commands["/envs/converter/bin"] = {"converter"}
    app.register_manifest(
        manifest("converter", "0.3.0", command="converter run", scan="converter init")
    )
    project(app, tmp_path, "screen", workflow())
    app.change_project("screen", title="Screen 12")
    project(app, tmp_path, "old", workflow("legacy", "0.1"))

    status = app.packages_status()
    assert status["default"] == {"bin": "/envs/tasks/bin", "exists": True}
    assert status["reload"] is False  # the runner is not one that the application made
    by_name = {one["package"]: one for one in status["packages"]}
    assert list(by_name) == ["converter", "segmenters"]
    assert by_name["segmenters"] == {
        "package": "segmenters",
        "version": "1.0.0",
        "tasks": 1,
        "scan_tasks": 0,
        "environment": {
            "bin": "/envs/tasks/bin",
            "source": "default",
            "exists": True,
            "state": "ok",
        },
        "commands": ["segmenters"],
        "problems": [],
        "used_by": [{"dataset": "screen", "title": "Screen 12"}],
    }
    assert by_name["converter"]["environment"]["source"] == "package"
    assert (by_name["converter"]["tasks"], by_name["converter"]["scan_tasks"]) == (1, 1)
    assert by_name["converter"]["used_by"] == []
    # A command that prints a manifest, and no registered package is of it. An
    # environment with no command is not listed, and so for the command that starts
    # the tasks of a package with another name.
    assert [one["name"] for one in status["found"]] == ["other-tasks", "seg-cli"]
    app.runner.commands["/envs/tasks/bin"].add("seg-cli")
    app.register_manifest(manifest("renamed", command="seg-cli run"))
    found = app.packages_status()["found"]
    assert [(one["name"], one["environment"]) for one in found] == [("other-tasks", "default")]
    # A package that a workflow names and that is not registered.
    assert status["missing"] == [
        {"package": "legacy", "version": "0.1", "used_by": [{"dataset": "old", "title": "old"}]}
    ]


def test_the_status_says_what_is_wrong_with_an_environment(app):
    app.register_manifest(manifest())
    app.runner.commands["/envs/converter/bin"] = {"converter"}
    app.register_manifest(
        manifest("converter", "0.3.0", command="converter run", scan="converter init")
    )
    # The command is gone from the environment: the package is broken.
    app.runner.commands["/envs/converter/bin"] = set()
    # The default environment is gone: the package has none.
    app.runner.gone.add("/envs/tasks/bin")
    by_name = {one["package"]: one for one in app.packages_status()["packages"]}
    assert by_name["converter"]["environment"]["state"] == "broken"
    assert by_name["converter"]["problems"] == [
        "converter is not a command of the environment /envs/converter/bin: "
        "2 of its tasks cannot start"
    ]
    assert by_name["segmenters"]["environment"] == {
        "bin": "/envs/tasks/bin",
        "source": "default",
        "exists": False,
        "state": "missing",
    }
    assert by_name["segmenters"]["problems"] == ["the environment /envs/tasks/bin does not exist"]
    with pytest.raises(Refused, match="did not choose the environments"):
        app.reload_environments()


def test_a_run_uses_the_workflow_that_it_checked(app, tmp_path, monkeypatch):
    """A request writes the workflow between the check of a run request and its
    take: the run checks the workflow that it reads after the take, and starts with
    none that it did not check."""
    app.register_manifest(manifest())
    project(app, tmp_path, "screen", workflow())
    assert app.check("screen") == []
    take = app._take

    def take_and_write(dataset, what):
        take(dataset, what)
        app.store.write_workflow(dataset, workflow("legacy", "0.1"))

    monkeypatch.setattr(app, "_take", take_and_write)
    with pytest.raises(Refused, match="legacy"):
        app.start_run("screen")
    assert app.store.runs("screen") == []
    assert app.busy("screen") is None  # the refused request left the dataset free
