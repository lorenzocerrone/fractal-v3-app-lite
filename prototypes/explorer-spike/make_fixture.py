"""A small OME-Zarr 0.5 plate for the browser spike, written with ngio."""

import json
import sys

import ngio
import numpy as np
import pandas as pd
from ngio import ImageInWellPath, create_empty_plate, create_ome_zarr_from_array
from ngio.tables import FeatureTable

out = sys.argv[1]
PIX = 0.65
# Known objects, in pixels of level 0: (y0, x0, height, width)
BOXES = [(100, 120, 80, 60), (400, 600, 50, 150), (700, 200, 120, 120), (850, 850, 40, 40)]
wells = [("A", "01", None), ("A", "02", (1024, 1024))]  # the second well is sharded
create_empty_plate(
    out,
    name="spike",
    images=[ImageInWellPath(row=r, column=c, path="0") for r, c, _ in wells],
    overwrite=True,
    ngff_version="0.5",
)
rng = np.random.default_rng(1)
for r, c, shards in wells:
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
    image.add_table("nuclei_features", FeatureTable(df, reference_label="nuclei"))

# A plate table of 10^6 rows in Parquet, with the plate-location columns of the spec.
n, f = 1_000_000, 40
rows = np.array(list("ABCDEFGHIJKLMNOP"))
cols = np.arange(1, 25)
big = pd.DataFrame(rng.random((n, f), dtype=np.float32), columns=[f"feat_{i}" for i in range(f)])
ri, ci = rng.integers(0, 16, n), rng.integers(0, 24, n)
big["feat_0"] += (ri / 16).astype("float32")
big["feat_1"] += (ci / 24).astype("float32")  # a pattern by well
big.insert(0, "row", rows[ri])
big.insert(1, "column", cols[ci].astype("int32"))
big.insert(2, "path_in_well", "0")
big.insert(3, "label", np.arange(1, n + 1, dtype="int64"))
plate = ngio.open_ome_zarr_plate(out)
plate.add_table("big_features", FeatureTable(big.set_index("label")), backend="parquet")

# What the spike needs to check: the truth in pixels, and what ngio wrote.
roi = ngio.open_ome_zarr_container(f"{out}/A/01/0").get_table("nuclei_ROI_table")
print(json.dumps({"boxes_px": BOXES, "pixel_size": PIX}))
print(roi.dataframe.to_string())
