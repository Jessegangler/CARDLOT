"""Puts one card up for sale on eBay, filled in from the database (B2 A: eBay's Custom Label is the card's serial)."""

from __future__ import annotations

import enum
import re
import threading
from collections.abc import Callable
from dataclasses import dataclass, replace
from datetime import UTC, timedelta
from functools import partial
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..db import start_transaction
from ..ebay import MARKETPLACE, SPORTS_CARD_SINGLES_CATEGORY, EbayClient, EbayError
from ..errors import BookkeepingError, Figures
from ..models import Card, CardStatus, Channel, EbayConnection, EbayRequiredDetails, PhotoSide, User, utcnow
from ..money import dollars, to_cents
from ..permissions import Permission, require
from . import (
    business,
    card_photos,
    ebay_account,
    ebay_listing_text,
    ebay_quantities,
    ebay_terms,
    restore_pending,
    still_live,
)
from .card_details import GradeNotClear, ListingFacts, listing_facts
from .card_match import REFERENCE_NUMBER, Grade
from .cards import card_leaving
from .ebay_ending import is_live_offer, on_open_whatnot_show, send_number
from .ebay_terms import LOWEST_PRICE_CENTS, Terms

MAX_TITLE_LENGTH = 80
REAL_SITE = "production"

# eBay's ids for trading card conditions (developer.ebay.com, "Condition descriptor IDs for trading cards").
GRADER_DESCRIPTOR = "27501"
GRADE_DESCRIPTOR = "27502"
CERT_NUMBER_DESCRIPTOR = "27503"  # open text, at most 30 characters
MAX_CERT_NUMBER_LENGTH = 30
CARD_CONDITION_DESCRIPTOR = "40001"
GRADER_IDS = {
    "PSA": "275010",
    "BVG": "275012",
    "BGS": "275013",
    "CSG": "275014",
    "CGC": "275015",
    "SGC": "275016",
    "HGA": "275019",
    "TAG": "2750115",
}
GRADE_IDS = {
    "10": "275020",
    "9.5": "275021",
    "9": "275022",
    "8.5": "275023",
    "8": "275024",
    "7.5": "275025",
    "7": "275026",
    "6.5": "275027",
    "6": "275028",
    "5.5": "275029",
    "5": "2750210",
    "4.5": "2750211",
    "4": "2750212",
    "3.5": "2750213",
    "3": "2750214",
    "2.5": "2750215",
    "2": "2750216",
    "1.5": "2750217",
    "1": "2750218",
}

# Our sport names that eBay calls something else. "" is left out: eBay has no single name for it.
EBAY_SPORTS = {"Racing": "Auto Racing", "Boxing / MMA": "", "Multi-sport": ""}

# eBay's required item specifics are asked for again after this long; between times, and when eBay can't be
# reached, the last answer is used. Before eBay has ever answered, nothing is known to be required.
REQUIRED_DETAILS_KEEP = timedelta(days=1)
# Where each item specific is filled in on Card details. A tick box left empty means "no", so those never count
# as missing.
DETAIL_BOXES = {
    "Sport": "Sport",
    "Player/Athlete": "Player",
    "Team": "Team",
    "Year Manufactured": "Year",
    "Manufacturer": "Manufacturer",
    "Set": "Set",
    "Card Number": "Card number",
    "Insert Set": "Insert name",
    "Parallel/Variety": "Variation / parallel",
}
# The same details, as the card keeps them, so the listing form can offer the box itself (#228).
DETAIL_FIELDS = {
    "Sport": "sport",
    "Player/Athlete": "player",
    "Team": "team",
    "Year Manufactured": "year",
    "Manufacturer": "manufacturer",
    "Set": "set_name",
    "Card Number": "card_number",
    "Insert Set": "insert_name",
    "Parallel/Variety": "variation",
}
TICK_BOXES = frozenset({"Graded", "Autographed", "Features"})

# Two clicks at the same moment must not make two listings, nor give a card one while it goes up in another.
one_at_a_time = threading.Lock()


class Condition(enum.StrEnum):
    """An ungraded card's condition, in eBay's words."""

    NEAR_MINT = "near_mint_or_better"
    EXCELLENT = "excellent"
    VERY_GOOD = "very_good"
    POOR = "poor"


