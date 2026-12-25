"""Things CARDLOT starts one way and each business can set its own (#494): the shortcuts on Home, and
in features.py what the business uses."""

from __future__ import annotations

from urllib.parse import urlsplit

from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError
from ..models import BusinessChoice, User
from ..permissions import Permission, require

HOME_LINKS = "home_links"
# What Home shows until the business changes it: Card Ladder, for checking sold prices.
STARTING_HOME_LINKS = [{"title": "Card Ladder", "url": "https://www.cardladder.com", "note": "Check sold prices"}]
MOST_HOME_LINKS = 6
# A link opens in the person's browser, so it may only be a web page: never "javascript:" or a file.
WEB_SCHEMES = ("http", "https")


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


def save(session: Session, user: User | None, key: str, value: list | dict, said: str) -> None:
    session.merge(BusinessChoice(key=key, value=value))
    session.flush()
    audit.log(session, user, "business.choice", "business", None, said)
