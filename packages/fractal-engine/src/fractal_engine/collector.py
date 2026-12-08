"""A pause of the garbage collector of Python.

One reading of the workflow makes many small objects and no cycle of them. The
collector still looks at every object of the process each time their number grows,
so its part of the time grows with the number of node records: a quarter of a preview
at 10 thousand records, a third at 100 thousand. During a pause, an object is still
freed when nothing names it.
"""

import gc
import threading
from collections.abc import Iterator
from contextlib import contextmanager

_lock = threading.Lock()
_pauses = 0  # the pauses that are open, in every thread
_was_enabled = False


@contextmanager
def paused() -> Iterator[None]:
    """No collection inside the block. The collector is as it was after the last
    block that is open has ended."""
    global _pauses, _was_enabled
    with _lock:
        if _pauses == 0:
            _was_enabled = gc.isenabled()
            gc.disable()
        _pauses += 1
    try:
        yield
    finally:
        with _lock:
            _pauses -= 1
            if _pauses == 0 and _was_enabled:
                gc.enable()
