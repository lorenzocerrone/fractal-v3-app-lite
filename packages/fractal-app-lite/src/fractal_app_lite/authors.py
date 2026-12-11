"""Who sends a request: a person, or an agent that says its name.

A request of an agent holds its name in the header ``X-Fractal-Author``. A request
without the header is a person's: the page sends none. The application keeps the
author with each write of the workflow, with each run, with each version of the
workflow and with each comparison, and tells the pages that follow a dataset what
an agent did there.

In an answer an author is ``{"kind": "person"}`` or ``{"kind": "agent", "name":
...}``. In the database it is the name of the agent, and nothing for a person. The
copy of the workflow that a run holds has the run as its author: ``{"kind": "run",
"name": "run 3"}``.

This is no login: a program of the user can send any name, as it can read the token
(``guard.py``).
"""

from datetime import UTC, datetime

from fractal_app_lite.errors import Refused

HEADER = "x-fractal-author"
MAX_NAME = 64


def agent_name(value: str | None) -> str | None:
    """The name of the agent in the header of a request, or None for a person. A
    name is one line of at most ``MAX_NAME`` letters."""
    name = (value or "").strip()
    if not name:
        return None
    if len(name) > MAX_NAME or not name.isprintable():
        raise Refused(
            f"the name of an author in {HEADER} is one line of at most {MAX_NAME} letters"
        )
    return name


def author(name: str | None) -> dict:
    """An author as an answer holds it."""
    return {"kind": "agent", "name": name} if name else {"kind": "person"}


def of_run(number: int) -> dict:
    """The author of the copy of the workflow that a run holds: the run, by its
    number in its dataset."""
    return {"kind": "run", "name": f"run {number}"}


def now() -> str:
    """The time of now as an answer holds it: ISO 8601, in UTC."""
    return datetime.now(UTC).isoformat()


def utc(time: datetime | str) -> str:
    """A time as an answer holds it, in the one form of ``now``: a record of the
    specification writes the same time with a ``Z``."""
    if isinstance(time, str):
        time = datetime.fromisoformat(time)
    return time.astimezone(UTC).isoformat()
