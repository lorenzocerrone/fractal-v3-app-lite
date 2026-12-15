"""The tools of the agent, as functions of the app: each one is one or two requests of
the HTTP API, and an answer that an agent reads in one go.

An answer holds what the agent decides with, and not every record: the counts, the
names, a few paths as examples, and the reasons in words. Each answer is a dict; a
refused request is an ``AppError`` with the text of the app, as it is: when the person
set "Hands off" on a project, the text of a refused write or run says so, and the one
of a refused edit or removal of the project.
"""

import math
import time
from collections import Counter
from urllib.parse import quote

from fractal_mcp.client import App, AppError, Stale, revision_of

# The paths that an answer lists as examples, at most.
EXAMPLES = 10
# How long ``run_status`` waits for the end of a run at most, in seconds.
MAX_WAIT = 60
POLL_EVERY = 1.0


def _path(dataset: str) -> str:
    return f"/api/datasets/{quote(dataset, safe='')}"


def _first_paragraph(text: str | None) -> str:
    return " ".join((text or "").strip().split("\n\n")[0].split())


# The dataset -------------------------------------------------------------------------


def list_projects(app: App) -> dict:
    found = app.get("/api/datasets").json()
    return {
        "projects": [
            {
                "dataset": one["name"],
                "title": one["project"]["title"],
                "description": one["project"]["description"],
                "nodes": one["nodes"]["total"],
                "steps": one["workflow"]["steps"],
                "busy": one["busy"],
                "hands_off": one["hands_off"],
                "last_run": _run_line(one["last_run"]),
            }
            for one in found
        ],
        "next": "describe_dataset with the name of a dataset gives its nodes and its plate",
    }


def _run_line(run: dict | None) -> dict | None:
    if run is None:
        return None
    return {"run": run["run"], "number": run["number"], "state": run["state"]}


def _well_key(value: str) -> tuple:
    return (0, int(value), "") if value.isdigit() else (1, 0, value)


def _plates(nodes: list[dict]) -> list[dict]:
    """Each plate of the dataset: its rows and columns, from the values ``row`` and
    ``column`` that each well holds, and the images of its wells."""
    by_path = {(node["path"], node["id"]): node for node in nodes}
    plates = []
    for plate in (node for node in nodes if node["type"] == "plate"):
        key = (plate["path"], plate["id"])
        wells = [
            node
            for node in nodes
            if node["type"] == "well"
            and node["parent"]
            and (node["parent"]["path"], node["parent"]["id"]) == key
        ]
        images = Counter()
        for node in nodes:
            parent = node["parent"] and by_path.get((node["parent"]["path"], node["parent"]["id"]))
            if node["type"] == "image" and parent and parent["type"] == "well":
                images[(parent["path"], parent["id"])] += 1
        values = [well["fractal"]["values"] for well in wells]
        rows = sorted({str(v["row"]) for v in values if "row" in v}, key=_well_key)
        columns = sorted({str(v["column"]) for v in values if "column" in v}, key=_well_key)
        per_well = [images[(well["path"], well["id"])] for well in wells]
        plates.append(
            {
                "path": plate["path"],
                "name": plate["name"],
                "rows": rows,
                "columns": columns,
                "wells": sorted(well["name"] for well in wells),
                "images": sum(per_well),
                "images_per_well": {"min": min(per_well), "max": max(per_well)}
                if per_well
                else None,
            }
        )
    return plates


