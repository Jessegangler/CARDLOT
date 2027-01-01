"""One eBay listing with several different cards (#477): a lot, sold together to one buyer, or "pick your card", where
each card has its own price and buyers choose.

A lot is one item on eBay. Its Custom Label is a name made from its cards, because eBay allows 50 characters and the
serials of more than five cards don't fit. So a sale is matched by the listing's item number, which all its cards have
(services/ebay_matching.py).

In "pick your card" every card is an item of its own, with its serial as Custom Label, in an eBay "inventory item
group". eBay wants one condition for the whole listing, so graded cards can't be in it, and offers and auctions neither.

What happens when one of the cards leaves another way is in services/ebay_ending.py: the lot ends, or the card is taken
out of the choices.
"""

from __future__ import annotations

import hashlib
import logging
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

from sqlalchemy.orm import Session

from .. import audit
from ..ebay import SPORTS_CARD_LOTS_CATEGORY, EbayClient, EbayError
from ..errors import BookkeepingError
from ..models import Card, EbayConnection, PhotoSide, User
from ..money import dollars
from ..permissions import Permission, require
from . import card_photos, ebay_account, ebay_listing_text, ebay_terms, restore_pending
from . import ebay_listing as single
from .card_details import listing_facts
from .ebay_ending import is_live_offer
from .ebay_terms import Kind, Terms

logger = logging.getLogger(__name__)

MOST_IN_A_LOT = 50
MOST_CHOICES = 30  # eBay's limit for the choices under one name
MOST_PHOTOS = 24
MOST_GROUP_PHOTOS = 12
CHOICE = "Card"  # what a buyer picks
MOST_CHOICE_LETTERS = 50
ONE_CONDITION = "A graded card can't be one of the choices, because eBay wants one condition for all. List it alone:"
# Details that a listing may have several of. Another one that differs between the cards is left out.
MANY_OF = frozenset({"Player/Athlete", "Team"})


@dataclass(frozen=True)
class Choice:
    card: Card
    price_cents: int


def key_of(kind: Kind, cards: Sequence[Card]) -> str:
    """The same for the same cards, so a try that stopped halfway is carried on and not made twice."""
    serials = " ".join(sorted(card.serial for card in cards))
    return f"{kind.upper()}-{hashlib.sha256(serials.encode()).hexdigest()[:12].upper()}"


def list_lot(
    session: Session,
    ebay: EbayClient,
    user: User,
    cards: Sequence[Card],
    title: str,
    terms: Terms,
    files_dir: Path | None,
    shipping_policy_id: str = "",
) -> single.Listed:
    """All ``cards`` in one listing for one price, or in one auction."""
    title = _check(session, user, cards, title, MOST_IN_A_LOT)
    ebay_terms.check(terms)
    with single.one_at_a_time:
        connected = _connected(session, ebay, cards)
        photos = [
            card_photos.read_photo(each[PhotoSide.FRONT], files_dir)
            for each in (card_photos.photos_of(session, card.id) for card in cards)
            if PhotoSide.FRONT in each
        ]
        if not photos:
            raise BookkeepingError("Add a photo of the front of at least one of these cards: eBay needs one.")
        sku, aspects = key_of(Kind.LOT, cards), common_details(cards)
        text = [*(single.listing_title(card.description) for card in cards), ebay_listing_text.listing_text(session)]
        session.commit()  # nothing may hold the database while eBay is slow: a sale at the booth must still save
        token = ebay_account.seller_token(session, ebay)
        shipping = single.shipping_policy(ebay, token, connected, shipping_policy_id)
        offer = single.offer_details(connected, sku, terms, shipping)
        ready = single.Ready(
            token=token,
            serial=sku,
            item=lambda image_urls: {
                "availability": {"shipToLocationAvailability": {"quantity": 1}},
                "condition": "USED_EXCELLENT",  # a lot is New or Used on eBay, and this is how it is told Used
                "product": {
                    "title": title,
                    "description": ebay_listing_text.description(title, "\n".join(text)),
                    "aspects": aspects,
                    "imageUrls": image_urls,
                },
            },
            offer=offer | {"categoryId": SPORTS_CARD_LOTS_CATEGORY, "lotSize": len(cards)},
            photos=photos[:MOST_PHOTOS],
        )
        published = _publish_lot(ebay, ready)
        price_cents = ebay_terms.price_of(published.offer)
        detail = f"in a lot of {len(cards)} at {dollars(price_cents)}"
        up = [_Up(card, published.offer_id, None) for card in cards]
        return _save(session, ebay, user, published, up, price_cents, detail, Kind.LOT, sku)


