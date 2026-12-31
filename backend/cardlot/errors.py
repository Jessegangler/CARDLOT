"""Errors the app shows to the user in plain words."""

from __future__ import annotations

import enum


class Figures(enum.StrEnum):
    """Whose amounts a message names (#437): visibility.py takes them out for a person who may not see them."""

    TYPED = "typed"  # what the person just typed, or no secret, such as eBay's lowest price
    COST = "cost"  # what cards cost
    BOOKS = "books"  # anything else, so a message that doesn't say is the strictest


class BookkeepingError(Exception):
    """A rule was broken (unbalanced entry, locked month, wrong role...). The message is shown as is."""

    def __init__(self, message: str = "", figures: Figures = Figures.BOOKS) -> None:
        super().__init__(message)
        self.figures = figures


class PermissionDenied(BookkeepingError):
    pass


class NeedsYes(PermissionDenied):
    """They may do this after someone who may says yes (services/below_lowest.py). ``ask`` is what the browser sends to
    ask for it."""

    def __init__(self, message: str, ask: dict[str, int]) -> None:
        super().__init__(message)
        self.ask = ask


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
