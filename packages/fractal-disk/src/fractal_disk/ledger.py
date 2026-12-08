"""The ledger: ``fractal/ledger.jsonl`` of a dataset. See docs/ledger.md.

Only a system task writes the ledger. A writer adds lines at the end.

A line of the file that is not a ledger line is an error, ``LedgerNotValid``: no
reader skips it. The one exception is of the page: a last line with no new line at
its end that is not a full JSON document, which a writer that stopped can leave. A
reader ignores it, and a writer removes it. ``repair_ledger`` moves every other line
that is not valid out of the file.
"""

import json
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import cast

from fractal_spec.models.changeset.common import ProbeProvenance
from fractal_spec.models.ledger.common import (
    EntryState,
    JobLine,
    LedgerLine,
    NodeLine,
    StateLine,
)

from fractal_disk.errors import Refused

Ref = tuple[str, str | None]
Line = JobLine | NodeLine | StateLine
REJECTED = "ledger.rejected.jsonl"


class LedgerNotValid(Refused):
    """A line of the ledger is not a ledger line. The text names the line and the
    command that repairs the file."""


def ledger_file(dataset_folder: str | Path) -> Path:
    return Path(dataset_folder) / "fractal" / "ledger.jsonl"


def _parse(raw: bytes) -> Line:
    """The ledger line of one line of the file. Raises ``ValueError`` with the reason."""
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        raise ValueError("it is not UTF-8") from None
    try:
        return LedgerLine.model_validate_json(text).root
    except ValueError as error:  # the validation error of the model is a ValueError
        errors = getattr(error, "errors", None)
        found = cast("list[dict]", errors()) if callable(errors) else []
        first = found[0] if found else {"loc": (), "msg": str(error)}
        where = ".".join(str(part) for part in first["loc"])
        raise ValueError(f"{where}: {first['msg']}" if where else first["msg"]) from None


def _is_cut(tail: bytes) -> bool:
    """A last line with no new line at its end that is not a full JSON document."""
    try:
        json.loads(tail)
    except ValueError:  # not JSON, or not UTF-8
        return True
    return False


def _split(file: Path) -> tuple[list[bytes], bytes]:
    """The full lines of the file, and what is after the last new line."""
    lines = file.read_bytes().split(b"\n")
    tail = lines.pop()
    return lines, tail


def _replace(file: Path, lines: list[bytes]) -> None:
    """Write the file again with these lines, and put it in place in one rename."""
    temporary = file.with_name(file.name + ".tmp")
    with open(temporary, "wb") as out:
        out.write(b"".join(line + b"\n" for line in lines))
        out.flush()
        os.fsync(out.fileno())
    os.replace(temporary, file)


def repair_ledger(dataset_folder: str | Path) -> list[int]:
    """Move each line that is not a ledger line to ``fractal/ledger.rejected.jsonl``,
    and keep the others in their order. Returns the numbers of the moved lines. No
    line is thrown away. A sync after the repair writes again the lines of each node
    that has a document."""
    file = ledger_file(dataset_folder)
    if not file.exists():
        return []
    lines, tail = _split(file)
    if tail:
        lines.append(tail)
    kept, moved, numbers = [], [], []
    for number, raw in enumerate(lines, start=1):
        if not raw.strip():
            continue
        try:
            _parse(raw)
            kept.append(raw)
        except ValueError:
            moved.append(raw)
            numbers.append(number)
    if moved:
        with open(file.with_name(REJECTED), "ab") as out:
            out.write(b"".join(line + b"\n" for line in moved))
            out.flush()
            os.fsync(out.fileno())
    if moved or tail:
        _replace(file, kept)
    return numbers