# The "Condition (not graded)" choices on Card details that match one of eBay's words. "Good" has none (it falls
# between eBay's Very good and Poor), so a person picks it on the listing form.
CONDITION_OF_CARD = {
    "Gem Mint": Condition.NEAR_MINT,
    "Mint": Condition.NEAR_MINT,
    "Near Mint": Condition.NEAR_MINT,
    "Excellent": Condition.EXCELLENT,
    "Poor / damaged": Condition.POOR,
}

CONDITION_IDS = {
    Condition.NEAR_MINT: "400010",
    Condition.EXCELLENT: "400011",
    Condition.VERY_GOOD: "400012",
    Condition.POOR: "400013",
}


@dataclass(frozen=True)
class Listed:
    listing_id: str
    url: str
    price_cents: int  # an auction starts at it
    is_test: bool  # on eBay's pretend site: the card itself is left as it was
    how: str = ""  # "Auction, ends Sunday 8:00 PM", or "" for sale at a fixed price


def list_card(
    session: Session,
    ebay: EbayClient,
    user: User,
    card: Card,
    terms: Terms,
    condition: Condition,
    files_dir: Path | None,
    shipping_policy_id: str = "",
    is_usual: bool = False,
) -> Listed:
    """``shipping_policy_id``: one of the seller's other shipping policies on eBay, for this listing only. Left out,
    the usual one saved in the listing settings is used. ``is_usual``: the listing form starts this way from now on."""
    require(user, "list cards on eBay", Permission.LIST_ON_EBAY)
    restore_pending.check_ebay_allowed(session)
    ebay_terms.check(terms)
    with one_at_a_time:
        session.refresh(card)
        ready = _get_ready(session, ebay, card, terms, condition, files_dir, shipping_policy_id)
        if is_usual:
            ebay_terms.save_usual_way(session, user, terms)
        session.commit()  # nothing may hold the database while eBay is slow: a sale at the booth must still save
        published = publish(ebay, ready)
        listing_id, live_price_cents = published.listing_id, ebay_terms.price_of(published.offer)
        is_test = ebay.environment != REAL_SITE
        left = False
        if not is_test:
            left = _save_listing(session, card, listing_id, live_price_cents, published)
        how = ebay_terms.words_by_card(session, [card.id]).get(card.id, "")
        detail = f"{card.serial} at {dollars(live_price_cents)}, {ebay.environment} item {listing_id}"
        if ebay_terms.is_auction_offer(published.offer):
            detail += ", auction"
        audit.log(session, user, "card.list_ebay", "card", card.id, detail)
        # Saved before the next click can get in: the listing is already live.
        session.commit()
    if left:
        raise BookkeepingError(left_words(card))
    return Listed(listing_id, ebay.listing_url(listing_id), live_price_cents, is_test, how)


@dataclass(frozen=True)
class ListingFee:
    name: str  # eBay's own word for it, such as "ReservePriceFee"
    amount_cents: int


def listing_fees(
    session: Session,
    ebay: EbayClient,
    user: User,
    card: Card,
    terms: Terms,
    condition: Condition,
    files_dir: Path | None,
    shipping_policy_id: str = "",
) -> list[ListingFee]:
    """A person asked what eBay charges for putting this up. eBay only says so about an offer it has, so the offer is
    made there but not put up; listing the card carries on from it."""
    require(user, "list cards on eBay", Permission.LIST_ON_EBAY)
    restore_pending.check_ebay_allowed(session)
    ebay_terms.check(terms)
    with one_at_a_time:
        ready = _get_ready(session, ebay, card, terms, condition, files_dir, shipping_policy_id)
        session.commit()  # as above
        begun = prepare(ebay, ready)
        if begun.listing_id:
            raise BookkeepingError(f"{card.serial} is live on eBay already.")
        fees = ebay.listing_fees(ready.token, begun.offer_id)
    found = [ListingFee(fee["feeType"], to_cents((fee.get("amount") or {}).get("value") or "0")) for fee in fees]
    return [fee for fee in found if fee.amount_cents > 0]


