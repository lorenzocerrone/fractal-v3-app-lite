"""The object of a feature table of an image with the largest value of a column, and its box.

What a click on that point of the scatter of the table must open: its label, and the
row of that label in the masking ROI table of the image, read with ngio. Written as
JSON for the tests of the explorer (tests/real.spec.js).

Run in the environment `explorer-fixtures`:

    python real_object.py <plate.zarr> <row> <column> <image> <feature table> \
        <column> <masking ROI table> <output.json>
"""

import json
import sys
from pathlib import Path

import ngio

plate_path, row, column, image_path, features, feature, masking, out = sys.argv[1:9]
image = ngio.open_ome_zarr_plate(plate_path, mode="r").get_image(row, column, image_path)
table = image.get_table(features).dataframe
largest = table[feature].max()
assert (table[feature] == largest).sum() == 1, f"more than one object with the largest {feature}"
label = table[feature].idxmax()
rois = image.get_table(masking).dataframe
# A table of Fractal v2 keeps the label in a column, and its own index beside it.
roi = rois[rois["label"].astype(str) == str(label)].iloc[0] if "label" in rois else rois.loc[label]
box = {
    "x": float(roi["x_micrometer"]),
    "y": float(roi["y_micrometer"]),
    "lenX": float(roi["len_x_micrometer"]),
    "lenY": float(roi["len_y_micrometer"]),
}
found = {"label": str(label), "value": float(largest), "box": box}
Path(out).write_text(json.dumps(found, indent=2))
