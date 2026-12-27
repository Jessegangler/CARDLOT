"""Puts one card up for sale on eBay, filled in from the database (B2 A: eBay's Custom Label is the card's serial)."""

from __future__ import annotations

import enum
import re
import threading
from dataclasses import dataclass
from datetime import UTC, timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..db import start_transaction
from ..ebay import MARKETPLACE, SPORTS_CARD_SINGLES_CATEGORY, EbayClient, EbayError
from ..errors import BookkeepingError, Figures
from ..models import Card, CardKind, CardStatus, Channel, EbayConnection, EbayRequiredDetails, PhotoSide, User, utcnow
from ..money import dollars, fmt, to_cents
from ..permissions import Permission, require
from . import business, card_photos, ebay_account, ebay_listing_text, restore_pending, still_live
from .card_details import GradeNotClear, ListingFacts, listing_facts
from .card_match import REFERENCE_NUMBER, Grade
from .cards import card_leaving
from .ebay_ending import is_live_offer, on_open_whatnot_show
from .ebay_kinds import category_of, details_for, is_sealed
from .price_check import LOWEST_PRICE_CENTS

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

# eBay's required item specifics are asked for again after this long; between times, and when eBay can't be
# reached, the last answer is used. Before eBay has ever answered, nothing is known to be required.
REQUIRED_DETAILS_KEEP = timedelta(days=1)
# A tick box left empty means "no", so these never count as missing.
TICK_BOXES = frozenset({"Graded", "Autographed", "Features"})

# Two clicks at the same moment must not make two listings.
_one_at_a_time = threading.Lock()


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
# The cards of trading card games have ids of their own, on the same page of eBay's.
GAME_CONDITION_IDS = {
    Condition.NEAR_MINT: "400010",
    Condition.EXCELLENT: "400015",
    Condition.VERY_GOOD: "400016",
    Condition.POOR: "400017",
}


@dataclass(frozen=True)
class Listed:
    listing_id: str
    url: str
    price_cents: int
    is_test: bool  # on eBay's pretend site: the card itself is left as it was


def list_card(
    session: Session,
    ebay: EbayClient,
    user: User,
    card: Card,
    price_cents: int,
    condition: Condition,
    files_dir: Path | None,
    shipping_policy_id: str = "",
) -> Listed:
    """``shipping_policy_id``: one of the seller's other shipping policies on eBay, for this listing only. Left out,
    the usual one saved in the listing settings is used."""
    require(user, "list cards on eBay", Permission.LIST_ON_EBAY)
    restore_pending.check_ebay_allowed(session)
    if price_cents < LOWEST_PRICE_CENTS:
        raise BookkeepingError(f"eBay's lowest price is {dollars(LOWEST_PRICE_CENTS)}.", Figures.TYPED)
    with _one_at_a_time:
        session.refresh(card)
        missing = what_is_missing(session, ebay, card)
        if missing:
            raise BookkeepingError(" ".join(missing))
        session.commit()  # nothing may hold the database while eBay is slow: a sale at the booth must still save
        connected = ebay_account.connection(session, ebay)
        assert connected is not None  # what_is_missing checked it
        photos = _photo_files(session, card, files_dir)
        token = ebay_account.seller_token(session, ebay)
        shipping = _shipping_policy(ebay, token, connected, shipping_policy_id)
        text = ebay_listing_text.listing_text(session)
        published = _publish(ebay, token, connected, card, price_cents, condition, photos, shipping, text)
        listing_id, live_price_cents = published.listing_id, published.price_cents
        is_test = ebay.environment != REAL_SITE
        left = False
        if not is_test:
            left = _save_listing(session, card, listing_id, live_price_cents, published.offer_id)
        detail = f"{card.serial} at {dollars(live_price_cents)}, {ebay.environment} item {listing_id}"
        audit.log(session, user, "card.list_ebay", "card", card.id, detail)
        # Saved before the next click can get in: the listing is already live.
        session.commit()
    if left:
        raise BookkeepingError(_left_words(card))
    return Listed(listing_id, ebay.listing_url(listing_id), live_price_cents, is_test)