def list_again(session: Session, ebay: EbayClient | None, user: User, row_id: int) -> Listed:
    """A person clicked "List it again" for a card that came back unsold (#231, step 2): its ended offer goes live as it
    was, at the same price."""
    require(user, "list cards on eBay", Permission.LIST_ON_EBAY)
    if ebay is None or ebay_account.connection(session, ebay) is None:
        raise BookkeepingError("eBay is not connected. List the card on eBay, then paste its link on the card's page.")
    restore_pending.check_ebay_allowed(session)
    with one_at_a_time:
        row = next((each for each in still_live.to_list_again(session) if each.id == row_id), None)
        if row is None:
            raise BookkeepingError("This card can't be listed again any more: it left, or is listed already.")
        card, token = row.card, ebay_account.seller_token(session, ebay)
        offer = ebay.offer(token, row.ebay_offer_id)
        is_new = not is_live_offer(offer)
        here = ebay_quantities.copies_left(session, card)
        if is_new:
            if not here:
                raise BookkeepingError(f"eBay's buyers wait for every {card.serial} that is here.")
            changed = ebay_terms.to_send_back(offer)
            if not ebay_terms.is_to_come(offer.get("listingStartDate") or ""):
                changed.pop("listingStartDate", None)  # that time is over: it starts now
            if not 1 <= offer.get("availableQuantity", 1) <= here:
                changed["availableQuantity"] = here  # cards of the group left since
            if changed != ebay_terms.to_send_back(offer):
                ebay.update_offer(token, row.ebay_offer_id, changed)
                offer = offer | changed
        listing_id = ebay.publish_offer(token, row.ebay_offer_id) if is_new else offer["listing"]["listingId"]
        price_cents = ebay_terms.price_of(offer)
        left = _save_listing(
            session, card, listing_id, price_cents, Published(row.ebay_offer_id, listing_id, offer, is_new)
        )
        how = ebay_terms.words_by_card(session, [card.id]).get(card.id, "")
        detail = f"{card.serial} at {dollars(price_cents)}, again, item {listing_id}"
        audit.log(session, user, "card.list_ebay", "card", card.id, detail)
        # Saved before the next click can get in: the listing is already live.
        session.commit()
    if left:
        raise BookkeepingError(left_words(card))
    return Listed(listing_id, ebay.listing_url(listing_id), price_cents, is_test=False, how=how)


@dataclass(frozen=True)
class MissingDetail:
    """A detail eBay requires that the card doesn't have: ``field`` is the card's own name for it, ``says`` its line in
    ``Preview.missing``."""

    field: str
    label: str
    says: str


@dataclass(frozen=True)
class Preview:
    """What would go to eBay for one card (#227), and what stops it. Nothing is sent to eBay to make it."""

    title: str
    title_was_cut: bool  # longer than eBay's 80 characters, so cut at a word
    category_id: str
    graded: bool
    grader: str  # as eBay is told it, such as "BGS" for Beckett; "" when ungraded
    grade: str
    cert_number: str
    condition: str  # an ungraded card's saved condition in eBay's words (Condition), or "" for the person to pick
    details: dict[str, str]  # eBay's item specifics
    photos: list[str]  # the sides that have a photo, front first
    required: list[str]  # the item specifics eBay requires, as it last said; empty before it has ever answered
    required_known: bool  # False until eBay has answered once: then nothing is known to be required
    missing: list[str]  # each thing to fix before it can be listed; listing is refused with the same words
    to_fill: list[MissingDetail]  # the ones of these that can be typed right there
    usual_way: dict[str, Any]  # how the business usually sells: what the form starts with


