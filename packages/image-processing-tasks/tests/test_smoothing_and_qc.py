"""The smoothing and the quality control, with no framework, on a well with one image."""

import ngio
import numpy as np
import pytest
from image_processing_tasks import package
from ngio.common import Roi
from ngio.tables import RoiTable, open_table
from scipy.ndimage import gaussian_filter

SIZE = 0.5  # micrometres per pixel
WELL = "plate.zarr/A/01"


def node(dataset, path, **more):
    return {
        "path": path,
        "dataset_folder": str(dataset),
        "absolute_path": str(dataset / path),
        **more,
    }


def write_plate(folder, data, acquisition=2):
    """A plate with one well and one image of acquisition ``acquisition``."""
    ngio.create_empty_plate(
        folder / "plate.zarr",
        name="plate",
        images=[ngio.ImageInWellPath(row="A", column="01", path="0", acquisition_id=acquisition)],
        ngff_version="0.5",
    )
    image = folder / f"{WELL}/0"
    ngio.create_ome_zarr_from_array(
        image,
        data,
        pixelsize=SIZE,
        axes_names="czyx",
        channels_meta=["DAPI", "GFP"],
        levels=2,
        ngff_version="0.5",
        consolidation_mode="auto",
    )
    roi = Roi.from_values({"x": (0.0, 16.0), "y": (0.0, 16.0), "z": (0.0, 1.0)}, name="FOV_1")
    ngio.open_ome_zarr_container(image).add_table("FOV_ROI_table", RoiTable([roi]))
    return folder


def texture(seed=0):
    rng = np.random.default_rng(seed)
    return rng.integers(0, 4000, (2, 1, 32, 32)).astype("uint16")


def smooth(folder, sigma):
    return package.run(
        "gaussian_smoothing",
        {
            "primary": {"name": "image", "node": node(folder, f"{WELL}/0")},
            "secondary": {"well": node(folder, WELL)},
            "parameters": {"sigma": sigma},
        },
    )


def check(folder, **parameters):
    return package.run(
        "quality_control",
        {
            "primary": {"name": "image", "node": node(folder, f"{WELL}/0")},
            "parameters": {"channel": "DAPI", **parameters},
        },
    )


def test_the_smoothing_in_micrometres(tmp_path):
    data = texture()
    folder = write_plate(tmp_path / "screen", data)
    output = smooth(folder, sigma=1.0)
    assert [(one["type"], one["path"]) for one in output["changesets"]] == [
        ("add_image", f"{WELL}/0_smooth"),
        ("add_table", f"{WELL}/0_smooth/tables/FOV_ROI_table"),
    ]
    assert output["changesets"][0]["values"] == {"acquisition": 2}
    smoothed = ngio.open_ome_zarr_container(folder / f"{WELL}/0_smooth")
    assert smoothed.levels == 2 and smoothed.channel_labels == ["DAPI", "GFP"]
    image = smoothed.get_image()
    assert str(image.dtype) == "uint16" and image.shape == data.shape
    # One micrometre is two pixels; channels and z are not mixed.
    expected = np.rint(gaussian_filter(data.astype("float32"), (0, 0, 2, 2))).astype("uint16")
    np.testing.assert_array_equal(image.get_as_numpy(), expected)
    assert image.get_as_numpy().std() < data.std()


def test_the_scores_and_the_verdict(tmp_path):
    data = texture()
    data[0, 0, :4, :4] = 65535  # 16 saturated pixels of 1024 in DAPI
    folder = write_plate(tmp_path / "screen", data)
    output = check(folder, min_focus=0.0, max_saturated=0.05)
    (changeset,) = output["changesets"]
    assert changeset["path"] == f"{WELL}/0/tables/qc"
    values = changeset["values"]
    assert values["qc_pass"] is True
    assert values["saturated"] == pytest.approx(16 / 1024)
    assert values["focus"] > 0
    row = open_table(folder / f"{WELL}/0/tables/qc", mode="r").dataframe.loc["0"]
    assert row["focus"] == pytest.approx(values["focus"])


@pytest.mark.parametrize(
    ("parameters", "passes"),
    [
        ({"max_saturated": 0.01}, False),  # too many saturated pixels
        ({"max_saturated": 0.05, "min_focus": 10.0}, False),  # not sharp enough
        ({"max_saturated": 0.05}, True),
    ],
)
def test_each_limit(tmp_path, parameters, passes):
    data = texture()
    data[0, 0, :4, :4] = 65535
    folder = write_plate(tmp_path / "screen", data)
    assert check(folder, **parameters)["changesets"][0]["values"]["qc_pass"] is passes


def test_a_sharp_image_has_more_focus_than_a_blurred_one(tmp_path):
    sharp = write_plate(tmp_path / "sharp", texture())
    blurred = texture()
    blurred[0, 0] = gaussian_filter(blurred[0, 0].astype("float32"), 3).astype("uint16")
    soft = write_plate(tmp_path / "soft", blurred)
    focus = lambda folder: check(folder)["changesets"][0]["values"]["focus"]  # noqa: E731
    assert focus(sharp) > 10 * focus(soft)
