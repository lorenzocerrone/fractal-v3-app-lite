"""Synthetic raw data: one ``.npy`` file for each field of view, ``<row><column>_f<n>.npy``.
An image has bright nuclei on a dark background."""

from pathlib import Path

import numpy as np

SIZE = 128


def field_of_view(seed: int, size: int = SIZE) -> np.ndarray:
    random = np.random.default_rng(seed)
    y, x = np.mgrid[:size, :size]
    image = random.normal(100, 8, (size, size))
    for _ in range(int(random.integers(4, 10))):
        cy, cx = random.uniform(10, size - 10, 2)
        radius = random.uniform(4, 9)
        image += random.uniform(400, 900) * np.exp(-((y - cy) ** 2 + (x - cx) ** 2) / radius**2)
    return image.clip(0, 65535).astype("uint16")


def make_raw(folder: str, rows: str = "AB", columns: int = 3, fields: int = 2) -> list[Path]:
    """Write the raw files of a plate with ``rows`` and ``columns`` wells."""
    target = Path(folder)
    target.mkdir(parents=True, exist_ok=True)
    files = []
    for r, row in enumerate(rows):
        for column in range(1, columns + 1):
            for number in range(fields):
                file = target / f"{row}{column}_f{number}.npy"
                np.save(file, field_of_view(seed=r * 10_000 + column * 100 + number))
                files.append(file)
    return files