def _publish_lot(ebay: EbayClient, ready: single.Ready) -> single.Published:
    """When eBay's answer is lost, look whether the lot is up. Nothing on its cards leads to it, so one of them could
    go up a second time."""
    try:
        return single.publish(ebay, ready)
    except EbayError:
        for offer in ebay.offers_for(ready.token, ready.serial):
            if is_live_offer(offer):
                return single.Published(offer["offerId"], offer["listing"]["listingId"], offer, is_new=True)
        raise


def list_choices(
    session: Session,
    ebay: EbayClient,
    user: User,
    choices: Sequence[Choice],
    title: str,
    condition: single.Condition,
    files_dir: Path | None,
    shipping_policy_id: str = "",
    starts_at: datetime | None = None,
) -> single.Listed:
    """One listing where buyers pick a card, each at its own price."""
    cards = [choice.card for choice in choices]
    title = _check(session, user, cards, title, MOST_CHOICES)
    terms = {choice.card.id: Terms(choice.price_cents, starts_at=starts_at) for choice in choices}
    for each in terms.values():
        ebay_terms.check(each)
    with single.one_at_a_time:
        connected = _connected(session, ebay, cards)
        missing = [(card.serial, " ".join(single.what_is_missing(session, ebay, card))) for card in cards]
        if any(says for _, says in missing):
            raise BookkeepingError(" ".join(f"{serial}: {says}" for serial, says in missing if says))
        graded = [card.serial for card in cards if listing_facts(card).grade]
        if graded:
            raise BookkeepingError(f"{ONE_CONDITION} {', '.join(graded)}.")
        key, aspects, text = key_of(Kind.CHOICES, cards), common_details(cards), ebay_listing_text.listing_text(session)
        names = {card.id: choice_name(card) for card in cards}
        photos = {card.id: single.photo_files(session, card, files_dir) for card in cards}
        session.commit()  # as above
        token = ebay_account.seller_token(session, ebay)
        shipping = single.shipping_policy(ebay, token, connected, shipping_policy_id)

        def begin(card: Card) -> single.Published:
            def item(image_urls: list[str]) -> dict[str, Any]:
                made = single.item_details(card, condition, image_urls, text, 1)
                made["product"]["aspects"][CHOICE] = [names[card.id]]
                return made

            offer = single.offer_details(connected, card.serial, terms[card.id], shipping)
            return single.prepare(ebay, single.Ready(token, card.serial, item, offer, photos[card.id]), in_group=key)

        begun = [(card, begin(card)) for card in cards]
        listing_id = _live_already(begun)
        is_new = not listing_id
        group: dict[str, Any] = {}
        if is_new:
            group = {
                "title": title,
                "description": ebay_listing_text.description(title, text),
                "aspects": aspects,
                "imageUrls": [one.image_urls[0] for _, one in begun][:MOST_GROUP_PHOTOS],
                "variantSKUs": [card.serial for card in cards],
                "variesBy": {
                    "aspectsImageVariesBy": [CHOICE],
                    "specifications": [{"name": CHOICE, "values": [names[card.id] for card in cards]}],
                },
            }
            ebay.save_item_group(token, key, group)
            listing_id = ebay.publish_item_group(token, key)
        # eBay can put the listing up without a card that it finds something wrong with.
        up, left_out = [], []
        for card, one in begun:
            if is_live_offer(ebay.offer(token, one.offer_id)):
                up.append(_Up(card, one.offer_id, terms[card.id].price_cents))
            else:
                left_out.append(card)
        if left_out and is_new:
            _take_out_of_group(ebay, token, key, group, {card.serial: names[card.id] for card in left_out})
        published = single.Published(begun[0][1].offer_id, listing_id, begun[0][1].offer, is_new)
        lowest = min(each.price_cents for each in terms.values())
        detail = f"in a listing with {len(up)} cards to pick from"
        listed = _save(session, ebay, user, published, up, lowest, detail, Kind.CHOICES, key)
    if left_out:
        serials = ", ".join(card.serial for card in left_out)
        raise BookkeepingError(
            f"The listing is up, but eBay left out {serials}, still on Hold here. Look at it on eBay: {listed.url}"
        )
    return listed


