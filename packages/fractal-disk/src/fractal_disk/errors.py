"""The errors that the disk side shares."""


class Refused(ValueError):
    """A system task refuses its input before its first write: the dataset is as it
    was. The command of the system tasks ends with the exit code 2 for it, so that the
    server knows that nothing started."""
