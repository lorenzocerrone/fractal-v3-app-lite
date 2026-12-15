"""The database of the application: one SQLite file. See docs/server.md, "What the
server stores", and docs/run-records.md.

Each record is a JSON document of the specification. Each write is one transaction,
so the store is the ``Database`` of the loop.
"""

import json
import sqlite3
import threading
import uuid
from collections.abc import Callable, Collection
from datetime import UTC, datetime
from pathlib import Path

from fractal_engine.collector import paused
from fractal_spec.models.changeset.common import ProbeProvenance
from fractal_spec.models.ledger.common import JobLine
from fractal_spec.models.node.db import DatasetRecord, NodeRecord
from fractal_spec.models.run.db import JobRecord, ProbeRecord, RunRecord, StoredDelete
from fractal_spec.models.sync.common import ScanList, SyncResult
from fractal_spec.models.task.common import Manifest

from fractal_app_lite.errors import HandsOff, Stale
from fractal_app_lite.projects import ProjectRecord

SCHEMA = """
create table if not exists datasets (name text primary key, document text not null);
create table if not exists projects (dataset text primary key, document text not null);
create table if not exists workflows (dataset text primary key, document text not null);
create table if not exists manifests (
    package text, version text, document text not null, primary key (package, version));
create table if not exists nodes (
    dataset text, path text, id text, document text not null,
    primary key (dataset, path, id));
create table if not exists job_lines (
    dataset text, hash text, document text not null, primary key (dataset, hash));
create table if not exists scan_lists (
    dataset text, scan text, document text not null, primary key (dataset, scan));
create table if not exists runs (
    run text primary key, dataset text, state text, number integer, error text,
    document text not null);
create table if not exists jobs (
    job text primary key, run text, dataset text, kind text, number integer,
    document text not null);
create table if not exists deletes (
    number integer primary key autoincrement, dataset text, document text not null);
create table if not exists versions (
    dataset text, number integer, name text not null, time text not null, author text,
    document text not null, primary key (dataset, number));
create table if not exists comparisons (
    dataset text, number integer, state text not null, choice text, author text,
    time text not null, chosen text, document text not null,
    primary key (dataset, number));
create index if not exists jobs_of_run on jobs (run);
create index if not exists runs_of_dataset on runs (dataset, number);
"""


def _text(model) -> str:
    return model.model_dump_json(by_alias=True)


def _same(one, other) -> bool:
    """Whether two JSON values are the same document. ``==`` of Python is not the
    test: it holds for ``1``, ``1.0`` and ``True``."""
    return json.dumps(one, sort_keys=True) == json.dumps(other, sort_keys=True)


