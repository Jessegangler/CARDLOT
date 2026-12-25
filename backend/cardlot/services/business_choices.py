"""Things CARDLOT starts one way and each business can set its own (#494): the shortcuts on Home, the
sports offered, and in features.py what the business uses."""

from __future__ import annotations

from urllib.parse import urlsplit

from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..imports.card_title import SPORTS as BUILT_IN_SPORTS
from ..models import BusinessChoice, User
from ..permissions import Permission, require

HOME_LINKS = "home_links"
# What Home shows until the business changes it: Card Ladder, for checking sold prices.
STARTING_HOME_LINKS = [{"title": "Card Ladder", "url": "https://www.cardladder.com", "note": "Check sold prices"}]
MOST_HOME_LINKS = 6
# A link opens in the person's browser, so it may only be a web page: never "javascript:" or a file.
WEB_SCHEMES = ("http", "https")

SPORT_CHOICES = "sports"
MOST_OWN_SPORTS = 20
SPORT_NAME_LENGTH = 40  # as long as a card's sport may be


def home_links(session: Session) -> list[dict[str, str]]:
    row = session.get(BusinessChoice, HOME_LINKS)
    return row.value if row else STARTING_HOME_LINKS


def save_home_links(session: Session, user: User | None, links: list[dict[str, str]]) -> list[dict[str, str]]:
    """``links`` replaces the whole list. An empty one takes every shortcut off Home."""
    require(user, "change the shortcuts on Home", Permission.BUSINESS)
    if len(links) > MOST_HOME_LINKS:
        raise BookkeepingError(f"Home has room for {MOST_HOME_LINKS} shortcuts.")
    cleaned = [{key: " ".join(link.get(key, "").split()) for key in ("title", "url", "note")} for link in links]
    for link in cleaned:
        if not link["title"]:
            raise BookkeepingError("Give every shortcut a name.")
        address = urlsplit(link["url"])
        if address.scheme not in WEB_SCHEMES or not address.netloc or " " in link["url"]:
            raise BookkeepingError(f"The address of {link['title']} has to start with https:// or http://.")
    save(session, user, HOME_LINKS, cleaned, "shortcuts on Home: " + ", ".join(link["title"] for link in cleaned))
    return cleaned


def sport_choices(session: Session) -> dict[str, list[str]]:
    """``hidden``: sports CARDLOT knows that the business doesn't offer. ``added``: its own."""
    row = session.get(BusinessChoice, SPORT_CHOICES)
    return row.value if row else {"hidden": [], "added": []}


def save_sport_choices(session: Session, user: User | None, hidden: list[str], added: list[str]) -> dict:
    """Only what the pick lists offer changes: a card keeps the sport it has."""
    require(user, "change the list of sports", Permission.BUSINESS)
    if not set(hidden) <= set(BUILT_IN_SPORTS):
        raise BookkeepingError("Only a sport on CARDLOT's own list can be hidden.")
    added = [" ".join(name.split()) for name in added]
    if len(added) > MOST_OWN_SPORTS:
        raise BookkeepingError(f"There is room for {MOST_OWN_SPORTS} sports of your own.")
    if not all(0 < len(name) <= SPORT_NAME_LENGTH for name in added):
        raise BookkeepingError(f"A sport's name has 1 to {SPORT_NAME_LENGTH} letters.")
    taken = [name.casefold() for name in (*BUILT_IN_SPORTS, *added)]
    if len(taken) != len(set(taken)):
        raise BookkeepingError("A sport is on the list twice.")
    choices = {"hidden": [name for name in BUILT_IN_SPORTS if name in hidden], "added": added}
    said = f"list of sports: hidden {', '.join(choices['hidden']) or 'none'}; added {', '.join(added) or 'none'}"
    save(session, user, SPORT_CHOICES, choices, said)
    return choices


def save(session: Session, user: User | None, key: str, value: list | dict, said: str) -> None:
    session.merge(BusinessChoice(key=key, value=value))
    session.flush()
    audit.log(session, user, "business.choice", "business", None, said)
