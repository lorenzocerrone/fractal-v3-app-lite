"""The fixture of the ROI viewer: a small OME-Zarr 0.5 plate written by ngio.

Usage: python make_fixture.py <out folder>   (writes <out>/plate.zarr and <out>/truth.json)

Two wells, A/01 (not sharded) and A/02 (sharded), each with one image of 1024 x 1024
pixels at 0.65 um, four bright boxes at known pixels, and:

- a label `nuclei`, one object per box;
- `nuclei_ROI_table`: a masking ROI table (index `label`, a nullable integer);
- `FOV_ROI_table`: a ROI table with one named region per box (index `FieldIndex`, a
  nullable string), as a converter writes fields of view;
- `nuclei_features`: a feature table, which the viewer must refuse as a ROI table.

`truth.json` holds what the tests compare with: the boxes in pixels and the pixel size.
Needs ngio 1.1.6.
"""

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from ngio import ImageInWellPath, Roi, create_empty_plate, create_ome_zarr_from_array
from ngio.tables import FeatureTable, RoiTable

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
plate_path = out / "plate.zarr"
PIX = 0.65
# Known objects, in pixels of level 0: (y0, x0, height, width)
BOXES = [(100, 120, 80, 60), (400, 600, 50, 150), (700, 200, 120, 120), (850, 850, 40, 40)]
FIELDS = [f"FOV_{i}" for i in range(1, len(BOXES) + 1)]
WELLS = [("A", "01", None), ("A", "02", (1024, 1024))]  # the second well is sharded

create_empty_plate(
    str(plate_path),
    name="roi-viewer",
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
        str(plate_path / r / c / "0"),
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
    fovs = [
        Roi.from_values(
            {"y": (y * PIX, h * PIX), "x": (x * PIX, w * PIX)}, name=name, space="world"
        )
        for name, (y, x, h, w) in zip(FIELDS, BOXES, strict=True)
    ]
    image.add_table("FOV_ROI_table", RoiTable(fovs))
    df = pd.DataFrame(
        {
            "label": np.arange(1, len(BOXES) + 1),
            "area": [h * w * PIX**2 for _, _, h, w in BOXES],
        }
    ).set_index("label")
    image.add_table("nuclei_features", FeatureTable(df, reference_label="nuclei"))

truth = {"boxes_px": BOXES, "pixel_size": PIX, "fields": FIELDS, "wells": ["A/01", "A/02"]}
(out / "truth.json").write_text(json.dumps(truth, indent=1))
print(json.dumps(truth))