def listing_preview(session: Session, ebay: EbayClient | None, card: Card) -> Preview:
    facts = listing_facts(card, unclear_grade_ok=True)
    required = required_details(session, ebay)
    title = listing_title(card.description)
    photos = card_photos.photos_of(session, card.id)
    return Preview(
        title=title,
        title_was_cut=title != " ".join(REFERENCE_NUMBER.sub(" ", card.description).split()),
        category_id=SPORTS_CARD_SINGLES_CATEGORY,
        graded=facts.grade is not None,
        grader=facts.grade.company if facts.grade else "",
        grade=facts.grade.grade if facts.grade else "",
        cert_number=facts.cert_number,
        condition="" if facts.grade else CONDITION_OF_CARD.get(card.condition.strip(), ""),
        details={name: values[0] for name, values in _specifics(card, facts).items()},
        photos=[side.value for side in PhotoSide if side in photos],
        required=required or [],
        required_known=required is not None,
        missing=_missing(session, ebay, card, required),
        to_fill=[
            MissingDetail(DETAIL_FIELDS[name], DETAIL_BOXES[name], _needs(name))
            for name in _missing_details(card, required)
            if name in DETAIL_FIELDS
        ],
        usual_way=ebay_terms.usual_way(session),
    )


def what_is_missing(session: Session, ebay: EbayClient | None, card: Card) -> list[str]:
    """Everything that stops the card being listed now, in plain words. Empty when it can be listed."""
    return _missing(session, ebay, card, required_details(session, ebay))


def _missing(session: Session, ebay: EbayClient | None, card: Card, required: list[str] | None) -> list[str]:
    missing = what_stops(session, card)
    try:
        listing_facts(card)
    except GradeNotClear as unclear:
        missing.append(str(unclear))
    if ebay is None:
        missing.append("eBay is not set up yet: whoever runs this CARDLOT has to add the keys first.")
    elif not ebay_account.is_ready(ebay_account.connection(session, ebay)):
        missing.append("Finish connecting eBay first.")
    if PhotoSide.FRONT not in card_photos.photos_of(session, card.id):
        missing.append("Add a photo of the front first: eBay needs at least one.")
    return missing + [_needs(name) for name in _missing_details(card, required)]


def what_stops(session: Session, card: Card, *, alone: bool = True) -> list[str]:
    """Why this card can't go up for sale now, whatever eBay wants to know about it. A listing of its own that is still
    live is no reason when it goes up ``alone`` again: eBay finds that one by its serial, and it is taken over. Nothing
    finds a lot that way."""
    stops = []
    if card.status != CardStatus.HOLD:
        stops.append(f"Card {card.serial} is {card.status.value}. Only cards on Hold can be listed.")
    if card.ebay_order_id:
        stops.append(f"{card.serial} already sold on eBay and waits for the payout.")
    if on_open_whatnot_show(session, card):
        stops.append(f"{card.serial} is in a Whatnot show that isn't finished, so it could sell twice.")
    if still_live.may_be_for_sale(session, card, alone=alone):
        stops.append(
            f'{card.serial} may still be for sale in another eBay listing. End that first, under "Still live on eBay" '
            "on Sabo's page."
        )
    return stops


def _missing_details(card: Card, required: list[str] | None) -> list[str]:
    details = _specifics(card, listing_facts(card, unclear_grade_ok=True))
    return [name for name in required or [] if name not in details and name not in TICK_BOXES]


def _needs(name: str) -> str:
    box = DETAIL_BOXES.get(name)
    if box:
        return f'eBay needs "{name}": fill in {box} on Card details.'
    return f'eBay needs "{name}", and Card details has no box for it yet.'


def required_details(session: Session, ebay: EbayClient | None) -> list[str] | None:
    """The item specifics eBay requires, asked again once a day. When eBay can't be reached, the last answer;
    None when eBay has never answered."""
    if ebay is None:
        return None
    saved = session.scalars(
        select(EbayRequiredDetails).where(EbayRequiredDetails.environment == ebay.environment)
    ).first()
    fetched = saved.fetched_at.replace(tzinfo=saved.fetched_at.tzinfo or UTC) if saved else None
    if fetched is None or utcnow() - fetched >= REQUIRED_DETAILS_KEEP:
        try:
            names = ebay.required_details()
        except EbayError:
            return list(saved.names) if saved else None
        if saved is None:
            saved = EbayRequiredDetails(environment=ebay.environment)
            session.add(saved)
        saved.names, saved.fetched_at = names, utcnow()
        session.flush()
    return list(saved.names)


def photo_files(session: Session, card: Card, files_dir: Path | None) -> list[card_photos.PhotoFile]:
    photos = card_photos.photos_of(session, card.id)
    return [card_photos.read_photo(photos[side], files_dir) for side in PhotoSide if side in photos]


