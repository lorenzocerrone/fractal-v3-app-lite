"""``fractal-system-task <name> <file of the input> <file of the result> [work folder]``.

The name is ``apply``, ``delete``, ``clear`` or ``sync``.

A system task receives one JSON document and returns one. The apply also needs the
work folder, where the harness wrote the job results.
"""

import sys
from pathlib import Path

from fractal_spec.models.apply.common import ApplyInput
from fractal_spec.models.clear.common import ClearInput
from fractal_spec.models.delete.common import DeleteInput
from fractal_spec.models.sync.common import SyncInput

from fractal_system_tasks.apply import apply
from fractal_system_tasks.delete import clear, delete
from fractal_system_tasks.sync import sync

INPUT = {"apply": ApplyInput, "delete": DeleteInput, "clear": ClearInput, "sync": SyncInput}


def run(name: str, text: str, work: str | None = None) -> str:
    document = INPUT[name].model_validate_json(text)
    if name == "apply":
        result = apply(document, work)
    else:
        result = {"delete": delete, "clear": clear, "sync": sync}[name](document)
    return result.model_dump_json(indent=2) + "\n"


def main() -> None:
    name, input_file, result_file = sys.argv[1:4]
    work = sys.argv[4] if len(sys.argv) > 4 else None
    try:
        Path(result_file).write_text(run(name, Path(input_file).read_text(), work))
    except Exception as error:
        print(f"{type(error).__name__}: {error}", file=sys.stderr)
        sys.exit(1)