def describe_dataset(app: App, dataset: str | None = None) -> dict:
    """With no dataset: the projects. With one: its nodes by type, its plate, the names
    of its labels and tables, what each step made, and its workflow in numbers.
    ``hands_off``: the person asked that no agent write the workflow or start a run."""
    if not dataset:
        return list_projects(app)
    summary = app.get(_path(dataset)).json()
    nodes = app.get(_path(dataset) + "/nodes").json()
    names: dict[str, Counter] = {}
    for node in nodes:
        if node["type"] in ("label", "table"):
            names.setdefault(node["type"], Counter())[node["name"]] += 1
    images = [node["path"] for node in nodes if node["type"] == "image"]
    return {
        "dataset": dataset,
        "title": summary["project"]["title"],
        "description": summary["project"]["description"],
        "folder": summary["folder"],
        "ome_zarr_version": summary["ome_zarr_version"],
        "busy": summary["busy"],
        "hands_off": summary["hands_off"],
        "nodes": {
            "total": summary["nodes"]["total"],
            "by_type": summary["nodes"]["by_type"],
            "no_data": summary["nodes"]["no_data"],
        },
        "plates": _plates(nodes),
        "image_paths": images[:EXAMPLES],
        "labels": dict(names.get("label", {})),
        "tables": dict(names.get("table", {})),
        "made_by": dict(Counter(node["owner"] for node in nodes if node["owner"])),
        "workflow": summary["workflow"],
        "last_run": _run_line(summary["last_run"]),
    }


# The projects ------------------------------------------------------------------------

# The app works on this version of OME-Zarr only.
OME_ZARR = "0.5"
# What the app finds in the folder of a new project, in words.
FOLDERS = {
    "new": "a new folder, which the app creates",
    "empty": "an empty folder",
    "dataset": "a folder that holds a dataset, which the project opens",
    "content": "a folder with other content and no dataset",
}
# For a folder with other content: the app offers to adopt it, and the tool never asks.
NO_ADOPT = (
    "This tool never adopts a folder: choose a new folder or an empty one, or tell the "
    "person, who can adopt this one in the page, in the dialog of a new project."
)


def create_project(
    app: App,
    folder: str,
    title: str,
    description: str = "",
    name: str | None = None,
    check_only: bool = False,
) -> dict:
    """A new project on ``folder``, with no step: the folder is new, empty, or holds a
    dataset. The app makes the checks that it makes for a person, and the tool asks
    for them first, with nothing written: a refusal holds each reason in words, the
    one of a title or a description that is none too. With
    ``check_only`` the answer says what the request would do, and that is all. The
    tool never asks to adopt a folder with other content."""
    body: dict = {"folder": folder, "title": title, "ome_zarr_version": OME_ZARR}
    body["description"] = description
    if name is not None:
        body["name"] = name
    plan = app.post("/api/datasets", body | {"dry": True}).json()
    reasons = list(plan["reasons"])
    state = plan["state"]
    found = FOLDERS.get(state, "a folder that the app could not read")
    if reasons and not check_only:
        text = "refused, nothing was created:\n" + "\n".join(f"- {one}" for one in reasons)
        raise AppError(text + (f"\n{NO_ADOPT}" if state == "content" else ""), 422, plan)
    if check_only:
        would = f"the project {plan['title']!r}, with the dataset name {plan['name']}, on "
        would += f"{plan['folder']}: {found}"
        answer = {
            "check_only": True,
            "would_create": not reasons,
            "summary": f"would create {would}. Nothing was written."
            if not reasons
            else f"would be refused: {'; '.join(reasons)}. Nothing was written.",
            "dataset": plan["name"],
            "title": plan["title"],
            "folder": plan["folder"],
            "folder_state": state,
            "reasons": reasons,
        }
        if reasons:
            answer["next"] = NO_ADOPT if state == "content" else "fix the reasons, and check again"
        else:
            answer["next"] = "create_project again with no check_only creates it"
        return answer
    made = app.post("/api/datasets", body).json()
    return {
        "created": True,
        "dataset": made["name"],
        "title": made["project"]["title"],
        "description": made["project"]["description"],
        "folder": made["folder"],
        "folder_state": state,
        "nodes": made["nodes"]["total"],
        "steps": made["workflow"]["steps"],
        "next": "the project has no step: describe_dataset, list_tasks, then get_workflow "
        "and set_workflow build its workflow",
    }


def edit_project(
    app: App, dataset: str, title: str | None = None, description: str | None = None
) -> dict:
    """A new title or a new description of a project, one of the two at least. The
    name of the dataset stays. Refused while the person set "Hands off"."""
    if title is None and description is None:
        raise AppError("give a title or a description: nothing was changed")
    change = {"title": title, "description": description}
    body = {key: value for key, value in change.items() if value is not None}
    found = app.patch(_path(dataset), body).json()
    return {
        "dataset": found["name"],
        "title": found["project"]["title"],
        "description": found["project"]["description"],
        "next": "the page of the person shows the change, with your name",
    }


