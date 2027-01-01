"""Things CARDLOT starts one way and each business can set its own (#494): the shortcuts on Home, the price groups,
the sports offered, and in features.py what the business uses."""

from __future__ import annotations

from collections.abc import Collection
from urllib.parse import urlsplit

from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..imports.card_title import SPORTS as BUILT_IN_SPORTS
from ..models import BusinessChoice, CardKind, User
from ..money import dollars
from ..permissions import Permission, require

HOME_LINKS = "home_links"
# What Home shows until the business changes it: Card Ladder, for checking sold prices.
STARTING_HOME_LINKS = [{"title": "Card Ladder", "url": "https://www.cardladder.com", "note": "Check sold prices"}]
MOST_HOME_LINKS = 6
# A link opens in the person's browser, so it may only be a web page: never "javascript:" or a file.
WEB_SCHEMES = ("http", "https")

KINDS_SOLD = "kinds_sold"

SPORT_CHOICES = "sports"
MOST_OWN_SPORTS = 20
SPORT_NAME_LENGTH = 40  # as long as a card's sport may be


PRICE_GROUPS = "price_groups"
# Where each group ends, in cents: under $5, $5 to $20, $20 to $70, and $70 and up.
STARTING_PRICE_GROUP_TOPS = [500, 2000, 7000]
MOST_PRICE_GROUP_TOPS = 6

MAIN_COLOR = "main_color"
# How each looks is in frontend/src/lib/mainColor.ts.
MAIN_COLORS = ("red", "orange", "green", "teal", "blue", "purple", "pink", "gray")
STARTING_MAIN_COLOR = "red"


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
        if not _is_web_page(link["url"]):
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


def kinds_sold(session: Session) -> list[str]:
    """What the forms offer (#436). Only sports cards until the business says otherwise."""
    row = session.get(BusinessChoice, KINDS_SOLD)
    return row.value if row else [CardKind.SPORTS.value]


def save_kinds_sold(session: Session, user: User | None, kinds: Collection[CardKind]) -> list[str]:
    """Only what the forms offer changes: a card keeps its kind, and can still be found, sold and listed."""
    require(user, "change what the business sells", Permission.BUSINESS)
    if not kinds:
        raise BookkeepingError("Pick at least one kind.")
    sold = [kind.value for kind in CardKind if kind in kinds]
    save(session, user, KINDS_SOLD, sold, "what we sell: " + ", ".join(sold).replace("_", " "))
    return sold


def _is_web_page(url: str) -> bool:
    try:
        address = urlsplit(url)
    except ValueError:  # such as an unclosed "[" where the site's name goes
        return False
    return address.scheme in WEB_SCHEMES and bool(address.netloc) and " " not in url


def price_group_tops(session: Session) -> list[int]:
    """Where each price group ends, in cents, lowest first. The last group, above them all, has no end."""
    row = session.get(BusinessChoice, PRICE_GROUPS)
    return row.value if row else STARTING_PRICE_GROUP_TOPS


def save_price_group_tops(session: Session, user: User | None, tops: list[int]) -> list[int]:
    require(user, "change the price groups", Permission.BUSINESS)
    if not 1 <= len(tops) <= MOST_PRICE_GROUP_TOPS:
        raise BookkeepingError(f"Give 1 to {MOST_PRICE_GROUP_TOPS} prices where a group ends.")
    if tops[0] <= 0 or any(higher <= lower for lower, higher in zip(tops, tops[1:], strict=False)):
        raise BookkeepingError("Each group has to end at a higher price than the one before, starting above $0.")
    said = "price groups, now ending at " + ", ".join(dollars(top) for top in tops)
    save(session, user, PRICE_GROUPS, tops, said)
    return tops


def main_color(session: Session) -> str:
    row = session.get(BusinessChoice, MAIN_COLOR)
    return row.value["color"] if row else STARTING_MAIN_COLOR


def save_main_color(session: Session, user: User | None, color: str) -> str:
    """The color of the buttons and the lines that mark where someone is."""
    require(user, "change the main color", Permission.BUSINESS)
    if color not in MAIN_COLORS:
        raise BookkeepingError(f"Pick one of these colors: {', '.join(MAIN_COLORS)}.")
    save(session, user, MAIN_COLOR, {"color": color}, f"main color: {color}")
    return color


def save(session: Session, user: User | None, key: str, value: list | dict, said: str) -> None:
    session.merge(BusinessChoice(key=key, value=value))
    session.flush()
    audit.log(session, user, "business.choice", "business", None, said)
