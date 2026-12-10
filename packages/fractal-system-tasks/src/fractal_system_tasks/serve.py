"""A read-only HTTP server of the files of one dataset, for a viewer in a page.

``fractal-system-task serve <dataset folder> <state file> [--origin <origin>]...
[--idle <seconds>] [--parent <process id>]``

This is no system task of the specification. The server opens no file of a dataset,
so it cannot give the chunks of an array to a page. This program is on the side of
the disk, and the runner starts it.

It listens on 127.0.0.1, on a port that the system chooses, and it makes a token.
When it is ready it writes ``{"pid", "port", "token"}`` to the state file, which only
the user reads. A request is ``GET``, ``HEAD`` or ``OPTIONS`` for

    /<token>/<path of a file inside the dataset>

The path is in its normal form, with no symbolic link in it, and not in the folder
``fractal``: the rule of each reader of the disk side (``Layout.safe``). The answer to
each other request is 404, with nothing that says why: a wrong token, a folder, a
file that is not there. A range of bytes is answered with 206. The program writes
nothing in the dataset.

A page of another site cannot read an answer: the server names only the origins that
it was given (``Access-Control-Allow-Origin``), and such a page does not know the
token. The program ends when it gets no request for ``--idle`` seconds, and when the
process that started it is gone (``--parent``).
"""

import argparse
import hmac
import json
import os
import secrets
import signal
import stat
import sys
import threading
import time
from collections.abc import Sequence
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

from fractal_disk.errors import Refused
from fractal_disk.layout import Layout, layout_of_folder

PIECE = 1 << 16  # the bytes of one write to the connection
EVERY = 1.0  # seconds between two looks at the clock and at the parent
IDLE = 900.0
JSON_NAMES = ("zarr.json", ".zattrs", ".zgroup", ".zarray", ".zmetadata")


def byte_range(header: str | None, size: int) -> tuple[int, int] | None:
    """The first and the last byte that a ``Range`` header asks of a file of ``size``
    bytes. None for the whole file: no header, or a header that is not one range of
    bytes, which a server ignores. ValueError for a range that the file does not
    have."""
    if not header:
        return None
    unit, _, spec = header.partition("=")
    first, dash, last = spec.strip().partition("-")
    numbers = all(text == "" or (text.isascii() and text.isdigit()) for text in (first, last))
    if unit.strip().lower() != "bytes" or not dash or not numbers or (first, last) == ("", ""):
        return None
    if first == "":  # the last bytes of the file
        if int(last) == 0 or size == 0:
            raise ValueError("no byte")
        return max(size - int(last), 0), size - 1
    if last != "" and int(last) < int(first):
        return None
    if int(first) >= size:
        raise ValueError("after the end")
    return int(first), min(int(last), size - 1) if last else size - 1


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, dataset: str | Path, origins: Sequence[str] = (), token: str | None = None):
        layout: Layout | None = layout_of_folder(Path(dataset))
        if layout is None:
            raise Refused(f"the folder {dataset} holds no dataset")
        super().__init__(("127.0.0.1", 0), Handler)
        self.dataset, self.layout = Path(dataset), layout
        self.origins = frozenset(origins)
        self.token = token or secrets.token_urlsafe(32)
        self.port = self.server_address[1]
        self.hosts = (f"127.0.0.1:{self.port}", f"localhost:{self.port}")
        self.touched = time.monotonic()

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.port}/{self.token}"

    def handle_error(self, request, client_address) -> None:
        """A page that closes a connection in the middle of an answer is no error."""
        if not isinstance(sys.exc_info()[1], ConnectionError | TimeoutError):
            super().handle_error(request, client_address)


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"  # a page asks for many chunks on one connection
    server_version = "fractal-serve"
    sys_version = ""
    # The server of this handler is always the class above.
    server: Server  # pyright: ignore[reportIncompatibleVariableOverride]

    def log_message(self, format, *args) -> None:
        """Nothing: an image is hundreds of requests."""

    def do_GET(self) -> None:
        self._answer(body=True)

    def do_HEAD(self) -> None:
        self._answer(body=False)

    def do_OPTIONS(self) -> None:
        """The question of a browser before a request with a ``Range``. It is about
        the server and not about one file: a chunk that is not there must answer 404
        to the request itself, which a reader of Zarr takes as an empty chunk."""
        self.server.touched = time.monotonic()
        if self._path() is None:
            return self._empty(404)
        allowed = [
            ("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS"),
            ("Access-Control-Allow-Headers", "Range"),
            ("Access-Control-Max-Age", "600"),
        ]
        self._empty(204, allowed)

    def _path(self) -> str | None:
        """The path that the request names inside the dataset, as it is written, or
        None when the request is not for this server or holds no token of it."""
        if self.headers.get("Host", "").lower() not in self.server.hosts:
            return None
        path = unquote(urlsplit(self.path).path)
        prefix = f"/{self.server.token}/"
        if not hmac.compare_digest(path[: len(prefix)].encode(), prefix.encode()):
            return None
        return path[len(prefix) :]

    def _open(self) -> int | None:
        """The file of the request, open for a read, or None for each request that
        the server does not answer."""
        rest = self._path()
        try:
            # One file has one path: a path that is not in its normal form is no path.
            if not rest or self.server.layout.safe(self.server.dataset, rest) != rest:
                return None
            flags = os.O_RDONLY | os.O_NOFOLLOW | getattr(os, "O_NONBLOCK", 0)
            found = os.open(self.server.dataset / rest, flags)
        except (ValueError, OSError):
            return None
        if not stat.S_ISREG(os.fstat(found).st_mode):
            os.close(found)
            return None
        return found

    def _headers(self, status: int, headers: Sequence[tuple[str, str]]) -> None:
        self.send_response(status)
        origin = self.headers.get("Origin")
        if origin is not None and origin in self.server.origins:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header(
                "Access-Control-Expose-Headers", "Accept-Ranges, Content-Length, Content-Range"
            )
        self.send_header("Vary", "Origin")
        self.send_header("Cache-Control", "no-store")  # a run writes a node again
        self.send_header("X-Content-Type-Options", "nosniff")
        for name, value in headers:
            self.send_header(name, value)
        self.end_headers()

    def _empty(self, status: int, headers: Sequence[tuple[str, str]] = ()) -> None:
        self._headers(status, [("Content-Length", "0"), *headers])

    def _answer(self, body: bool) -> None:
        self.server.touched = time.monotonic()
        found = self._open()
        if found is None:
            return self._empty(404)
        try:
            size = os.fstat(found).st_size
            try:
                span = byte_range(self.headers.get("Range"), size)
            except ValueError:
                return self._empty(416, [("Content-Range", f"bytes */{size}")])
            first, last = span if span is not None else (0, size - 1)
            name = urlsplit(self.path).path.rsplit("/", 1)[-1]
            is_json = name in JSON_NAMES or name.endswith(".json")
            headers = [
                ("Content-Type", "application/json" if is_json else "application/octet-stream"),
                ("Content-Length", str(last - first + 1)),
                ("Accept-Ranges", "bytes"),
            ]
            if span is not None:
                headers.append(("Content-Range", f"bytes {first}-{last}/{size}"))
            self._headers(206 if span is not None else 200, headers)
            at = first
            while body and at <= last:
                piece = os.pread(found, min(PIECE, last - at + 1), at)
                if not piece:  # the file is shorter now: the answer cannot be whole
                    self.close_connection = True
                    break
                self.wfile.write(piece)
                at += len(piece)
        finally:
            os.close(found)


