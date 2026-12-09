"""What the explorer must show for a plate table, computed with polars.

The done check of phase 6 (docs/explorer.md): the heatmap of a feature by well in the
page equals the one that polars computes from the same table. This writes the mean,
the median and the count of a feature by well, with no filter and after a range filter
on another column, as `{ "A01": value, ... }`.

Run in the environment `explorer-fixtures`:

    python expected.py <table.parquet> <output.json> <feature> <column> <min> <max> \
        [<conditions.json>]

With `conditions.json`, `{"A01": "DMSO", ...}`: the value of a condition of each well,
and the same statistics by that value, the wells with none as `(none)`, after the
filter, as the table by condition of the explorer shows them.
"""

import json
import sys
from pathlib import Path

import polars as pl

parquet, out, feature, column = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3], sys.argv[4]
low, high = float(sys.argv[5]), float(sys.argv[6])
table = pl.read_parquet(parquet, columns=list(dict.fromkeys(["row", "column", feature, column])))


def by_well(frame: pl.DataFrame) -> dict:
    grouped = frame.group_by("row", "column").agg(
        mean=pl.col(feature).cast(pl.Float64).mean(),
        median=pl.col(feature).cast(pl.Float64).median(),
        count=pl.len(),
    )
    well = pl.col("row") + pl.col("column").cast(pl.String).str.zfill(2)
    grouped = grouped.with_columns(well=well).sort("well")
    return {
        stat: dict(zip(grouped["well"], grouped[stat].to_list(), strict=True))
        for stat in ("mean", "median", "count")
    }


def stats(grouped) -> dict:
    return {
        stat: dict(zip(grouped["key"], grouped[stat].to_list(), strict=True))
        for stat in ("mean", "median", "count")
    }


def by_condition(frame: pl.DataFrame, of_well: dict) -> dict:
    well = pl.col("row") + pl.col("column").cast(pl.String).str.zfill(2)
    keyed = frame.with_columns(key=well.replace_strict(of_well, default="(none)"))
    grouped = keyed.group_by("key").agg(
        mean=pl.col(feature).cast(pl.Float64).mean(),
        median=pl.col(feature).cast(pl.Float64).median(),
        count=pl.len(),
    )
    return stats(grouped)


filtered = table.filter(pl.col(column).is_between(low, high))
result = {
    "rows": table.height,
    "feature": feature,
    "all": by_well(table),
    "filter": {"column": column, "min": low, "max": high, "kept": filtered.height},
    "filtered": by_well(filtered),
}
if len(sys.argv) > 7:
    of_well = json.loads(Path(sys.argv[7]).read_text())
    result["conditions"] = {"of_well": of_well, "filtered": by_condition(filtered, of_well)}
out.write_text(json.dumps(result))
