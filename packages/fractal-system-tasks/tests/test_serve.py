"""The server of the files of a dataset, for a viewer in a page: it answers a read of
one file inside the dataset to who holds its token, and nothing else."""

import http.client
import json
import os
import stat
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest
from fractal_disk import v05
from fractal_system_tasks.serve import Server, byte_range

ORIGIN = "http://127.0.0.1:8765"
TEXT = b"0123456789"


@pytest.fixture
def dataset(tmp_path):
    folder = tmp_path / "dataset"
    (folder / "plate.zarr" / "A" / "c" / "0").mkdir(parents=True)
    (folder / v05.DATASET_DOCUMENT).write_text("{}")
    (folder / "plate.zarr" / "zarr.json").write_text('{"zarr_format": 3}')
    (folder / "plate.zarr" / "A" / "c" / "0" / "0").write_bytes(TEXT)
    (folder / "plate.zarr" / "empty").write_bytes(b"")
    (folder / "fractal").mkdir()
    (folder / "fractal" / "ledger.jsonl").write_text("{}\n")
    (tmp_path / "secret.txt").write_text("outside")
    (folder / "plate.zarr" / "link").symlink_to(tmp_path / "secret.txt")
    (folder / "out").symlink_to(tmp_path, target_is_directory=True)
    return folder


@pytest.fixture
def server(dataset):
    server = Server(dataset, [ORIGIN])
    thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.05})
    thread.start()
    yield server
    server.shutdown()
    server.server_close()
    thread.join()


def ask(server, path, method="GET", headers=None, token=None, host=None):
    """The status, the headers and the body of one request."""
    connection = http.client.HTTPConnection("127.0.0.1", server.port, timeout=10)
    try:
        sent = dict(headers or {})
        if host:
            sent["Host"] = host
        prefix = server.token if token is None else token
        connection.request(method, f"/{prefix}/{path}", headers=sent)
        answer = connection.getresponse()
        return answer.status, {k.lower(): v for k, v in answer.getheaders()}, answer.read()
    finally:
        connection.close()


def test_a_range_of_bytes():
    assert byte_range(None, 10) is None and byte_range("", 10) is None
    assert byte_range("bytes=0-3", 10) == (0, 3)
    assert byte_range("bytes=4-", 10) == (4, 9)
    assert byte_range("bytes=-3", 10) == (7, 9)
    assert byte_range("bytes=-99", 10) == (0, 9)  # more than the file: all of it
    assert byte_range("bytes=2-99", 10) == (2, 9)
    assert byte_range(" Bytes = 9-9", 10) == (9, 9)
    # Not one range of bytes: a server ignores it, and gives the whole file.
    for ignored in ("items=0-1", "bytes=0-1,3-4", "bytes=3-1", "bytes=-", "bytes=a-b", "bytes=5"):
        assert byte_range(ignored, 10) is None, ignored
    assert byte_range("bytes=²-3", 10) is None
    # A range that the file does not have.
    for missing, size in (
        ("bytes=10-", 10),
        ("bytes=99-100", 10),
        ("bytes=-0", 10),
        ("bytes=-5", 0),
    ):
        with pytest.raises(ValueError):
            byte_range(missing, size)


def test_a_file_of_the_dataset(server):
    status, headers, body = ask(server, "plate.zarr/A/c/0/0")
    assert (status, body) == (200, TEXT)
    assert headers["content-length"] == "10" and headers["accept-ranges"] == "bytes"
    assert headers["content-type"] == "application/octet-stream"
    assert headers["cache-control"] == "no-store"
    assert headers["x-content-type-options"] == "nosniff"
    status, headers, body = ask(server, "plate.zarr/zarr.json")
    assert (status, body) == (200, b'{"zarr_format": 3}')
    assert headers["content-type"] == "application/json"
    # The head of the answer and no body.
    status, headers, body = ask(server, "plate.zarr/A/c/0/0", "HEAD")
    assert (status, body, headers["content-length"]) == (200, b"", "10")
    status, headers, body = ask(server, "plate.zarr/empty")
    assert (status, body, headers["content-length"]) == (200, b"", "0")
    # A question in the address changes nothing, and a name can hold what a URL quotes.
    assert ask(server, "plate.zarr/A/c/0/0?x=1")[2] == TEXT
    assert ask(server, "plate%2Ezarr/A/c/0/0")[2] == TEXT