def delete_project(app: App, dataset: str) -> dict:
    """The app forgets the project: its workflow, its versions and its runs. The
    folder of the dataset stays, with its files. Refused while the person set "Hands
    off", and while a run of the project goes on."""
    folder = app.get(_path(dataset)).json()["folder"]
    app.delete(_path(dataset))
    return {
        "removed": dataset,
        "folder": folder,
        "kept": f"the folder {folder} stays, with all its files: the app forgot the "
        "project (its workflow, its versions and its runs) and deleted no file",
    }


# The tasks ---------------------------------------------------------------------------


def _accepts(accepts: dict) -> str:
    kind = accepts.get("type", "?")
    role = accepts.get("role")
    return f"{kind} ({role})" if role and role != kind else kind


def list_tasks(app: App) -> dict:
    packages = app.get("/api/packages").json()
    return {
        "packages": [
            {
                "package": one["package"],
                "version": one["version"],
                "tasks": [
                    {
                        "name": task["name"],
                        "what": _first_paragraph(task.get("description")),
                        "primary": _accepts(task["primary"]["accepts"])
                        if task.get("primary")
                        else None,
                        "outputs": {
                            name: output["type"]
                            for name, output in (task.get("outputs") or {}).items()
                        },
                        # A scan task has no argument: a scan of the workflow names it.
                        "scan": not task.get("primary"),
                    }
                    for task in [*one.get("scan_tasks", []), *one["tasks"]]
                ],
            }
            for one in packages
        ],
        "next": "describe_task gives the arguments of a task and the JSON Schema of its parameters",
    }


def describe_task(
    app: App, name: str, package: str | None = None, version: str | None = None
) -> dict:
    """One task: what it does, its arguments, its outputs, and the JSON Schema of its
    parameters. ``package`` and ``version`` choose when two packages have the name."""
    found = [
        (one, task)
        for one in app.get("/api/packages").json()
        for task in [*one.get("scan_tasks", []), *one["tasks"]]
        if task["name"] == name
        and package in (None, one["package"])
        and version in (None, one["version"])
    ]
    if not found:
        raise AppError(f"no registered task {name!r}: list_tasks lists them")
    if len(found) > 1:
        choices = ", ".join(f"{one['package']} {one['version']}" for one, _ in found)
        raise AppError(f"the task {name!r} is in more than one package ({choices}): name one")
    one, task = found[0]
    primary = task.get("primary")
    return {
        "task": {"package": one["package"], "name": task["name"], "version": one["version"]},
        "description": task.get("description"),
        "primary": None
        if primary is None
        else {
            "name": primary["name"],
            "accepts": _accepts(primary["accepts"]),
            "where": primary["accepts"].get("where", []),
            "description": primary.get("description"),
        },
        "secondary": {
            argument: {
                "accepts": _accepts(spec["accepts"]),
                "description": spec.get("description"),
                "optional": spec.get("optional", False),
                "many": spec.get("many", False),
                "default": spec.get("default"),
            }
            for argument, spec in (task.get("secondary") or {}).items()
        },
        "outputs": task.get("outputs") or {},
        "parameters": task.get("parameters") or {},
    }


# The workflow ------------------------------------------------------------------------


def get_workflow(app: App, dataset: str) -> dict:
    response = app.get(_path(dataset) + "/workflow")
    return {
        "revision": revision_of(response),
        "workflow": response.json(),
        "next": "set_workflow takes this revision; preview checks a change first",
    }


def _write(app: App, dataset: str, workflow: dict, revision: str, again: str):
    """A write of the workflow on ``revision``; ``again`` says what to do when it is
    refused because it is not the last one."""
    try:
        return app.put(_path(dataset) + "/workflow", workflow, str(revision))
    except Stale as stale:
        raise AppError(
            f"refused, nothing was stored: the workflow was written since revision {revision} "
            f"(revision {stale.revision} now). {again}"
        ) from None


