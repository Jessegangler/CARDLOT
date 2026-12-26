"""Errors the app shows to the user in plain words."""


class BookkeepingError(Exception):
    """A rule was broken (unbalanced entry, locked month, wrong role...). The message is shown as is."""


class PermissionDenied(BookkeepingError):
    pass


class ImportRefused(BookkeepingError):
    """A file was refused. Nothing from it was saved (B10 C: never half imported)."""


class NotFound(BookkeepingError):
    """The thing asked for does not exist."""


class ChangedMeanwhile(BookkeepingError):
    """Someone else saved a newer version first; nothing was saved, so their work isn't lost."""


class SomeoneElseNow(BookkeepingError):
    """The page was opened by someone else than who is signed in now, so nothing was done (deps.check_account)."""


class PasswordNeeded(BookkeepingError):
    """They have to type their password again first. The browser asks for it, then sends the same thing once more."""


class TooManyTries(BookkeepingError):
    """Too many wrong passwords or codes; the message says how long to wait."""


class NotSignedIn(BookkeepingError):
    """No valid sign-in token was sent."""
