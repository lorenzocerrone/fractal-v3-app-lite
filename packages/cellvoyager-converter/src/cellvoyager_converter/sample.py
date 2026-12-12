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


def field(raw: np.ndarray, labels: np.ndarray, effect: float, seed: int) -> np.ndarray:
    """One field: the sample turned or flipped by the seed, with a share of its nuclei
    taken away (a few in a control, more with the drug), the rest dimmer with the drug,
    and noise, as 16-bit counts."""
    random = np.random.default_rng(seed)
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
    image = _blur(image)
    counts = 120.0 + 14.0 * image * random.uniform(0.9, 1.1)
    counts = random.poisson(np.clip(counts, 0, None)) + random.normal(0, 6, counts.shape)
    return np.clip(counts, 0, 65535).astype(np.uint16)


def _file(well: Well, number: int) -> str:
    return f"{TITLE}_{well.row}{well.column:02d}_T0001F{number:03d}L01A01Z01C01.tif"


def make_sample(folder: str, rows: str = "BC", columns: int = 4, fields: int = 4) -> Path:
    """Write the acquisition and its conditions in ``folder``, and return the folder of
    the acquisition. ``fields`` is a square number or not: the fields of a well are
    placed side by side in rows of ``ceil(sqrt(fields))``."""
    target = Path(folder)
    acquisition = target / "acquisition"
    acquisition.mkdir(parents=True, exist_ok=True)
    raw, labels = _sample()
    size = raw.shape[0]
    across = int(np.ceil(np.sqrt(fields)))
    records = []
    wells = plate(rows, columns)
    for w, well in enumerate(wells):
        for number in range(1, fields + 1):
            name = _file(well, number)
            seed = 1000 * w + number
            tifffile.imwrite(acquisition / name, field(raw, labels, well.effect, seed))
            x = ((number - 1) % across) * size * PIXEL
            y = ((number - 1) // across) * size * PIXEL
            records.append(
                f'<bts:MeasurementRecord bts:Type="IMG" bts:Time="2026-01-15T10:{w:02d}:'
                f'{number:02d}.000+01:00" bts:Column="{well.column}" '
                f'bts:Row="{"ABCDEFGHIJKLMNOP".index(well.row) + 1}" bts:TimePoint="1" '
                f'bts:FieldIndex="{number}" bts:ZIndex="1" bts:TimelineIndex="1" '
                f'bts:ActionIndex="1" bts:Action="3D" bts:X="{x:.1f}" bts:Y="{y:.1f}" '
                f'bts:Z="0.0" bts:Ch="1">{name}</bts:MeasurementRecord>'
            )
    head = '<?xml version="1.0" encoding="utf-8"?>\n'
    (acquisition / "MeasurementData.mlf").write_text(
        head
        + f'<bts:MeasurementData bts:Version="1.0" {NAMESPACE}>\n'
        + "\n".join(records)
        + "\n</bts:MeasurementData>\n"
    )
    (acquisition / "MeasurementDetail.mrf").write_text(
        head + f'<bts:MeasurementDetail bts:Version="1.0" bts:OperatorName="fractal" '
        f'bts:Title="{TITLE}" bts:Application="" bts:BeginTime="2026-01-15T10:00:00+01:00" '
        f'bts:EndTime="2026-01-15T11:00:00+01:00" bts:MeasurementSettingFileName="{MES}" '
        f'bts:ColumnCount="12" bts:RowCount="8" bts:TimePointCount="1" '
        f'bts:FieldCount="{fields}" bts:ZCount="1" bts:TargetSystem="CV7000" '
        f'bts:ReleaseNumber="R1.17.05" {NAMESPACE}>\n'
        f'  <bts:MeasurementSamplePlate bts:Name="{TITLE}" bts:WellPlateFileName="{TITLE}.wpi" '
        f'bts:WellPlateProductFileName="96-well.wpp" />\n'
        f'  <bts:MeasurementChannel bts:Ch="1" bts:HorizontalPixelDimension="{PIXEL}" '
        f'bts:VerticalPixelDimension="{PIXEL}" bts:CameraNumber="1" bts:InputBitDepth="16" '
        f'bts:InputLevel="1000" bts:HorizontalPixels="{size}" bts:VerticalPixels="{size}" '
        f'bts:FilterWheelPosition="1" bts:FilterPosition="1" bts:ShadingCorrectionSource="" />\n'
        "</bts:MeasurementDetail>\n"
    )
    (acquisition / MES).write_text(
        head + f'<bts:MeasurementSetting bts:Version="1.0" {NAMESPACE}>\n'
        "  <bts:ChannelList>\n"
        '    <bts:Channel bts:Ch="1" bts:Target="DAPI" bts:Color="#FF002FFF" />\n'
        "  </bts:ChannelList>\n"
        "</bts:MeasurementSetting>\n"
    )
    lines = ["row,column,drug,dose_uM"]
    lines += [f"{well.row},{well.column},{well.drug},{well.dose:g}" for well in wells]
    (target / "conditions.csv").write_text("\n".join(lines) + "\n")
    return acquisition
