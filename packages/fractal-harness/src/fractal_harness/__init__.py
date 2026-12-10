"""The harness: runs the task of one job. See docs/task.md and docs/changeset.md.

The harness and the task are two processes. They exchange two JSON documents: the
task input, which the harness writes, and the task output, which the task writes.
This harness is for OME-Zarr 0.5.
"""

import contextlib
import shlex
import subprocess
from pathlib import Path, PurePosixPath

from fractal_disk import files
from fractal_disk.changes import job_mark_of, new_node, provenance_of, result_file
from fractal_disk.errors import Refused
from fractal_disk.layout import layout_of
from fractal_spec.models.changeset.v0x import FractalBlock0x, JobResult0x, TaskOutput0x
from fractal_spec.models.node.common import ResolvedNodeRef
from fractal_spec.models.task.common import (
    Job,
    JobNode,
    ProbeJob,
    ResolvedPrimaryNode,
    ScanInput,
    TaskInput,
)
from pydantic import ValidationError

ERROR_LINES = 20


class JobFailed(Exception):
    """The task ended with an error, or the harness refuses the job. The text is the
    error text of the job."""


def _resolved(node: JobNode, folder: str) -> ResolvedNodeRef:
    return ResolvedNodeRef(
        path=node.path,
        id=node.id,
        dataset_folder=folder,
        absolute_path=str(PurePosixPath(folder) / node.path),
        value=node.value,
    )


def task_input(job: Job | ProbeJob) -> TaskInput | ScanInput:
    """The task input of a job, or the scan input of the job of a probe."""
    if isinstance(job, ProbeJob):
        return ScanInput(dataset_folder=job.dataset_folder, parameters=job.parameters)
    folder = job.dataset_folder
    secondary = {}
    for name, node in job.secondary.items():
        if isinstance(node, tuple):
            secondary[name] = tuple(_resolved(one, folder) for one in node)
        else:
            secondary[name] = None if node is None else _resolved(node, folder)
    primary = ResolvedPrimaryNode(name=job.primary.name, node=_resolved(job.primary.node, folder))
    return TaskInput(primary=primary, secondary=secondary, parameters=job.parameters)


def run_job(job: Job | ProbeJob, work: str, time_limit: float | None = None) -> JobResult0x:
    """Run the task of ``job``. The task input, the task output and the log go in
    ``<work>/jobs/<id of the job>``, and the job result in
    ``<work>/results/<id of the run>/<id of the job>.json``. With ``time_limit``, a
    task that runs for more seconds is ended, and its job fails."""
    try:
        layout = layout_of(job.ome_zarr_version, "harness")
    except Refused as error:
        raise JobFailed(str(error)) from None
    dataset = Path(job.dataset_folder)

    # 1. Write the task input in a file.
    folder = Path(work) / "jobs" / str(job.job)
    folder.mkdir(parents=True, exist_ok=True)
    input_file, output_file, log_file = (
        folder / "input.json",
        folder / "output.json",
        folder / "log.txt",
    )
    input_file.write_text(task_input(job).model_dump_json(indent=2) + "\n")
    output_file.unlink(missing_ok=True)

    # 2. Run the command with two more arguments. What the task prints goes in the log.
    command = [*shlex.split(job.command), str(input_file), str(output_file)]
    try:
        with open(log_file, "w") as log:
            done = subprocess.run(
                command, stdout=log, stderr=subprocess.STDOUT, check=False, timeout=time_limit
            )
    except OSError as error:
        raise JobFailed(f"the command {job.command} did not start: {error}") from None
    except subprocess.TimeoutExpired:
        # ``subprocess.run`` ended the task. The runner ends what the task started.
        raise JobFailed(
            f"{job.command} did not end in {time_limit:g} s, and the harness ended it"
        ) from None
    if done.returncode != 0:
        # A task that fails writes no task output: the error text is the end of its
        # error output.
        lines = log_file.read_text(errors="replace").strip().splitlines()[-ERROR_LINES:]
        raise JobFailed("\n".join(lines) or f"{job.command} ended with the code {done.returncode}")

    # 3. Read the task output. It must hold the changesets of the version of the job.
    try:
        output = TaskOutput0x.model_validate_json(output_file.read_bytes())
    except FileNotFoundError:
        raise JobFailed(f"{job.command} wrote no task output") from None
    except ValidationError as error:
        raise JobFailed(f"the task output of {job.command} is not valid: {error}") from None

    # 4. Write the Fractal block on each new node: the role, the free values, the
    #    hash, the output, the path key, the provenance and the job mark. The harness
    #    writes nothing for an auxiliary node. It checks every changeset before its
    #    first write, so a job that fails here leaves no block (HA2).
    provenance, job_mark = provenance_of(job), job_mark_of(job)
    blocks: dict[str, dict] = {}
    for change in output.changesets:
        try:
            node = new_node(change, job)
            if node.auxiliary or node.role is None:
                continue
            attributes = layout.read_attributes(dataset, node.path)
        except ValueError as error:
            raise JobFailed(str(error)) from None
        if attributes is None:
            raise JobFailed(f"{job.command} names the node {node.path}, which is not on disk")
        # A node that a list names exists, and its document keeps its block. A
        # document that no list names is data that a job left, with or without a
        # block of that job: this job writes its own block (docs/task.md).
        try:
            listed = layout.is_listed(dataset, node.role, node.parent.path, node.path)
        except ValueError:
            # A list that cannot be read: the apply refuses the node. Until then a
            # document that holds a hash keeps it.
            listed = bool((attributes.get("fractal") or {}).get("hash"))
        if listed:
            continue
        # The model checks the role: a role of 0.5, and not any text.
        block = FractalBlock0x.model_validate(
            {
                "role": node.role,
                "values": node.values,
                "hash": node.hash,
                "output": node.output,
                "key": node.key,
                "provenance": provenance,
                "job_mark": job_mark,
            }
        )
        blocks[node.path] = block.model_dump(mode="json")
    written = []
    try:
        for path, block in blocks.items():
            written.append(path)
            layout.write_block(dataset, path, block)
    except Exception:
        for path in written:
            with contextlib.suppress(Exception):
                layout.write_block(dataset, path, None)
        raise

    # 5. The job result: the job mark, the provenance, the changesets and the warnings.
    result = JobResult0x(
        job_mark=job_mark,
        provenance=provenance,
        changesets=output.changesets,
        warnings=output.warnings,
    )
    #    It is written through a rename: a harness that stops leaves no part of it (HA4).
    files.write_text(result_file(work, job), result.model_dump_json(indent=2) + "\n")
    return result