def set_workflow(app: App, dataset: str, workflow: dict, revision: str) -> dict:
    """Store the workflow, only when ``revision`` is the last one."""
    response = _write(
        app,
        dataset,
        workflow,
        revision,
        "Read it again with get_workflow, make the change on it, and write again.",
    )
    check = response.json().get("check", [])
    return {
        "revision": revision_of(response),
        "stored": True,
        "check": check,
        "next": "preview says what the next run does"
        if not check
        else "stored, but the check found problems: fix them before a run",
    }


# The versions ------------------------------------------------------------------------


def _version(found: dict) -> dict:
    return {key: found[key] for key in ("id", "name", "time", "author")}


def save_version(app: App, dataset: str, name: str, workflow: dict | None = None) -> dict:
    """Keep the workflow under a name, the stored one or ``workflow``: the agent is its
    author. Two versions can have one name; the id tells them apart."""
    body: dict = {"name": name}
    if workflow is not None:
        body["workflow"] = workflow
    saved = app.post(_path(dataset) + "/versions", body).json()
    return {
        "version": _version(saved),
        "next": f"restore_version with {saved['id']} and the revision of get_workflow "
        "brings this workflow back",
    }


def list_versions(app: App, dataset: str) -> dict:
    """The versions of the workflow, the newest first: the ones that a person or an
    agent saved (``v<number>``), and the copy of each run (``run-<id>``)."""
    found = app.get(_path(dataset) + "/versions").json()
    return {
        "versions": [_version(one) for one in found],
        "next": "restore_version with an id and the revision of get_workflow writes its "
        "workflow back",
    }


def restore_version(app: App, dataset: str, version: str, revision: str) -> dict:
    """Write the workflow of a version back, only when ``revision`` is the last one of
    the workflow: a restore is a write like any other."""
    found = app.get(f"{_path(dataset)}/versions/{quote(version, safe='')}").json()
    response = _write(
        app,
        dataset,
        found["workflow"],
        revision,
        "Read the revision again with get_workflow, see what changed, and restore again "
        "only if the change of the other writer can go.",
    )
    check = response.json().get("check", [])
    return {
        "restored": _version(found),
        "revision": revision_of(response),
        "stored": True,
        "check": check,
        "next": "preview says what the next run does with this workflow"
        if not check
        else "restored, but the check found problems: fix them before a run",
    }


# The comparisons ---------------------------------------------------------------------

# How long ``wait_for_choice`` waits for the choice of the person at most, in seconds,
# and how long one request of it waits (the app answers after 25 seconds at most).
MAX_CHOICE_WAIT = 120
CHOICE_POLL = 25


def _comparison(found: dict) -> dict:
    choice = found.get("choice")
    return {
        "id": found["id"],
        "question": found["question"],
        "image": found["image"],
        "a": found["a"],
        "b": found["b"],
        "author": found.get("author"),
        "state": found["state"],
        "choice": choice,
        "chosen": found[choice]["node"] if choice in ("a", "b") else None,
    }


def ask_to_compare(
    app: App,
    dataset: str,
    question: str,
    image: str,
    a: str,
    b: str,
    a_note: str = "",
    b_note: str = "",
) -> dict:
    """Ask the person which of two labels of one image is the better one: the page
    shows them side by side. ``a`` and ``b`` are the paths of two label nodes of the
    image ``image``."""
    body = {
        "question": question,
        "image": image,
        "a": {"node": a, "note": a_note},
        "b": {"node": b, "note": b_note},
    }
    opened = app.post(_path(dataset) + "/comparisons", body).json()
    return {
        "comparison": opened["id"],
        "state": "open",
        "next": "tell the person what to compare, then wait_for_choice with this id",
    }


