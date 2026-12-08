"""Properties of the whole application on a real folder, with requests that
hypothesis orders: scans, runs with jobs that fail, changes of the workflow, deletes
and syncs, in any order. The harness, the system tasks and the tasks run in the
process of the test.

After each request the disk and the records agree: a sync returns the node records
that the server has, with nothing missing and nothing unlisted, and the ledger needs
no repair. Each system task runs two times on each input, and the second answer is
the first one (docs/apply.md, docs/delete.md, docs/clear.md).
"""

import json
import tempfile
import zlib
from pathlib import Path

from fractal_app_lite import Application, Refused
from fractal_disk.ledger import repair_ledger
from hypothesis import settings
from hypothesis import strategies as st
from hypothesis.stateful import RuleBasedStateMachine, initialize, invariant, rule
from inprocess import InProcessRunner
from stories import NAME, make_base, nodes_of, reset


class Twice(InProcessRunner):
    """Each system task runs two times, and gives one answer."""

    def system_task(self, dataset, name, document):
        first = super().system_task(dataset, name, document)
        second = super().system_task(dataset, name, document)
        assert _plain(name, first) == _plain(name, second), f"a second {name} gives another answer"
        return first


def _plain(name: str, text: str) -> dict:
    answer = json.loads(text)
    if name == "apply":
        # A probe that is applied a second time returns its nodes as the same nodes.
        answer.pop("scans", None)
        answer["records"] = (
            [] if any(not line.get("step") for line in _jobs(answer)) else answer["records"]
        )
    return answer


def _jobs(answer: dict) -> list[dict]:
    return [line["provenance"] for line in answer.get("jobs", [])]


_BASE = {}


def home_folder() -> Path:
    if "home" not in _BASE:
        folder = Path(tempfile.mkdtemp(prefix="fractal-properties-"))
        _BASE["home"] = make_base(folder, InProcessRunner(folder / "home" / "work"))
    return _BASE["home"]


class Requests(RuleBasedStateMachine):
    @initialize()
    def start(self):
        self.home = home_folder()
        reset(self.home)
        self.runner = Twice(self.home / "work")
        self.application = Application(self.home, self.runner)

    def teardown(self):
        if hasattr(self, "application"):
            self.application.store.db.close()

    def _run(self, seed=None):
        def fails(job):
            text = f"{seed} {getattr(job, 'step', '')} {job.primary.node.path}"
            return seed is not None and zlib.crc32(text.encode()) % 3 == 0

        self.runner.fails = fails
        try:
            record = self.application.run(NAME)
        except Refused as reason:
            assert "has not probed" in str(reason)
            return None
        error = self.application.store.run(record.run)["error"]
        assert record.state in ("complete", "incomplete") and error is None, error
        jobs = self.application.store.job_records(record.run)
        assert all(job.state in ("done", "failed") for job in jobs)
        assert all(job.applied for job in jobs if job.state == "done")
        return record

    @rule()
    def scan(self):
        self.runner.fails = lambda job: False
        assert all(probe.state == "done" for probe in self.application.scan(NAME))

    @rule(seed=st.integers(0, 5))
    def run_with_failed_jobs(self, seed):
        self._run(seed)

    @rule()
    def run_to_the_end(self):
        record = self._run()
        if record is None:
            return
        assert record.state == "complete"
        again = self._run()
        assert again.state == "complete" and again.deleted == 0
        assert self.application.store.job_records(again.run) == []

    @rule(threshold=st.sampled_from([0.3, 0.5, 0.7]))
    def change_a_parameter(self, threshold):
        flow = self.application.store.workflow(NAME)
        flow["steps"][1]["parameters"]["threshold"] = threshold
        self.application.write_workflow(NAME, flow)

    @rule(step=st.integers(0, 2), temporary=st.booleans())
    def change_what_is_temporary(self, step, temporary):
        flow = self.application.store.workflow(NAME)
        flow["steps"][step]["temporary"] = temporary
        self.application.write_workflow(NAME, flow)
        if self.application.check(NAME):
            # The workflow is refused with this step as temporary: take it back.
            flow["steps"][step]["temporary"] = False
            self.application.write_workflow(NAME, flow)

    @rule(index=st.integers(0, 30))
    def delete_a_node(self, index):
        records = self.application.store.node_records(NAME)
        if not records:
            return
        record = records[index % len(records)]
        try:
            self.application.delete_nodes(NAME, [{"path": record.path, "id": record.id}])
        except Refused as reason:
            # The dataset is no node to delete. The refusal leaves no stored delete.
            assert record.path == "." and "the dataset is not a node" in str(reason)

    @invariant()
    def the_disk_and_the_records_agree(self):
        if not hasattr(self, "application"):
            return
        before = nodes_of(self.application)
        result = self.application.sync(NAME)
        assert list(result.missing) == [] and list(result.unlisted) == []
        after = nodes_of(self.application)
        assert after == before, f"the sync changed {sorted(set(after) ^ set(before))}"
        assert repair_ledger(self.application.store.dataset(NAME).folder) == []


Requests.TestCase.settings = settings(
    max_examples=max(5, settings().max_examples // 2), stateful_step_count=10
)
test_requests_in_any_order = Requests.TestCase
