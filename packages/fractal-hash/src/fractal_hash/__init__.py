"""The canonical form and the hashes. See docs/node.md of the specification."""

import hashlib
import json
from functools import lru_cache
from typing import Any

import rfc8785
from fractal_spec.models.changeset.common import JobProvenance, ProbeProvenance

SCHEME = 1


class HashError(ValueError):
    """A document has no canonical form, so it has no hash: an integer of 2**53 or
    more, a number that is not finite, a key that is no text, or a type that JSON does
    not have. The text is the reason."""


def _form(document: Any) -> bytes:
    try:
        return rfc8785.dumps(document)
    except rfc8785.CanonicalizationError as error:
        raise HashError(f"the value has no canonical form (RFC 8785): {error}") from None


def _plain(document: Any) -> bool:
    """True for a document of ASCII texts, None, lists and objects with ASCII keys.
    For such a document ``json.dumps`` with sorted keys and no space writes the
    canonical form of RFC 8785: no number is in it, and the order of ASCII keys is
    the same in the two."""
    kind = type(document)
    if kind is str:
        return document.isascii()
    if document is None:
        return True
    if kind is list or kind is tuple:
        return all(_plain(one) for one in document)
    if kind is dict:
        return all(
            type(key) is str and key.isascii() and _plain(value) for key, value in document.items()
        )
    return False


def canonical(document: Any) -> bytes:
    """The RFC 8785 canonical form of ``document``."""
    if _plain(document):
        # ``ensure_ascii`` would write the character 127 as an escape, and RFC 8785 does not.
        text = json.dumps(document, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
        return text.encode()
    return _form(document)


def hash_document(document: Any) -> str:
    """The SHA-256 of the RFC 8785 canonical form of ``document``, as 64 hex characters."""
    return hashlib.sha256(canonical(document)).hexdigest()


DATASET_HASH = hash_document({"dataset": True, "scheme": SCHEME})


@lru_cache(maxsize=4096)
def _canonical_of(text: str) -> bytes:
    """The canonical form of a JSON text. The jobs of a step share their parameters,
    so the form of the parameters is computed one time for a step."""
    return _form(json.loads(text))


# The members of a provenance beside ``parameters``. They hold texts, lists of texts
# and None, and one small integer: for these, ``json.dumps`` with sorted keys and no
# space writes the canonical form of RFC 8785 when every character is ASCII.
_NO_NUMBER = {"primary", "scan", "secondary", "task"}


def provenance_hash(provenance: JobProvenance | ProbeProvenance) -> str:
    """The hash of a job, or of a probe: the hash of its provenance."""
    document = provenance.model_dump(mode="json")
    form = None
    scheme = document.get("scheme")
    if (
        type(scheme) is int
        and abs(scheme) < 2**53
        and document.keys() - _NO_NUMBER
        == {
            "parameters",
            "scheme",
        }
    ):
        # The canonical form of an object is its members in the order of their keys,
        # each in its canonical form, and ``parameters`` is the first key.
        rest = {key: value for key, value in document.items() if key != "parameters"}
        text = json.dumps(rest, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
        if text.isascii():
            try:
                parameters = _canonical_of(json.dumps(document["parameters"], sort_keys=True))
                form = b'{"parameters":' + parameters + b"," + text[1:].encode()
            except (TypeError, ValueError):
                form = None  # the whole document below gives the error of the value
    if form is None:
        form = _form(document)
    return hashlib.sha256(form).hexdigest()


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
