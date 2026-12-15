"""The registration runs with no framework, from hand-written task inputs, on a plate
with one well and two acquisitions: the second is the first with each field moved by a
known shift."""

import json

import ngio
import numpy as np
import pytest
from image_processing_tasks import package
from ngio.common import Roi
from ngio.tables import RoiTable, open_table
from scipy.ndimage import gaussian_filter

SIZE = 0.5  # micrometres per pixel
SHAPE = (64, 128)  # y, x: two fields side by side, each 64 by 64
PAD = 16
# The shift of each field of the second acquisition, in pixels (y, x).
SHIFTS = {"FOV_1": (3, -5), "FOV_2": (-2, 4)}
FIELDS = {"FOV_1": slice(0, 64), "FOV_2": slice(64, 128)}  # along x


def node(dataset, path, **more):
    return {
        "path": path,
        "dataset_folder": str(dataset),
        "absolute_path": str(dataset / path),
        **more,
    }


def canvas():
    """A texture larger than the image, so that a moved field still reads texture."""
    noise = np.random.default_rng(0).random((SHAPE[0] + 2 * PAD, SHAPE[1] + 2 * PAD))
    return (gaussian_filter(noise, 2) * 60000).astype("uint16")


def images():
    """The reference, and the moving image: the moving image at q is the reference at
    q + shift, so the moving image moved by the shift is the reference."""
    texture = canvas()
    reference = texture[PAD:-PAD, PAD:-PAD]
    moving = np.zeros_like(reference)
    for name, (dy, dx) in SHIFTS.items():
        xs = FIELDS[name]
        moving[:, xs] = texture[
            PAD + dy : PAD + dy + SHAPE[0], PAD + dx + xs.start : PAD + dx + xs.stop
        ]
    return reference, moving


@pytest.fixture
def plate(tmp_path):
    folder = tmp_path / "screen"
    ngio.create_empty_plate(
        folder / "plate.zarr",
        name="plate",
        images=[
            ngio.ImageInWellPath(row="A", column="01", path="0", acquisition_id=0),
            ngio.ImageInWellPath(row="A", column="01", path="1", acquisition_id=1),
        ],
        ngff_version="0.5",
    )
    for path, data in zip(("0", "1"), images(), strict=True):
        image = folder / f"plate.zarr/A/01/{path}"
        ngio.create_ome_zarr_from_array(
            image,
            data[None, None],
            pixelsize=SIZE,
            axes_names="czyx",
            channels_meta=["DAPI"],
            levels=2,
            ngff_version="0.5",
            consolidation_mode="auto",
        )
        rois = [
            Roi.from_values(
                {
                    "x": (xs.start * SIZE, (xs.stop - xs.start) * SIZE),
                    "y": (0.0, SHAPE[0] * SIZE),
                    "z": (0.0, 1.0),
                },
                name=name,
            )
            for name, xs in FIELDS.items()
        ]
        ngio.open_ome_zarr_container(image).add_table("FOV_ROI_table", RoiTable(rois))
    return folder


WELL = "plate.zarr/A/01"


def calculate(folder, level=0):
    return package.run(
        "calculate_registration",
        {
            "primary": {"name": "image", "node": node(folder, f"{WELL}/1")},
            "secondary": {"reference": node(folder, f"{WELL}/0")},
            "parameters": {"channel": "DAPI", "level": level},
        },
    )


def consensus(folder):
    return package.run(
        "registration_consensus",
        {
            "primary": {"name": "well", "node": node(folder, WELL)},
            "secondary": {"tables": [node(folder, f"{WELL}/1/tables/registration")]},
            "parameters": {},
        },
    )


def apply(folder, image, registration=None):
    secondary = {
        "well": node(folder, WELL),
        "consensus": node(folder, f"{WELL}/tables/registration_consensus"),
    }
    if registration:
        secondary["registration"] = node(folder, registration)
    return package.run(
        "apply_registration",
        {
            "primary": {"name": "image", "node": node(folder, f"{WELL}/{image}")},
            "secondary": secondary,
            "parameters": {},
        },
    )


def kind(table) -> tuple:
    """What the group of a table says it is, by the ngio table specification.

    A page that lists the tables goes by `type`: with none, the table is "not an ngio
    table" for it.
    """
    attributes = json.loads((table / "zarr.json").read_text())["attributes"]
    return attributes.get("type"), attributes.get("table_version"), attributes.get("index_key")


