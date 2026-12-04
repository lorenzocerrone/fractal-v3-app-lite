"""``fractal-harness <file of the job> <work folder>``.

The harness prints the error text of a failed job last on its error output, and
ends with an error.
"""

import json
import sys
import traceback
from pathlib import Path

from fractal_disk.changes import read_job

from fractal_harness import JobFailed, run_job


def main() -> None:
    job_file, work = sys.argv[1:3]
    try:
        run_job(read_job(json.loads(Path(job_file).read_text())), work)
    except JobFailed as error:
        print(error, file=sys.stderr)
        sys.exit(1)
    except Exception as error:  # a failure of the harness: the short text is last too
        traceback.print_exc()
        print(f"the harness failed: {type(error).__name__}: {error}", file=sys.stderr)
        sys.exit(1)
