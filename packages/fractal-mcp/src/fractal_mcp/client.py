"""The HTTP API of the app, as an agent sends it.

The app runs apart (``pixi run -e app serve``); this client imports nothing of it.
Three things make a request of an agent:

- The token of the server, from the file ``token`` of the home folder of the app. The
  token changes at each start of the server (``guard.py`` of the app): after a 401 the
  client reads the file again and sends the request once more.
- ``X-Fractal-Author``, with the name of the agent, on every request: the app keeps it
  with each write and each run, and the page says what the agent did. While the person
  set "Hands off" on a project, the app refuses what changes it to a request with
  this header.
- ``If-Match`` with the revision of the workflow on each write: a write on a revision
  that is not the last one is refused with 409, and nothing is stored.
"""

import os
from pathlib import Path

import httpx

URL = "FRACTAL_MCP_URL"  # the address of the app
HOME = "FRACTAL_LITE_HOME"  # the home folder of the app, as the app reads it
AUTHOR = "FRACTAL_MCP_AUTHOR"  # the name of the agent
DEFAULT_URL = "http://127.0.0.1:8765"
DEFAULT_AUTHOR = "Claude"
TIMEOUT = 60.0


class AppError(Exception):
    """A request that the app refused, or that did not reach it. The text is for the
    agent: it says what happened and, when there is one, what to do next."""

    def __init__(self, text: str, status: int | None = None, body: dict | None = None):
        super().__init__(text)
        self.status, self.body = status, body or {}


class Stale(AppError):
    """A write of the workflow on a revision that is not the last one."""

    def __init__(self, text: str, revision: str, body: dict):
        super().__init__(text, 409, body)
        self.revision = revision


def revision_of(response: httpx.Response) -> str | None:
    """The revision of the workflow that the ``ETag`` of an answer holds."""
    tag = response.headers.get("etag")
    return tag.removeprefix("W/").strip('"') if tag else None


def detail_of(response: httpx.Response) -> tuple[str, dict]:
    """The text of a refused request, and its body as JSON."""
    try:
        body = response.json()
    except ValueError:
        return response.text.strip() or f"HTTP {response.status_code}", {}
    if not isinstance(body, dict):
        return str(body), {}
    detail = body.get("detail")
    reasons = body.get("reasons") or []
    text = detail if isinstance(detail, str) else str(detail or f"HTTP {response.status_code}")
    more = [reason for reason in reasons if reason != text]
    if more:
        text += "\n" + "\n".join(f"- {reason}" for reason in more)
    return text, body


class App:
    """The app at an address, for one agent."""

    def __init__(
        self,
        url: str | None = None,
        home: Path | None = None,
        author: str | None = None,
        http: httpx.Client | None = None,
    ):
        self.url = (url or os.environ.get(URL) or DEFAULT_URL).rstrip("/")
        default_home = Path(os.environ.get(HOME) or Path.home() / ".fractal-v3-lite")
        self.home = Path(home or default_home).expanduser()
        self.author = author or os.environ.get(AUTHOR) or DEFAULT_AUTHOR
        self.http = http or httpx.Client(timeout=TIMEOUT)
        self._token: str | None = None

    def token(self, again: bool = False) -> str:
        if self._token is None or again:
            file = self.home / "token"
            try:
                self._token = file.read_text().strip()
            except OSError as error:
                raise AppError(
                    f"no token of the app in {file}: is the app started "
                    f"(pixi run -e app serve) with this home folder? ({error.strerror})"
                ) from None
        return self._token

    def send(
        self,
        method: str,
        path: str,
        body=None,
        headers: dict | None = None,
        params: dict | None = None,
    ) -> httpx.Response:
        """One request. A 401 reads the token again and sends the request once more;
        any other answer that is not a success is an ``AppError`` with its text."""
        for again in (False, True):
            sent = {
                "x-fractal-token": self.token(again),
                "x-fractal-author": self.author,
                **(headers or {}),
            }
            try:
                response = self.http.request(
                    method, self.url + path, json=body, headers=sent, params=params
                )
            except httpx.TransportError as error:
                raise AppError(
                    f"the app does not answer at {self.url} ({error}): "
                    "start it with pixi run -e app serve"
                ) from None
            if response.status_code != 401:
                break
        if response.is_success:
            return response
        text, found = detail_of(response)
        if response.status_code == 409 and "revision" in found:
            raise Stale(text, str(found["revision"]), found)
        raise AppError(text, response.status_code, found)

    def get(self, path: str, **params) -> httpx.Response:
        return self.send("GET", path, params={k: v for k, v in params.items() if v is not None})

    def post(self, path: str, body=None) -> httpx.Response:
        return self.send("POST", path, body)

    def put(self, path: str, body, revision: str) -> httpx.Response:
        return self.send("PUT", path, body, headers={"if-match": f'"{revision}"'})

    def patch(self, path: str, body) -> httpx.Response:
        return self.send("PATCH", path, body)

    def delete(self, path: str) -> httpx.Response:
        return self.send("DELETE", path)