@dataclass
class Ledger:
    """What a reader knows from the lines: the entries that are not gone, and the job lines."""

    nodes: dict[str, NodeLine] = field(default_factory=dict)  # by node hash, not gone
    state: dict[str, EntryState] = field(default_factory=dict)  # by node hash
    jobs: dict[str, JobLine] = field(default_factory=dict)  # the last job line of each hash
    job_lines: list[JobLine] = field(default_factory=list)  # every job line, in order
    ended: list[NodeLine] = field(default_factory=list)  # the node lines of the gone entries

    @classmethod
    def read(cls, dataset_folder: str | Path) -> "Ledger":
        ledger = cls()
        file = ledger_file(dataset_folder)
        if not file.exists():
            return ledger
        lines, tail = _split(file)
        if tail and not _is_cut(tail):
            lines.append(tail)  # a full last line with no new line at its end
        for number, raw in enumerate(lines, start=1):
            if not raw.strip():
                continue
            try:
                ledger.add(_parse(raw))
            except ValueError as reason:
                raise LedgerNotValid(
                    f"line {number} of {file} is not a ledger line: {reason}. "
                    f"No system task runs on this dataset until the file is repaired. "
                    f"To move each such line to fractal/{REJECTED} and keep the others, "
                    f"run: fractal-system-task repair-ledger {Path(dataset_folder)}"
                ) from None
        return ledger

    def add(self, line: Line) -> None:
        if isinstance(line, JobLine):
            self.jobs[line.hash] = line
            self.job_lines.append(line)
        elif isinstance(line, NodeLine):
            self.nodes[line.hash] = line
            self.state[line.hash] = line.state
        else:
            self.state[line.hash] = line.state
            if line.state == "gone" and line.hash in self.nodes:
                self.ended.append(self.nodes.pop(line.hash))

    def exists_at(self) -> dict[Ref, NodeLine]:
        """The node line of the node that exists at each node reference."""
        return {(node.path, node.id): node for node in self.nodes.values()}

    def inside(self, folder: str, ended: bool = False) -> list[NodeLine]:
        """Each entry whose path is ``folder`` or a folder below it. With ``ended``,
        the entries that are gone."""
        return [
            node
            for node in (self.ended if ended else list(self.nodes.values()))
            if node.path == folder or node.path.startswith(folder + "/")
        ]

    def scan_list(self, scan: str) -> set[str]:
        """The list of a scan: each node that a probe of the scan returned and is not gone."""
        listed: set[str] = set()
        for job in self.job_lines:
            if isinstance(job.provenance, ProbeProvenance) and job.provenance.scan == scan:
                listed |= set(job.nodes)
        return {hash_ for hash_ in listed if hash_ in self.nodes}

    def last_probes(self) -> dict[str, JobLine]:
        """The job line of the last probe of each scan."""
        last = {}
        for job in self.job_lines:
            if isinstance(job.provenance, ProbeProvenance):
                last[job.provenance.scan] = job
        return last


class LedgerWriter:
    """Adds lines at the end of the file, and keeps a ``Ledger`` in step with them."""

    def __init__(self, dataset_folder: str | Path):
        self.file = ledger_file(dataset_folder)
        self.ledger = Ledger.read(dataset_folder)
        if self.file.exists():
            # Remove a last line that is not a full JSON document, through a rename.
            lines, tail = _split(self.file)
            if tail and _is_cut(tail):
                _replace(self.file, lines)

    def _ends_in_the_middle_of_a_line(self) -> bool:
        if not self.file.exists() or self.file.stat().st_size == 0:
            return False
        with open(self.file, "rb") as file:
            file.seek(-1, os.SEEK_END)
            return file.read(1) != b"\n"

    def write(self, *lines: Line) -> None:
        if not lines:
            return
        self.file.parent.mkdir(parents=True, exist_ok=True)
        # An append starts on a new line, also after a last line with no new line.
        start = "\n" if self._ends_in_the_middle_of_a_line() else ""
        with open(self.file, "a") as file:
            for line in lines:
                text = line.model_dump_json(exclude_none=False)
                file.write(start + text + "\n")
                start = ""
                self.ledger.add(_parse(text.encode()))
            # The lines are on the disk when the call returns (D7).
            file.flush()
            os.fsync(file.fileno())

    def state(self, hash_: str, state: EntryState) -> None:
        self.write(StateLine(line="state", hash=hash_, state=state))
