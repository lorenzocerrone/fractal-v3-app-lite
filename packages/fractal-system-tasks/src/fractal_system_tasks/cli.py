"""``fractal-system-task <name> <file of the input> <file of the result> [work folder]``.

The name is ``apply``, ``delete``, ``clear`` or ``sync``.

``fractal-system-task repair-ledger <dataset folder>`` is no system task of the
specification: it repairs a ledger that holds a line that is not a ledger line. It
moves each such line to ``fractal/ledger.rejected.jsonl`` and keeps the others.

A system task receives one JSON document and returns one. The apply also needs the
work folder, where the harness wrote the job results.

The command ends with 0, with 2 when the system task refuses its input before its
first write, and with 1 for each other error.
"""

import sys
from pathlib import Path

from fractal_disk import files
from fractal_disk.errors import Refused
from fractal_disk.ledger import REJECTED, repair_ledger
from fractal_spec.models.apply.common import ApplyInput
from fractal_spec.models.clear.common import ClearInput
from fractal_spec.models.delete.common import DeleteInput
from fractal_spec.models.sync.common import SyncInput

from fractal_system_tasks.apply import apply
from fractal_system_tasks.delete import clear, delete
from fractal_system_tasks.sync import sync

REFUSED = 2  # the exit code of a refusal: nothing changed
INPUT = {"apply": ApplyInput, "delete": DeleteInput, "clear": ClearInput, "sync": SyncInput}


def run(name: str, text: str, work: str | None = None) -> str:
    document = INPUT[name].model_validate_json(text)
    if name == "apply":
        result = apply(document, work)
    else:
        result = {"delete": delete, "clear": clear, "sync": sync}[name](document)
    return result.model_dump_json(indent=2) + "\n"


def repair(dataset_folder: str) -> str:
    moved = repair_ledger(dataset_folder)
    if not moved:
        return "each line of the ledger is a ledger line: nothing changed"
    numbers = ", ".join(str(number) for number in moved)
    return (
        f"moved {len(moved)} lines to fractal/{REJECTED}: the lines {numbers}. "
        "Start a sync of the dataset now."
    )


def main() -> None:
    if sys.argv[1:2] == ["repair-ledger"] and len(sys.argv) == 3:
        print(repair(sys.argv[2]))
        return
    name, input_file, result_file = sys.argv[1:4]
    work = sys.argv[4] if len(sys.argv) > 4 else None
    try:
        files.write_text(result_file, run(name, Path(input_file).read_text(), work))
    except Exception as error:
        print(f"{type(error).__name__}: {error}", file=sys.stderr)
        sys.exit(REFUSED if isinstance(error, Refused) else 1)