@pytest.mark.parametrize("level", [0, 1])
def test_the_shift_of_each_field(plate, level):
    output = calculate(plate, level)
    assert [(one["type"], one["path"]) for one in output["changesets"]] == [
        ("add_table", f"{WELL}/1/tables/registration")
    ]
    assert kind(plate / WELL / "1/tables/registration") == ("generic_table", "1", "field")
    shifts = open_table(plate / WELL / "1/tables/registration", mode="r").dataframe
    for name, (dy, dx) in SHIFTS.items():
        # Within one pixel of the level, in micrometres.
        tolerance = SIZE * 2**level
        assert shifts.loc[name, "translation_y"] == pytest.approx(dy * SIZE, abs=tolerance)
        assert shifts.loc[name, "translation_x"] == pytest.approx(dx * SIZE, abs=tolerance)


def test_the_consensus_and_the_registered_images(plate):
    calculate(plate)
    output = consensus(plate)
    assert [(one["type"], one["path"]) for one in output["changesets"]] == [
        ("add_table", f"{WELL}/tables/registration_consensus")
    ]
    assert kind(plate / WELL / "tables/registration_consensus") == ("generic_table", "1", "field")
    regions = open_table(plate / WELL / "tables/registration_consensus", mode="r").dataframe
    assert regions.index.name == "field"
    # The reference has no shift: the region is from the largest shift to the smallest.
    assert dict(regions.loc["FOV_1"]) == pytest.approx(
        {"start_y": 3 * SIZE, "start_x": 0.0, "end_y": 0.0, "end_x": -5 * SIZE}
    )
    assert dict(regions.loc["FOV_2"]) == pytest.approx(
        {"start_y": 0.0, "start_x": 4 * SIZE, "end_y": -2 * SIZE, "end_x": 0.0}
    )

    first = apply(plate, "0")
    second = apply(plate, "1", f"{WELL}/1/tables/registration")
    assert [(one["type"], one["path"]) for one in first["changesets"]] == [
        ("add_image", f"{WELL}/0_registered"),
        ("add_table", f"{WELL}/0_registered/tables/FOV_ROI_table"),
    ]
    assert second["changesets"][0]["values"] == {"acquisition": 1}
    assert first["changesets"][0]["values"] == {"acquisition": 0}
    read = lambda name: np.squeeze(  # noqa: E731
        ngio.open_ome_zarr_container(plate / WELL / name).get_image().get_as_numpy()
    )
    reference, registered = read("0_registered"), read("1_registered")
    assert registered.shape == reference.shape == SHAPE
    # Inside the consensus the two are the same pixels; around it, 0.
    inside = np.zeros(SHAPE, bool)
    inside[3:64, 0:59] = True  # FOV_1: y from 3, x to 64 - 5
    inside[0:62, 68:128] = True  # FOV_2: y to 64 - 2, x from 64 + 4
    np.testing.assert_array_equal(registered[inside], reference[inside])
    assert not registered[~inside].any() and not reference[~inside].any()
    # The reference registered is the reference, cropped.
    np.testing.assert_array_equal(reference[inside], images()[0][inside])


def test_a_well_with_no_registration_table(plate):
    with pytest.raises(ValueError, match="no registration table"):
        package.run(
            "registration_consensus",
            {
                "primary": {"name": "well", "node": node(plate, WELL)},
                "secondary": {"tables": []},
                "parameters": {},
            },
        )


def test_a_3d_image_is_refused(tmp_path):
    folder = tmp_path / "screen"
    for path in ("0", "1"):
        image = folder / f"plate.zarr/A/01/{path}"
        ngio.create_ome_zarr_from_array(
            image,
            np.zeros((1, 4, 16, 16), "uint16"),
            pixelsize=SIZE,
            axes_names="czyx",
            channels_meta=["DAPI"],
            ngff_version="0.5",
            consolidation_mode="auto",
        )
        roi = Roi.from_values({"x": (0.0, 8.0), "y": (0.0, 8.0), "z": (0.0, 4.0)}, name="FOV_1")
        ngio.open_ome_zarr_container(image).add_table("FOV_ROI_table", RoiTable([roi]))
    with pytest.raises(ValueError, match="the registration is in 2D"):
        calculate(folder)
