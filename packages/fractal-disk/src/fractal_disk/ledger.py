"""The ledger: ``fractal/ledger.jsonl`` of a dataset. See docs/ledger.md.

Only a system task writes the ledger. A writer adds lines at the end.
"""

import json
from dataclasses import dataclass, field
from pathlib import Path

from fractal_spec.models.ledger.common import JobLine, NodeLine, StateLine

Ref = tuple[str, str | None]


def ledger_file(dataset_folder: str | Path) -> Path:
    return Path(dataset_folder) / "fractal" / "ledger.jsonl"


@dataclass
class Ledger:
    """What a reader knows from the lines: the entries that are not gone, and the job lines."""

    nodes: dict[str, NodeLine] = field(default_factory=dict)  # by node hash, not gone
    state: dict[str, str] = field(default_factory=dict)  # by node hash
    jobs: dict[str, JobLine] = field(default_factory=dict)  # the last job line of each hash
    job_lines: list[JobLine] = field(default_factory=list)  # every job line, in order
    ended: list[NodeLine] = field(default_factory=list)  # the node lines of the gone entries

    @classmethod
    def read(cls, dataset_folder: str | Path) -> "Ledger":
        ledger = cls()
        file = ledger_file(dataset_folder)
        if not file.exists():
            return ledger
        for text in file.read_text().splitlines():
            try:
                line = json.loads(text)
            except json.JSONDecodeError:
                continue  # a last line that is not a full JSON document
            ledger.add(line)
        return ledger

    def add(self, line: dict) -> None:
        kind = line["line"]
        if kind == "job":
            job = JobLine.model_validate(line)
            self.jobs[job.hash] = job
            self.job_lines.append(job)
        elif kind == "node":
            node = NodeLine.model_validate(line)
            self.nodes[node.hash] = node
            self.state[node.hash] = node.state
        elif kind == "state":
            self.state[line["hash"]] = line["state"]
            if line["state"] == "gone" and line["hash"] in self.nodes:
                self.ended.append(self.nodes.pop(line["hash"]))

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
            if getattr(job.provenance, "scan", None) == scan:
                listed |= set(job.nodes)
        return {hash_ for hash_ in listed if hash_ in self.nodes}

    def last_probes(self) -> dict[str, JobLine]:
        """The job line of the last probe of each scan."""
        last = {}
        for job in self.job_lines:
            scan = getattr(job.provenance, "scan", None)
            if scan is not None:
                last[scan] = job
        return last


class LedgerWriter:
    """Adds lines at the end of the file, and keeps a ``Ledger`` in step with them."""

    def __init__(self, dataset_folder: str | Path):
        self.file = ledger_file(dataset_folder)
        self.ledger = Ledger.read(dataset_folder)
        if self.file.exists():
            # Remove a last line that is not a full JSON document.
            lines = self.file.read_text().splitlines()
            if lines:
                try:
                    json.loads(lines[-1])
                except json.JSONDecodeError:
                    self.file.write_text("".join(line + "\n" for line in lines[:-1]))

    def write(self, *lines: JobLine | NodeLine | StateLine) -> None:
        if not lines:
            return
        self.file.parent.mkdir(parents=True, exist_ok=True)
        with open(self.file, "a") as file:
            for line in lines:
                text = line.model_dump_json(exclude_none=False)
                file.write(text + "\n")
                self.ledger.add(json.loads(text))

    def state(self, hash_: str, state: str) -> None:
        self.write(StateLine(line="state", hash=hash_, state=state))
