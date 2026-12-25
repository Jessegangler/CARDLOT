"""Things CARDLOT starts one way and each business can set its own (#494): the shortcuts on Home, the price groups,
and in features.py what the business uses."""

from __future__ import annotations

from urllib.parse import urlsplit

from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..models import BusinessChoice, User
from ..money import dollars
from ..permissions import Permission, require

HOME_LINKS = "home_links"
# What Home shows until the business changes it: Card Ladder, for checking sold prices.
STARTING_HOME_LINKS = [{"title": "Card Ladder", "url": "https://www.cardladder.com", "note": "Check sold prices"}]
MOST_HOME_LINKS = 6
# A link opens in the person's browser, so it may only be a web page: never "javascript:" or a file.
WEB_SCHEMES = ("http", "https")

PRICE_GROUPS = "price_groups"
# Where each group ends, in cents: under $5, $5 to $20, $20 to $70, and $70 and up.
STARTING_PRICE_GROUP_TOPS = [500, 2000, 7000]
MOST_PRICE_GROUP_TOPS = 6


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


def save(session: Session, user: User | None, key: str, value: list | dict, said: str) -> None:
    session.merge(BusinessChoice(key=key, value=value))
    session.flush()
    audit.log(session, user, "business.choice", "business", None, said)