def shipping_policy(ebay: EbayClient, token: str, connected: EbayConnection, asked: str) -> str:
    if not asked or asked == connected.fulfillment_policy_id:
        return connected.fulfillment_policy_id
    if asked not in {policy["fulfillmentPolicyId"] for policy in ebay.policies(token, "fulfillment")}:
        raise BookkeepingError("That shipping policy isn't one of yours on eBay. Pick another, or use the usual one.")
    return asked


@dataclass(frozen=True)
class Ready:
    """Everything a listing needs, read from the database before eBay is asked."""

    token: str
    serial: str
    item: Callable[[list[str]], dict[str, Any]]  # takes where eBay put the photos
    offer: dict[str, Any]
    photos: list[card_photos.PhotoFile]


def _get_ready(
    session: Session,
    ebay: EbayClient,
    card: Card,
    terms: Terms,
    condition: Condition,
    files_dir: Path | None,
    shipping_policy_id: str,
) -> Ready:
    session.refresh(card)
    missing = what_is_missing(session, ebay, card)
    if missing:
        raise BookkeepingError(" ".join(missing))
    ebay_terms.check_quantity(terms, card.serial, ebay_quantities.copies_left(session, card))
    connected = ebay_account.connection(session, ebay)
    assert connected is not None  # what_is_missing checked it
    text = ebay_listing_text.listing_text(session)
    photos = photo_files(session, card, files_dir)
    session.commit()  # eBay is asked from here on
    token = ebay_account.seller_token(session, ebay)
    shipping = shipping_policy(ebay, token, connected, shipping_policy_id)
    return Ready(
        token=token,
        serial=card.serial,
        item=lambda image_urls: item_details(card, condition, image_urls, text, terms.quantity),
        offer=offer_details(connected, card.serial, terms, shipping),
        photos=photos,
    )


@dataclass(frozen=True)
class Published:
    """``listing_id`` is empty until it is up."""

    offer_id: str
    listing_id: str
    offer: dict[str, Any]
    is_new: bool  # not one that was live already
    image_urls: tuple[str, ...] = ()  # where eBay put the photos, for one that isn't up yet


def prepare(ebay: EbayClient, ready: Ready, in_group: str = "") -> Published:
    """The item and its offer on eBay, not up for sale yet. When an earlier try stopped halfway, this carries on from
    where it got to; a listing that did go live is taken over as it is, instead of made twice. ``in_group``: the
    "pick your card" listing it will be in (ebay_several.py)."""
    offers = ebay.offers_for(ready.token, ready.serial)
    live = next((offer for offer in offers if is_live_offer(offer)), None)
    if live:
        return Published(live["offerId"], live["listing"]["listingId"], live, is_new=False)
    if offers:
        # A card that was one of the choices of a listing can't be sold any other way until it is out of that group.
        for key in ebay.item_groups(ready.token, ready.serial):
            if key != in_group:
                _delete_group(ebay, ready, key)
    image_urls = [ebay.upload_image(ready.token, photo.data, photo.content_type) for photo in ready.photos]
    ebay.save_item(ready.token, ready.serial, ready.item(image_urls))
    # eBay never changes the format of an offer, so an auction doesn't carry on from a fixed price.
    begun = next((each for each in offers if each.get("format") == ready.offer["format"]), None)
    if begun:
        offer_id = begun["offerId"]
        ebay.update_offer(ready.token, offer_id, ready.offer)
    else:
        offer_id = ebay.create_offer(ready.token, ready.offer)
    return Published(offer_id, "", ready.offer, is_new=True, image_urls=tuple(image_urls))


def _delete_group(ebay: EbayClient, ready: Ready, key: str) -> None:
    """Never of a listing that other cards are still for sale in: without its group, it can't be ended any more."""
    for serial in ebay.items_in_group(ready.token, key):
        if any(is_live_offer(offer) for offer in ebay.offers_for(ready.token, serial)):
            raise BookkeepingError(
                f'{ready.serial} is still a part of a "pick your card" listing that is live on eBay, with {serial}. '
                "End that listing first, or wait until it is over. Nothing was put up."
            )
    ebay.delete_item_group(ready.token, key)


