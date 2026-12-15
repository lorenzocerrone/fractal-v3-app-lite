"""A small CellVoyager acquisition made from the sample image of ngio, for the demo
projects of the app: the real tasks run on it, from the conversion on.

The sample is one field of a real plate (the nuclei of hiPSC-derived cardiomyocytes,
DAPI) with the masks of its nuclei. Each field of the acquisition is the sample turned
or flipped, with some nuclei taken away and noise added, so no two fields are the same.
The wells have a condition, in a CSV next to the acquisition: the drug of a column takes
away more nuclei and makes the rest dimmer as its dose grows, so the plate shows a
pattern.

``cellvoyager-converter make-sample <folder>`` writes ``<folder>/acquisition`` (the
images, ``MeasurementData.mlf``, ``MeasurementDetail.mrf`` and a ``.mes`` that names the
channel DAPI) and ``<folder>/conditions.csv``.

``cellvoyager-converter make-cycles <folder>`` writes the same plate imaged two times,
for a registration: ``<folder>/cycle0`` and ``<folder>/cycle1``, two acquisitions, and
``<folder>/conditions.csv``. The second cycle holds the nuclei of the first, moved by a
known shift (``shift``), with new noise, and a second channel, ``Marker``: a signal in
each nucleus that is brighter as the dose grows.
"""

from dataclasses import dataclass
from pathlib import Path

import numpy as np
import PIL.Image
import tifffile
from ngio import get_sample_info

TITLE = "Sample-Cardiomyocytes"
MES = f"{TITLE}.mes"
PIXEL = 0.325  # µm, the pixel of the sample
NAMESPACE = 'xmlns:bts="http://www.yokogawa.co.jp/BTS/BTSSchema/1.0"'


@dataclass(frozen=True)
class Well:
    row: str
    column: int
    drug: str
    dose: float  # µM

    @property
    def effect(self) -> float:
        """From 0 (no effect) to about 0.6: the share of nuclei the drug takes away."""
        return 0.0 if self.drug == "DMSO" else 0.6 * self.dose / (self.dose + 1.0)


def plate(rows: str = "BC", columns: int = 4) -> list[Well]:
    """The wells: the first column of each row is the control (DMSO), the others the
    drug at a dose that grows by ten from column to column."""
    wells = []
    for row in rows:
        for index in range(columns):
            column = 3 + index
            if index == 0:
                wells.append(Well(row, column, "DMSO", 0.0))
            else:
                wells.append(Well(row, column, "Compound X", 0.1 * 10 ** (index - 1)))
    return wells


def _sample() -> tuple[np.ndarray, np.ndarray]:
    info = get_sample_info("Cardiomyocyte")
    raw = np.asarray(PIL.Image.open(info.img_path), dtype=np.float64)
    nuclei = next(label for label in info.labels if label.name == "nuclei")
    labels = np.asarray(PIL.Image.open(nuclei.label_path)).astype(np.int64)
    return raw, labels


def _grow(mask: np.ndarray, pixels: int) -> np.ndarray:
    grown = mask.copy()
    for _ in range(pixels):
        step = grown.copy()
        step[1:] |= grown[:-1]
        step[:-1] |= grown[1:]
        step[:, 1:] |= grown[:, :-1]
        step[:, :-1] |= grown[:, 1:]
        grown = step
    return grown


def _contacts(labels: np.ndarray, pixels: int) -> np.ndarray:
    """The pixels of a nucleus within ``pixels`` of another nucleus: where two nuclei
    of the sample touch. A dimmer seam there lets a threshold tell them apart, as on
    a plate that is less dense than the sample."""
    near = np.zeros(labels.shape, dtype=bool)
    padded = np.pad(labels, pixels)
    height, width = labels.shape
    for dy in range(2 * pixels + 1):
        for dx in range(2 * pixels + 1):
            shifted = padded[dy : dy + height, dx : dx + width]
            near |= (shifted > 0) & (shifted != labels)
    return near & (labels > 0)


def _blur(image: np.ndarray) -> np.ndarray:
    """A 3 by 3 binomial blur, as the optics of a microscope would soften an edge."""
    padded = np.pad(image, 1, mode="edge")
    height, width = image.shape
    weights = (0.25, 0.5, 0.25)
    rows = np.zeros((height, width + 2))
    for i, weight in enumerate(weights):
        rows += weight * padded[i : i + height, :]
    blurred = np.zeros((height, width))
    for i, weight in enumerate(weights):
        blurred += weight * rows[:, i : i + width]
    return blurred