def wait_for_choice(app: App, dataset: str, comparison: str, wait: float = MAX_CHOICE_WAIT) -> dict:
    """The comparison, once the person chose, or after ``wait`` seconds (at most
    ``MAX_CHOICE_WAIT``) still open. Each request waits ``CHOICE_POLL`` seconds at
    most, so no request outlives the timeout of the client."""
    path = f"{_path(dataset)}/comparisons/{quote(comparison, safe='')}"
    end = time.monotonic() + min(max(wait, 0), MAX_CHOICE_WAIT)
    while True:
        sent = time.monotonic()
        ask = min(max(end - sent, 0), CHOICE_POLL)
        # Rounded up: a wait rounded down to 0 would answer at once, again and again.
        found = app.get(path, wait=math.ceil(ask * 10) / 10).json()
        left = end - time.monotonic()
        if found["state"] != "open" or left <= 0:
            break
        # An answer sooner than asked, still open: wait the rest of the slice here.
        rest = sent + ask - time.monotonic()
        if rest > 0:
            time.sleep(min(rest, left))
    answer = _comparison(found)
    if answer["state"] == "open":
        answer["next"] = (
            "still open: the person has not chosen yet. Ask again with wait_for_choice, "
            "or ask the person"
        )
    else:
        answer["next"] = (
            "the person chose: restore the version from before the trials, give it the "
            "settings of the chosen result, and preview"
        )
    return answer


# The preview -------------------------------------------------------------------------


def _cases(cases: list[dict]) -> list[dict]:
    """The blocked or refused candidates, one entry for each step and reason."""
    grouped: dict[tuple[str, str], list[str]] = {}
    for case in cases:
        grouped.setdefault((case["step"], case["text"]), []).append(case["primary"]["path"])
    return [
        {"step": step, "reason": text, "count": len(paths), "examples": paths[:3]}
        for (step, text), paths in grouped.items()
    ]


def _refs(refs: list[dict]) -> dict:
    return {"count": len(refs), "examples": [ref["path"] for ref in refs[:EXAMPLES]]}


GROUPS = ("deleted", "not_seen", "overwrite", "maybe_overwrite")


def _fates(result: dict, gone: list[dict]) -> dict[str, list[dict]]:
    """The nodes that the next run removes, by group, as the Run button of the page
    counts them (``fates`` of ``ui/src/lib/run/runButton.js``): the groups of the
    preview, but a node that no job can create again (``gone``) is deleted, in
    whatever group the preview has it. The preview gives a node the group of the node
    that it comes from, so the node of a removed step can be "overwrite" there."""
    keys = {(ref["path"], ref["id"]) for ref in gone}
    found: dict[str, list[dict]] = {group: [] for group in GROUPS}
    for group in GROUPS:
        for ref in result.get(group, []):
            found["deleted" if (ref["path"], ref["id"]) in keys else group].append(ref)
    return found


def _plural(count: int, word: str) -> str:
    return f"{count} {word}" if count == 1 else f"{count} {word}s"


def _sentence(steps: list[dict], creates: int, again: int, deletes: int, totals: dict) -> str:
    """What the next run does, in one sentence, as the Run button of the page counts it."""
    now = [f"{one['jobs']} {one['name']}" for one in steps if one["jobs"]]
    later = [f"{one['waiting']} {one['name']}" for one in steps if one["waiting"]]
    kept = [one["name"] for one in steps if one["exist"] and not one["jobs"] and not one["waiting"]]
    parts = [
        f"Next run: {', '.join(now)}" if now else "Next run: no job",
        f"then {', '.join(later)}" if later else None,
        f"{', '.join(kept)} kept" if kept else None,
    ]
    text = "; ".join(part for part in parts if part) + "."
    text += f" Creates {_plural(creates, 'node')}"
    text += f", creates {again} again" if again else ""
    text += f", deletes {_plural(deletes, 'node')}." if deletes else ", deletes nothing."
    blocked, refused = totals["blocked"], totals["refused"]
    if blocked or refused:
        text += f" {blocked} blocked, {refused} refused: read the reasons."
    else:
        text += " Nothing blocked, nothing refused."
    return text


