"""The profiles of the property tests. ``ci`` is the default: the same examples each
time, so a red CI is a change of the code. ``search`` looks for new examples:
``HYPOTHESIS_PROFILE=search pixi run -e dev test-all``.
"""

import os

from hypothesis import HealthCheck, settings

quiet = [HealthCheck.too_slow, HealthCheck.function_scoped_fixture]
settings.register_profile(
    "ci", max_examples=25, derandomize=True, deadline=None, suppress_health_check=quiet
)
settings.register_profile("search", max_examples=400, deadline=None, suppress_health_check=quiet)
settings.load_profile(os.environ.get("HYPOTHESIS_PROFILE", "ci"))


def pytest_addoption(parser):
    parser.addoption(
        "--every-crash-point",
        action="store_true",
        help="kill the story at each point, and not at one point of seven",
    )
