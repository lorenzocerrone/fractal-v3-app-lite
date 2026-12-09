"""The reproduction of the ngio issue in issue.md (ngio 1.1.6): a plate table made by
ngio's own path keeps the `region` of an image table. Run it in a folder of your own,
in an environment with ngio: `pixi run -e explorer-fixtures python repro.py`."""

import json

import ngio
import numpy as np
import pandas as pd
from ngio import ImageInWellPath, create_empty_plate, create_ome_zarr_from_array
from ngio.tables import FeatureTable

store = "repro_plate.zarr"
wells = [("A", "01"), ("A", "02")]
plate = create_empty_plate(
    store,
    name="test",
    images=[ImageInWellPath(row=r, column=c, path="0") for r, c in wells],
    overwrite=True,
    ngff_version="0.5",
)
for r, c in wells:
    image = create_ome_zarr_from_array(
        f"{store}/{r}/{c}/0",
        np.zeros((64, 64), dtype="uint16"),
        pixelsize=1.0,
        levels=1,
        overwrite=True,
        ngff_version="0.5",
    )
    image.derive_label("nuclei")
    df = pd.DataFrame({"label": [1, 2], "area": [10.0, 20.0]}).set_index("label")
    image.add_table("nuclei_features", FeatureTable(df, reference_label="nuclei"))

plate = ngio.open_ome_zarr_plate(store)
first = plate.get_image("A", "01", "0").get_table_as("nuclei_features", FeatureTable)
print("image table before:", first.meta.region, first.meta.index_key)

combined = plate.concatenate_image_tables_as("nuclei_features", FeatureTable)
plate.add_table("nuclei_features", combined, backend="parquet")

with open(f"{store}/tables/nuclei_features/zarr.json") as file:
    attrs = json.load(file)["attributes"]
print("ngio", ngio.__version__)
print("plate table region:", attrs["region"])
print("plate table reference_label:", combined.reference_label)
print("image table after concat:", first.meta.region, first.meta.index_key, first.meta.index_type)
