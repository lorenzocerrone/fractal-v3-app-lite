"""A local application on Fractal v3: the part of the server, an HTTP API and a UI.
See docs/server.md."""

from fractal_app_lite.application import Application, Refused
from fractal_app_lite.store import Store

__all__ = ["Application", "Refused", "Store"]
