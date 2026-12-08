"""What changed in each dataset, for the pages that follow it.

The store tells each write that it commits as a typed event: a run, a job, the
nodes, the probes. ``Events`` keeps the last ones of each dataset with a number. A
listener asks for the events after the last number it saw; when the ones it needs
are no longer kept, it missed some, and reads everything again.
"""

import threading
from collections import deque


class Events:
    def __init__(self, keep: int = 2000):
        self._lock = threading.Lock()
        self._number = 0
        self._keep = keep
        self._log: dict[str, deque[tuple[int, tuple]]] = {}
        self._dropped: dict[str, int] = {}  # the number of the last event that is gone

    def add(self, dataset: str, event: tuple) -> None:
        with self._lock:
            self._number += 1
            log = self._log.setdefault(dataset, deque())
            log.append((self._number, event))
            if len(log) > self._keep:
                self._dropped[dataset] = log.popleft()[0]

    def last(self, dataset: str | None = None) -> int:
        """The number of the last event, of a dataset or of all."""
        with self._lock:
            if dataset is None:
                return self._number
            log = self._log.get(dataset)
            return log[-1][0] if log else self._dropped.get(dataset, 0)

    def since(self, dataset: str, number: int) -> tuple[list[tuple], int, bool]:
        """The events of a dataset after ``number``, the number of the last one, and
        whether events after ``number`` are no longer kept."""
        with self._lock:
            log = self._log.get(dataset, deque())
            missed = self._dropped.get(dataset, 0) > number
            events = [event for at, event in log if at > number]
            last = log[-1][0] if log else self._dropped.get(dataset, 0)
            return events, max(last, number), missed
