"""Builders of jobs and of a dataset on a real folder, OME-Zarr 0.5, with the tasks of
``mini_tasks.py`` as real processes. For the tests of the harness, of the system tasks
and of the crashes."""

import json
import sys
import uuid
from pathlib import Path

from fractal_disk.changes import provenance_of
from fractal_harness import run_job
from fractal_hash import node_hash, provenance_hash, scan_node_hash
from fractal_spec.models.apply.common import ApplyInput
from fractal_spec.models.node.db import DatasetRecord
from fractal_spec.models.sync.common import SyncInput
from fractal_spec.models.task.common import Job, ProbeJob
from fractal_system_tasks.apply import apply
from fractal_system_tasks.sync import sync

MINI = f"{sys.executable} {Path(__file__).with_name('mini_tasks.py')}"
RUN = uuid.uuid4()


def task(name):
    return {"package": "mini", "name": name, "version": "1.0.0"}


def with_hash(model, fields):
    job = model.model_validate(fields | {"hash": "0" * 64})
    return job.model_copy(update={"hash": provenance_hash(provenance_of(job))})


def probe_job(folder, **parameters):
    return with_hash(
        ProbeJob,
        {
            "run": uuid.uuid4(),
            "job": uuid.uuid4(),
            "scan": "init",
            "ome_zarr_version": "0.5",
            "dataset_folder": str(folder),
            "task": task("scan"),
            "command": f"{MINI} scan",
            "exact": ["plate"],
            "parameters": {"plate_name": "plate", **parameters},
        },
    )


def step_job(folder, name, exact, primary, secondary=None, **parameters):
    return with_hash(
        Job,
        {
            "run": RUN,
            "job": uuid.uuid4(),
            "step": name,
            "ome_zarr_version": "0.5",
            "dataset_folder": str(folder),
            "task": task(name),
            "command": f"{MINI} {name}",
            "exact": [exact],
            "primary": primary,
            "secondary": secondary or {},
            "parameters": parameters,
        },
    )


def node(record):
    return {"path": record.path, "id": record.id, "hash": record.hash, "value": record.value}


def exact(job, output, type, name, path, parent):
    return {
        output: {
            "type": type,
            "role": type,
            "name": name,
            "path": path,
            "parent": {"path": parent},
            "hash": node_hash(job.hash, output, None),
        }
    }


class Dataset:
    def __init__(self, folder: Path):
        self.folder, self.work = folder / "screen", str(folder / "work")
        self.record = DatasetRecord(name="screen", folder=str(self.folder), ome_zarr_version="0.5")
        self.records = {}

    def apply(self, *jobs):
        """``jobs`` holds pairs of a job and its exact outputs."""
        document = {
            "dataset": self.record.model_dump(),
            "jobs": [
                {"job": job.model_dump(mode="json"), "outputs": outputs} for job, outputs in jobs
            ],
        }
        result = apply(ApplyInput.model_validate(document), self.work)
        self.records |= {(one.path, one.id): one for one in result.records}
        return result

    def sync(self):
        return sync(SyncInput(dataset=self.record))

    def attributes(self, path):
        return json.loads((self.folder / path / "zarr.json").read_text())["attributes"]

    def ledger(self):
        return (self.folder / "fractal" / "ledger.jsonl").read_text()


def converted(folder: Path) -> Dataset:
    """A dataset after a probe, two jobs of convert and their apply."""
    data = Dataset(folder)
    data.sync()
    probe = probe_job(data.folder, wells=["A/1", "B/3"])
    run_job(probe, data.work)
    plate = {
        "plate": {
            "type": "plate",
            "role": "plate",
            "name": "plate",
            "path": "plate.zarr",
            "parent": {"path": "."},
            "hash": scan_node_hash("plate", "plate", "plate", "plate.zarr"),
        }
    }
    data.scan = data.apply((probe, plate)).scans[0]
    data.converts = []
    for well in ("plate.zarr/A/1", "plate.zarr/B/3"):
        unit, holder = data.records[(well, "unit/0")], data.records[(well, None)]
        job = step_job(
            data.folder,
            "convert",
            "image",
            {"name": "unit", "node": node(unit)},
            {"well": node(holder)},
        )
        run_job(job, data.work)
        data.converts.append((job, exact(job, "image", "image", "0", f"{well}/0", well)))
    data.apply(*data.converts)
    return data


def segment(data, image, **parameters):
    record = data.records[(image, None)]
    job = step_job(
        data.folder,
        "segment",
        "label",
        {"name": "image", "node": node(record)},
        label_name="nuclei",
        **parameters,
    )
    return job, exact(job, "label", "label", "nuclei", f"{image}/labels/nuclei", image)
