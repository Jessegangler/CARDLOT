"""The first start of a new business (#441): four short pages, and then the "Getting set up" list on Home.

A new, empty database opens one (db.py). A CARDLOT that was there already never did, so it never shows any of this.
What is done is looked up in what is really there, never in what somebody ticked.
"""

from __future__ import annotations

import enum
from collections.abc import Iterable
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError, NotFound
from ..imports.card_title import SPORTS
from ..models import (
    Account,
    BankConnection,
    BusinessChoice,
    Card,
    EbayConnection,
    Invitation,
    Owner,
    OwnerShare,
    Role,
    Sale,
    User,
)
from ..permissions import Permission, require
from . import business, business_choices, chart_admin, connections, features, named_piles, owners, starting_balances

CHOICE = "first_start"
PAGES = ("business", "owners", "what_we_do", "came_from")
# What the third page asks about. Everything else a business can turn off stays as it is.
ASKED = ("ebay", "whatnot", "in_person", "direct", "consignment", "grading", "youtube", "workers")
XERO = "xero"
CAME_FROM = ("spreadsheet", "another_app", XERO, "quickbooks", "nothing")


class Show(enum.StrEnum):
    NEVER = ""
    PAGES = "pages"
    LIST = "list"
    CLOSED = "closed"  # only under Settings


class Put(enum.StrEnum):
    """What someone did with a step that isn't done yet."""

    OPEN = "open"
    LATER = "later"
    SKIPPED = "skipped"


@dataclass(frozen=True)
class Step:
    key: str
    is_done: bool
    put: Put


@dataclass(frozen=True)
class FirstStart:
    """``page`` is the one they are on, from 1. ``used``: what the third page has ticked."""

    show: Show
    page: int
    came_from: str
    used: list[str] = field(default_factory=list)
    steps: list[Step] = field(default_factory=list)


def new() -> BusinessChoice:
    """For a database that was just made."""
    return BusinessChoice(key=CHOICE, value={"show": Show.PAGES, "page": 1, "came_from": "", "put": {}})


def shown(session: Session) -> Show:
    row = session.get(BusinessChoice, CHOICE)
    return Show(row.value["show"]) if row else Show.NEVER


def state(session: Session) -> FirstStart:
    saved = _saved(session)
    off = features.turned_off(session)
    # Before the page was answered nothing is ticked, though CARDLOT starts with most of it on.
    used = [key for key in ASKED if key not in off] if saved.get("has_uses") else []
    return FirstStart(Show(saved["show"]), saved["page"], saved["came_from"], used, _steps(session, saved["put"]))


def go_to(session: Session, user: User | None, page: int) -> None:
    """To a page that may be open now, or past the last one: to the list."""
    saved = _for_change(session, user)
    if not 1 <= page <= len(PAGES) + 1:
        raise BookkeepingError("There is no such page.")
    if page > 1 and (missing := _missing_on_first(session)):
        raise BookkeepingError(f"CARDLOT still needs {missing}.")
    if page > 2 and not owners.changes(session):
        raise BookkeepingError("CARDLOT still needs to know who owns the business.")
    if page <= len(PAGES):
        _save(session, {**saved, "page": page})
        return
    _save(session, {**saved, "show": Show.LIST})
    # The list of accounts comes along, so a first purchase or sale can be booked. Xero's own can be brought in instead.
    if saved["came_from"] != XERO and session.scalar(select(Account.id).limit(1)) is None:
        chart_admin.add_recommended(session, user, posting_rule_accounts_only=False)


def forget_wrong_names(session: Session) -> None:
    """While the pages are open, a name that was typed wrong and then right is no owner. Nobody has booked anything yet,
    and it would keep the login of the right one and get accounts of its own."""
    if shown(session) != Show.PAGES or session.scalar(select(Account.id).limit(1)) is not None:
        return
    for owner in session.scalars(select(Owner).where(Owner.id.not_in(select(OwnerShare.owner_id)))).all():
        session.delete(owner)
    session.flush()


def save_uses(
    session: Session, user: User | None, used: Iterable[str], sells_sports: bool, other_cards: list[str]
) -> None:
    """Turns on what is ticked and hides the rest. Nothing is deleted."""
    saved = _for_change(session, user)
    wanted = set(used)
    if not wanted <= set(ASKED):
        raise BookkeepingError("CARDLOT has no such part to turn on or off.")
    if not sells_sports and not other_cards:
        raise BookkeepingError("Tick the kind of cards you sell.")
    off = features.turned_off(session)
    for key in ASKED:
        if (key in wanted) == (key in off):
            features.switch(session, user, key, key in wanted)
    business_choices.save_sport_choices(session, user, [] if sells_sports else list(SPORTS), other_cards)
    _save(session, {**saved, "has_uses": True})


def save_came_from(session: Session, user: User | None, came_from: str) -> None:
    saved = _for_change(session, user)
    if came_from not in CAME_FROM:
        raise BookkeepingError("Pick how you keep track today.")
    _save(session, {**saved, "came_from": came_from})


def put_step(session: Session, user: User | None, key: str, put: Put) -> None:
    saved = _for_change(session, user)
    if key not in {step.key for step in _steps(session, {})}:
        raise NotFound("That isn't on the list.")
    _save(session, {**saved, "put": {**saved["put"], key: put}})


def close(session: Session, user: User | None) -> None:
    """Off Home. It stays under Settings."""
    saved = _for_change(session, user)
    if saved["show"] == Show.PAGES:
        raise BookkeepingError("Finish the pages first.")
    _save(session, {**saved, "show": Show.CLOSED})


def _saved(session: Session) -> dict:
    row = session.get(BusinessChoice, CHOICE)
    if row is None:
        raise NotFound("This CARDLOT was set up already.")
    return row.value


def _for_change(session: Session, user: User | None) -> dict:
    require(user, "set up the business", Permission.BUSINESS)
    return _saved(session)


def _save(session: Session, value: dict) -> None:
    session.merge(BusinessChoice(key=CHOICE, value=value))
    session.flush()


def _missing_on_first(session: Session) -> str:
    profile = business.profile(session)
    answers = {
        "the name of your business": profile.legal_name,
        "your state": profile.state,
        "what your business is": profile.legal_structure,
    }
    return " and ".join(what for what, answer in answers.items() if not answer)


def _steps(session: Session, put: dict[str, str]) -> list[Step]:
    off = features.turned_off(session)
    done = {
        "cards": _any(session, Card.id) or bool(named_piles.every_pile(session)),
        "ebay": _any(session, EbayConnection.id),
        "bank": _any(session, BankConnection.id) or connections.newest_in_files(session)["bank"] is not None,
        "balances": starting_balances.have_begun(session),
        "people": _joins(session, User.role != Role.ACCOUNTANT, Invitation.role != Role.ACCOUNTANT, besides_owner=1),
        "accountant": _joins(session, User.role == Role.ACCOUNTANT, Invitation.role == Role.ACCOUNTANT),
        "sale": _any(session, Sale.id),
    }
    return [Step(key, is_done, Put(put.get(key, Put.OPEN))) for key, is_done in done.items() if key not in off]


def _any(session: Session, column) -> bool:
    return session.scalar(select(column).limit(1)) is not None


def _joins(session: Session, is_user, is_invited, besides_owner: int = 0) -> bool:
    """Someone has a login, or an invitation on its way."""
    logins = session.scalars(select(User.id).where(is_user).limit(besides_owner + 1)).all()
    return len(logins) > besides_owner or session.scalar(select(Invitation.id).where(is_invited).limit(1)) is not None
