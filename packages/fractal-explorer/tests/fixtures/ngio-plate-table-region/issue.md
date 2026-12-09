**Title:** Plate-level feature tables should have `region: None`

* ngio version: 1.1.6 (also on `main`)

`plate.concatenate_image_tables_as(...)` followed by `plate.add_table(...)` keeps the `region` of the first image table (`{"path": "../labels/nuclei"}`). At the plate level this points to `<plate>/labels/nuclei`, which does not exist. `concatenate_tables` copies `table0.meta` as is.

A plate-level feature table should have `region: None`, because the `row` / `column` / `path_in_well` columns already locate each row. This also needs a spec change: `feature_table.md` lists `region` as required.

```python
plate = ngio.open_ome_zarr_plate(store)  # images with FeatureTable(df, reference_label="nuclei")
combined = plate.concatenate_image_tables_as("nuclei_features", FeatureTable)
plate.add_table("nuclei_features", combined)
print(combined.meta.region)  # path='../labels/nuclei', expected None
```
