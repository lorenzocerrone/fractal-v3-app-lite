"""The plain fixture of the OME-Zarr table explorer: a plate with ngio tables, no Fractal.

The plate of the spike of the v3 explorer (packages/fractal-explorer/tests/fixtures/
make_spike_fixture.py), written with ngio 1.1.6 in OME-Zarr 0.4 or 0.5, and nothing
else: no `fractal_dataset.json`, no Fractal block. Wells A/01 and A/02 (sharded in
0.5), each image 1024 x 1024 at 0.65 um with four bright boxes, a label `nuclei`, the
masking ROI table `nuclei_ROI_table`, the feature table `nuclei_features`, a condition
table `condition_table` (A/01: DMSO; A/02: two lines, drug A and drug B), and the plate
table `big_features` in Parquet (10^5 rows x 44 columns by default).

The condition tables are not in CSV, as a converter writes them, but in the backend
given (AnnData by default in 0.4, Parquet in 0.5): the explorer reads a condition table
of any backend.

Run in the environment `explorer-fixtures`:

    python make_plain_fixture.py <folder of the plate> --ngff 0.4 [--plate-rows N]
"""

import argparse
import shutil
from pathlib import Path

import ngio
import numpy as np
import pandas as pd
from ngio import ImageInWellPath, create_empty_plate, create_ome_zarr_from_array
from ngio.tables import ConditionTable, FeatureTable

PIX = 0.65
# Known objects, in pixels of level 0: (y0, x0, height, width)
BOXES = [(100, 120, 80, 60), (400, 600, 50, 150), (700, 200, 120, 120), (850, 850, 40, 40)]
CONDITIONS = {
    ("A", "01"): {"drug": ["DMSO"], "dose": [0]},
    ("A", "02"): {"drug": ["drug A", "drug B"], "dose": [10, 10]},
}
WELLS = [("A", "01", None), ("A", "02", (1024, 1024))]  # the second well is sharded in 0.5


def write_plate(out: str, ngff: str, plate_rows: int, conditions_backend: str) -> None:
    create_empty_plate(
        out,
        name="plain",
        images=[ImageInWellPath(row=r, column=c, path="0") for r, c, _ in WELLS],
        overwrite=True,
        ngff_version=ngff,
    )
    rng = np.random.default_rng(1)
    for r, c, shards in WELLS:
        data = rng.normal(200, 20, (1024, 1024)).clip(0).astype("uint16")
        labels = np.zeros((1024, 1024), dtype="uint32")
        for i, (y, x, h, w) in enumerate(BOXES, start=1):
            data[y : y + h, x : x + w] = 3000 + 500 * i
            labels[y : y + h, x : x + w] = i
        kw = {"chunks": (256, 256)}
        if shards and ngff == "0.5":
            kw["shards"] = shards
        image = create_ome_zarr_from_array(
            f"{out}/{r}/{c}/0",
            data,
            pixelsize=PIX,
            levels=3,
            channels_meta=["DAPI"],
            overwrite=True,
            ngff_version=ngff,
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
        image.add_table("nuclei_features", FeatureTable(df, reference_label="nuclei"))
        image.add_table(
            "condition_table",
            ConditionTable(pd.DataFrame(CONDITIONS[(r, c)])),
            backend=conditions_backend,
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


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("plate", type=Path, help="the folder of the plate, made anew")
    parser.add_argument("--ngff", choices=["0.4", "0.5"], required=True)
    parser.add_argument("--plate-rows", type=int, default=100_000)
    parser.add_argument("--conditions-backend", default=None, help="anndata in 0.4, parquet in 0.5")
    args = parser.parse_args()
    backend = args.conditions_backend or ("anndata" if args.ngff == "0.4" else "parquet")
    if args.plate.exists():
        shutil.rmtree(args.plate)
    args.plate.parent.mkdir(parents=True, exist_ok=True)
    write_plate(str(args.plate), args.ngff, args.plate_rows, backend)


if __name__ == "__main__":
    main()
