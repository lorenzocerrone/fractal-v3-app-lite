"""``fractal-system-task <name> <file of the input> <file of the result> [work folder]``.

The name is ``apply``, ``delete``, ``clear`` or ``sync``. The apply needs the work
folder; the others take it and do not read it.

``fractal-system-task repair-ledger <dataset folder>`` is no system task of the
specification: it repairs a ledger that holds a line that is not a ledger line. It
moves each such line to ``fractal/ledger.rejected.jsonl`` and keeps the others.

``fractal-system-task serve <dataset folder> <state file> ...`` is none either: it
gives the files of a dataset to a viewer in a page, and writes nothing. See
``serve.py``.

``fractal-system-task folders [<folder>] [--hidden]`` is none either: it prints the
folders inside a folder, for a user who chooses the folder of a dataset. See
``folders.py``. A person waits for it, so the modules of the system tasks load only
for a system task.

A system task receives one JSON document and returns one. The apply also needs the
work folder, where the harness wrote the job results.

The command ends with 0, with 2 when the system task refuses its input before its
first write or when the arguments are not these, and with 1 for each other error.
"""

import sys
from pathlib import Path

from fractal_disk.errors import Refused

from fractal_system_tasks import folders

REFUSED = 2  # the exit code of a refusal: nothing changed
NAMES = ("apply", "delete", "clear", "sync")
USAGE = (
    "usage: fractal-system-task apply <file of the input> <file of the result> <work folder>\n"
    "       fractal-system-task delete|clear|sync <file of the input> <file of the result>"
    " [work folder]\n"
    "       fractal-system-task repair-ledger <dataset folder>\n"
    "       fractal-system-task serve <dataset folder> <state file> [--origin <origin>]..."
    " [--idle <seconds>] [--parent <process id>]\n"
    "       fractal-system-task folders [<folder>] [--hidden]"
)


def run(name: str, text: str, work: str | None = None) -> str:
    from fractal_spec.models.apply.common import ApplyInput
    from fractal_spec.models.clear.common import ClearInput
    from fractal_spec.models.delete.common import DeleteInput
    from fractal_spec.models.sync.common import SyncInput

    from fractal_system_tasks.apply import apply
    from fractal_system_tasks.delete import clear, delete
    from fractal_system_tasks.sync import sync

    inputs = {"apply": ApplyInput, "delete": DeleteInput, "clear": ClearInput, "sync": SyncInput}
    document = inputs[name].model_validate_json(text)
    if name == "apply":
        result = apply(document, work or "")
    else:
        result = {"delete": delete, "clear": clear, "sync": sync}[name](document)
    return result.model_dump_json(indent=2) + "\n"


def repair(dataset_folder: str) -> str:
    from fractal_disk.ledger import REJECTED, repair_ledger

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
    if sys.argv[1:2] in (["serve"], ["folders"]):
        from fractal_system_tasks import serve

        program = serve if sys.argv[1] == "serve" else folders
        try:
            program.main(sys.argv[2:])
        except Refused as error:
            print(f"{type(error).__name__}: {error}", file=sys.stderr)
            sys.exit(REFUSED)
        return
    arguments = sys.argv[1:]
    # The apply reads the job results in the work folder: with no work folder it
    # would apply nothing and end with no error (S7).
    needed = (4,) if arguments[:1] == ["apply"] else (3, 4)
    if arguments[:1] == [] or arguments[0] not in NAMES or len(arguments) not in needed:
        print(USAGE, file=sys.stderr)
        sys.exit(REFUSED)
    name, input_file, result_file = arguments[:3]
    work = arguments[3] if len(arguments) == 4 else None
    from fractal_disk import files

    try:
        files.write_text(result_file, run(name, Path(input_file).read_text(), work))
    except Exception as error:
        print(f"{type(error).__name__}: {error}", file=sys.stderr)
        sys.exit(REFUSED if isinstance(error, Refused) else 1)


if __name__ == "__main__":
    main()
