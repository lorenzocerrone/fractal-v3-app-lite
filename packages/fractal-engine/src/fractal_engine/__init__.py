"""The engine: the logic of a run. See docs/selection.md and docs/run.md.

The engine has two parts. The plan is a function on documents (``plan``). The loop
orders a run (``loop``), and reads and writes the database only through the
protocols of ``protocols``.
"""

from fractal_engine.index import RecordsNotValid
from fractal_engine.loop import (
    Loop,
    analyse,
    applied_hashes,
    apply_results,
    last_probes,
    lists_of,
)
from fractal_engine.plan import (
    Analysis,
    Definitions,
    delete_cascade,
    make_plan,
    make_preview,
    selection_counts,
    task_key,
)
from fractal_engine.protocols import Database, FrameworkFailed, Runner

__all__ = [
    "Analysis",
    "Database",
    "Definitions",
    "FrameworkFailed",
    "Loop",
    "RecordsNotValid",
    "Runner",
    "analyse",
    "applied_hashes",
    "apply_results",
    "delete_cascade",
    "last_probes",
    "lists_of",
    "make_plan",
    "make_preview",
    "selection_counts",
    "task_key",
]