def test_what_the_server_does_not_answer(server, dataset):
    for path in (
        "plate.zarr/A/c/0/9",  # no such file: a chunk that was never written
        "plate.zarr",  # a folder
        "plate.zarr/",
        "",
        ".",
        "fractal/ledger.jsonl",  # the folder of the ledger is no node
        "Fractal/ledger.jsonl",
        "../secret.txt",
        "%2e%2e/secret.txt",
        "plate.zarr/../../secret.txt",
        "/etc/hosts",
        "plate.zarr/link",  # a link to a file outside
        "out/secret.txt",  # a link to a folder outside
        "plate.zarr//zarr.json",  # not the normal form of a path
        "./plate.zarr/zarr.json",
        "plate.zarr/A/../zarr.json",
        "plate.zarr/zarr.json%00",
    ):
        status, headers, body = ask(server, path)
        assert (status, body, headers["content-length"]) == (404, b"", "0"), path
    # The token is the first part of the path, and no other.
    assert ask(server, "plate.zarr/zarr.json", token="wrong")[0] == 404
    assert ask(server, "plate.zarr/zarr.json", token=server.token[:-1])[0] == 404
    assert ask(server, "plate.zarr/zarr.json", token=server.token + "x")[0] == 404
    assert ask(server, "plate.zarr/zarr.json", token="")[0] == 404
    # A name of another machine that points here.
    assert ask(server, "plate.zarr/zarr.json", host="evil.example")[0] == 404
    assert ask(server, "plate.zarr/zarr.json", host=f"localhost:{server.port}")[0] == 200
    # The server reads: each other method is refused, and the dataset is as it was.
    before = sorted(str(one) for one in dataset.rglob("*"))
    for method in ("POST", "PUT", "DELETE", "PATCH"):
        assert ask(server, "plate.zarr/zarr.json", method)[0] == 501, method
    assert sorted(str(one) for one in dataset.rglob("*")) == before


def test_a_range_request(server):
    path = "plate.zarr/A/c/0/0"
    for asked, body, said in (
        ("bytes=0-3", b"0123", "bytes 0-3/10"),
        ("bytes=4-", b"456789", "bytes 4-9/10"),
        ("bytes=-3", b"789", "bytes 7-9/10"),
        ("bytes=2-99", b"23456789", "bytes 2-9/10"),
        ("bytes=-99", TEXT, "bytes 0-9/10"),
    ):
        status, headers, got = ask(server, path, headers={"Range": asked})
        assert (status, got, headers["content-range"]) == (206, body, said), asked
        assert headers["content-length"] == str(len(body))
    status, headers, got = ask(server, path, "HEAD", {"Range": "bytes=0-3"})
    assert (status, got, headers["content-length"]) == (206, b"", "4")
    status, headers, got = ask(server, path, headers={"Range": "bytes=10-"})
    assert (status, got, headers["content-range"]) == (416, b"", "bytes */10")
    # A header that is no range of bytes is ignored.
    status, headers, got = ask(server, path, headers={"Range": "bytes=0-1,3-4"})
    assert (status, got) == (200, TEXT) and "content-range" not in headers


def test_only_the_page_of_the_application_reads_an_answer(server):
    path = "plate.zarr/A/c/0/0"
    status, headers, _ = ask(server, path, headers={"Origin": ORIGIN})
    assert status == 200 and headers["access-control-allow-origin"] == ORIGIN
    assert "Content-Range" in headers["access-control-expose-headers"]
    assert headers["vary"] == "Origin"
    for other in ("http://evil.example", "http://127.0.0.1:9999", "null"):
        status, headers, _ = ask(server, path, headers={"Origin": other})
        assert status == 200 and "access-control-allow-origin" not in headers, other
    assert "access-control-allow-origin" not in ask(server, path)[1]
    # A missing chunk is 404 for the page too, with a head that the page can read.
    status, headers, _ = ask(server, "plate.zarr/A/c/0/9", headers={"Origin": ORIGIN})
    assert status == 404 and headers["access-control-allow-origin"] == ORIGIN

    # The question of a browser before a request with a range: about the server,
    # not about the file, so a missing chunk still answers 404 to the request itself.
    asking = {"Origin": ORIGIN, "Access-Control-Request-Method": "GET"}
    for one in (path, "plate.zarr/A/c/0/9"):
        status, headers, body = ask(server, one, "OPTIONS", asking)
        assert (status, body) == (204, b"")
        assert headers["access-control-allow-origin"] == ORIGIN
        assert headers["access-control-allow-headers"] == "Range"
        assert "GET" in headers["access-control-allow-methods"]
    assert ask(server, path, "OPTIONS", asking, token="wrong")[0] == 404
    status, headers, _ = ask(server, path, "OPTIONS", {"Origin": "http://evil.example"})
    assert "access-control-allow-origin" not in headers


