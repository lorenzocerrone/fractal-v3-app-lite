"""The local place: programs and files of this machine, as the runner and the parts
of the application beside it reach them. Every file is below ``tmp_path``."""

import os
import signal
import sys
import time

import pytest
from fractal_runner_local import LocalPlace, started_at


@pytest.fixture
def place():
    return LocalPlace(kill_after=2)


def program(folder, name, body):
    script = folder / name
    script.write_text(f"#!{sys.executable}\nimport os, sys, time\n{body}\n")
    script.chmod(0o755)
    return script


def test_a_program_to_its_end(place, tmp_path):
    program(tmp_path, "both", "print('out'); print('err', file=sys.stderr); sys.exit(3)")
    assert place.run([str(tmp_path / "both")], None, 10) == (3, "out\n", "err\n")
    # The folder that the caller names is first on the path of the program.
    program(tmp_path, "where", "print(os.environ['PATH'].split(os.pathsep)[0])")
    assert place.run([str(tmp_path / "where")], tmp_path, 10)[1] == f"{tmp_path}\n"
    with pytest.raises(OSError):
        place.run([str(tmp_path / "absent")], None, 10)


def test_a_time_limit_ends_the_whole_group(place, tmp_path):
    # The program starts a child that would outlive it, and writes its id.
    child = tmp_path / "child"
    program(
        tmp_path,
        "slow",
        f"import subprocess\np = subprocess.Popen(['sleep', '60'])\n"
        f"open({str(child)!r}, 'w').write(str(p.pid))\ntime.sleep(60)",
    )
    began = time.monotonic()
    with pytest.raises(TimeoutError):
        place.run([str(tmp_path / "slow")], None, 1)
    assert time.monotonic() - began < 10
    assert started_at(int(child.read_text())) is None


def test_a_program_that_runs_on_its_own(place, tmp_path):
    # Python holds back what a program prints to a file, until the program ends or
    # the buffer is full: this program sends its output at once.
    program(
        tmp_path,
        "talks",
        "print('out', flush=True); print('err', file=sys.stderr); time.sleep(60)",
    )
    log = tmp_path / "talks.log"
    process = place.start([str(tmp_path / "talks")], None, log)
    try:
        assert os.getpgid(process.pid) == process.pid  # its own group
        for _ in range(200):
            if "out" in log.read_text() and "err" in log.read_text():
                break
            time.sleep(0.02)
        assert sorted(log.read_text().split()) == ["err", "out"]
        assert place.signal_group(process.pid, 0)
        assert place.started_at(process.pid) is not None
    finally:
        place.end_group(process.pid, process)
    assert process.returncode == -signal.SIGTERM
    assert not place.signal_group(process.pid, 0)
    # Without its output, the log holds only what it printed to its error output.
    quiet = tmp_path / "quiet.log"
    place.start([str(tmp_path / "talks")], None, quiet, output=False)
    for _ in range(200):
        if quiet.exists() and "err" in quiet.read_text():
            break
        time.sleep(0.02)
    assert quiet.read_text().split() == ["err"]


def test_a_group_that_ignores_the_request_is_killed(place, tmp_path):
    program(
        tmp_path,
        "stubborn",
        "import signal\nsignal.signal(signal.SIGTERM, signal.SIG_IGN)\n"
        "print('deaf', file=sys.stderr)\ntime.sleep(60)",
    )
    log = tmp_path / "log"
    process = place.start([str(tmp_path / "stubborn")], None, log)
    # The program says when it ignores the request: one that comes before ends it,
    # and a new program can take longer to start than a fixed wait.
    for _ in range(500):
        if "deaf" in log.read_text():
            break
        time.sleep(0.02)
    assert "deaf" in log.read_text()
    began = time.monotonic()
    place.end_group(process.pid, process)
    assert process.returncode == -signal.SIGKILL
    assert 1.5 < time.monotonic() - began < 10


def test_the_files_of_the_work_folders(place, tmp_path):
    folder = tmp_path / "a" / "b"
    place.mkdir(folder)
    place.mkdir(folder)  # again: nothing
    assert place.is_dir(folder) and not place.is_file(folder)
    file = folder / "x.json"
    assert not place.exists(file) and place.size(file) == 0
    place.write_text(file, "0123456789")
    assert place.read_text(file) == "0123456789" and place.size(file) == 10
    assert not (folder / "x.json.tmp").exists()  # written through a rename
    assert place.read_part(file, 3, 4) == b"3456" and place.read_part(file, 8, 10) == b"89"
    (folder / "bad").write_bytes(b"a\xffb")
    assert place.read_text(folder / "bad") == "a�b"
    assert place.glob(tmp_path, "a/*/x.*") == [file]
    place.unlink(file)
    place.unlink(file)  # again: nothing
    assert not place.exists(file)
    assert place.forward(4321) == 4321
