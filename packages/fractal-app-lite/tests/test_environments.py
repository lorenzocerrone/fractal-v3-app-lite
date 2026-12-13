"""The environment of each task package is a map of the application, which the runner
reads: the application installs none yet. Every file is below ``tmp_path``."""

import json

import pytest
from fractal_app_lite.environments import task_environments
from fractal_app_lite.errors import Refused


def _bin(folder, *names):
    folder.mkdir(parents=True)
    for name in names:
        (folder / name).write_text("")
    return folder


def _installed(env, name, needs, scripts):
    """A distribution of an environment with its commands, as an installer writes it."""
    info = env / "lib" / "python3.13" / "site-packages" / f"{name}-1.0.dist-info"
    info.mkdir(parents=True)
    lines = ["Metadata-Version: 2.4", f"Name: {name}", "Version: 1.0"]
    lines += [f"Requires-Dist: {one}" for one in needs]
    (info / "METADATA").write_text("\n".join(lines) + "\n")
    points = ["[console_scripts]", *(f"{one} = module:main" for one in scripts)]
    (info / "entry_points.txt").write_text("\n".join(points) + "\n")


def test_the_variable_names_the_environment_of_each_package(tmp_path, monkeypatch):
    monkeypatch.setenv("FRACTAL_LITE_TASK_ENVS", json.dumps({"converter": str(tmp_path / "c")}))
    assert task_environments(tmp_path / "bin") == {"converter": tmp_path / "c"}
    for bad in ("[1]", "{", '"text"'):
        monkeypatch.setenv("FRACTAL_LITE_TASK_ENVS", bad)
        with pytest.raises(Refused, match="FRACTAL_LITE_TASK_ENVS"):
            task_environments(tmp_path / "bin")


def test_an_environment_beside_the_default_one_is_of_the_package_of_its_name(tmp_path, monkeypatch):
    monkeypatch.delenv("FRACTAL_LITE_TASK_ENVS", raising=False)
    monkeypatch.delenv("FRACTAL_LITE_TASKS_BIN", raising=False)
    envs = tmp_path / ".pixi" / "envs"
    default = _bin(envs / "tasks" / "bin", "fractal-harness", "tasks")
    converter = _bin(envs / "converter" / "bin", "converter")
    _installed(envs / "converter", "converter", ["fractal-task-lib"], ["converter"])
    _bin(envs / "dev" / "bin", "converter", "python")  # no command with its own name
    # A tool with a command of its own name, and no task library: not a task package.
    _bin(envs / "mcp" / "bin", "mcp")
    _installed(envs / "mcp", "mcp", ["pydantic"], ["mcp"])
    assert task_environments(default) == {"converter": converter}
    # A default environment that the user names is the only one, unless the map is given.
    monkeypatch.setenv("FRACTAL_LITE_TASKS_BIN", str(default))
    assert task_environments(default) == {}
    assert task_environments(tmp_path / "elsewhere") == {}
