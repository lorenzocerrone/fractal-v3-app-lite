"""The two tasks of the converter: a scan task that reads the acquisition and returns
the plate, its wells and one unit for each image, and a task that writes the image of
one unit.

The converter of Fractal v2 creates the plate with every well and every image in its
lists before one image is written. Here a list is of the apply: the scan task writes
the plate and each well with empty lists, and the apply adds a well or an image to a
list when its job has ended.

The value of a unit is small and says what the image is made of, and not how: the
description of the tiles of one image is near the limit of a value, and holds the
path of each file. The task of a unit reads the acquisition again and takes its image.
"""

from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Any, Literal

import ngio
from fractal_task_lib import (
    Field,
    Node,
    Package,
    add_image,
    add_plate,
    add_table,
    add_value,
    add_well,
)
from fractal_uzh_converters.yokogawa.cellvoyager._utils import (
    CellVoyagerAcquisitionModel,
    parse_cellvoyager_metadata,
)
from ome_zarr_converters_tools import ConverterOptions, ImageInPlate, OverwriteMode, TiledImage
from ome_zarr_converters_tools.pipelines import (
    build_default_registration_pipeline,
    tiled_image_creation_pipeline,
)

package = Package("cellvoyager-converter", "0.1.0", command="cellvoyager-converter")

MEASUREMENT = "MeasurementData.mlf"


def _options(levels: int = 5) -> ConverterOptions:
    options = ConverterOptions()
    options.omezarr_options.ngff_version = "0.5"
    options.omezarr_options.levels.num_levels = levels  # pyright: ignore[reportAttributeAccessIssue]
    return options


def _parse(
    path: str,
    plate_name: str,
    acquisition_id: int,
    image_extension: str,
    condition_table_path: str | None = None,
):
    """Each image of the acquisition, by its well and its name in the well. With a
    condition table, each image has the conditions of its well as attributes, which the
    writer of the image puts in its table ``condition_table``."""
    if not (Path(path) / MEASUREMENT).is_file():
        # Before the first write: a path with a mistake gives no empty plate.
        raise ValueError(f"{path} is not a CellVoyager acquisition: it holds no {MEASUREMENT}")
    acquisition = CellVoyagerAcquisitionModel(
        path=path,
        plate_name=plate_name,
        acquisition_id=acquisition_id,
        image_extension=image_extension,  # pyright: ignore[reportArgumentType]
        advanced={"condition_table_path": condition_table_path},  # pyright: ignore[reportArgumentType]
    )
    found: dict[tuple[str, str, str], TiledImage] = {}
    for image in parse_cellvoyager_metadata(
        acquisition_model=acquisition, converter_options=_options()
    ):
        place = image.collection
        if not isinstance(place, ImageInPlate):
            raise ValueError(f"the image {image.path} is not an image of a plate")
        # The names of the row and of the column are the ones of the path of the well,
        # as in a plate of Fractal v2: ``C/02``.
        row, column = place.well_path().split("/")[-2:]
        found[(row, column, place.path_in_well())] = image
    return found


def _file(path: str) -> dict:
    """What a unit holds of the condition table: its path, its size and the time of its
    change, so that a new version of the file converts the images again."""
    file = Path(path)
    if not file.is_file():
        # Before the first write, as for a raw folder with a mistake.
        raise ValueError(f"the condition table {path} does not exist")
    stat = file.stat()
    return {
        "condition_table_path": str(file),
        "condition_table_size": stat.st_size,
        "condition_table_modified": datetime.fromtimestamp(stat.st_mtime, UTC).isoformat(),
    }


