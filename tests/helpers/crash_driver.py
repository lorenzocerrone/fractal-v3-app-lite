"""The part of the application in ``tests/test_crash.py``: a process that tells the
story with real processes, from the step that the file ``progress`` names, and that
the test kills. ``python crash_driver.py <home> <bin>``.

A step can fail: a process of the disk side killed itself. The user sends it again.
"""

import sys
from pathlib import Path

from fractal_app_lite import Application
from fractal_runner_local import LocalRunner
from stories import STEPS, not_busy


def main() -> None:
    home, bin_ = Path(sys.argv[1]), sys.argv[2]
    progress = home.parent / "progress"
    application = Application(home, LocalRunner(home / "work", bin_, kill_after=2.0))
    step = int(progress.read_text()) if progress.exists() else 0
    while step < len(STEPS):
        for attempt in range(5):
            not_busy(application)
            try:
                STEPS[step][1](application)
                break
            except Exception as problem:
                print(f"{STEPS[step][0]}, try {attempt + 1}: {problem}", file=sys.stderr)
        else:
            sys.exit(f"the step {STEPS[step][0]} failed five times")
        step += 1
        temporary = progress.with_name("progress.tmp")
        temporary.write_text(str(step))
        temporary.replace(progress)


if __name__ == "__main__":
    main()