def _planes(
    raw: np.ndarray, labels: np.ndarray, effect: float, random: np.random.Generator
) -> tuple[np.ndarray, np.ndarray, float]:
    """One field before the optics and the camera: the sample turned or flipped, with a
    share of its nuclei taken away (a few in a control, more with the drug) and the rest
    dimmer with the drug. With it, the pixels of the nuclei that are kept, and the
    intensity of the background."""
    image, objects = raw.copy(), labels.copy()
    turns, flip = int(random.integers(4)), bool(random.integers(2))
    image, objects = np.rot90(image, turns), np.rot90(objects, turns)
    if flip:
        image, objects = image[:, ::-1], objects[:, ::-1]
    background = float(np.median(image[~_grow(objects > 0, 3)]))
    ids = np.unique(objects[objects > 0])
    gone = ids[random.random(ids.size) < 0.05 + effect]
    removed = _grow(np.isin(objects, gone), 3)
    image = np.where(removed, background, image)
    kept = (objects > 0) & ~removed
    image = np.where(kept, background + (image - background) * (1.0 - 0.5 * effect), image)
    contacts = _contacts(objects, 1) & ~removed
    image = np.where(contacts, background + (image - background) * 0.3, image)
    return image, kept, background


def _counts(image: np.ndarray, random: np.random.Generator) -> np.ndarray:
    """What the camera reads of a plane: blurred, with noise, as 16-bit counts."""
    image = _blur(image)
    counts = 120.0 + 14.0 * image * random.uniform(0.9, 1.1)
    counts = random.poisson(np.clip(counts, 0, None)) + random.normal(0, 6, counts.shape)
    return np.clip(counts, 0, 65535).astype(np.uint16)


def field(raw: np.ndarray, labels: np.ndarray, effect: float, seed: int) -> np.ndarray:
    """One field: the sample turned or flipped by the seed, with a share of its nuclei
    taken away (a few in a control, more with the drug), the rest dimmer with the drug,
    and noise, as 16-bit counts."""
    random = np.random.default_rng(seed)
    image, _, _ = _planes(raw, labels, effect, random)
    return _counts(image, random)


# The second cycle -----------------------------------------------------------------

SHIFTS = ((8, -12), (-4, 16), (12, 4), (-8, -8), (4, 12), (-12, -4), (16, -8), (-16, 8))
"""The shifts of the second cycle, in pixels (y, x). Each is a multiple of 4: so a
registration at the level 0, 1 or 2 of an image finds it with no rounding."""


def shift(index: int) -> tuple[int, int]:
    """How far the second cycle of the well ``index`` of ``plate`` is moved, in pixels
    (y, x): what is at (y, x) in the first cycle is at (y + dy, x + dx) in the second.
    The same for each field of the well, as when a plate is put back on the stage. A
    registration finds the opposite: the translation that brings the second cycle back
    on the first."""
    return SHIFTS[index % len(SHIFTS)]


def _moved(plane: np.ndarray, by: tuple[int, int], fill: float) -> np.ndarray:
    """The plane moved by (dy, dx) pixels, with ``fill`` where nothing comes from."""
    dy, dx = by
    height, width = plane.shape
    moved = np.full_like(plane, fill)
    moved[max(dy, 0) : height + min(dy, 0), max(dx, 0) : width + min(dx, 0)] = plane[
        max(-dy, 0) : height + min(-dy, 0), max(-dx, 0) : width + min(-dx, 0)
    ]
    return moved


def cycle_field(
    raw: np.ndarray, labels: np.ndarray, effect: float, seed: int, cycle: int, by: tuple[int, int]
) -> list[np.ndarray]:
    """The channels of one field of one cycle. The first cycle is DAPI, as ``field``
    with this seed. The second is the same nuclei moved by ``by``, with its own noise,
    in DAPI and in the marker: flat in each nucleus that is kept, and brighter with the
    drug."""
    random = np.random.default_rng(seed)
    image, kept, background = _planes(raw, labels, effect, random)
    if cycle == 0:
        return [_counts(image, random)]
    random = np.random.default_rng(seed + 500_000 * cycle)
    marker = np.where(kept, background + 40.0 + 400.0 * effect, background)
    return [_counts(_moved(plane, by, background), random) for plane in (image, marker)]


COLOURS = ("#FF002FFF", "#FF00C000")


