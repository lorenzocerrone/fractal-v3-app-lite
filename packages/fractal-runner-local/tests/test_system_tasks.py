"""docs/runner.md: for one dataset, a system task starts only after each earlier
system task of that dataset has ended, also when two threads start them."""

import sys
import threading

from fractal_runner_local import LocalRunner
from fractal_spec.models.node.db import DatasetRecord

# A system task that writes when it starts and when it ends, and waits between.
SCRIPT = """#!{python}
import sys, time
name, result, work = sys.argv[1], sys.argv[3], sys.argv[4]
with open(work + "/../times.txt", "a") as times:
    times.write(f"start {{time.monotonic()}}\\n")
time.sleep(0.3)
with open(work + "/../times.txt", "a") as times:
    times.write(f"end {{time.monotonic()}}\\n")
open(result, "w").write('{{"name": "' + name + '"}}')
"""


def test_two_system_tasks_of_one_dataset_never_run_at_the_same_time(tmp_path):
    bin_ = tmp_path / "bin"
    bin_.mkdir()
    script = bin_ / "fractal-system-task"
    script.write_text(SCRIPT.format(python=sys.executable))
    script.chmod(0o755)
    runner = LocalRunner(tmp_path / "work", bin_)
    dataset = DatasetRecord(name="screen", folder=str(tmp_path / "data"), ome_zarr_version="0.5")
    answers = []
    threads = [
        threading.Thread(
            target=lambda: answers.append(runner.system_task(dataset, "apply", dataset))
        )
        for _ in range(3)
    ]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert answers == ['{"name": "apply"}'] * 3
    lines = (tmp_path / "work" / "times.txt").read_text().split()
    # start, end, start, end, ...: no system task starts before the last one ended.
    assert lines[0::2] == ["start", "end"] * 3
    times = [float(value) for value in lines[1::2]]
    assert times == sorted(times)
