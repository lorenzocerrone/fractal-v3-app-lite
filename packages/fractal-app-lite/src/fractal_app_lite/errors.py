"""The refusals of the application, for each of its parts."""


class Refused(Exception):
    """The application refuses a request. The text is the reason, for a user, and
    ``reasons`` holds each reason when there are several."""

    def __init__(self, text: str, reasons: list[str] | None = None):
        super().__init__(text)
        self.reasons = reasons or [text]


class Busy(Refused):
    """The request is refused now, and not later: another request changes the
    dataset, or a run or a probe of it has not ended."""
