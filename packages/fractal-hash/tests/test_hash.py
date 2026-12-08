"""The hashes that the pages of the specification print (v0.1.0a1)."""

import hashlib
import json

import pytest
from fractal_hash import (
    DATASET_HASH,
    HashError,
    canonical,
    hash_document,
    node_hash,
    provenance_hash,
    provenance_inputs,
    scan_node_hash,
)
from fractal_spec.models.changeset.common import JobProvenance, ProbeProvenance

SEGMENT = {
    "scheme": 1,
    "task": {"package": "example-tasks", "name": "segment", "version": "1.0.0"},
    "parameters": {"label_name": "nuclei", "threshold": 0.5},
    "primary": {
        "name": "image",
        "node": "3369021edd6d2b9ae6e2df0c36874d0557aadcc8c378688cc8077f86901d5c76",
    },
    "secondary": {"container": "9917a9ae7b85a38edda16ce60781c2b5c1fcc3730bd68d632a4f5598cfe2e563"},
}
SEGMENT_JOB = "4a8a615e920c0c49a59eaa9c3f1e30ce800ea9b974d831c1954a42d91fc26448"
PROBE = {
    "scheme": 1,
    "scan": "convert_init",
    "task": {"package": "example-tasks", "name": "convert_init", "version": "1.0.0"},
    "parameters": {"raw_path": "/raw/scan1", "plate_name": "plate"},
}


def test_the_dataset():
    # docs/sync.md prints the hash of the dataset in its sync result.
    assert DATASET_HASH == "76136dee758e894146c620e9cc38a53313bc470daacca979fd856e2f905bc3e1"


def test_a_job_and_its_node():
    # docs/node.md, "The hash".
    provenance = JobProvenance.model_validate(SEGMENT)
    assert provenance_hash(provenance) == SEGMENT_JOB
    label = "c100d623c54de1b3fbe8e9e365c00e58371c869be0841aa2dff7f6c5eeecd708"
    assert node_hash(SEGMENT_JOB, "label", None) == label
    assert len(provenance_inputs(provenance)) == 2


def test_a_node_of_a_scan():
    well = "c35d71304455357df27fbe12e8d8dcb34e24b22b528ed38929bc4c413ac3bf05"
    assert scan_node_hash("collection", "well", "A1", "plate/A1") == well
    # docs/ledger.md: the unit of the probe, an auxiliary node with a value.
    unit = "9d38e162a9f3e0a9296526b34fcc111ff78b6fab93af2a4993cf3f4c2d6e0bf2"
    value = {"files": "/raw/scan1/B3_f0", "stamp": "2026-11-30T10:12:00"}
    assert scan_node_hash("auxiliary", "unit", "0", "plate/B3", value) == unit


def test_a_probe():
    probe = "d6db314eb38272855f3910db234c58c11a7b912d7c345ff2532abb17d1c512e5"
    assert provenance_hash(ProbeProvenance.model_validate(PROBE)) == probe
    assert provenance_inputs(ProbeProvenance.model_validate(PROBE)) == []


def test_the_canonical_form_is_rfc_8785():
    # For the examples of the pages, sorted keys and no white space give the same
    # text. A number has one form: 1 and 1.0 give the same hash.
    text = json.dumps(SEGMENT, sort_keys=True, separators=(",", ":"))
    assert hashlib.sha256(text.encode()).hexdigest() == SEGMENT_JOB
    assert hash_document({"a": 1}) == hash_document({"a": 1.0})


def test_the_fast_canonical_form_is_the_form_of_rfc8785():
    """The hash takes a short way for a document with no number, and for the members
    of a provenance. Each way gives the bytes of ``rfc8785.dumps``."""
    import random
    import string

    import rfc8785
    from fractal_hash import canonical

    random.seed(8785)
    letters = string.printable + "".join(chr(code) for code in range(32)) + '\x7f/\\"'

    def text(other=""):
        return "".join(random.choice(letters + other) for _ in range(random.randint(0, 6)))

    def value(depth, other):
        kind = random.randint(0, 9 if depth else 5)
        if kind <= 2:
            return text(other)
        if kind == 3:
            return None
        if kind == 4:
            return random.choice([True, False, 0, 1, -7, 2**53 - 1])
        if kind == 5:
            return random.choice([0.5, 1.0, 1e-7, 1e21, -0.0, 3.14159])
        if kind <= 7:
            return [value(depth - 1, other) for _ in range(random.randint(0, 3))]
        return {text(other): value(depth - 1, other) for _ in range(random.randint(0, 3))}

    for other in ("", "\u00e9\u20ac\U0001f600\ufb01"):
        for _ in range(1500):
            document = value(3, other)
            assert canonical(document) == rfc8785.dumps(document), document
            provenance = JobProvenance(
                scheme=1,
                task={"package": text() or "p", "name": text() or "n", "version": "1.0.0"},
                parameters={text(other): value(2, other) for _ in range(3)},
                primary={"name": text(other) or "image", "node": "a" * 64},
                secondary={
                    text(other) or "x": random.choice([None, "b" * 64, ("c" * 64, "d" * 64)])
                },
            )
            whole = rfc8785.dumps(provenance.model_dump(mode="json"))
            assert provenance_hash(provenance) == hashlib.sha256(whole).hexdigest()


@pytest.mark.parametrize("value", [2**53, -(2**53), float("nan"), float("inf"), {1: "a"}, {1, 2}])
def test_h1_a_value_with_no_canonical_form_is_an_error_of_the_package(value):
    with pytest.raises(HashError, match="has no canonical form"):
        hash_document({"value": value})
    with pytest.raises(HashError, match="has no canonical form"):
        canonical(value)


def test_h1_the_hash_of_a_provenance_with_such_a_parameter():
    provenance = JobProvenance.model_validate(SEGMENT | {"parameters": {"threshold": 2**53}})
    with pytest.raises(HashError, match="exceeds safe integer domain"):
        provenance_hash(provenance)
    assert isinstance(HashError("x"), ValueError)


def test_n1_a_text_that_is_not_ascii_is_written_as_it_is():
    # RFC 8785 writes the character, and ``json.dumps`` of the mock writes an escape.
    assert canonical({"name": "é"}) == '{"name":"é"}'.encode()