def publish(ebay: EbayClient, ready: Ready) -> Published:
    begun = prepare(ebay, ready)
    return replace(begun, listing_id=begun.listing_id or ebay.publish_offer(ready.token, begun.offer_id))


def follow_price(
    session: Session, ebay: EbayClient | None, user: User, changed: list[tuple[Card, int | None]]
) -> list[str]:
    """When a listed card's asking price changes in CARDLOT, one at a time or in bulk, change it on eBay too (#228).
    ``changed``: each card with its asking price before. Gives back what went wrong, one line per card, each saying the
    eBay price is still the old one; nothing comes back when all went through or nothing was on eBay. updateOffer
    replaces the whole offer, so the live offer is sent back whole, with only its price changed. A running auction is
    never changed (#477)."""
    moved = [
        (card, old)
        for card, old in changed
        if card.status == CardStatus.LISTED and card.ebay_item_id and card.listed_price_cents not in (None, old)
    ]
    if not moved or ebay is None or ebay_account.connection(session, ebay) is None:
        return []
    problems: list[str] = []
    for card, _old in moved:
        if where := ebay_terms.own_price_in(session, card):
            problems.append(f"{card.serial} is in {where} on eBay. The new price is only in CARDLOT.")
    moved = [(card, old) for card, old in moved if not ebay_terms.own_price_in(session, card)]
    if not moved:
        return problems

    def still_old(card: Card, old: int | None, why: str) -> None:
        was = dollars(old) if old is not None else "what it was"
        problems.append(f"{card.serial}: the price on eBay is still {was}. {why}")

    try:
        require(user, "change eBay listings", Permission.LIST_ON_EBAY)
        restore_pending.check_ebay_allowed(session)
        token = ebay_account.seller_token(session, ebay)
    except BookkeepingError as stopped:  # their role, held after a restore, or eBay refused the sign-in
        for card, old in moved:
            still_old(card, old, str(stopped))
        return problems
    for card, old in moved:
        price = card.listed_price_cents
        assert price is not None
        if price < LOWEST_PRICE_CENTS:
            still_old(card, old, f"eBay's lowest price is {dollars(LOWEST_PRICE_CENTS)}.")
            continue
        try:
            live = next((offer for offer in ebay.offers_for(token, card.serial) if is_live_offer(offer)), None)
            if live is None or (live.get("listing") or {}).get("listingId") != card.ebay_item_id:
                still_old(card, old, "This listing wasn't made from CARDLOT, so change its price on eBay.")
                continue
            if ebay_terms.is_auction_offer(live):
                still_old(card, old, "It is in an auction.")
                continue
            group = ebay_quantities.listing_of_group(session, card)
            if group is None:
                ebay.update_offer(token, live["offerId"], _at_price(live, price))
            # Sent back as it was, eBay would offer the sold ones again.
            elif not send_number(session, ebay, token, card, group, live, partial(_at_price, price_cents=price)):
                problems.append(f"{card.serial}: eBay has none left to sell. The new price is only in CARDLOT.")
                session.commit()
                continue
        except EbayError as refused:
            still_old(card, old, str(refused))
            continue
        audit.log(session, user, "card.ebay_price", "card", card.id, f"{card.serial} at {dollars(price)} on eBay")
        session.commit()  # eBay did it, and the next answer may be slow
    return problems


def _at_price(live: dict[str, Any], price_cents: int) -> dict[str, Any]:
    offer = ebay_terms.to_send_back(live)
    offer["pricingSummary"] = {**(live.get("pricingSummary") or {}), "price": ebay_terms.amount(price_cents)}
    policies = live.get("listingPolicies") or {}
    lowest = (policies.get("bestOfferTerms") or {}).get("autoDeclinePrice")
    if lowest and to_cents(lowest["value"]) >= price_cents:
        # eBay refuses a lowest offer above the price. Without one, a person answers every offer.
        kept = {key: value for key, value in policies["bestOfferTerms"].items() if key != "autoDeclinePrice"}
        offer["listingPolicies"] = {**policies, "bestOfferTerms": kept}
    return offer


