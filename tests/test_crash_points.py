"""The crash tests in one process. The story runs one time for each point where a
process can be killed, and is killed there: before a write of the disk side or of
the store, in the middle of one, around a task. A new application then starts on the
same home folder, the step is sent again, and the story goes on. At its end the
disk and the records agree, and the nodes are the nodes of the story with no kill.

See ``tests/test_crash.py`` for the same with real processes and SIGKILL.
"""

import pytest
from crashing import Crash, Points, crash_points
from fractal_app_lite import Application
from inprocess import InProcessRunner
from stories import STEPS, check_agreement, make_base, reset


def tell(home, at=None):
    """The story, with a kill at the point ``at``. Returns the points and the nodes."""
    points = Points(at)
    runner = InProcessRunner(home / "work", point=points.hit)
    application = Application(home, runner)
    step = 0
    with crash_points(points):
        while step < len(STEPS) and points.dead is None:
            try:
                STEPS[step][1](application)
            except (Crash, Exception):
                # After the kill, each error is the kill: a run in its own thread
                # ends there, and its step sees a run that is not complete.
                if points.dead is None:
                    raise
            step += points.dead is None
    application.store.db.close()
    # The application starts again, with no kill, and the user sends the step again.
    application = Application(home, InProcessRunner(home / "work"))
    for _name, request in STEPS[step:]:
        request(application)
    nodes = check_agreement(application)
    application.store.db.close()
    return points, nodes


# A kill in the thread of a run ends that thread with ``Crash``: it is the test.
pytestmark = pytest.mark.filterwarnings("ignore::pytest.PytestUnhandledThreadExceptionWarning")


@pytest.fixture(scope="module")
def home(tmp_path_factory):
    folder = tmp_path_factory.mktemp("crash")
    return make_base(folder, InProcessRunner(folder / "home" / "work"))


def test_the_story_with_a_kill_at_each_point(home, request):
    points, wanted = tell(home)
    assert points.dead is None and points.count > 100
    kinds = {name.split(",")[0].split(" ")[0] for name in points.names}
    assert {"write", "ledger", "remove", "store", "task", "apply", "delete", "clear"} <= kinds
    every = request.config.getoption("--every-crash-point")
    numbers = range(1, points.count + 1, 1 if every else 7)
    failed = []
    for at in numbers:
        reset(home)
        try:
            killed, nodes = tell(home, at)
            assert killed.dead is not None
            assert nodes == wanted, "other nodes than the story with no kill"
        except Exception as problem:
            failed.append(f"{at} ({points.names[at - 1]}): {type(problem).__name__}: {problem}")
    assert not failed, f"{len(failed)} of {len(numbers)} points:\n" + "\n".join(failed[:20])


def test_a15_a_kill_in_the_apply_of_a_probe_and_the_scan_again(home):
    """A15 of docs/bugs.md: the apply wrote the nodes and the server got no answer.
    The next probe returns the same nodes, and its apply returns no record of them."""
    reset(home)
    points, wanted = tell(home)
    first = points.names.index("apply end") + 1  # the apply of the probe, at its end
    reset(home)
    killed, nodes = tell(home, first)
    assert killed.dead == "apply end" and nodes == wanted
