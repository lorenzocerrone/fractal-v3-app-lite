"""The spike fixture of the explorer, as a Fractal dataset.

The data is the plate of the spike of the explorer (deleted, in git history), written
with ngio 1.1.6 in OME-Zarr 0.5: wells A/01 (not sharded) and A/02 (sharded), each
image 1024 x 1024 at 0.65 um with four bright boxes, a label `nuclei`, the masking ROI
table `nuclei_ROI_table`, the feature table `nuclei_features`, the condition table
`condition_table` in CSV as a converter writes it (A/01: one line; A/02: two lines,
two drugs), and the plate table `big_features` in Parquet (10^6 rows x 44 columns by
default).

Around it, what Fractal writes and ngio does not: `fractal_dataset.json` at the root,
and a Fractal block on each node, built with the models of the specification and the
hashes of fractal-hash, so each block is valid by construction. The jobs are made up,
as if a workflow of four steps had run:

- the probe of the scan `convert_init` (task `spike-tasks convert_init`): the plate,
  the wells, the images and their condition tables;
- `segment` on each image: the label;
- `measure` on each image, with the label: the ROI table and the feature table;
- `plate_table` on the plate, with the feature tables: the plate table.

Run in the environment `explorer-fixtures`:

    python make_spike_fixture.py <dataset folder> [--plate-rows N]
"""

import argparse
import json
import shutil
import uuid
from dataclasses import dataclass
from pathlib import Path

import ngio
import numpy as np
import pandas as pd
from fractal_hash import job_provenance, node_hash, provenance_hash, scan_node_hash
from fractal_spec.models.changeset.common import JobMark, ProbeProvenance, TaskRef
from fractal_spec.models.changeset.v0x import FractalBlock0x
from fractal_spec.models.node.v0x import DatasetDocument0x
from ngio import ImageInWellPath, create_empty_plate, create_ome_zarr_from_array
from ngio.tables import ConditionTable, FeatureTable

PIX = 0.65
# Known objects, in pixels of level 0: (y0, x0, height, width)
BOXES = [(100, 120, 80, 60), (400, 600, 50, 150), (700, 200, 120, 120), (850, 850, 40, 40)]
# The conditions of each image, as the converter writes them: A/02 has two drugs.
CONDITIONS = {
    ("A", "01"): {"drug": ["DMSO"], "dose": [0]},
    ("A", "02"): {"drug": ["drug A", "drug B"], "dose": [10, 10]},
}
WELLS = [("A", "01", None), ("A", "02", (1024, 1024))]  # the second well is sharded
PLATE = "plate.zarr"
PACKAGE = "spike-tasks"
RUN = uuid.UUID(int=1)  # one run for every job: the fixture is the same at each write


@dataclass
class Node:
    path: str
    hash: str
    id: str | None = None


def task(name: str) -> TaskRef:
    return TaskRef(package=PACKAGE, name=name, version="0.1.0")


def write_block(dataset: Path, path: str, block: FractalBlock0x) -> None:
    file = dataset / path / "zarr.json"
    document = json.loads(file.read_text())
    document.setdefault("attributes", {})["fractal"] = block.model_dump(mode="json")
    file.write_text(json.dumps(document, indent=2))


class Jobs:
    """Each job gets a job mark with a new id, in the order of the writes."""

    def __init__(self) -> None:
        self.count = 0

    def mark(self) -> JobMark:
        self.count += 1
        return JobMark(run=RUN, job=uuid.UUID(int=1000 + self.count))


def scanned(dataset: Path, mark: JobMark, probe, role: str, path: str) -> Node:
    """A node of the probe: its hash comes from the node, not from a job."""
    name = path.rsplit("/", 1)[-1]
    found = scan_node_hash(role, role, name, path)
    write_block(
        dataset,
        path,
        FractalBlock0x(role=role, values={}, hash=found, provenance=probe, job_mark=mark),
    )
    return Node(path=path, hash=found)


def made(dataset: Path, provenance, mark: JobMark, role: str, output: str, path: str) -> Node:
    """A node that a job wrote, through an output with a path: its path key is None."""
    found = node_hash(provenance_hash(provenance), output, None)
    write_block(
        dataset,
        path,
        FractalBlock0x(
            role=role, values={}, hash=found, output=output, provenance=provenance, job_mark=mark
        ),
    )
    return Node(path=path, hash=found)