def _save_listing(session: Session, card: Card, listing_id: str, price_cents: int, published: Published) -> bool:
    """Note the live listing of one card, or of a group. Says whether the card left meanwhile, or a group has fewer
    cards left than just went up."""
    left = note_card(session, card, listing_id, price_cents, published.offer_id)
    is_group = card.group_count > 1 or published.offer.get("availableQuantity", 1) > 1
    ebay_terms.keep(session, listing_id, published.offer, is_new=published.is_new, is_group=is_group)
    group = ebay_quantities.listing_of_group(session, card)
    if not left and group is not None and ebay_terms.for_sale(group) > ebay_quantities.copies_left(session, card):
        card_leaving(session, [card], Channel.NONE)
        return True
    return left


def note_card(session: Session, card: Card, listing_id: str, price_cents: int | None, offer_id: str) -> bool:
    """Note the live listing on the card. eBay can be slow, so the card may have left meanwhile (sold at the booth, or
    put in a Whatnot show): it must not come back as Listed, and goes on "Still live on eBay". Says whether it did."""
    start_transaction(session)  # no copy can sell between this look and the save
    session.refresh(card)
    status = card.status
    on_show = on_open_whatnot_show(session, card)
    left = on_show or status not in (CardStatus.HOLD, CardStatus.LISTED)
    _mark_listed(session, card, listing_id, card.listed_price_cents if price_cents is None else price_cents, offer_id)
    if left:
        card_leaving(session, [card], Channel.WHATNOT if on_show else card.sold_channel or Channel.NONE)
        if not on_show:  # one on a show stays Listed, as any listed card there does
            card.status = status
    else:
        still_live.on_again(session, card)
    return left


def left_words(card: Card) -> str:
    return (
        f"{card.serial} left while eBay was putting it up, so its listing is live for a card you may not have. "
        'It is on the "Still live on eBay" list: end it now.'
    )


def _mark_listed(session: Session, card: Card, listing_id: str, price_cents: int | None, offer_id: str = "") -> None:
    """``offer_id`` is empty for a listing made on eBay by hand, which CARDLOT can't end."""
    card.status = CardStatus.LISTED
    card.ebay_item_id = listing_id
    card.ebay_offer_id = offer_id
    card.listed_price_cents = price_cents
    card.listed_date = business.today(session)


def offer_details(connected: EbayConnection, sku: str, terms: Terms, shipping_policy_id: str = "") -> dict[str, Any]:
    return {
        "sku": sku,
        "marketplaceId": MARKETPLACE,
        "categoryId": SPORTS_CARD_SINGLES_CATEGORY,
        "listingPolicies": {
            "paymentPolicyId": connected.payment_policy_id,
            "returnPolicyId": connected.return_policy_id,
            "fulfillmentPolicyId": shipping_policy_id or connected.fulfillment_policy_id,
            **ebay_terms.offer_policy(terms),
        },
        "merchantLocationKey": connected.location_key,
        **ebay_terms.offer_fields(terms),
    }


def item_details(card: Card, condition: Condition, image_urls: list[str], text: str, quantity: int) -> dict[str, Any]:
    """``text``: what stands under the title (ebay_listing_text.py)."""
    title = listing_title(card.description)
    facts = listing_facts(card)
    return {
        "availability": {"shipToLocationAvailability": {"quantity": quantity}},
        # In the card category eBay reads these two as Graded and Ungraded.
        "condition": "LIKE_NEW" if facts.grade else "USED_VERY_GOOD",
        "conditionDescriptors": _condition_descriptors(facts.grade, facts.cert_number, condition),
        "product": {
            "title": title,
            "description": ebay_listing_text.description(title, text),
            "aspects": item_specifics(card),
            "imageUrls": image_urls,
        },
    }


def listing_title(description: str) -> str:
    """The card's title without our own reference number, cut at a word to eBay's length."""
    title = " ".join(REFERENCE_NUMBER.sub(" ", description).split())
    if len(title) <= MAX_TITLE_LENGTH:
        return title
    return title[: MAX_TITLE_LENGTH + 1].rsplit(" ", 1)[0][:MAX_TITLE_LENGTH]


