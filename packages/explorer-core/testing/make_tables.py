"""One table in the three formats that the pages read, written by ngio.

Usage: python make_tables.py <out folder> [<out folder> ...]

The readers of the pages (the node view, the explorer, the two ROI readers) are tested
on what this writes: the same table in AnnData, in Parquet and in CSV, so that a
reader of one format is held to the answer of the two others. In each folder:

- `tables/features_{anndata,parquet,csv}`: a feature table of five objects, index
  `label` (an integer), three columns of floats, one with a missing value, a column
  of integers and a column of text;
- `tables/fov_{anndata,parquet,csv}`: a ROI table of three fields, index `FieldIndex`;
- `tables/masking_{anndata,parquet,csv}`: a masking ROI table of three objects of the
  label `nuclei`, index `label`;
- `truth.json`: the values, for the tests.

The folders hold tables only: no image, no group `tables`. Run in the environment
`explorer-fixtures` (ngio 1.1.6). The output is small and is in git, one copy for each
package that tests on it; run this again, on each copy, when ngio changes what it writes:

    pixi run -e explorer-fixtures python packages/explorer-core/testing/make_tables.py \
        packages/explorer-core/src/lib/tables/testdata/formats \
        packages/fractal-app-lite/ui/src/lib/testdata/formats \
        packages/fractal-roi-viewer/tests/formats
"""

import json
import shutil
import sys
from pathlib import Path

import pandas as pd
from ngio import Roi
from ngio.tables import FeatureTable, MaskingRoiTable, RoiTable, write_table

BACKENDS = {"anndata": "anndata", "parquet": "parquet", "csv": "csv"}

FEATURES = {
    "label": [1, 2, 3, 4, 5],
    "area": [120.5, 98.25, 143.0, 77.75, 101.5],
    "DAPI_intensity_mean": [3500.0, 4000.5, None, 5000.25, 4250.0],
    "eccentricity": [0.125, 0.5, 0.75, 0.25, 0.625],
    "neighbours": [3, 0, 2, 5, 1],
    "phase": ["G1", "S", "G2", "G1", "S"],
}
# (name, x, y, z, len_x, len_y, len_z), in micrometres.
FIELDS = [
    ("FOV_1", 0.0, 0.0, 0.0, 416.0, 351.0, 1.0),
    ("FOV_2", 416.0, 0.0, 0.0, 416.0, 351.0, 1.0),
    ("FOV_3", 0.0, 351.0, 0.0, 416.0, 351.0, 1.0),
]
OBJECTS = [
    ("1", 78.0, 65.0, 0.0, 39.0, 52.0, 1.0),
    ("2", 390.0, 260.0, 0.0, 97.5, 32.5, 1.0),
    ("3", 130.0, 455.0, 0.0, 78.0, 78.0, 1.0),
]


def features() -> FeatureTable:
    frame = pd.DataFrame(FEATURES).set_index("label")
    return FeatureTable(frame, reference_label="nuclei")


def rois(rows, label: bool) -> list[Roi]:
    return [
        Roi.from_values(
            {"x": (x, len_x), "y": (y, len_y), "z": (z, len_z)},
            name=None if label else name,
            label=int(name) if label else None,
            space="world",
        )
        for name, x, y, z, len_x, len_y, len_z in rows
    ]


# A fresh table for each write: a table keeps the backend of its last write.
TABLES = {
    "features": features,
    "fov": lambda: RoiTable(rois(FIELDS, label=False)),
    "masking": lambda: MaskingRoiTable(rois(OBJECTS, label=True), reference_label="nuclei"),
}


def region(row) -> dict:
    name, x, y, z, len_x, len_y, len_z = row
    return {"name": name, "x": x, "y": y, "z": z, "lenX": len_x, "lenY": len_y, "lenZ": len_z}


def write(out: Path) -> None:
    tables = out / "tables"
    if tables.exists():
        shutil.rmtree(tables)
    for name, build in TABLES.items():
        for word, backend in BACKENDS.items():
            write_table(tables / f"{name}_{word}", build(), backend=backend)
    truth = {
        "formats": list(BACKENDS),
        "features": {"index": "label", "rows": len(FEATURES["label"]), "columns": FEATURES},
        "fov": {"index": "FieldIndex", "regions": [region(row) for row in FIELDS]},
        "masking": {"index": "label", "regions": [region(row) for row in OBJECTS]},
    }
    (out / "truth.json").write_text(json.dumps(truth, indent=1) + "\n")


if __name__ == "__main__":
    for folder in sys.argv[1:]:
        write(Path(folder))
        print(folder)
