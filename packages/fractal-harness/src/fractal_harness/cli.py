"""``fractal-harness <file of the job> <work folder>``.

The harness prints the error text of a failed job last on its error output, and
ends with the code 1. With other arguments it prints how to call it and ends with the
code 2.

``FRACTAL_TASK_TIME_LIMIT`` is the time limit of the task in seconds. With no such
variable a task has no limit.
"""

import json
import os
import sys
import traceback
from pathlib import Path

from fractal_disk.changes import read_job

from fractal_harness import JobFailed, run_job

TIME_LIMIT = "FRACTAL_TASK_TIME_LIMIT"


def time_limit() -> float | None:
    """The time limit of a task in seconds, from the environment. No variable, or an
    empty one, is no limit."""
    text = os.environ.get(TIME_LIMIT, "").strip()
    if not text:
        return None
    try:
        limit = float(text)
    except ValueError:
        limit = 0.0
    if not limit > 0:
        raise JobFailed(f"{TIME_LIMIT} is {text!r}, and not a number of seconds above 0")
    return limit


def main() -> None:
    if len(sys.argv) != 3:
        print("usage: fractal-harness <file of the job> <work folder>", file=sys.stderr)
        sys.exit(2)
    job_file, work = sys.argv[1:3]
    try:
        run_job(read_job(json.loads(Path(job_file).read_text())), work, time_limit())
    except JobFailed as error:
        print(error, file=sys.stderr)
        sys.exit(1)
    except Exception as error:  # a failure of the harness: the short text is last too
        traceback.print_exc()
        print(f"the harness failed: {type(error).__name__}: {error}", file=sys.stderr)
        sys.exit(1)