def _write(acquisition: Path, wells: list[Well], fields: int, channels: list[str], images) -> None:
    """Write one acquisition: the files of the images and the three files of
    CellVoyager. ``images(w, well, number)`` gives the channels of one field, in the
    order of ``channels``."""
    acquisition.mkdir(parents=True, exist_ok=True)
    across = int(np.ceil(np.sqrt(fields)))
    size = 0
    records = []
    for w, well in enumerate(wells):
        for number in range(1, fields + 1):
            for channel, image in enumerate(images(w, well, number), start=1):
                size = image.shape[0]
                name = (
                    f"{TITLE}_{well.row}{well.column:02d}_T0001F{number:03d}L01"
                    f"A{channel:02d}Z01C{channel:02d}.tif"
                )
                tifffile.imwrite(acquisition / name, image)
                x = ((number - 1) % across) * size * PIXEL
                y = ((number - 1) // across) * size * PIXEL
                records.append(
                    f'<bts:MeasurementRecord bts:Type="IMG" bts:Time="2026-01-15T10:{w:02d}:'
                    f'{number:02d}.000+01:00" bts:Column="{well.column}" '
                    f'bts:Row="{"ABCDEFGHIJKLMNOP".index(well.row) + 1}" bts:TimePoint="1" '
                    f'bts:FieldIndex="{number}" bts:ZIndex="1" bts:TimelineIndex="1" '
                    f'bts:ActionIndex="{channel}" bts:Action="3D" bts:X="{x:.1f}" bts:Y="{y:.1f}" '
                    f'bts:Z="0.0" bts:Ch="{channel}">{name}</bts:MeasurementRecord>'
                )
    head = '<?xml version="1.0" encoding="utf-8"?>\n'
    (acquisition / "MeasurementData.mlf").write_text(
        head
        + f'<bts:MeasurementData bts:Version="1.0" {NAMESPACE}>\n'
        + "\n".join(records)
        + "\n</bts:MeasurementData>\n"
    )
    cameras = "".join(
        f'  <bts:MeasurementChannel bts:Ch="{channel}" bts:HorizontalPixelDimension="{PIXEL}" '
        f'bts:VerticalPixelDimension="{PIXEL}" bts:CameraNumber="1" bts:InputBitDepth="16" '
        f'bts:InputLevel="1000" bts:HorizontalPixels="{size}" bts:VerticalPixels="{size}" '
        f'bts:FilterWheelPosition="1" bts:FilterPosition="1" bts:ShadingCorrectionSource="" />\n'
        for channel in range(1, len(channels) + 1)
    )
    (acquisition / "MeasurementDetail.mrf").write_text(
        head + f'<bts:MeasurementDetail bts:Version="1.0" bts:OperatorName="fractal" '
        f'bts:Title="{TITLE}" bts:Application="" bts:BeginTime="2026-01-15T10:00:00+01:00" '
        f'bts:EndTime="2026-01-15T11:00:00+01:00" bts:MeasurementSettingFileName="{MES}" '
        f'bts:ColumnCount="12" bts:RowCount="8" bts:TimePointCount="1" '
        f'bts:FieldCount="{fields}" bts:ZCount="1" bts:TargetSystem="CV7000" '
        f'bts:ReleaseNumber="R1.17.05" {NAMESPACE}>\n'
        f'  <bts:MeasurementSamplePlate bts:Name="{TITLE}" bts:WellPlateFileName="{TITLE}.wpi" '
        f'bts:WellPlateProductFileName="96-well.wpp" />\n' + cameras + "</bts:MeasurementDetail>\n"
    )
    targets = "".join(
        f'    <bts:Channel bts:Ch="{channel}" bts:Target="{target}" '
        f'bts:Color="{COLOURS[channel - 1]}" />\n'
        for channel, target in enumerate(channels, start=1)
    )
    (acquisition / MES).write_text(
        head + f'<bts:MeasurementSetting bts:Version="1.0" {NAMESPACE}>\n'
        "  <bts:ChannelList>\n" + targets + "  </bts:ChannelList>\n"
        "</bts:MeasurementSetting>\n"
    )


def _conditions(target: Path, wells: list[Well]) -> None:
    lines = ["row,column,drug,dose_uM"]
    lines += [f"{well.row},{well.column},{well.drug},{well.dose:g}" for well in wells]
    (target / "conditions.csv").write_text("\n".join(lines) + "\n")


def make_sample(folder: str, rows: str = "BC", columns: int = 4, fields: int = 4) -> Path:
    """Write the acquisition and its conditions in ``folder``, and return the folder of
    the acquisition. ``fields`` is a square number or not: the fields of a well are
    placed side by side in rows of ``ceil(sqrt(fields))``."""
    target = Path(folder)
    acquisition = target / "acquisition"
    raw, labels = _sample()
    wells = plate(rows, columns)
    _write(
        acquisition,
        wells,
        fields,
        ["DAPI"],
        lambda w, well, number: [field(raw, labels, well.effect, 1000 * w + number)],
    )
    _conditions(target, wells)
    return acquisition


def make_cycles(folder: str, rows: str = "BC", columns: int = 4, fields: int = 2) -> Path:
    """Write the two cycles of one plate and its conditions in ``folder``, and return
    the folder: ``cycle0`` (DAPI) and ``cycle1`` (DAPI and Marker), each an acquisition
    as the one of ``make_sample``. The second cycle of each well is moved by
    ``shift``."""
    target = Path(folder)
    raw, labels = _sample()
    wells = plate(rows, columns)
    for cycle, channels in enumerate((["DAPI"], ["DAPI", "Marker"])):
        _write(
            target / f"cycle{cycle}",
            wells,
            fields,
            channels,
            lambda w, well, number, cycle=cycle: cycle_field(
                raw, labels, well.effect, 1000 * w + number, cycle, shift(w)
            ),
        )
    _conditions(target, wells)
    return target
