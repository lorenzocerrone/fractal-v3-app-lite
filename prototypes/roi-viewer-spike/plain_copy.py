"""A copy of the ROI table with plain string indexes instead of ngio's nullable groups."""

import shutil
import sys

import numpy as np
import zarr
from zarr.core.dtype import VariableLengthUTF8

tables = f"{sys.argv[1]}/tables"
src, dst = f"{tables}/nuclei_ROI_table", f"{tables}/nuclei_ROI_plain"
shutil.rmtree(dst, ignore_errors=True)
shutil.copytree(src, dst)
g = zarr.open_group(dst, mode="r+")


def plain(path, values):
    attrs = dict(g[path].attrs)
    del g[path]
    a = g.create_array(path, shape=(len(values),), dtype=VariableLengthUTF8())
    a[:] = np.array(values, dtype=object)
    a.attrs.update({"encoding-type": "string-array", "encoding-version": "0.2.0"})
    return attrs


names = [str(v) for v in zarr.open_group(src)["var/_index/values"][:]]
plain("var/_index", names)
index_key = g["obs"].attrs["_index"]
labels = [str(v) for v in zarr.open_group(src)[f"obs/{index_key}/values"][:]]
plain(f"obs/{index_key}", labels)
listing = zarr.open_group(tables, mode="r+")
listing.attrs["tables"] = sorted(set(listing.attrs["tables"]) | {"nuclei_ROI_plain"})
print("var", names, "obs", index_key, labels, "tables", listing.attrs["tables"])
