"""What the explorer must show on the plate table of the spike, computed with polars.

The done check of phase 6 (docs/explorer.md): the heatmap of a feature by well in the
page equals the one that polars computes from the same table. This writes, for the
plate table `big_features`, the mean, the median and the count of `feat_0` by well, with
no filter and after the filter `0.5 <= feat_1 <= 1.0`, as `{ "A01": value, ... }`.

Run in the environment `explorer-fixtures`:

    python expected.py <dataset folder> <output.json>
"""

import json
import sys
from pathlib import Path

import polars as pl

dataset, out = Path(sys.argv[1]), Path(sys.argv[2])
table = pl.read_parquet(
    dataset / "plate.zarr/tables/big_features/table.parquet",
    columns=["row", "column", "feat_0", "feat_1"],
)


def by_well(frame: pl.DataFrame) -> dict:
    grouped = frame.group_by("row", "column").agg(
        mean=pl.col("feat_0").cast(pl.Float64).mean(),
        median=pl.col("feat_0").cast(pl.Float64).median(),
        count=pl.len(),
    )
    well = pl.col("row") + pl.col("column").cast(pl.String).str.zfill(2)
    grouped = grouped.with_columns(well=well).sort("well")
    return {
        stat: dict(zip(grouped["well"], grouped[stat].to_list(), strict=True))
        for stat in ("mean", "median", "count")
    }


filtered = table.filter(pl.col("feat_1").is_between(0.5, 1.0))
result = {
    "rows": table.height,
    "all": by_well(table),
    "filter": {"column": "feat_1", "min": 0.5, "max": 1.0, "kept": filtered.height},
    "filtered": by_well(filtered),
}
out.write_text(json.dumps(result))