def _take_out_of_group(ebay: EbayClient, token: str, key: str, group: dict[str, Any], left_out: dict[str, str]) -> None:
    """The cards that eBay left out, each with its name as a choice. In the group of a live listing they couldn't go up
    any other way. When eBay refuses this, that is what the next try to list one says (``prepare``)."""
    varies = group["variesBy"]
    names = [name for name in varies["specifications"][0]["values"] if name not in left_out.values()]
    rest = {
        **group,
        "variantSKUs": [serial for serial in group["variantSKUs"] if serial not in left_out],
        "variesBy": {**varies, "specifications": [{"name": CHOICE, "values": names}]},
    }
    try:
        ebay.save_item_group(token, key, rest)
    except EbayError:
        logger.warning("eBay kept a card that it left out in the group of its listing.")


def _live_already(begun: Sequence[tuple[Card, single.Published]]) -> str:
    """The listing that an earlier try put up without CARDLOT hearing of it, or ""."""
    live = {one.listing_id for _, one in begun if one.listing_id}
    if len(live) == 1 and all(one.listing_id for _, one in begun):
        return live.pop()
    if live:
        serials = ", ".join(card.serial for card, one in begun if one.listing_id)
        raise BookkeepingError(f"Live on eBay already: {serials}. End that listing there first. Nothing was put up.")
    return ""


def _check(session: Session, user: User, cards: Sequence[Card], title: str, most: int) -> str:
    require(user, "list cards on eBay", Permission.LIST_ON_EBAY)
    restore_pending.check_ebay_allowed(session)
    title = " ".join(title.split())
    if not 2 <= len({card.id for card in cards}) == len(cards) <= most:
        raise BookkeepingError(f"Pick 2 to {most} different cards.")
    if not 1 <= len(title) <= single.MAX_TITLE_LENGTH:
        raise BookkeepingError(f"Give the listing a title of up to {single.MAX_TITLE_LENGTH} letters.")
    ebay_listing_text.check_contact_details(title)
    return title


def _connected(session: Session, ebay: EbayClient, cards: Sequence[Card]) -> EbayConnection:
    stops = []
    for card in cards:
        session.refresh(card)
        if card.group_count > 1:
            stops.append(f"{card.serial} is a group of {card.group_count} cards. Pick single cards.")
        stops.extend(single.what_stops(session, card, alone=False))
    connected = ebay_account.connection(session, ebay)
    if not ebay_account.is_ready(connected):
        stops.append("Finish connecting eBay first.")
    if stops:
        raise BookkeepingError(" ".join(stops))
    assert connected is not None
    return connected


def choice_name(card: Card) -> str:
    """What a buyer sees to pick it: its title and its serial, so no two are the same."""
    room = MOST_CHOICE_LETTERS - len(card.serial) - 1
    title = single.listing_title(card.description)
    if len(title) > room:
        title = title[: room + 1].rsplit(" ", 1)[0][:room]
    return f"{title} {card.serial}"


def common_details(cards: Sequence[Card]) -> dict[str, list[str]]:
    """What is true of all these cards."""
    each = [single.item_details_known(card) for card in cards]
    found: dict[str, list[str]] = {}
    for name in each[0]:
        values = list(dict.fromkeys(value for details in each for value in details.get(name, [])))
        if name in MANY_OF or (len(values) == 1 and all(name in details for details in each)):
            found[name] = values[:MOST_CHOICES]
    return found


@dataclass(frozen=True)
class _Up:
    card: Card
    offer_id: str
    price_cents: int | None  # None in a lot, whose price isn't the card's


def _save(
    session: Session,
    ebay: EbayClient,
    user: User,
    published: single.Published,
    up: Sequence[_Up],
    price_cents: int,
    detail: str,
    kind: Kind,
    key: str,
) -> single.Listed:
    """Note it on every card. One that left while eBay was slow goes on "Still live on eBay", as in list_card."""
    is_test = ebay.environment != single.REAL_SITE
    left, how = [], ""
    if not is_test:
        ebay_terms.keep(
            session,
            published.listing_id,
            published.offer,
            is_new=published.is_new,
            is_group=False,
            kind=kind,
            group_key=key if kind == Kind.CHOICES else "",
        )
        for each in up:
            if single.note_card(session, each.card, published.listing_id, each.price_cents, each.offer_id):
                left.append(each.card)
        how = ebay_terms.words_by_card(session, [up[0].card.id]).get(up[0].card.id, "") if up else ""
    for each in up:
        said = f"{each.card.serial} {detail}, {ebay.environment} item {published.listing_id}"
        audit.log(session, user, "card.list_ebay", "card", each.card.id, said)
    session.commit()  # saved before the next click can get in: the listing is already live
    if left:
        raise BookkeepingError(" ".join(single.left_words(card) for card in left))
    return single.Listed(published.listing_id, ebay.listing_url(published.listing_id), price_cents, is_test, how)
