"""The text under every eBay listing (#494): the business's own, or CARDLOT's until it writes one. The card's title
always stands above it."""

from __future__ import annotations

import html
import re

from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..models import BusinessChoice, User
from ..permissions import Permission, require
from . import business_choices

LISTING_TEXT = "ebay_listing_text"
STARTING_TEXT = "The photos show the exact card you will receive."
STARTING_TEXT_SEALED = "The photos show the exact item you will receive."  # for a sealed box or pack
MOST_LETTERS = 1000
# eBay takes a listing down for contact details or a web address in it:
# https://www.ebay.com/help/policies/member-behaviour-policies/publishing-contact-information-policy?id=4373
CONTACT_DETAILS = re.compile(
    r"@\w"  # an email address, or a name on social media
    r"|https?:|\bwww\."
    r"|\w\.(?:com|net|org|shop|store|info|biz|co|io|us)\b"
    r"|(?<!\d)(?:\d[ ().-]{0,2}){9}\d(?!\d)",  # a phone number
    re.IGNORECASE,
)


def listing_text(session: Session) -> str:
    row = session.get(BusinessChoice, LISTING_TEXT)
    return row.value["text"] if row else STARTING_TEXT


def save_listing_text(session: Session, user: User | None, text: str) -> str:
    """For listings made from now on. An empty text leaves only the card's title."""
    require(user, "change the text under eBay listings", Permission.BUSINESS)
    text = text.replace("\r\n", "\n").strip()
    if len(text) > MOST_LETTERS:
        raise BookkeepingError(f"The text has {len(text)} letters. There is room for {MOST_LETTERS}.")
    found = CONTACT_DETAILS.search(text)
    if found:
        raise BookkeepingError(
            f"eBay doesn't allow an email address, a phone number or a web address in a listing. Take out the part "
            f'with "{found.group().strip()}".'
        )
    business_choices.save(session, user, LISTING_TEXT, {"text": text}, f"text under eBay listings: {text or 'none'}")
    return text


def description(title: str, text: str) -> str:
    """What eBay gets, as HTML. Both are escaped, so nothing typed can become a link or a script."""
    lines = [html.escape(line.strip()) for line in (title, *text.split("\n")) if line.strip()]
    return "".join(f"<p>{line}</p>" for line in lines)
