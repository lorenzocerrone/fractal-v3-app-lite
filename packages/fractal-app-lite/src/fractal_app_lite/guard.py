"""Who may ask: the check of each request before the application sees it.

The application runs programs and deletes folders for the user that started it, and
it listens on a port of the machine. A page of any site that the user opens can send
requests to that port. Three checks keep such a page out:

- The ``Host`` of a request is a name of this machine. A page that points its own
  name to 127.0.0.1 (DNS rebinding) sends its own name.
- The ``Origin`` of a request, when it has one, is the ``Host``: the request comes
  from a page that this server gave. The websocket is checked the same way.
- A request that changes something holds the token of this start of the server, in
  the header ``X-Fractal-Token``; the websocket holds it in ``?token=``. A page of
  another origin cannot read the token, and so cannot send it.

This is a guard against other pages in the browser of the user. It is no login: each
program of the user can read the token.
"""

import json
import os
import secrets
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

LOCAL = ("127.0.0.1", "localhost", "::1")
READS = ("GET", "HEAD", "OPTIONS")
HEADER = "x-fractal-token"
HOSTS = "FRACTAL_LITE_HOSTS"  # more names of this machine, with commas between them


def new_token(home: Path) -> str:
    """The token of this start of the server. It is also in the file ``token`` of
    the home folder, which only the user reads, for a program that is no browser."""
    token = secrets.token_urlsafe(32)
    file = home / "token"
    file.unlink(missing_ok=True)
    with os.fdopen(os.open(file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as out:
        out.write(token)
    return token


def local_hosts() -> tuple[str, ...]:
    more = [name.strip().lower() for name in os.environ.get(HOSTS, "").split(",")]
    return LOCAL + tuple(name for name in more if name)


class Guard:
    """An ASGI middleware. It answers 403 or 401 itself, and the application gets
    only the requests that pass."""

    def __init__(self, app, token: str, hosts: tuple[str, ...] | None = None):
        self.app, self.token = app, token
        self.hosts = hosts if hosts is not None else local_hosts()

    def refuses(self, scope) -> tuple[int, str] | None:
        headers = {name.decode("latin-1").lower(): value for name, value in scope["headers"]}
        host = headers.get("host", b"").decode("latin-1").lower()
        try:
            name = urlsplit(f"//{host}").hostname
        except ValueError:
            name = None
        if name not in self.hosts:
            return 403, f"the host {host!r} is not a name of this machine"
        origin = headers.get("origin")
        if origin is not None:
            text = origin.decode("latin-1").lower()
            if text.removeprefix("http://").removeprefix("https://") != host:
                return 403, f"the request comes from the page {text!r}, not from this application"
        if scope["type"] == "websocket":
            given = parse_qs(scope.get("query_string", b"").decode("latin-1")).get("token", [""])[0]
        elif scope["method"] in READS:
            return None
        else:
            given = headers.get(HEADER, b"").decode("latin-1")
        if not secrets.compare_digest(given.encode(), self.token.encode()):
            return 401, "the request holds no token of this start of the application"
        return None

    async def __call__(self, scope, receive, send):
        if scope["type"] not in ("http", "websocket"):
            return await self.app(scope, receive, send)
        refused = self.refuses(scope)
        if refused is None:
            return await self.app(scope, receive, send)
        status, text = refused
        if scope["type"] == "websocket":
            # A close before the accept: the client gets no connection.
            return await send({"type": "websocket.close", "code": 1008, "reason": text})
        body = json.dumps({"detail": text}).encode()
        headers = [
            (b"content-type", b"application/json"),
            (b"content-length", str(len(body)).encode()),
        ]
        await send({"type": "http.response.start", "status": status, "headers": headers})
        await send({"type": "http.response.body", "body": body})