def list_again(session: Session, ebay: EbayClient | None, user: User, row_id: int) -> Listed:
    """A person clicked "List it again" for a card that came back unsold (#231, step 2): its ended offer goes live as it
    was, at the same price."""
    require(user, "list cards on eBay", Permission.LIST_ON_EBAY)
    if ebay is None or ebay_account.connection(session, ebay) is None:
        raise BookkeepingError("eBay is not connected. List the card on eBay, then paste its link on the card's page.")
    restore_pending.check_ebay_allowed(session)
    with _one_at_a_time:
        row = next((each for each in still_live.to_list_again(session) if each.id == row_id), None)
        if row is None:
            raise BookkeepingError("This card can't be listed again any more: it left, or is listed already.")
        card, token = row.card, ebay_account.seller_token(session, ebay)
        offer = ebay.offer(token, row.ebay_offer_id)
        listing_id = (
            offer["listing"]["listingId"] if is_live_offer(offer) else ebay.publish_offer(token, row.ebay_offer_id)
        )
        price_cents = to_cents(offer["pricingSummary"]["price"]["value"])
        left = _save_listing(session, card, listing_id, price_cents, row.ebay_offer_id)
        detail = f"{card.serial} at {dollars(price_cents)}, again, item {listing_id}"
        audit.log(session, user, "card.list_ebay", "card", card.id, detail)
        # Saved before the next click can get in: the listing is already live.
        session.commit()
    if left:
        raise BookkeepingError(_left_words(card))
    return Listed(listing_id, ebay.listing_url(listing_id), price_cents, is_test=False)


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
    category: str  # its name, for a person to read
    kind: CardKind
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


def listing_preview(session: Session, ebay: EbayClient | None, card: Card) -> Preview:
    facts = listing_facts(card, unclear_grade_ok=True)
    category = category_of(card)
    required = required_details(session, ebay, category.id)
    title = listing_title(card.description)
    photos = card_photos.photos_of(session, card.id)
    return Preview(
        title=title,
        title_was_cut=title != " ".join(REFERENCE_NUMBER.sub(" ", card.description).split()),
        category_id=category.id,
        category=category.name,
        kind=CardKind(card.kind),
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
            MissingDetail(category.boxes[name].field, category.boxes[name].label, _needs(card, name))
            for name in _missing_details(card, required)
            if name in category.boxes
        ],
    )


def what_is_missing(session: Session, ebay: EbayClient | None, card: Card) -> list[str]:
    """Everything that stops the card being listed now, in plain words. Empty when it can be listed."""
    return _missing(session, ebay, card, required_details(session, ebay, category_of(card).id))


def _missing(session: Session, ebay: EbayClient | None, card: Card, required: list[str] | None) -> list[str]:
    missing = []
    if card.status != CardStatus.HOLD:
        missing.append(f"Card {card.serial} is {card.status.value}. Only cards on Hold can be listed.")
    if card.ebay_order_id:
        missing.append(f"{card.serial} already sold on eBay and waits for the payout.")
    if on_open_whatnot_show(session, card):
        missing.append(f"{card.serial} is in a Whatnot show that isn't finished, so it could sell twice.")
    if card.group_count > 1:
        missing.append(f"{card.serial} is a group of {card.group_count} cards. Sabo lists single cards.")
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
    return missing + [_needs(card, name) for name in _missing_details(card, required)]


def _missing_details(card: Card, required: list[str] | None) -> list[str]:
    details = _specifics(card, listing_facts(card, unclear_grade_ok=True))
    names = list(required or [])
    if is_sealed(card) and not card.sport.strip():
        names.insert(0, "Sport")  # it decides the category, so without it eBay would get a guess
    return [name for name in dict.fromkeys(names) if name not in details and name not in TICK_BOXES]


def _needs(card: Card, name: str) -> str:
    box = category_of(card).boxes.get(name)
    if box:
        return f'eBay needs "{name}": fill in {box.label} on Card details.'
    return f'eBay needs "{name}", and Card details has no box for it yet.'


def required_details(
    session: Session, ebay: EbayClient | None, category_id: str = SPORTS_CARD_SINGLES_CATEGORY
) -> list[str] | None:
    """The item specifics eBay requires in a category, asked again once a day. When eBay can't be reached, the last
    answer; None when eBay has never answered."""
    if ebay is None:
        return None
    # One row for each category; the one for sports cards has kept the site's name alone, from before there were more.
    kept_as = ebay.environment if category_id == SPORTS_CARD_SINGLES_CATEGORY else f"{ebay.environment}:{category_id}"
    saved = session.scalars(select(EbayRequiredDetails).where(EbayRequiredDetails.environment == kept_as)).first()
    fetched = saved.fetched_at.replace(tzinfo=saved.fetched_at.tzinfo or UTC) if saved else None
    if fetched is None or utcnow() - fetched >= REQUIRED_DETAILS_KEEP:
        try:
            names = ebay.required_details(category_id)
        except EbayError:
            return list(saved.names) if saved else None
        if saved is None:
            saved = EbayRequiredDetails(environment=kept_as)
            session.add(saved)
        saved.names, saved.fetched_at = names, utcnow()
        session.flush()
    return list(saved.names)