def preview(app: App, dataset: str, workflow: dict | None = None) -> dict:
    """What the next run of the workflow, or of a draft, does: it changes nothing."""
    body: dict = {"new": True}
    if workflow is not None:
        body["workflow"] = flow = workflow
    else:
        flow = app.get(_path(dataset) + "/workflow").json()
    found = app.post(_path(dataset) + "/preview", body).json()
    if "error" in found:
        return {
            "error": found["error"],
            "next": "the workflow is not valid, nothing was previewed: fix it",
        }
    names = {step["id"]: step.get("name") or step["id"] for step in flow.get("steps", [])}
    result = found["preview"]
    steps = [
        {
            "step": one["step"],
            "name": names.get(one["step"], one["step"]),
            "jobs": one["jobs"],
            "waiting": one["waiting"],
            "exist": one["exist"],
            "blocked": one["blocked"],
            "refused": one["refused"],
        }
        for one in result["steps"]
    ]
    totals = {name: sum(one[name] for one in steps) for name in ("jobs", "waiting", "blocked")}
    totals["refused"] = sum(one["refused"] for one in steps)
    new = found.get("new", [])
    created: dict[str, Counter] = {}
    for node in new:
        created.setdefault(node["step"], Counter())[node["type"]] += 1
    groups = _fates(result, found.get("gone", []))
    deletes = groups["deleted"] + groups["not_seen"]
    creates = len(new) + found.get("new_more", 0)
    again = len(groups["overwrite"])
    return {
        "summary": _sentence(steps, creates, again, len(deletes), totals),
        "check": found["check"],
        "steps": steps,
        "totals": totals,
        "creates": {
            "count": creates,
            "by_step": {step: dict(types) for step, types in created.items()},
            "examples": [node["path"] for node in new[:EXAMPLES]],
        },
        "deletes": _refs(deletes),
        "created_again": _refs(groups["overwrite"]),
        "maybe_created_again": _refs(groups["maybe_overwrite"]),
        "not_seen": _refs(groups["not_seen"]),
        "cleared": _refs(found.get("cleared", [])),
        "blocked": _cases(result["blocked"]),
        "refused": _cases(result["refused"]),
    }


# The runs ----------------------------------------------------------------------------


def run(app: App, dataset: str) -> dict:
    """Start a run of the workflow as it is stored."""
    found = app.post(_path(dataset) + "/runs").json()
    return {
        "run": found["run"],
        "number": found["number"],
        "state": found["state"],
        "next": "run_status follows it",
    }


def _status(found: dict) -> dict:
    jobs = found.get("jobs", [])
    by_step: dict[str, Counter] = {}
    for job in jobs:
        by_step.setdefault(job["step"], Counter())[job["state"]] += 1
    failed = [job for job in jobs if job["state"] == "failed"]
    return {
        "run": found["run"],
        "number": found["number"],
        "state": found["state"],
        "author": found.get("author"),
        "started": found.get("started"),
        "ended": found.get("ended"),
        "error": found.get("error"),
        "deleted": found.get("deleted", 0),
        "jobs": dict(Counter(job["state"] for job in jobs)),
        "by_step": {step: dict(states) for step, states in by_step.items()},
        "failed": [
            {
                "job": job["job"],
                "step": job["step"],
                "primary": job["primary"]["path"],
                "error": job.get("error"),
            }
            for job in failed[:EXAMPLES]
        ],
    }


def run_status(
    app: App, run: str | None = None, dataset: str | None = None, wait: float = 0
) -> dict:
    """A run: its state, its jobs by step and state, and the errors of failed jobs. With
    no run, the last run of the dataset. With ``wait``, waits up to that many seconds
    (at most ``MAX_WAIT``) for the end of an active run."""
    if run is None:
        if not dataset:
            raise AppError("name a run, or a dataset for its last run")
        last = app.get(_path(dataset) + "/runs", limit=1).json()
        if not last:
            raise AppError(f"the dataset {dataset} has no run yet")
        run = last[0]["run"]
    end = time.monotonic() + min(max(wait, 0), MAX_WAIT)
    while True:
        found = app.get(f"/api/runs/{quote(str(run), safe='')}").json()
        if found["state"] != "active" or time.monotonic() >= end:
            break
        time.sleep(POLL_EVERY)
    status = _status(found)
    if status["state"] == "active":
        status["next"] = "the run is still active: ask again, with wait"
    return status