class Store:
    def __init__(self, file: str | Path = ":memory:"):
        self.db = sqlite3.connect(str(file), check_same_thread=False, isolation_level=None)
        self.lock = threading.RLock()
        self.db.executescript(SCHEMA)
        columns = {row[1] for row in self.db.execute("pragma table_info(runs)")}
        if "error_kind" not in columns:
            # framework, application, or null: why the run stopped with an error
            self.db.execute("alter table runs add column error_kind text")
        if "author" not in columns:
            # the name of the agent that started the run, or null for a person
            self.db.execute("alter table runs add column author text")
        self._workflow_columns()
        # A dataset of a database that had no projects gets one: its name is its title.
        self.db.execute(
            "insert into projects select name, json_object('title', name) from datasets "
            "where name not in (select dataset from projects)"
        )
        # Each committed write tells its events: (dataset, event). See events.py.
        self.observer: Callable[[str, tuple], None] | None = None
        self._pending: list[tuple[str, tuple]] = []
        self._job_columns()
        self._step_columns()

    def _workflow_columns(self) -> None:
        """The revision of each workflow, and the author and the time of its last
        write, as columns beside its document. The revision counts the writes that
        changed the workflow, from 1 for the workflow of a new dataset. In a
        database of an older version each workflow starts at 1, with no author and
        no time."""
        columns = {row[1] for row in self.db.execute("pragma table_info(workflows)")}
        if "revision" not in columns:
            self.db.execute("alter table workflows add column revision integer not null default 1")
            # the name of the agent of the last write, or null for a person
            self.db.execute("alter table workflows add column author text")
            self.db.execute("alter table workflows add column time text")

    def _job_columns(self) -> None:
        """The state of a job and whether it is applied, as columns beside its
        document: the job results that wait for their apply are a query (A11). A
        database of an older version gets them from the documents, one time."""
        columns = {row[1] for row in self.db.execute("pragma table_info(jobs)")}
        if "state" in columns:
            return
        with self._write() as db:
            db.execute("alter table jobs add column state text")
            db.execute("alter table jobs add column applied integer")
            rows = db.execute("select job, kind, document from jobs").fetchall()
            for job, kind, document in rows:
                record = (ProbeRecord if kind == "probe" else JobRecord).model_validate_json(
                    document
                )
                db.execute(
                    "update jobs set state = ?, applied = ? where job = ?",
                    (record.state, int(record.applied), job),
                )
            db.execute("create index if not exists jobs_waiting on jobs (dataset, state, applied)")

    def _step_columns(self) -> None:
        """The step and the primary node of a job, as columns beside its document:
        the jobs of one node in every run, and the jobs of one step of a run, are a
        query (docs/centre-pane-plan.md, S3). A probe has none. A database of an
        older version gets them from the documents, one time."""
        columns = {row[1] for row in self.db.execute("pragma table_info(jobs)")}
        if "step" in columns:
            return
        with self._write() as db:
            db.execute("alter table jobs add column step text")
            # The node reference of the primary node, as the nodes table holds it:
            # its path, and its id or an empty text.
            db.execute("alter table jobs add column primary_path text")
            db.execute("alter table jobs add column primary_id text")
            db.execute(
                "update jobs set step = json_extract(document, '$.step'),"
                " primary_path = json_extract(document, '$.primary.path'),"
                " primary_id = coalesce(json_extract(document, '$.primary.id'), '')"
                " where kind = 'job'"
            )
            db.execute(
                "create index if not exists jobs_of_node"
                " on jobs (dataset, primary_path, primary_id, step)"
            )
            db.execute("create index if not exists jobs_of_step on jobs (run, step)")

    def _emit(self, dataset: str | None, *event) -> None:
        """An event of the write that runs: told when it commits."""
        if dataset is not None:
            self._pending.append((dataset, event))

    def _rows(self, sql: str, *values) -> list[tuple]:
        with self.lock:
            return self.db.execute(sql, values).fetchall()

    def _write(self):
        """One whole operation of the database."""
        store = self

        class Write:
            def __enter__(self):
                store.lock.acquire()
                store.db.execute("begin")
                return store.db

            def __exit__(self, kind, *_):
                try:
                    store.db.execute("rollback" if kind else "commit")
                    events = [] if kind else list(store._pending)
                finally:
                    store._pending.clear()
                    store.lock.release()
                if store.observer is not None:
                    for dataset, event in events:
                        store.observer(dataset, event)

        return Write()

    # The datasets, the workflows and the manifests ---------------------------------

    def add_dataset(
        self,
        record: DatasetRecord,
        project: ProjectRecord | None = None,
        workflow: dict | None = None,
    ) -> None:
        """A new dataset, with its project and its workflow, in one write."""
        project = project or ProjectRecord(title=record.name)
        with self._write() as db:
            db.execute("insert into datasets values (?, ?)", (record.name, _text(record)))
            db.execute("insert into projects values (?, ?)", (record.name, _text(project)))
            db.execute(
                "insert into workflows (dataset, document, time) values (?, ?, ?)",
                (
                    record.name,
                    json.dumps(workflow if workflow is not None else {"steps": []}),
                    (project.created or datetime.now(UTC)).astimezone(UTC).isoformat(),
                ),
            )

    def datasets(self) -> list[DatasetRecord]:
        rows = self._rows("select document from datasets order by name")
        return [DatasetRecord.model_validate_json(row[0]) for row in rows]

    def dataset(self, name: str) -> DatasetRecord:
        rows = self._rows("select document from datasets where name = ?", name)
        if not rows:
            raise KeyError(f"no dataset {name}")
        return DatasetRecord.model_validate_json(rows[0][0])

    def remove_dataset(
        self, name: str, author: str | None = None, refused: str = "remove the project"
    ) -> None:
        """Forget a dataset. Its folder stays as it is. The removal of an agent
        (``author``) while the person set "Hands off" is refused as ``HandsOff``,
        ``refused`` being what it may not do, in the same transaction."""
        with self._write() as db:
            if author is not None and self._hands_off(db, name):
                raise HandsOff(name, refused)
            for table, column in [
                ("datasets", "name"),
                ("projects", "dataset"),
                ("workflows", "dataset"),
                ("nodes", "dataset"),
                ("job_lines", "dataset"),
                ("scan_lists", "dataset"),
                ("runs", "dataset"),
                ("jobs", "dataset"),
                ("deletes", "dataset"),
                ("versions", "dataset"),
                ("comparisons", "dataset"),
            ]:
                db.execute(f"delete from {table} where {column} = ?", (name,))

    def workflow(self, dataset: str) -> dict:
        """The workflow as the user sent it. The server checks it at a run request."""
        return self.workflow_revision(dataset)[0]

    def workflow_revision(self, dataset: str) -> tuple[dict, int]:
        """The workflow and its revision, from one read: a write between two reads
        would give the workflow of one revision with the number of another."""
        rows = self._rows("select document, revision from workflows where dataset = ?", dataset)
        return (json.loads(rows[0][0]), rows[0][1]) if rows else ({"steps": []}, 0)

    def last_write(self, dataset: str) -> dict | None:
        """The revision of the workflow, with the author and the time of the write
        that made it: the name of an agent, or None for a person. None when the
        store has no workflow of the dataset."""
        rows = self._rows("select revision, author, time from workflows where dataset = ?", dataset)
        if not rows:
            return None
        revision, author, time = rows[0]
        return {"revision": revision, "author": author, "time": time}

    def write_workflow(
        self,
        dataset: str,
        workflow: dict,
        time: datetime | None = None,
        author: str | None = None,
        expect: Collection[str] | None = None,
        refused: str = "write the workflow",
    ) -> tuple[int, bool]:
        """Store the workflow. Returns its revision after the write, and whether the
        write changed the workflow. A write that changes it makes the next revision,
        with ``author`` (the name of an agent, or None for a person) and its time,
        and tells the event ``workflow``. A write of the same workflow stores
        nothing: the revision stays, with the document, the author and the time of
        the write that made it. So one revision is one document.

        Two workflows are the same when they are the same JSON, whatever the order
        of their keys: ``1``, ``1.0`` and ``true`` are three values.

        With ``expect``, the write is refused as ``Stale`` when the last revision is
        none of them, and nothing is stored: the check and the write are one
        transaction. With ``time``, a write that changes the workflow is the last
        edit of the project. The write of an agent while the person set "Hands
        off" is refused as ``HandsOff``, ``refused`` being what it may not do, in the
        same transaction."""
        text = json.dumps(workflow)
        with self._write() as db:
            if author is not None and self._hands_off(db, dataset):
                raise HandsOff(dataset, refused)
            before = db.execute(
                "select document, revision from workflows where dataset = ?", (dataset,)
            ).fetchone()
            revision = before[1] if before is not None else 0
            if expect is not None and str(revision) not in expect:
                raise Stale(
                    f"the workflow of {dataset} changed since it was read: its last "
                    f"revision is {revision}",
                    revision,
                )
            if before is not None and _same(json.loads(before[0]), workflow):
                return revision, False
            revision += 1
            stamp = (time or datetime.now(UTC)).astimezone(UTC).isoformat()
            db.execute(
                "insert or replace into workflows (dataset, document, revision, author, time)"
                " values (?, ?, ?, ?, ?)",
                (dataset, text, revision, author, stamp),
            )
            if time is not None:
                self._set_time(db, dataset, "edited", time)
            self._emit(dataset, "workflow", revision)
            return revision, True

    # The versions of the workflow --------------------------------------------------

    @staticmethod
    def _known(db, dataset: str) -> None:
        """A write for a dataset that the store has: a request can forget the dataset
        between the check of a request and its write."""
        if db.execute("select 1 from datasets where name = ?", (dataset,)).fetchone() is None:
            raise KeyError(f"no dataset {dataset}")

    def save_version(
        self, dataset: str, name: str, workflow: dict | None = None, author: str | None = None
    ) -> dict:
        """Keep a workflow under a name: ``workflow``, or the workflow of the dataset
        as it is now, read in the same write. Returns the version with no workflow:
        its number in its dataset, from 1, its name, its time, and its author (the
        name of an agent, or None for a person). Two versions can have one name."""
        with self._write() as db:
            self._known(db, dataset)
            if workflow is None:
                row = db.execute(
                    "select document from workflows where dataset = ?", (dataset,)
                ).fetchone()
                text = row[0] if row is not None else json.dumps({"steps": []})
            else:
                text = json.dumps(workflow)
            number = db.execute(
                "select coalesce(max(number), 0) + 1 from versions where dataset = ?", (dataset,)
            ).fetchone()[0]
            time = datetime.now(UTC).isoformat()
            db.execute(
                "insert into versions (dataset, number, name, time, author, document)"
                " values (?, ?, ?, ?, ?, ?)",
                (dataset, number, name, time, author, text),
            )
            return {"number": number, "name": name, "time": time, "author": author}

    def versions(self, dataset: str) -> list[dict]:
        """The versions that were saved, the newest first, each with no workflow."""
        rows = self._rows(
            "select number, name, time, author from versions where dataset = ?"
            " order by number desc",
            dataset,
        )
        return [
            {"number": number, "name": name, "time": time, "author": author}
            for number, name, time, author in rows
        ]

    def version(self, dataset: str, number: int) -> dict | None:
        """One version that was saved, with its workflow. None when there is none."""
        rows = self._rows(
            "select name, time, author, document from versions where dataset = ? and number = ?",
            dataset,
            number,
        )
        if not rows:
            return None
        name, time, author, document = rows[0]
        return {
            "number": number,
            "name": name,
            "time": time,
            "author": author,
            "workflow": json.loads(document),
        }

    def run_starts(self, dataset: str) -> list[tuple[str, int, str]]:
        """The id, the number and the start of each run of a dataset, the newest
        first. No run record is read whole: a run record holds a copy of its
        workflow."""
        return self._rows(
            "select run, number, json_extract(document, '$.started') from runs"
            " where dataset = ? order by number desc, rowid desc",
            dataset,
        )

    # The comparisons ---------------------------------------------------------------

    @staticmethod
    def _comparison(row) -> dict:
        number, state, choice, author, time, chosen, document = row
        return json.loads(document) | {
            "number": number,
            "state": state,
            "choice": choice,
            "author": author,
            "time": time,
            "chosen": chosen,
        }

    COMPARISON = "select number, state, choice, author, time, chosen, document from comparisons"

    def open_comparison(self, dataset: str, document: dict, author: str | None = None) -> dict:
        """A new comparison, open: ``document`` is what it asks, and ``author`` the
        name of the agent that asks, or None for a person. Returns it as
        ``comparison`` does, with its number in its dataset, from 1."""
        with self._write() as db:
            self._known(db, dataset)
            number = db.execute(
                "select coalesce(max(number), 0) + 1 from comparisons where dataset = ?",
                (dataset,),
            ).fetchone()[0]
            time = datetime.now(UTC).isoformat()
            row = (number, "open", None, author, time, None, json.dumps(document))
            db.execute(
                "insert into comparisons"
                " (dataset, number, state, choice, author, time, chosen, document)"
                " values (?, ?, ?, ?, ?, ?, ?, ?)",
                (dataset, *row),
            )
            return self._comparison(row)

    def comparisons(self, dataset: str, state: str | None = None) -> list[dict]:
        """The comparisons of a dataset, in the order in which they were opened. With
        ``state``, the ones in that state: ``open`` or ``chosen``."""
        sql, values = self.COMPARISON + " where dataset = ?", [dataset]
        if state is not None:
            sql += " and state = ?"
            values.append(state)
        return [self._comparison(row) for row in self._rows(sql + " order by number", *values)]

    def comparison(self, dataset: str, number: int) -> dict | None:
        """One comparison: what it asks, its state (``open`` or ``chosen``), its
        choice (``a``, ``b`` or None), its author, and the times when it was opened
        and chosen. None when there is none."""
        rows = self._rows(self.COMPARISON + " where dataset = ? and number = ?", dataset, number)
        return self._comparison(rows[0]) if rows else None

    def choose(self, dataset: str, number: int, choice: str) -> tuple[dict | None, bool]:
        """Record the choice of a comparison that is open. Returns the comparison
        after the write, and whether the write changed it: a comparison that is
        chosen keeps its choice. The check and the write are one transaction, so of
        two choices at once one is recorded. None when there is no such comparison."""
        where = " where dataset = ? and number = ?"
        with self._write() as db:
            found = db.execute(
                "update comparisons set state = 'chosen', choice = ?, chosen = ?"
                + where
                + " and state = 'open'",
                (choice, datetime.now(UTC).isoformat(), dataset, number),
            )
            row = db.execute(self.COMPARISON + where, (dataset, number)).fetchone()
            return (self._comparison(row) if row is not None else None), found.rowcount > 0

    # The projects ------------------------------------------------------------------

    # The document of a project holds two keys beside the ``ProjectRecord``.
    # ``hands_off``: true while the person asks that no agent change the dataset
    # (docs/centre-pane-plan.md, S6). ``colours``: the colour that a person picked
    # for a step or a scan, by its id, see ``set_colour``. A record is read without
    # them, and written with the ones that the document has.

    def project(self, dataset: str) -> ProjectRecord:
        rows = self._rows(
            "select json_remove(document, '$.hands_off', '$.colours') from projects"
            " where dataset = ?",
            dataset,
        )
        if not rows:
            raise KeyError(f"no dataset {dataset}")
        return ProjectRecord.model_validate_json(rows[0][0])

    def write_project(
        self,
        dataset: str,
        project: ProjectRecord,
        author: str | None = None,
        refused: str = "change the project",
    ) -> None:
        """Store the record of a project. The write of an agent (``author``) while the
        person set "Hands off" is refused as ``HandsOff``, ``refused`` being what it
        may not do, in the same transaction."""
        with self._write() as db:
            on, colours = self._hands_off(db, dataset), self._colours(db, dataset)
            if author is not None and on:
                raise HandsOff(dataset, refused)
            document = json.loads(_text(project)) | ({"hands_off": True} if on else {})
            document |= {"colours": colours} if colours else {}
            db.execute(
                "update projects set document = ? where dataset = ?",
                (json.dumps(document), dataset),
            )

    @staticmethod
    def _hands_off(db, dataset: str) -> bool:
        row = db.execute(
            "select json_extract(document, '$.hands_off') from projects where dataset = ?",
            (dataset,),
        ).fetchone()
        return bool(row and row[0])

    def hands_off(self, dataset: str) -> bool:
        """Whether the person set "Hands off" on the dataset; False for a dataset that
        the store does not have."""
        with self.lock:
            return self._hands_off(self.db, dataset)

    def set_hands_off(self, dataset: str, on: bool) -> bool:
        """Set "Hands off" on or off, and return whether it changed: a change tells
        the event ``hands_off``."""
        with self._write() as db:
            if self._hands_off(db, dataset) == on:
                return False
            db.execute(
                "update projects set document = json_set(document, '$.hands_off', json(?))"
                " where dataset = ?",
                ("true" if on else "false", dataset),
            )
            self._emit(dataset, "hands_off", on)
            return True

    @staticmethod
    def _colours(db, dataset: str) -> dict[str, str]:
        row = db.execute(
            "select json_extract(document, '$.colours') from projects where dataset = ?",
            (dataset,),
        ).fetchone()
        return json.loads(row[0]) if row and row[0] else {}

    def colours(self, dataset: str) -> dict[str, str]:
        """The colour that a person picked for a step or a scan of the dataset, by
        its id; empty for a dataset that the store does not have."""
        with self.lock:
            return self._colours(self.db, dataset)

    def set_colour(
        self, dataset: str, id: str, colour: str | None, known: Collection[str]
    ) -> dict[str, str]:
        """Pick the colour of a step or a scan, or none again, and return the colours
        of the dataset. ``known``: the ids of the workflow now; the colour of an id
        that is gone is dropped. A change tells the event ``colours``."""
        with self._write() as db:
            before = self._colours(db, dataset)
            after = {one: found for one, found in before.items() if one in known and one != id}
            if colour is not None:
                after[id] = colour
            if after != before:
                db.execute(
                    "update projects set document = json_set(document, '$.colours', json(?))"
                    " where dataset = ?",
                    (json.dumps(after), dataset),
                )
                self._emit(dataset, "colours")
            return after

    @staticmethod
    def _set_time(db, dataset: str, name: str, time: datetime) -> None:
        db.execute(
            f"update projects set document = json_set(document, '$.{name}', ?) where dataset = ?",
            (time.isoformat(), dataset),
        )

    def project_opened(self, dataset: str, time: datetime) -> None:
        with self._write() as db:
            self._set_time(db, dataset, "opened", time)

    def node_counts(self, dataset: str | None = None) -> dict[str, dict]:
        """How many nodes each dataset has, by their type, and how many of them hold
        no data: one query, and no node record is read."""
        sql = (
            "select dataset, json_extract(document, '$.type'), "
            "json_extract(document, '$.state'), count(*) from nodes"
        )
        sql += " where dataset = ?" if dataset is not None else ""
        rows = self._rows(sql + " group by 1, 2, 3", *([dataset] if dataset is not None else []))
        found: dict[str, dict] = {}
        for name, kind, state, count in rows:
            counts = found.setdefault(name, {"total": 0, "no_data": 0, "by_type": {}})
            counts["total"] += count
            counts["no_data"] += count if state == "no_data" else 0
            counts["by_type"][kind] = counts["by_type"].get(kind, 0) + count
        return found

    def node(self, dataset: str, path: str) -> dict | None:
        """The type of the node at a path and the path of its parent, with no node
        record read whole. None when the dataset has no node there."""
        rows = self._rows(
            "select json_extract(document, '$.type'), json_extract(document, '$.parent.path')"
            " from nodes where dataset = ? and path = ? and id = ''",
            dataset,
            path,
        )
        return {"type": rows[0][0], "parent": rows[0][1]} if rows else None

    def activity(self, limit: int) -> list[dict]:
        """The runs that are active, and the last ``limit`` runs of every dataset,
        the newest first: what the application does now and did last. One query,
        and no run record is read whole: a run record holds a copy of its workflow."""
        rows = self._rows(
            "select r.run, r.dataset, r.state, r.number, r.error_kind, "
            "json_extract(r.document, '$.started'), json_extract(r.document, '$.ended'), "
            "json_extract(r.document, '$.counts'), json_extract(p.document, '$.title') "
            "from runs r left join projects p on p.dataset = r.dataset "
            "where r.state = 'active' "
            "or r.rowid in (select rowid from runs order by rowid desc limit ?) "
            "order by r.rowid desc",
            limit,
        )
        found = []
        for run, dataset, state, number, kind, started, ended, counts, title in rows:
            steps = json.loads(counts) if counts else []
            found.append(
                {
                    "run": run,
                    "dataset": dataset,
                    "title": title or dataset,
                    "number": number,
                    "state": state,
                    "error_kind": kind,
                    "started": started,
                    "ended": ended,
                    "done": sum(step.get("done", 0) for step in steps),
                    "failed": sum(step.get("failed", 0) for step in steps),
                }
            )
        return found

    def packages(self) -> set[tuple[str, str]]:
        """The name and the version of each registered task package."""
        return {(row[0], row[1]) for row in self._rows("select package, version from manifests")}

    def add_manifest(self, manifest: Manifest) -> None:
        with self._write() as db:
            db.execute(
                "insert or replace into manifests values (?, ?, ?)",
                (manifest.package, manifest.version, _text(manifest)),
            )

    def remove_manifest(self, package: str, version: str) -> bool:
        """Remove the manifest of a task package. False when the store has none."""
        with self._write() as db:
            found = db.execute(
                "delete from manifests where package = ? and version = ?", (package, version)
            )
            return found.rowcount > 0

    def manifests(self) -> list[Manifest]:
        rows = self._rows("select document from manifests order by package, version")
        return [Manifest.model_validate_json(row[0]) for row in rows]

    def definitions(self, ome_zarr_version: str) -> dict:
        return {
            (manifest.package, task.name, manifest.version): task
            for manifest in self.manifests()
            for task in manifest.tasks
            if task.ome_zarr_version == ome_zarr_version
        }

    def scan_tasks(self, ome_zarr_version: str) -> dict:
        return {
            (manifest.package, task.name, manifest.version): task
            for manifest in self.manifests()
            for task in manifest.scan_tasks
            if task.ome_zarr_version == ome_zarr_version
        }

    # What the loop reads ----------------------------------------------------------

    def node_records(self, dataset: str) -> list[NodeRecord]:
        rows = self._rows("select document from nodes where dataset = ? order by path, id", dataset)
        with paused():  # many new objects and no cycle: see fractal_engine.collector
            return [NodeRecord.model_validate_json(row[0]) for row in rows]

    def job_lines(self, dataset: str) -> list[JobLine]:
        rows = self._rows("select document from job_lines where dataset = ?", dataset)
        return [JobLine.model_validate_json(row[0]) for row in rows]

    def scan_lists(self, dataset: str) -> list[ScanList]:
        rows = self._rows("select document from scan_lists where dataset = ?", dataset)
        return [ScanList.model_validate_json(row[0]) for row in rows]

    def stored_deletes(self, dataset: str) -> list[StoredDelete]:
        rows = self._rows("select document from deletes where dataset = ? order by number", dataset)
        return [StoredDelete.model_validate_json(row[0]) for row in rows]

    def job_records(self, run: uuid.UUID, step: str | None = None) -> list[JobRecord]:
        """The job records of a run, in their order; with ``step``, the ones of that
        step only."""
        sql, values = "select document from jobs where run = ? and kind = 'job'", [str(run)]
        if step is not None:
            sql += " and step = ?"
            values.append(step)
        rows = self._rows(sql + " order by number", *values)
        return [JobRecord.model_validate_json(row[0]) for row in rows]

    def unapplied(self, dataset: str) -> list[JobRecord]:
        rows = self._rows(
            "select document from jobs where dataset = ? and kind = 'job' and state = 'done'"
            " and applied = 0 order by number",
            dataset,
        )
        records = [JobRecord.model_validate_json(row[0]) for row in rows]
        return [
            record
            for record in records
            if record.state == "done" and not record.applied and record.to_apply is not None
        ]

    # What the loop writes ---------------------------------------------------------

    def start_run(
        self, record: RunRecord, author: str | None = None, refused: str = "start a run"
    ) -> int:
        """Store a new run, and return its number in its dataset. ``author``: the
        name of the agent that started the run, or None for a person. The run of an
        agent while the person set "Hands off" is refused as ``HandsOff``, in the
        transaction that stores it."""
        with self._write() as db:
            if author is not None and self._hands_off(db, record.dataset):
                raise HandsOff(record.dataset, refused)
            number = db.execute(
                "select count(*) from runs where dataset = ?", (record.dataset,)
            ).fetchone()[0]
            db.execute(
                "insert into runs (run, dataset, state, number, error, document, author)"
                " values (?, ?, ?, ?, ?, ?, ?)",
                (
                    str(record.run),
                    record.dataset,
                    record.state,
                    number + 1,
                    None,
                    _text(record),
                    author,
                ),
            )
            self._emit(record.dataset, "run", str(record.run))
            return number + 1

    def _change_run(self, db, run, **change) -> None:
        row = db.execute("select document, dataset from runs where run = ?", (str(run),)).fetchone()
        if row is None:
            return
        self._emit(row[1], "run", str(run))
        record = RunRecord.model_validate_json(row[0])
        if "deleted" in change:
            change["deleted"] += record.deleted
        record = record.model_copy(update=change)
        db.execute(
            "update runs set state = ?, document = ? where run = ?",
            (record.state, _text(record), str(run)),
        )

    def store_delete(self, stored: StoredDelete) -> None:
        with self._write() as db:
            db.execute(
                "insert into deletes (dataset, document) values (?, ?)",
                (stored.dataset, _text(stored)),
            )

    def _remove_stored(self, db, stored: StoredDelete) -> None:
        db.execute(
            "delete from deletes where dataset = ? and document = ?",
            (stored.dataset, _text(stored)),
        )

    def remove_delete(self, stored: StoredDelete) -> None:
        """Remove a stored delete whose system task changed nothing."""
        with self._write() as db:
            self._remove_stored(db, stored)

    def end_delete(self, stored, result) -> None:
        with self._write() as db:
            for ref in [*result.removed, *stored.nodes]:
                db.execute(
                    "delete from nodes where dataset = ? and path = ? and id = ?",
                    (stored.dataset, ref.path, ref.id or ""),
                )
            for hash_ in result.job_hashes:
                db.execute(
                    "delete from job_lines where dataset = ? and hash = ?", (stored.dataset, hash_)
                )
            self._remove_stored(db, stored)
            self._emit(stored.dataset, "nodes")
            if stored.run is not None:
                self._change_run(db, stored.run, deleted=len(result.removed))

    def _put_node(self, db, dataset: str, record: NodeRecord) -> None:
        self._emit(dataset, "nodes")
        db.execute(
            "insert or replace into nodes values (?, ?, ?, ?)",
            (dataset, record.path, record.id or "", _text(record)),
        )

    def end_clear(self, stored, result) -> None:
        with self._write() as db:
            for ref in result.cleared:
                row = db.execute(
                    "select document from nodes where dataset = ? and path = ? and id = ?",
                    (stored.dataset, ref.path, ref.id or ""),
                ).fetchone()
                if row is not None:
                    record = NodeRecord.model_validate_json(row[0])
                    self._put_node(
                        db, stored.dataset, record.model_copy(update={"state": "no_data"})
                    )
            self._remove_stored(db, stored)

    def _put_job(self, db, record, dataset: str | None = None) -> None:
        kind = "probe" if isinstance(record, ProbeRecord) else "job"
        step, primary = (
            (record.step, record.primary) if isinstance(record, JobRecord) else (None, None)
        )
        row = db.execute(
            "select number, dataset from jobs where job = ?", (str(record.job),)
        ).fetchone()
        if row is None:
            number = db.execute("select coalesce(max(number), 0) + 1 from jobs").fetchone()[0]
        else:
            number, dataset = row
        db.execute(
            "insert or replace into jobs (job, run, dataset, kind, number, document, state,"
            " applied, step, primary_path, primary_id) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                str(record.job),
                str(record.run),
                dataset,
                kind,
                number,
                _text(record),
                record.state,
                int(record.applied),
                step,
                primary.path if primary is not None else None,
                (primary.id or "") if primary is not None else None,
            ),
        )
        if kind == "probe":
            self._emit(dataset, "probes")
        else:
            self._emit(dataset, "job", str(record.run), str(record.job))

    def _job(self, db, job) -> JobRecord | ProbeRecord | None:
        row = db.execute("select kind, document from jobs where job = ?", (str(job),)).fetchone()
        if row is None:
            return None
        return (ProbeRecord if row[0] == "probe" else JobRecord).model_validate_json(row[1])

    def add_jobs(self, records) -> None:
        with self._write() as db:
            for record in records:
                dataset = getattr(record, "dataset", None)
                if dataset is None:
                    dataset = db.execute(
                        "select dataset from runs where run = ?", (str(record.run),)
                    ).fetchone()[0]
                self._put_job(db, record, dataset)

    def update_job(self, update) -> None:
        with self._write() as db:
            record = self._job(db, update.job)
            if record is None:
                return
            change = {"state": update.state, "error": update.error}
            # A job update holds the state at the time of the request (v0.1.0a2).
            if update.started is not None:
                change["started"] = update.started
            if update.ended is not None:
                change["ended"] = update.ended
            self._put_job(db, record.model_copy(update=change))

    def end_apply(self, dataset: str, result, read) -> None:
        with self._write() as db:
            for record in result.records:
                self._put_node(db, dataset, record)
            for line in result.jobs:
                if isinstance(line.provenance, ProbeProvenance):
                    scan = line.provenance.scan
                    row = db.execute(
                        "select document from scan_lists where dataset = ? and scan = ?",
                        (dataset, scan),
                    ).fetchone()
                    old = ScanList.model_validate_json(row[0]).nodes if row else ()
                    listed = ScanList(
                        scan=scan, probe=line, nodes=tuple(sorted({*old, *line.nodes}))
                    )
                    db.execute(
                        "insert or replace into scan_lists values (?, ?, ?)",
                        (dataset, scan, _text(listed)),
                    )
                else:
                    db.execute(
                        "insert or replace into job_lines values (?, ?, ?)",
                        (dataset, line.hash, _text(line)),
                    )
            results = {scan.scan: scan for scan in result.scans}
            for job in read:
                record = self._job(db, job)
                if record is None:
                    continue
                change: dict = {"applied": True}
                if isinstance(record, ProbeRecord):
                    change["result"] = results.get(record.scan.id)
                else:
                    change["to_apply"] = None
                self._put_job(db, record.model_copy(update=change))

    def write_counts(self, run, counts) -> None:
        with self._write() as db:
            self._change_run(db, run, counts=tuple(counts))

    def end_run(self, run, state, time, error: str | None = None, kind: str | None = None) -> None:
        """``kind`` says why a run stopped with an error: ``framework`` (a system task
        or the runner failed) or ``application`` (a mistake or a stop of the server)."""
        with self._write() as db:
            self._change_run(db, run, state=state, ended=time)
            db.execute(
                "update runs set error = ?, error_kind = ? where run = ?",
                (error, (kind or "application") if error else None, str(run)),
            )

    # What only the application uses -----------------------------------------------

    def sync(self, dataset: str, result: SyncResult) -> None:
        """The disk is authoritative: the records of the sync take the place of the
        node records, of the job lines and of the lists of the scans."""
        with self._write() as db:
            for table in ("nodes", "job_lines", "scan_lists"):
                db.execute(f"delete from {table} where dataset = ?", (dataset,))
            self._emit(dataset, "nodes")
            for record in result.records:
                self._put_node(db, dataset, record)
            for line in result.jobs:
                if not isinstance(line.provenance, ProbeProvenance):
                    db.execute(
                        "insert or replace into job_lines values (?, ?, ?)",
                        (dataset, line.hash, _text(line)),
                    )
            for scan in result.scans:
                db.execute(
                    "insert or replace into scan_lists values (?, ?, ?)",
                    (dataset, scan.scan, _text(scan)),
                )

    def runs(
        self,
        dataset: str | None = None,
        state: str | None = None,
        limit: int | None = None,
        before: int | None = None,
    ) -> list[dict]:
        """The run records, the newest first, with their number, their error and
        their author (the name of an agent, or None for a person). With
        ``limit``, at most so many; with ``before``, the runs of the dataset with a
        smaller number: the next page of a list."""
        where, values = [], []
        if dataset is not None:
            where.append("dataset = ?")
            values.append(dataset)
        if state is not None:
            where.append("state = ?")
            values.append(state)
        if before is not None:
            where.append("number < ?")
            values.append(before)
        sql = "select document, number, error, error_kind, author from runs"
        if where:
            sql += " where " + " and ".join(where)
        # The number orders the runs of one dataset; the rowid orders them all.
        sql += (
            " order by number desc, rowid desc" if dataset is not None else " order by rowid desc"
        )
        if limit is not None:
            sql += " limit ?"
            values.append(limit)
        return [self._found(row) for row in self._rows(sql, *values)]

    @staticmethod
    def _found(row) -> dict:
        return {
            "record": RunRecord.model_validate_json(row[0]),
            "number": row[1],
            "error": row[2],
            "error_kind": row[3],
            "author": row[4],
        }

    def run(self, run) -> dict | None:
        rows = self._rows(
            "select document, number, error, error_kind, author from runs where run = ?", str(run)
        )
        return self._found(rows[0]) if rows else None

    def probes(self, dataset: str) -> list[ProbeRecord]:
        rows = self._rows(
            "select document from jobs where dataset = ? and kind = 'probe' order by number desc",
            dataset,
        )
        return [ProbeRecord.model_validate_json(row[0]) for row in rows]

    # The jobs of a step on a primary node, in every run of a dataset, with what the
    # page shows of their run, the newest run first.
    NODE_JOBS = (
        "select r.run, r.number, r.state, json_extract(r.document, '$.started'),"
        " json_extract(r.document, '$.ended'), r.author, j.document"
        " from jobs j join runs r on r.run = j.run"
        " where j.dataset = ? and j.kind = 'job' and j.primary_path = ? and j.primary_id = ?"
        " and j.step = ? order by r.number desc, j.number"
    )
    # The steps of the other runs that ran the same task on the same primary node, in
    # a workflow with no step of the id, and that the run that made the node has not.
    OTHER_IDS = (
        "select r.run, r.number, j.step from jobs j join runs r on r.run = j.run"
        " where j.dataset = ?1 and j.kind = 'job' and j.primary_path = ?2"
        " and j.primary_id = ?3 and j.step != ?4"
        " and not exists (select 1 from json_each(r.document, '$.workflow.steps')"
        " where json_extract(value, '$.id') = ?4)"
        " and exists (select 1 from json_each(r.document, '$.workflow.steps')"
        " where json_extract(value, '$.id') = j.step"
        " and json_extract(value, '$.task.package') = ?5"
        " and json_extract(value, '$.task.name') = ?6)"
        " and not exists (select 1 from runs m, json_each(m.document, '$.workflow.steps')"
        " where m.run = ?7 and json_extract(value, '$.id') = j.step)"
        " group by r.run, j.step order by r.number desc"
    )

    def node_runs(self, dataset: str, path: str, id: str | None = None) -> dict:
        """The runs that made a node (docs/centre-pane-plan.md, S3). The job of the
        job mark of the node gives a step and a primary node; ``runs`` holds each run
        of the dataset with a job of that step on that primary node, the newest
        first, with those jobs in their order: the run that made the node, the ones
        before it that made it too, and the ones after it whose job failed. Each run
        has its number, its state, its start and end, and its author (the name of an
        agent, or None for a person).

        The match is by the id of the step: the runs of the step under another id
        are not in ``runs``. ``other_ids`` names them as well as the store can tell:
        each run whose workflow had no step of this id and that ran the same task
        (package and name) on the same primary node under another id, the newest
        first, as its run, its number and that id, when the run that made the node
        has no step of that id. Most likely the step before a rename.

        ``step`` and ``primary`` are None, with no run, for a node of a scan, and
        for a node whose job the store does not hold. KeyError when the dataset has
        no such node."""
        none = {"step": None, "primary": None, "runs": [], "other_ids": []}
        with self.lock:
            row = self.db.execute(
                "select json_extract(document, '$.job_mark.job') from nodes"
                " where dataset = ? and path = ? and id = ?",
                (dataset, path, id or ""),
            ).fetchone()
            if row is None:
                raise KeyError(f"no node {path} in {dataset}")
            made = self.db.execute(
                "select step, primary_path, primary_id, run from jobs"
                " where job = ? and dataset = ? and kind = 'job'",
                (row[0], dataset),
            ).fetchone()
            if made is None:
                return none
            step, primary_path, primary_id, run = made
            node = (dataset, primary_path, primary_id, step)
            rows = self.db.execute(self.NODE_JOBS, node).fetchall()
            task = self.db.execute(
                "select json_extract(value, '$.task.package'), json_extract(value, '$.task.name')"
                " from runs, json_each(runs.document, '$.workflow.steps')"
                " where runs.run = ? and json_extract(value, '$.id') = ?",
                (run, step),
            ).fetchone()
            other = self.db.execute(self.OTHER_IDS, (*node, *task, run)).fetchall() if task else []
        runs: dict[str, dict] = {}
        for run, number, state, started, ended, author, document in rows:
            found = runs.setdefault(
                run,
                {
                    "run": run,
                    "number": number,
                    "state": state,
                    "started": started,
                    "ended": ended,
                    "author": author,
                    "jobs": [],
                },
            )
            found["jobs"].append(JobRecord.model_validate_json(document))
        return {
            "step": step,
            "primary": {"path": primary_path, "id": primary_id or None},
            "runs": list(runs.values()),
            "other_ids": [
                {"run": run, "number": number, "step": other_step}
                for run, number, other_step in other
            ],
        }

    def job(self, job) -> JobRecord | ProbeRecord | None:
        with self.lock:
            return self._job(self.db, job)

    def dataset_of_job(self, job) -> str | None:
        rows = self._rows("select dataset from jobs where job = ?", str(job))
        return rows[0][0] if rows else None

    def set_run_error(self, run, text: str, kind: str = "framework") -> None:
        with self._write() as db:
            db.execute(
                "update runs set error = ?, error_kind = ? where run = ?", (text, kind, str(run))
            )
            row = db.execute("select dataset from runs where run = ?", (str(run),)).fetchone()
            self._emit(row[0] if row else None, "run", str(run))
