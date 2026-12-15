"""The sample acquisition of the demo: the converter reads it as any acquisition, with
the channel DAPI and the conditions of its wells, and the drug shows in the images."""

import csv

import numpy as np
import tifffile
from cellvoyager_converter import package
from cellvoyager_converter.sample import make_cycles, make_sample, plate, shift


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


def _found(reference: np.ndarray, moved: np.ndarray) -> tuple[int, int]:
    """How far ``moved`` is from ``reference``, in pixels (y, x): the top of their
    correlation."""
    one = np.fft.fft2(reference - reference.mean())
    other = np.fft.fft2(moved - moved.mean())
    y, x = np.unravel_index(np.argmax(np.fft.ifft2(other * one.conj()).real), reference.shape)
    height, width = reference.shape
    return (
        int(y) if y < height // 2 else int(y) - height,
        int(x) if x < width // 2 else int(x) - width,
    )


def test_the_second_cycle_is_the_first_moved_by_the_shift_of_its_well(tmp_path):
    folder = make_cycles(str(tmp_path / "raw"), "B", 3, 2)
    assert sorted(p.name for p in folder.iterdir()) == ["conditions.csv", "cycle0", "cycle1"]
    first = sorted((folder / "cycle0").glob("*.tif"))
    second = sorted((folder / "cycle1").glob("*.tif"))
    # One channel in the first cycle, two in the second: 3 wells of 2 fields.
    assert (len(first), len(second)) == (6, 12)
    assert "DAPI" in (folder / "cycle0" / "Sample-Cardiomyocytes.mes").read_text()
    assert "Marker" in (folder / "cycle1" / "Sample-Cardiomyocytes.mes").read_text()
    for well in range(3):
        assert shift(well)[0] % 4 == 0 and shift(well)[1] % 4 == 0
        for number in range(2):
            reference = tifffile.imread(first[2 * well + number]).astype(float)
            dapi = tifffile.imread(second[4 * well + 2 * number]).astype(float)
            assert not np.array_equal(reference, dapi)  # its own noise
            assert _found(reference, dapi) == shift(well)
    # The marker is brighter with the dose, well by well.
    marker = [
        np.mean([tifffile.imread(second[4 * well + 2 * n + 1]).mean() for n in range(2)])
        for well in range(3)
    ]
    assert marker == sorted(marker)


def test_the_converter_reads_the_two_cycles_as_one_plate(tmp_path):
    folder = make_cycles(str(tmp_path / "raw"), "B", 2, 2)
    dataset = tmp_path / "dataset"
    dataset.mkdir()
    for cycle in (0, 1):
        out = package.run(
            "convert_cellvoyager_init",
            {
                "dataset_folder": str(dataset),
                "parameters": {
                    "acquisition_path": str(folder / f"cycle{cycle}"),
                    "plate_name": "plate",
                    "acquisition_id": cycle,
                    "condition_table_path": str(folder / "conditions.csv"),
                },
            },
        )
        changes = out["changesets"]
        assert [c["name"] for c in changes if c["type"] == "add_well"] == ["B/03", "B/04"]
        units = [c for c in changes if c["type"] == "add_value"]
        # The image of a cycle has the number of the cycle as its name.
        assert [unit["value"]["image"] for unit in units] == [str(cycle)] * 2
        # A tile for each field and each channel: one channel, then two.
        assert [unit["value"]["tiles"] for unit in units] == [2 * (cycle + 1)] * 2