def _photo_files(session: Session, card: Card, files_dir: Path | None) -> list[card_photos.PhotoFile]:
    photos = card_photos.photos_of(session, card.id)
    return [card_photos.read_photo(photos[side], files_dir) for side in PhotoSide if side in photos]


def _shipping_policy(ebay: EbayClient, token: str, connected: EbayConnection, asked: str) -> str:
    if not asked or asked == connected.fulfillment_policy_id:
        return connected.fulfillment_policy_id
    if asked not in {policy["fulfillmentPolicyId"] for policy in ebay.policies(token, "fulfillment")}:
        raise BookkeepingError("That shipping policy isn't one of yours on eBay. Pick another, or use the usual one.")
    return asked


@dataclass(frozen=True)
class _Published:
    offer_id: str
    listing_id: str
    price_cents: int


def _publish(
    ebay: EbayClient,
    token: str,
    connected: EbayConnection,
    card: Card,
    price_cents: int,
    condition: Condition,
    photos: list[card_photos.PhotoFile],
    shipping_policy_id: str,
    text: str,
) -> _Published:
    """The listing's offer, eBay item number and price. When an earlier try stopped halfway, this carries on from where
    it got to; a listing that did go live is taken over as it is, instead of made twice."""
    offers = ebay.offers_for(token, card.serial)
    live = next((offer for offer in offers if is_live_offer(offer)), None)
    if live:
        live_price_cents = to_cents(live["pricingSummary"]["price"]["value"])
        return _Published(live["offerId"], live["listing"]["listingId"], live_price_cents)
    image_urls = [ebay.upload_image(token, photo.data, photo.content_type) for photo in photos]
    ebay.save_item(token, card.serial, item_details(card, condition, image_urls, text))
    offer = offer_details(connected, card, price_cents, shipping_policy_id)
    if offers:
        offer_id = offers[0]["offerId"]
        ebay.update_offer(token, offer_id, offer)
    else:
        offer_id = ebay.create_offer(token, offer)
    return _Published(offer_id, ebay.publish_offer(token, offer_id), price_cents)


# Fields eBay answers with that an offer sent back must not carry.
READ_ONLY_OFFER_FIELDS = ("offerId", "status", "statusReason", "listing")


def follow_price(
    session: Session, ebay: EbayClient | None, user: User, changed: list[tuple[Card, int | None]]
) -> list[str]:
    """When a listed card's asking price changes in CARDLOT, one at a time or in bulk, change it on eBay too (#228).
    ``changed``: each card with its asking price before. Gives back what went wrong, one line per card, each saying the
    eBay price is still the old one; nothing comes back when all went through or nothing was on eBay. updateOffer
    replaces the whole offer, so the live offer is sent back whole, with only its price changed."""
    moved = [
        (card, old)
        for card, old in changed
        if card.status == CardStatus.LISTED and card.ebay_item_id and card.listed_price_cents not in (None, old)
    ]
    if not moved or ebay is None or ebay_account.connection(session, ebay) is None:
        return []
    problems: list[str] = []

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
            offer = {key: value for key, value in live.items() if key not in READ_ONLY_OFFER_FIELDS}
            offer["pricingSummary"] = {
                **(live.get("pricingSummary") or {}),
                "price": {"currency": "USD", "value": fmt(price).replace(",", "")},
            }
            ebay.update_offer(token, live["offerId"], offer)
        except EbayError as refused:
            still_old(card, old, str(refused))
            continue
        audit.log(session, user, "card.ebay_price", "card", card.id, f"{card.serial} at {dollars(price)} on eBay")
    session.flush()
    return problems


def _save_listing(session: Session, card: Card, listing_id: str, price_cents: int, offer_id: str) -> bool:
    """Note the live listing on the card. eBay can be slow, so the card may have left meanwhile (sold at the booth, or
    put in a Whatnot show): it must not come back as Listed, and goes on "Still live on eBay". Says whether it did."""
    session.refresh(card)
    status = card.status
    on_show = on_open_whatnot_show(session, card)
    left = on_show or status not in (CardStatus.HOLD, CardStatus.LISTED)
    _mark_listed(session, card, listing_id, price_cents, offer_id)
    if left:
        card_leaving(session, [card], Channel.WHATNOT if on_show else card.sold_channel or Channel.NONE)
        if not on_show:  # one on a show stays Listed, as any listed card there does
            card.status = status
    return left


