"""A small copy of a real plate of OME-Zarr 0.4, for the tests of the explorer.

The plate is read only. The copy has a few of its wells, each image and label with its
coarsest levels only (the multiscales of the copy list just those, so it is valid
OME-Zarr), and every table of each image, whole. Then a plate table that the plate does
not have: the feature table of one name of each image, joined with ngio, in Parquet,
with the plate-location columns of the ngio specification (`row`, `column`,
`path_in_well`), as the plate-table task of basic-analysis-tasks writes it.

Run in the environment `explorer-fixtures`:

    python copy_plate.py <plate.zarr> <copy/plate.zarr> [--wells 4] [--levels 2] \
        [--table nuclei_measurements_apx]
"""

import argparse
import json
import shutil
from pathlib import Path

import ngio
import pandas as pd
from ngio.tables import FeatureTable


def read_json(path: Path) -> dict:
    return json.loads(path.read_text())


def write_json(path: Path, document: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(document, indent=2))


def copy_multiscale(source: Path, target: Path, levels: int) -> None:
    """An image or a label with its coarsest `levels` levels, and its metadata."""
    attributes = read_json(source / ".zattrs")
    multiscale = attributes["multiscales"][0]
    kept = multiscale["datasets"][-levels:]
    multiscale["datasets"] = kept
    write_json(target / ".zattrs", attributes)
    shutil.copy(source / ".zgroup", target / ".zgroup")
    for dataset in kept:
        shutil.copytree(source / dataset["path"], target / dataset["path"])


def copy_image(source: Path, target: Path, levels: int) -> None:
    copy_multiscale(source, target, levels)
    labels = source / "labels"
    if (labels / ".zattrs").exists():
        target_labels = target / "labels"
        target_labels.mkdir(parents=True)
        for name in (".zattrs", ".zgroup"):
            shutil.copy(labels / name, target_labels / name)
        for label in read_json(labels / ".zattrs").get("labels", []):
            copy_multiscale(labels / label, target_labels / label, levels)
    if (source / "tables").exists():
        shutil.copytree(source / "tables", target / "tables")


def copy_plate(source: Path, target: Path, wells: int, levels: int) -> list[str]:
    """The plate with `wells` of its wells, spread over it; the paths of the wells copied."""
    attributes = read_json(source / ".zattrs")
    plate = attributes["plate"]
    every = plate["wells"]
    step = max(1, len(every) // wells)
    chosen = every[::step][:wells]
    # The rows and the columns stay whole: the wells name them by their index.
    plate["wells"] = chosen
    write_json(target / ".zattrs", attributes)
    shutil.copy(source / ".zgroup", target / ".zgroup")
    for well in chosen:
        path = well["path"]
        well_attributes = read_json(source / path / ".zattrs")
        write_json(target / path / ".zattrs", well_attributes)
        shutil.copy(source / path / ".zgroup", target / path / ".zgroup")
        row = path.split("/")[0]
        shutil.copy(source / row / ".zgroup", target / row / ".zgroup")
        for image in well_attributes["well"]["images"]:
            copy_image(source / path / image["path"], target / path / image["path"], levels)
    return [well["path"] for well in chosen]


def write_plate_table(target: Path, name: str) -> int:
    """The feature tables `name` of the images, joined in a plate table, with ngio."""
    plate = ngio.open_ome_zarr_plate(str(target))
    frames = []
    for well in plate.wells_paths():
        row, column = well.split("/")
        for image in plate.get_well(row, column).paths():
            frame = plate.get_image(row, column, image).get_table(name).dataframe.reset_index()
            place = [("row", row), ("column", int(column)), ("path_in_well", image)]
            for key, value in reversed(place):
                frame.insert(0, key, value)
            frames.append(frame)
    joined = pd.concat(frames, ignore_index=True)
    # Text, not categories: the categories of each image differ (well_name).
    for column in joined.columns:
        if isinstance(joined[column].dtype, pd.CategoricalDtype):
            joined[column] = joined[column].astype(str)
    # The label is not unique over the plate: the index is the row of the plate table.
    joined.index.name = "index"
    plate.add_table(name, FeatureTable(joined), backend="parquet")
    return len(joined)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("source", type=Path, help="the plate.zarr to copy, read only")
    parser.add_argument("target", type=Path, help="the plate.zarr of the copy, made anew")
    parser.add_argument("--wells", type=int, default=4)
    parser.add_argument("--levels", type=int, default=2)
    parser.add_argument("--table", default="nuclei_measurements_apx")
    args = parser.parse_args()
    if args.target.exists():
        shutil.rmtree(args.target)
    wells = copy_plate(args.source, args.target, args.wells, args.levels)
    rows = write_plate_table(args.target, args.table)
    print(f"{args.target}: wells {', '.join(wells)}; the plate table {args.table}, {rows} rows")


if __name__ == "__main__":
    main()
