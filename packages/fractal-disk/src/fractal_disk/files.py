"""One way to write a file: a reader sees the old text or the new one, never a part."""

import os
from pathlib import Path


def write_text(file: str | Path, text: str, sync: bool = True) -> None:
    """Write ``text`` in a file beside ``file``, and put it in place in one rename.
    With ``sync``, the text is on the disk before the rename: a process that stops
    leaves the old file or the new one."""
    file = Path(file)
    file.parent.mkdir(parents=True, exist_ok=True)
    temporary = file.with_name(file.name + ".tmp")
    with open(temporary, "w", encoding="utf-8") as out:
        out.write(text)
        if sync:
            out.flush()
            os.fsync(out.fileno())
    os.replace(temporary, file)
