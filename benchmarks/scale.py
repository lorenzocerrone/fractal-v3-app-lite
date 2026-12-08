"""How long the preview, the sync and the store take, by the number of node records.

``pixi run -e dev bench`` prints one table. ``pixi run -e dev bench 1000 10000`` takes
other sizes: each is a number of node records to come near.

The dataset is the dataset ``screen`` of the tests of the engine, with more wells: one
plate, wells with four fields of view, and the workflow with four steps after a
complete run. Each well gives 18 node records. The data of an image is not written: the
sync reads documents only.

Each number is the best of three, and one measure for a size above 20 thousand. Each
number is also printed when it is known, with the peak memory of the process so far.
"""

import json
import resource
import sys
import tempfile
import time
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1] / "packages" / "fractal-engine" / "tests"))

from fractal_app_lite.store import Store
from fractal_disk import v05
from fractal_disk.ledger import LedgerWriter
from fractal_engine import Analysis
from fractal_hash import provenance_hash
from fractal_spec.models.changeset.v0x import FractalBlock0x
from fractal_spec.models.ledger.common import JobLine, NodeLine
from fractal_spec.models.sync.common import SyncInput
from fractal_system_tasks.sync import sync
from world import DEFINITIONS, World, workflow

SIZES = (1_000, 10_000, 100_000)
COLUMNS, FIELDS, RECORDS_OF_A_WELL = 24, 4, 18
OME = {"plate": "plate", "well": "well", "image": "multiscales", "label": "image-label"}


def best(function, size: int) -> float:
    """The time of one call, in seconds: the best of three, or of one for a large size."""
    times = []
    for _ in range(1 if size > 20_000 else 3):
        start = time.perf_counter()
        function()
        times.append(time.perf_counter() - start)
    return min(times)


def peak() -> float:
    """The peak memory of the process so far, in GB."""
    used = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return used / (1 << 30 if sys.platform == "darwin" else 1 << 20)


def world_of(size: int) -> World:
    wells = max(1, round((size - 1) / RECORDS_OF_A_WELL))
    rows = [f"R{number:03}" for number in range(-(-wells // COLUMNS))]
    world = World(rows=rows, columns=range(1, COLUMNS + 1), fields=FIELDS)
    # Keep the number of wells that the size asks for.
    keep = {f"plate.zarr/{row}/{column}" for row in rows for column in range(1, COLUMNS + 1)}
    keep = set(sorted(keep)[:wells])
    for ref, record in list(world.records.items()):
        well = "/".join(record.path.split("/")[:3])
        if record.path.count("/") >= 2 and well not in keep:
            del world.records[ref]
            world.lists["convert_init"].discard(record.hash)
    return world


def preview(world: World, flow) -> None:
    """What one request of a preview computes in the engine."""
    analysis = Analysis(
        flow, DEFINITIONS, world.dataset, list(world.records.values()), world.applied, world.lists
    )
    analysis.preview()
    analysis.selection_counts()


def write_dataset(world: World, folder: Path) -> None:
    """The documents, the lists and the ledger of the records of the world."""
    listed = defaultdict(lambda: defaultdict(list))  # by the parent, then by the role
    lines, jobs = [], {}
    for record in world.records.values():
        if record.provenance is None:
            continue
        job_hash = provenance_hash(record.provenance)
        fields = record.model_dump(exclude={"provenance", "job_mark", "state"})
        lines.append(NodeLine(line="node", state="data", job_hash=job_hash, **fields))
        jobs.setdefault(job_hash, (record, []))[1].append(record.hash)
        if record.id is not None:
            continue  # an auxiliary node has no document
        listed[record.parent.path][record.fractal.role].append(record.name)
        block = FractalBlock0x(
            role=record.fractal.role,
            values=record.fractal.values,
            hash=record.hash,
            output=record.output,
            key=record.key,
            provenance=record.provenance,
            job_mark=record.job_mark,
        )
        ome = {"version": "0.5"} | ({OME[record.type]: {}} if record.type in OME else {})
        attributes = {"ome": ome, "fractal": block.model_dump(mode="json")}
        document = {"zarr_format": 3, "node_type": "group", "attributes": attributes}
        (folder / record.path).mkdir(parents=True, exist_ok=True)
        (folder / record.path / "zarr.json").write_text(json.dumps(document))
    for parent, roles in listed.items():
        if parent == ".":
            continue
        file = folder / parent / "zarr.json"
        document = json.loads(file.read_text())
        ome = document["attributes"]["ome"]
        if "well" in roles:
            ome["plate"]["wells"] = [{"path": name} for name in roles["well"]]
        if "image" in roles:
            ome["well"]["images"] = [{"path": name} for name in roles["image"]]
        file.write_text(json.dumps(document))
        for role, key in (("label", "labels"), ("table", "tables")):
            if role in roles:
                attributes = {"ome": {"version": "0.5", key: roles[role]}}
                if role == "table":
                    attributes = {key: roles[role]}
                group = {"zarr_format": 3, "node_type": "group", "attributes": attributes}
                (folder / parent / key).mkdir(exist_ok=True)
                (folder / parent / key / "zarr.json").write_text(json.dumps(group))
    v05.write_dataset_document(folder, world.dataset.name)
    v05.list_node(folder, "plate", "dataset", ".", "plate.zarr", "plate")
    lines += [
        JobLine(
            line="job",
            hash=job_hash,
            job_mark=record.job_mark,
            provenance=record.provenance,
            nodes=hashes,
        )
        for job_hash, (record, hashes) in jobs.items()
    ]
    LedgerWriter(folder).write(*lines)


def measure(size: int) -> dict[str, float]:
    row: dict[str, float] = {}

    def step(name: str, function) -> None:
        row[name] = best(function, size)
        text = f"  {name}: {row[name]:.2f} s, peak memory {peak():.1f} GB"
        print(text, file=sys.stderr, flush=True)

    world = world_of(size)
    step("preview, new dataset", lambda: preview(world, workflow()))
    world.run(workflow())
    row["records"] = len(world.records)
    step("preview, nothing to do", lambda: preview(world, workflow()))
    step("preview, new parameter", lambda: preview(world, workflow(threshold=0.2)))
    with tempfile.TemporaryDirectory() as temporary:
        folder = Path(temporary) / "screen"
        write_dataset(world, folder)
        record = world.dataset.model_copy(update={"folder": str(folder)})
        results = []
        step("sync, on disk", lambda: results.append(sync(SyncInput(dataset=record))))
        assert len(results[-1].records) == len(world.records), "the sync lost a record"
        store = Store(Path(temporary) / "store.sqlite")
        store.add_dataset(record)
        step("store, write a sync", lambda: store.sync(record.name, results[-1]))
        step("store, read the records", lambda: store.node_records(record.name))
    return row


def main() -> None:
    sizes = [int(text) for text in sys.argv[1:]] or SIZES
    rows = []
    for size in sizes:
        print(f"{size} records ...", file=sys.stderr, flush=True)
        rows.append(measure(size))
    names = [name for name in rows[0] if name != "records"]
    print("| seconds | " + " | ".join(f"{int(row['records'])} records" for row in rows) + " |")
    print("| --- |" + " ---: |" * len(rows))
    for name in names:
        print(f"| {name} | " + " | ".join(f"{row[name]:.2f}" for row in rows) + " |")


if __name__ == "__main__":
    main()