def _left_words(card: Card) -> str:
    return (
        f"{card.serial} left while eBay was putting it up, so its listing is live for a card you may not have. "
        'It is on the "Still live on eBay" list: end it now.'
    )


def _mark_listed(session: Session, card: Card, listing_id: str, price_cents: int, offer_id: str = "") -> None:
    """``offer_id`` is empty for a listing made on eBay by hand, which CARDLOT can't end."""
    card.status = CardStatus.LISTED
    card.ebay_item_id = listing_id
    card.ebay_offer_id = offer_id
    card.listed_price_cents = price_cents
    card.listed_date = business.today(session)


def offer_details(
    connected: EbayConnection, card: Card, price_cents: int, shipping_policy_id: str = ""
) -> dict[str, Any]:
    return {
        "sku": card.serial,
        "marketplaceId": MARKETPLACE,
        "format": "FIXED_PRICE",
        "availableQuantity": 1,
        "categoryId": category_of(card).id,
        "listingDuration": "GTC",
        "listingPolicies": {
            "paymentPolicyId": connected.payment_policy_id,
            "returnPolicyId": connected.return_policy_id,
            "fulfillmentPolicyId": shipping_policy_id or connected.fulfillment_policy_id,
        },
        "merchantLocationKey": connected.location_key,
        "pricingSummary": {"price": {"currency": "USD", "value": fmt(price_cents).replace(",", "")}},
    }


def item_details(card: Card, condition: Condition, image_urls: list[str], text: str) -> dict[str, Any]:
    """``text``: what stands under the title (ebay_listing_text.py)."""
    title = listing_title(card.description)
    if is_sealed(card) and text == ebay_listing_text.STARTING_TEXT:
        text = ebay_listing_text.STARTING_TEXT_SEALED
    return {
        "availability": {"shipToLocationAvailability": {"quantity": 1}},
        **_condition(card, condition),
        "product": {
            "title": title,
            "description": ebay_listing_text.description(title, text),
            "aspects": item_specifics(card),
            "imageUrls": image_urls,
        },
    }


def _condition(card: Card, condition: Condition) -> dict[str, Any]:
    if is_sealed(card):
        return {"condition": "NEW"}
    facts = listing_facts(card)
    return {
        # In the card categories eBay reads these two as Graded and Ungraded.
        "condition": "LIKE_NEW" if facts.grade else "USED_VERY_GOOD",
        "conditionDescriptors": _condition_descriptors(card, facts.grade, facts.cert_number, condition),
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


def _specifics(card: Card, facts: ListingFacts) -> dict[str, list[str]]:
    said = vars(facts) | {"sport": card.sport.strip(), "language": card.language.strip()}
    found = details_for(card, lambda field: said[field])
    if not is_sealed(card):
        found |= {
            "Features": "Rookie" if facts.is_rookie else "",
            "Autographed": "Yes" if facts.is_autographed else "",
            "Graded": "Yes" if facts.grade else "No",
        }
    return {name: [value] for name, value in found.items() if value}


def _condition_descriptors(
    card: Card, grade: Grade | None, cert_number: str, condition: Condition
) -> list[dict[str, Any]]:
    if grade is None:
        ids = GAME_CONDITION_IDS if card.kind == CardKind.GAME else CONDITION_IDS
        return [{"name": CARD_CONDITION_DESCRIPTOR, "values": [ids[condition]]}]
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
    if card.status not in (CardStatus.HOLD, CardStatus.LISTED):
        raise BookkeepingError(f"Card {card.serial} is {card.status.value}; only a Hold or Listed card can be listed.")
    if card.ebay_order_id:
        raise BookkeepingError(f"{card.serial} already sold on eBay and waits for the payout.")
    if card.status == CardStatus.LISTED and card.ebay_item_id:
        raise BookkeepingError(f"Card {card.serial} already has its listing.")
    start_transaction(session)  # so that two people can't give two cards one listing (#474)
    other = session.scalars(select(Card).where(Card.ebay_item_id == found.group(1), Card.id != card.id)).first()
    if other is not None:
        raise BookkeepingError(f"That listing is already on {other.serial}. Check the link.")
    _mark_listed(session, card, found.group(1), price_cents)
    audit.log(
        session,
        user,
        "card.list_ebay",
        "card",
        card.id,
        f"{card.serial} at {dollars(price_cents)}, by hand, item {found.group(1)}",
    )
    session.flush()
    return card
