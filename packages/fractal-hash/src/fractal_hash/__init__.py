"""The canonical form and the hashes. See docs/node.md of the specification."""

import hashlib
from typing import Any

import rfc8785
from fractal_spec.models.changeset.common import JobProvenance, ProbeProvenance

SCHEME = 1


def hash_document(document: Any) -> str:
    """The SHA-256 of the RFC 8785 canonical form of ``document``, as 64 hex characters."""
    return hashlib.sha256(rfc8785.dumps(document)).hexdigest()


DATASET_HASH = hash_document({"dataset": True, "scheme": SCHEME})


def provenance_hash(provenance: JobProvenance | ProbeProvenance) -> str:
    """The hash of a job, or of a probe: the hash of its provenance."""
    return hash_document(provenance.model_dump(mode="json"))


def node_hash(job: str, output: str | None, key: str | None) -> str:
    """The hash of a node of a job: the hash of the job, the output and the path key."""
    return hash_document({"job": job, "output": output, "key": key})


def scan_node_hash(
    type: str, role: str | None, name: str, path: str, value: dict | None = None
) -> str:
    """The hash of a node of a scan: it comes from the node, and not from a job."""
    node = {"type": type, "role": role, "name": name, "path": path, "value": value}
    return hash_document({"scheme": SCHEME, "node": node})


def provenance_inputs(provenance: JobProvenance | ProbeProvenance | None) -> list[str]:
    """The hash of each node that the provenance names as an input."""
    if not isinstance(provenance, JobProvenance):
        return []
    inputs = [provenance.primary.node]
    for used in provenance.secondary.values():
        if isinstance(used, tuple):
            inputs += list(used)
        elif used is not None:
            inputs.append(used)
    return inputs
