"""Where the tasks of each package run, for a person who manages the task packages:
the environments of the application read names of files and what the installer
wrote, and start nothing."""

import pytest
from fractal_app_lite.environments import LocalEnvironments, task_commands


def _bin(folder, *names):
    folder.mkdir(parents=True)
    for name in names:
        (folder / name).write_text("")
    return folder


def _installed(env, name, needs=(), scripts=(), other=()):
    """A distribution of an environment, as an installer writes it."""
    info = env / "lib" / "python3.13" / "site-packages" / f"{name}-1.0.dist-info"
    info.mkdir(parents=True)
    lines = ["Metadata-Version: 2.4", f"Name: {name}", "Version: 1.0"]
    lines += [f"Requires-Dist: {one}" for one in needs]
    (info / "METADATA").write_text("\n".join(lines) + "\n\nA text with Requires-Dist: no.\n")
    if scripts or other:
        points = ["[console_scripts]", *(f"{one} = module:main" for one in scripts)]
        points += ["", "[gui_scripts]", *(f"{one} = module:window" for one in other)]
        (info / "entry_points.txt").write_text("\n".join(points) + "\n")


@pytest.fixture
def runner(tmp_path):
    env = tmp_path / "tasks"
    default = _bin(
        env / "bin", "python", "fractal-harness", "example-tasks", "my-converter", "tool", "window"
    )
    _installed(env, "example_tasks", ["fractal-task-lib", "numpy"], ["example-tasks"])
    # Another spelling of the name of the library, with a version; two commands, and
    # one of them is not in the folder ``bin``.
    _installed(env, "converter", ["Fractal_Task.Lib>=0.1"], ["my-converter", "gone"], ["window"])
    _installed(env, "tool", ["numpy"], ["tool"])  # no task library: no task package
    _installed(env, "fractal_task_lib", ["pydantic"])  # the library itself has no command
    _installed(env, "numpy")
    environments = LocalEnvironments(default)
    environments.set("converter", _bin(tmp_path / "converter" / "bin", "converter", "python"))
    environments.set(("segmenters", "2.0.0"), _bin(tmp_path / "seg2" / "bin", "other"))
    environments.set("planned", tmp_path / "planned" / "bin")  # not installed yet
    return environments


def test_the_environment_of_each_package(runner, tmp_path):
    pairs = [
        ("converter", "0.3.0"),
        ("segmenters", "2.0.0"),
        ("segmenters", "1.0.0"),
        ("planned", "1"),
    ]
    answer = runner.status(pairs)
    default = str(tmp_path / "tasks" / "bin")
    assert answer["default"] == {"bin": default, "exists": True}
    assert answer["packages"] == [
        {
            "package": "converter",
            "version": "0.3.0",
            "source": "package",
            "bin": str(tmp_path / "converter" / "bin"),
            "exists": True,
        },
        {
            "package": "segmenters",
            "version": "2.0.0",
            "source": "version",
            "bin": str(tmp_path / "seg2" / "bin"),
            "exists": True,
        },
        # No environment of its own: the default one.
        {
            "package": "segmenters",
            "version": "1.0.0",
            "source": "default",
            "bin": default,
            "exists": True,
        },
        {
            "package": "planned",
            "version": "1",
            "source": "package",
            "bin": str(tmp_path / "planned" / "bin"),
            "exists": False,
        },
    ]
    assert runner.status()["packages"] == []


def test_the_commands_that_print_a_manifest(runner, tmp_path):
    found = runner.status()["found"]
    assert [(one["name"], one["command"], one["environment"], one["exists"]) for one in found] == [
        # An environment of the map is of the package of its name.
        ("converter", "converter", "own", True),
        # It holds no command with its name, or it does not exist: no command to run.
        ("segmenters", None, "own", True),
        ("planned", None, "own", False),
        # In the default environment: the commands of each distribution that needs
        # the task library, and that the folder ``bin`` holds.
        ("example-tasks", "example-tasks", "default", True),
        ("my-converter", "my-converter", "default", True),
    ]
    assert found[0]["bin"] == str(tmp_path / "converter" / "bin")
    assert found[-1]["bin"] == str(tmp_path / "tasks" / "bin")


def test_the_task_commands_of_an_environment(runner, tmp_path):
    assert task_commands(tmp_path / "tasks" / "bin") == ["example-tasks", "my-converter"]
    assert task_commands(tmp_path / "converter" / "bin") == []  # nothing is installed there
    assert task_commands(tmp_path / "nothing" / "bin") == []


def test_a_default_environment_that_does_not_exist(tmp_path):
    answer = LocalEnvironments(tmp_path / "nothing" / "bin").status([("a", "1")])
    assert answer["default"]["exists"] is False
    assert answer["packages"][0]["exists"] is False and answer["found"] == []


def test_the_status_starts_nothing(runner, monkeypatch):
    def refuse(*_, **__):
        raise AssertionError("the status starts no program")

    monkeypatch.setattr("subprocess.Popen", refuse)
    monkeypatch.setattr("os.system", refuse)
    assert len(runner.status([("converter", "0.3.0")])["found"]) == 5


def test_the_runner_reads_the_map_and_a_reload_replaces_it(tmp_path):
    """The runner reads ``bin`` and ``bins``; a reload gives a new map in one step."""
    maps = [{"converter": tmp_path / "c1"}, {("converter", "2"): tmp_path / "c2"}]
    environments = LocalEnvironments(tmp_path / "tasks", maps[0], lambda: maps[1])
    assert environments.bin("converter", "1") == tmp_path / "c1"
    assert environments.bin("other", "1") is None
    assert environments.bins() == [tmp_path / "c1"] and environments.reloadable
    environments.reload()
    assert environments.bin("converter", "1") is None
    assert environments.bin("converter", "2") == tmp_path / "c2"
    with pytest.raises(Exception, match="cannot read them again"):
        LocalEnvironments(tmp_path / "tasks").reload()