@package.scan_task(
    outputs={
        "plate": {
            "promise": "exact",
            "type": "plate",
            "role": "plate",
            "name": "{plate_name}",
            "path": "{plate_name}.zarr",
            "description": "The plate of the acquisition.",
        },
        "well": {
            "promise": "maybe",
            "type": "well",
            "role": "well",
            "description": "One well for each well of the acquisition.",
        },
        "unit": {
            "promise": "maybe",
            "type": "auxiliary",
            "role": "unit",
            "description": "One unit for each image of a well: what to convert.",
        },
    }
)
def convert_cellvoyager_init(
    dataset: Node,
    acquisition_path: Annotated[
        str,
        Field(description="The folder of the acquisition: the one that holds MeasurementData.mlf."),
    ],
    plate_name: Annotated[
        str, Field(description="The name of the plate: its folder is <name>.zarr in the dataset.")
    ],
    acquisition_id: Annotated[
        int,
        Field(
            ge=0,
            description="The number of this acquisition, for a plate that was imaged more than "
            "once: 0 for the first.",
        ),
    ] = 0,
    image_extension: Annotated[
        Literal[".tif", ".png"],
        Field(description="The type of the files of the images in the folder of the acquisition."),
    ] = ".tif",
    condition_table_path: Annotated[
        str | None,
        Field(
            description="A CSV file of the conditions of the wells: the columns row (B) and "
            "column (3), then one column for each condition. When empty (none), the wells have "
            "no conditions."
        ),
    ] = None,
):
    """Read the folder of one CellVoyager acquisition, and return the plate, its wells
    and one unit for each image. ``acquisition_path`` holds ``MeasurementData.mlf``.

    ``condition_table_path`` names a CSV file of the conditions of the wells: a column
    ``row`` (``B``), a column ``column`` or ``col`` (``3``), optionally ``acquisition``,
    then one column for each condition (``drug``, ``dose``). The conversion of each
    image writes the conditions of its well in its table ``condition_table``."""
    conditions = _file(condition_table_path) if condition_table_path else {}
    images = _parse(
        acquisition_path, plate_name, acquisition_id, image_extension, condition_table_path
    )
    plate = add_plate(dataset, plate_name, output="plate")
    if not (plate.folder / "zarr.json").exists():
        ngio.create_empty_plate(plate.folder, name=plate_name, ngff_version="0.5")
    stat = (Path(acquisition_path) / MEASUREMENT).stat()
    # A text, and not a number of nanoseconds: the hash of a value takes no integer
    # above 2**53.
    modified = datetime.fromtimestamp(stat.st_mtime, UTC).isoformat()
    nodes: list[Any] = [plate]  # new nodes, and the dicts of the values
    wells = {}
    for (row, column, name), image in sorted(images.items()):
        if (row, column) not in wells:
            well = wells[(row, column)] = add_well(plate, row, column, output="well")
            if not (well.folder / "zarr.json").exists():
                ngio.create_empty_well(well.folder, ngff_version="0.5")
            nodes.append(well)
        value = {
            "acquisition_path": acquisition_path,
            "plate_name": plate_name,
            "acquisition_id": acquisition_id,
            "image_extension": image_extension,
            "row": row,
            "column": column,
            "image": name,
            "tiles": len(image.regions),
            "measurement_size": stat.st_size,
            "measurement_modified": modified,
            # Only with a condition table: the units of a plate with none keep their
            # hash, and the images are not converted again.
            **conditions,
        }
        nodes.append(add_value(wells[(row, column)], name, value, output="unit", role="unit"))
    return nodes


@package.task(
    primary={
        "name": "unit",
        "accepts": {"type": "auxiliary", "role": "unit"},
        "description": "The image to convert.",
    },
    secondary={
        "well": {
            "accepts": {"type": "well"},
            "writable": True,
            "default": {"parent_of": "unit"},
            "description": "The well that gets the image.",
        }
    },
    outputs={
        "image": {
            "promise": "exact",
            "type": "image",
            "role": "image",
            "in": "well",
            "name": "{unit.name}",
            "path": "{unit.name}",
        }
    },
    # The tables of the regions of the image: which ones depends on the acquisition.
    other_outputs=True,
)
def convert_cellvoyager_compute(
    unit: Node,
    well: Node,
    levels: Annotated[
        int,
        Field(
            ge=1,
            le=10,
            description="The number of levels of resolution of the image: the first at full "
            "size, and each next one half as wide and half as high.",
        ),
    ] = 5,
):
    """Write the image of one unit in its well: each field of view at its place, each
    channel and each z plane, with ``levels`` levels of resolution."""
    value = unit.value
    if value is None:
        raise ValueError(f"the unit {unit.name} has no value")
    images = _parse(
        value["acquisition_path"],
        value["plate_name"],
        value["acquisition_id"],
        value["image_extension"],
        value.get("condition_table_path"),
    )
    tiled = images.get((value["row"], value["column"], value["image"]))
    if tiled is None:
        raise ValueError(
            f"the acquisition {value['acquisition_path']} holds no image {value['image']} "
            f"in the well {value['row']}{value['column']}: it changed after the scan"
        )
    place: Any = tiled.collection
    image = add_image(well, unit.name, output="image", values={"acquisition": place.acquisition})
    options = _options(levels)
    tiled_image_creation_pipeline(
        zarr_url=str(image.folder),
        tiled_image=tiled,
        registration_pipeline=build_default_registration_pipeline(
            alignment_corrections=options.stage_position_corrections,
            tiling_strategy=options.grouping.tiling_for_registration(),
        ),
        converter_options=options,
        writer_mode=options.writer_mode,
        overwrite_mode=OverwriteMode.OVERWRITE,
    )
    # The writer of the image also writes the tables of its regions, and the list of
    # the tables of the image. Each table is a new node of this job.
    tables = ngio.open_ome_zarr_container(image.folder, mode="r").list_tables()
    return [image, *(add_table(image, name, written=True) for name in tables)]
