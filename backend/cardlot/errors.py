"""Errors the app shows to the user in plain words."""


class BookkeepingError(Exception):
    """A rule was broken (unbalanced entry, locked month, wrong role...). The message is shown as is."""


class PermissionDenied(BookkeepingError):
    pass


class ImportRefused(BookkeepingError):
    """A file was refused. Nothing from it was saved (B10 C: never half imported)."""