def test_many_requests_on_one_connection(server):
    connection = http.client.HTTPConnection("127.0.0.1", server.port, timeout=10)
    try:
        for _ in range(20):
            connection.request("GET", f"/{server.token}/plate.zarr/A/c/0/0")
            answer = connection.getresponse()
            assert (answer.status, answer.read()) == (200, TEXT)
        connection.request("GET", f"/{server.token}/plate.zarr/nothing")
        answer = connection.getresponse()
        assert (answer.status, answer.read()) == (404, b"")
        connection.request("GET", f"/{server.token}/plate.zarr/zarr.json")
        assert connection.getresponse().read() == b'{"zarr_format": 3}'
    finally:
        connection.close()


COMMAND = str(Path(sys.executable).parent / "fractal-system-task")


def _state(file: Path, process: subprocess.Popen) -> dict:
    for _ in range(200):
        if file.is_file():
            return json.loads(file.read_text())
        assert process.poll() is None, "the server ended before it was ready"
        time.sleep(0.05)
    raise AssertionError("the server did not write its state")


def _get(state: dict, path: str) -> tuple[int, bytes]:
    connection = http.client.HTTPConnection("127.0.0.1", state["port"], timeout=10)
    try:
        connection.request("GET", f"/{state['token']}/{path}")
        answer = connection.getresponse()
        return answer.status, answer.read()
    finally:
        connection.close()


def test_the_command_serves_until_no_request_comes(dataset, tmp_path):
    file = tmp_path / "work" / "serve" / "serve.json"
    process = subprocess.Popen([COMMAND, "serve", str(dataset), str(file), "--idle", "1.5"])
    try:
        state = _state(file, process)
        assert state["pid"] == process.pid and len(state["token"]) >= 32
        assert stat.S_IMODE(file.stat().st_mode) == 0o600  # the token is for the user
        assert _get(state, "plate.zarr/A/c/0/0") == (200, TEXT)
        assert _get(state, "fractal/ledger.jsonl")[0] == 404
        # No request for the time given: the program ends, and its state is gone.
        assert process.wait(timeout=15) == 0
        assert not file.exists()
    finally:
        process.kill()
        process.wait()


def test_the_command_ends_with_the_process_that_started_it(dataset, tmp_path):
    file = tmp_path / "serve.json"
    # A process starts the server with its own id as the parent, and ends.
    starter = (
        "import os, subprocess, sys, time\n"
        "subprocess.Popen([sys.argv[1], 'serve', sys.argv[2], sys.argv[3], '--idle', '0',"
        " '--parent', str(os.getpid())], start_new_session=True)\n"
        "while not os.path.exists(sys.argv[3]): time.sleep(0.05)\n"
    )
    subprocess.run(
        [sys.executable, "-c", starter, COMMAND, str(dataset), str(file)], check=True, timeout=30
    )
    pid = json.loads(file.read_text())["pid"]
    for _ in range(200):
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            break
        time.sleep(0.05)
    else:
        os.kill(pid, 9)
        raise AssertionError("the server outlived the process that started it")
    assert not file.exists()


def test_the_command_stops_on_a_signal_and_refuses_a_folder_with_no_dataset(dataset, tmp_path):
    file = tmp_path / "serve.json"
    process = subprocess.Popen([COMMAND, "serve", str(dataset), str(file), "--idle", "0"])
    try:
        state = _state(file, process)
        assert _get(state, "plate.zarr/zarr.json")[0] == 200
        process.terminate()
        assert process.wait(timeout=15) == 0
        assert not file.exists()
    finally:
        process.kill()
        process.wait()
    refused = subprocess.run(
        [COMMAND, "serve", str(tmp_path), str(file)], capture_output=True, text=True, timeout=30
    )
    assert refused.returncode == 2 and "holds no dataset" in refused.stderr
    assert not file.exists()