def item_specifics(card: Card) -> dict[str, list[str]]:
    """Only what the database really says: the card's saved details, or its title where they are blank. Anything
    eBay still wants, it names when it refuses the listing."""
    return _specifics(card, listing_facts(card))


def item_details_known(card: Card) -> dict[str, list[str]]:
    """The same for a card in a lot, whose grade may be unclear: a lot says nothing about grades."""
    return _specifics(card, listing_facts(card, unclear_grade_ok=True))


def _specifics(card: Card, facts: ListingFacts) -> dict[str, list[str]]:
    found = {
        "Sport": EBAY_SPORTS.get(card.sport, card.sport),
        "Player/Athlete": facts.player,
        "Team": facts.team,
        "Year Manufactured": facts.year,
        "Manufacturer": facts.manufacturer,
        "Set": facts.set_name,
        "Insert Set": facts.insert_name,
        "Parallel/Variety": facts.variation,
        "Card Number": facts.card_number,
        "Features": "Rookie" if facts.is_rookie else "",
        "Autographed": "Yes" if facts.is_autographed else "",
        "Graded": "Yes" if facts.grade else "No",
    }
    return {name: [value] for name, value in found.items() if value}


def _condition_descriptors(grade: Grade | None, cert_number: str, condition: Condition) -> list[dict[str, Any]]:
    if grade is None:
        return [{"name": CARD_CONDITION_DESCRIPTOR, "values": [CONDITION_IDS[condition]]}]
    descriptors: list[dict[str, Any]] = [
        {"name": GRADER_DESCRIPTOR, "values": [GRADER_IDS[grade.company]]},
        {"name": GRADE_DESCRIPTOR, "values": [GRADE_IDS[grade.grade]]},
    ]
    if cert_number:
        descriptors.append({"name": CERT_NUMBER_DESCRIPTOR, "additionalInfo": cert_number[:MAX_CERT_NUMBER_LENGTH]})
    return descriptors


ITEM_NUMBER = re.compile(r"(?:/itm/(?:[^/?#]+/)?|^)(\d{9,15})(?:[/?#]|$)")


def listed_by_hand(session: Session, user: User, card: Card, link: str, price_cents: int) -> Card:
    """A card listed on eBay's own site by a person, without CARDLOT (#228): the pasted link of the finished listing
    marks it Listed, with its price, date and item number, so its link stays and its payout is matched."""
    require(user, "list cards on eBay", Permission.LIST_ON_EBAY)
    found = ITEM_NUMBER.search(link.strip())
    if found is None:
        raise BookkeepingError("Paste the link of the listing on eBay, such as https://www.ebay.com/itm/123456789012.")
    if price_cents < LOWEST_PRICE_CENTS:
        raise BookkeepingError(f"eBay's lowest price is {dollars(LOWEST_PRICE_CENTS)}.", Figures.TYPED)
    with one_at_a_time:
        start_transaction(session)  # so that two people can't give two cards one listing (#474)
        session.refresh(card)
        _note_by_hand(session, user, card, found.group(1), price_cents)
        session.commit()
    return card


def _note_by_hand(session: Session, user: User, card: Card, item_id: str, price_cents: int) -> None:
    if card.status not in (CardStatus.HOLD, CardStatus.LISTED):
        raise BookkeepingError(f"Card {card.serial} is {card.status.value}; only a Hold or Listed card can be listed.")
    if card.ebay_order_id:
        raise BookkeepingError(f"{card.serial} already sold on eBay and waits for the payout.")
    if card.status == CardStatus.LISTED and card.ebay_item_id:
        raise BookkeepingError(f"Card {card.serial} already has its listing.")
    other = session.scalars(select(Card).where(Card.ebay_item_id == item_id, Card.id != card.id)).first()
    if other is not None:
        raise BookkeepingError(f"That listing is already on {other.serial}. Check the link.")
    _mark_listed(session, card, item_id, price_cents)
    audit.log(
        session,
        user,
        "card.list_ebay",
        "card",
        card.id,
        f"{card.serial} at {dollars(price_cents)}, by hand, item {item_id}",
    )