def _write_state(file: Path, server: Server) -> None:
    """Write where the server listens, for the user only, in one rename."""
    file.parent.mkdir(parents=True, exist_ok=True)
    temporary = file.with_name(file.name + ".tmp")
    temporary.unlink(missing_ok=True)
    text = json.dumps({"pid": os.getpid(), "port": server.port, "token": server.token})
    with os.fdopen(os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as out:
        out.write(text)
    os.replace(temporary, file)


def _remove_state(file: Path) -> None:
    """Remove the state file when it is of this process: another one can have taken
    its place."""
    try:
        if json.loads(file.read_text()).get("pid") == os.getpid():
            file.unlink()
    except (OSError, ValueError, AttributeError):
        pass


def serve(
    dataset: str | Path,
    state: str | Path,
    origins: Sequence[str] = (),
    idle: float | None = IDLE,
    parent: int | None = None,
) -> None:
    """Serve the files of a dataset until no request comes for ``idle`` seconds, or
    until the process ``parent`` is no longer the parent of this one. None is no
    limit, and no parent to look at."""
    server = Server(dataset, origins)  # Refused for a folder that holds no dataset

    def watch() -> None:
        while True:
            time.sleep(EVERY)
            quiet = idle is not None and time.monotonic() - server.touched > idle
            if quiet or (parent is not None and os.getppid() != parent):
                server.shutdown()
                return

    def stop(*_) -> None:
        raise SystemExit(0)

    signal.signal(signal.SIGTERM, stop)
    state = Path(state)
    try:
        _write_state(state, server)
        threading.Thread(target=watch, daemon=True).start()
        server.serve_forever(poll_interval=0.2)
    finally:
        server.server_close()
        _remove_state(state)


def main(arguments: Sequence[str]) -> None:
    parser = argparse.ArgumentParser(prog="fractal-system-task serve", description=__doc__)
    parser.add_argument("dataset", help="the folder of the dataset")
    parser.add_argument("state", help="the file where the program writes its port and token")
    parser.add_argument("--origin", action="append", default=[], help="a page that reads")
    parser.add_argument("--idle", type=float, default=IDLE, help="seconds with no request")
    parser.add_argument("--parent", type=int, default=None, help="end when it is gone")
    given = parser.parse_args(list(arguments))
    idle = given.idle if given.idle > 0 else None
    serve(given.dataset, given.state, given.origin, idle, given.parent)
