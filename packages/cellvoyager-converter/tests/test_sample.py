"""The sample acquisition of the demo: the converter reads it as any acquisition, with
the channel DAPI and the conditions of its wells, and the drug shows in the images."""

import csv

import numpy as np
import tifffile
from cellvoyager_converter import package
from cellvoyager_converter.sample import make_sample, plate


def test_the_plate_has_a_control_and_growing_doses():
    wells = plate("B", 4)
    assert [(w.column, w.drug, w.dose) for w in wells] == [
        (3, "DMSO", 0.0),
        (4, "Compound X", 0.1),
        (5, "Compound X", 1.0),
        (6, "Compound X", 10.0),
    ]
    assert [round(w.effect, 2) for w in wells] == [0.0, 0.05, 0.3, 0.55]


def test_the_converter_reads_the_sample(tmp_path):
    acquisition = make_sample(str(tmp_path / "raw"), "BC", 2, 4)
    conditions = tmp_path / "raw" / "conditions.csv"
    rows = list(csv.DictReader(conditions.open()))
    assert [(r["row"], r["column"], r["drug"]) for r in rows] == [
        ("B", "3", "DMSO"),
        ("B", "4", "Compound X"),
        ("C", "3", "DMSO"),
        ("C", "4", "Compound X"),
    ]
    dataset = tmp_path / "dataset"
    dataset.mkdir()
    out = package.run(
        "convert_cellvoyager_init",
        {
            "dataset_folder": str(dataset),
            "parameters": {
                "acquisition_path": str(acquisition),
                "plate_name": "plate",
                "condition_table_path": str(conditions),
            },
        },
    )
    changes = out["changesets"]
    wells = [c["name"] for c in changes if c["type"] == "add_well"]
    units = [c["value"] for c in changes if c["type"] == "add_value"]
    assert wells == ["B/03", "B/04", "C/03", "C/04"]
    assert all(unit["tiles"] == 4 for unit in units)


def test_the_drug_takes_away_nuclei(tmp_path):
    acquisition = make_sample(str(tmp_path), "B", 4, 2)
    files = sorted(acquisition.glob("*.tif"))
    assert len(files) == 8
    image = tifffile.imread(files[0])
    assert image.dtype == np.uint16 and image.shape == (512, 512)
    # The share of bright pixels falls with the dose, well by well.
    bright = [
        np.mean([(tifffile.imread(f) > 700).mean() for f in files[2 * w : 2 * w + 2]])
        for w in range(4)
    ]
    assert bright == sorted(bright, reverse=True)
    assert bright[3] < 0.6 * bright[0]
    # No two fields are the same.
    assert not np.array_equal(tifffile.imread(files[0]), tifffile.imread(files[1]))