def write_data(dataset: Path, plate_rows: int, features_backend: str | None = None) -> None:
    """The data of the spike, with ngio.

    `features_backend`: the backend of the feature tables of the images (`csv`,
    `parquet`), or None for the default of ngio, AnnData.
    """
    out = str(dataset / PLATE)
    create_empty_plate(
        out,
        name="spike",
        images=[ImageInWellPath(row=r, column=c, path="0") for r, c, _ in WELLS],
        overwrite=True,
        ngff_version="0.5",
    )
    rng = np.random.default_rng(1)
    for r, c, shards in WELLS:
        data = rng.normal(200, 20, (1024, 1024)).clip(0).astype("uint16")
        labels = np.zeros((1024, 1024), dtype="uint32")
        for i, (y, x, h, w) in enumerate(BOXES, start=1):
            data[y : y + h, x : x + w] = 3000 + 500 * i
            labels[y : y + h, x : x + w] = i
        kw = {"chunks": (256, 256), "shards": shards} if shards else {"chunks": (256, 256)}
        image = create_ome_zarr_from_array(
            f"{out}/{r}/{c}/0",
            data,
            pixelsize=PIX,
            levels=3,
            channels_meta=["DAPI"],
            overwrite=True,
            ngff_version="0.5",
            **kw,
        )
        label = image.derive_label("nuclei")
        label.set_array(labels)
        label.consolidate()
        image.add_table("nuclei_ROI_table", image.build_masking_roi_table("nuclei"))
        df = pd.DataFrame(
            {
                "label": np.arange(1, 5),
                "area": [h * w * PIX**2 for _, _, h, w in BOXES],
                "DAPI_intensity_mean": [3000.0 + 500 * i for i in range(1, 5)],
            }
        ).set_index("label")
        image.add_table(
            "nuclei_features",
            FeatureTable(df, reference_label="nuclei"),
            backend=features_backend,
        )
        image.add_table(
            "condition_table", ConditionTable(pd.DataFrame(CONDITIONS[(r, c)])), backend="csv"
        )

    # A plate table in Parquet, with the plate-location columns of the specification.
    n, f = plate_rows, 40
    rows = np.array(list("ABCDEFGHIJKLMNOP"))
    cols = np.arange(1, 25)
    big = pd.DataFrame(
        rng.random((n, f), dtype=np.float32), columns=[f"feat_{i}" for i in range(f)]
    )
    ri, ci = rng.integers(0, 16, n), rng.integers(0, 24, n)
    big["feat_0"] += (ri / 16).astype("float32")
    big["feat_1"] += (ci / 24).astype("float32")  # a pattern by well
    big.insert(0, "row", rows[ri])
    big.insert(1, "column", cols[ci].astype("int32"))
    big.insert(2, "path_in_well", "0")
    big.insert(3, "label", np.arange(1, n + 1, dtype="int64"))
    plate = ngio.open_ome_zarr_plate(out)
    plate.add_table("big_features", FeatureTable(big.set_index("label")), backend="parquet")


def write_fractal(dataset: Path) -> None:
    """fractal_dataset.json and the Fractal block of each node."""
    document = DatasetDocument0x.model_validate(
        {
            "fractal": {
                "type": "collection",
                "name": "spike",
                "ome_zarr_version": "0.5",
                "nodes": [
                    {
                        "type": "plate",
                        "name": PLATE,
                        "path": {"type": "zarr", "format": "relative", "href": PLATE},
                    }
                ],
            }
        }
    )
    (dataset / "fractal_dataset.json").write_text(
        json.dumps(document.model_dump(mode="json"), indent=2)
    )

    jobs = Jobs()
    probe = ProbeProvenance(
        scheme=1,
        task=task("convert_init"),
        parameters={"raw_path": "/data/spike-raw", "plate_name": "spike"},
        scan="convert_init",
    )
    mark = jobs.mark()
    plate = scanned(dataset, mark, probe, "plate", PLATE)
    features = []
    for r, c, _ in WELLS:
        scanned(dataset, mark, probe, "well", f"{PLATE}/{r}/{c}")
        image = scanned(dataset, mark, probe, "image", f"{PLATE}/{r}/{c}/0")
        scanned(dataset, mark, probe, "table", f"{image.path}/tables/condition_table")

        segment = job_provenance(
            task("segment"), {"label_name": "nuclei", "threshold": 0.5}, "image", image, {}
        )
        label = made(dataset, segment, jobs.mark(), "label", "label", f"{image.path}/labels/nuclei")

        measure = job_provenance(
            task("measure"),
            {"table_name": "nuclei_features", "roi_table_name": "nuclei_ROI_table"},
            "image",
            image,
            {"label": label},
        )
        measured = jobs.mark()
        made(
            dataset,
            measure,
            measured,
            "table",
            "roi_table",
            f"{image.path}/tables/nuclei_ROI_table",
        )
        features.append(
            made(
                dataset,
                measure,
                measured,
                "table",
                "feature_table",
                f"{image.path}/tables/nuclei_features",
            )
        )

    plate_table = job_provenance(
        task("plate_table"),
        {"table_name": "big_features", "backend": "parquet"},
        "plate",
        plate,
        {"tables": features},
    )
    made(dataset, plate_table, jobs.mark(), "table", "table", f"{PLATE}/tables/big_features")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("dataset", type=Path, help="the folder of the dataset, made anew")
    parser.add_argument("--plate-rows", type=int, default=1_000_000)
    parser.add_argument(
        "--features-backend",
        choices=["anndata", "parquet", "csv"],
        default=None,
        help="the backend of the feature tables of the images (the default of ngio: AnnData)",
    )
    args = parser.parse_args()
    if args.dataset.exists():
        shutil.rmtree(args.dataset)
    args.dataset.mkdir(parents=True)
    write_data(args.dataset, args.plate_rows, args.features_backend)
    write_fractal(args.dataset)


if __name__ == "__main__":
    main()
