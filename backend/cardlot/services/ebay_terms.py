"""How a card sells on eBay (#477): at a fixed price, with or without offers, or in an auction, now or from a time the
person picks.

The limits are eBay's own: https://www.ebay.com/help/selling/listings/selling-auctions?id=4110 for auctions, and the
Inventory API's createOffer for the rest. CARDLOT never suggests a price, and never looks at what is bid (#265).

Only a listing that isn't simply for sale at a fixed price gets an ``EbayListing``. The card's own listed price is then
the fixed price, or what the auction starts at.
"""

from __future__ import annotations

import enum
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import us_time
from ..errors import BookkeepingError, Figures
from ..models import BusinessChoice, Card, CardStatus, EbayListing, User, as_utc, utcnow
from ..money import dollars, fmt, to_cents
from . import business, business_choices

LOWEST_PRICE_CENTS = 99
AUCTION_DAYS = (1, 3, 5, 7, 10)
USUAL_DAYS = 7
BUY_NOW_ABOVE_START_PERCENT = 30
# Time to send the photos first: eBay wants the start to be in the future when the listing is made.
SOONEST_START = timedelta(minutes=5)
LATEST_START = timedelta(days=21)
EBAY_TIME = "%Y-%m-%dT%H:%M:%S.000Z"
# Fields eBay answers with that an offer sent back must not carry.
READ_ONLY_OFFER_FIELDS = ("offerId", "status", "statusReason", "listing")
USUAL_WAY = "ebay_usual_way"


class Kind(enum.StrEnum):
    """A listing with several different cards (ebay_several.py)."""

    LOT = "lot"
    CHOICES = "choices"


class SellAs(enum.StrEnum):
    FIXED_PRICE = "fixed_price"
    AUCTION = "auction"


# eBay's ``format`` of an offer. It can't be changed once the offer is made.
FORMATS = {SellAs.FIXED_PRICE: "FIXED_PRICE", SellAs.AUCTION: "AUCTION"}


@dataclass(frozen=True)
class Terms:
    price_cents: int  # an auction starts at it
    sell_as: SellAs = SellAs.FIXED_PRICE
    takes_offers: bool = False
    lowest_offer_cents: int | None = None  # eBay turns down anything below it by itself
    days: int = USUAL_DAYS  # only for an auction
    reserve_cents: int | None = None
    buy_now_cents: int | None = None
    starts_at: datetime | None = None  # None: now
    quantity: int = 1  # of a group, each at ``price_cents``

    @property
    def is_auction(self) -> bool:
        return self.sell_as == SellAs.AUCTION


def check(terms: Terms) -> None:
    """Refuses what eBay would refuse, in words that say what to change."""
    if terms.price_cents < LOWEST_PRICE_CENTS:
        raise BookkeepingError(f"eBay's lowest price is {dollars(LOWEST_PRICE_CENTS)}.", Figures.TYPED)
    if terms.is_auction:
        _check_auction(terms)
    else:
        _check_fixed_price(terms)
    if terms.starts_at is not None:
        wait = as_utc(terms.starts_at) - utcnow()
        if wait < SOONEST_START:
            raise BookkeepingError("Pick a start at least 5 minutes from now, or start it now.")
        if wait > LATEST_START:
            raise BookkeepingError("eBay takes a start up to 3 weeks ahead. Pick an earlier day.")


def check_quantity(terms: Terms, serial: str, here: int) -> None:
    if not 1 <= terms.quantity <= here:
        raise BookkeepingError(f"Put up 1 to {here} of {serial}: that is how many are here.")
    if terms.is_auction and terms.quantity > 1:
        raise BookkeepingError("An auction on eBay sells one card. Use a fixed price for several.")


def _check_fixed_price(terms: Terms) -> None:
    if terms.reserve_cents is not None or terms.buy_now_cents is not None:
        raise BookkeepingError("Only an auction has a reserve or a Buy It Now price.")
    if terms.lowest_offer_cents is None:
        return
    if not terms.takes_offers:
        raise BookkeepingError("Turn on offers first, or leave the lowest offer empty.")
    if not 0 < terms.lowest_offer_cents < terms.price_cents:
        raise BookkeepingError("The lowest offer has to be less than the price.")


def _check_auction(terms: Terms) -> None:
    if terms.takes_offers or terms.lowest_offer_cents is not None:
        raise BookkeepingError("Offers go with a fixed price, not with an auction.")
    if terms.days not in AUCTION_DAYS:
        raise BookkeepingError("An auction on eBay runs 1, 3, 5, 7 or 10 days.")
    if terms.reserve_cents is not None and terms.reserve_cents <= terms.price_cents:
        raise BookkeepingError("The reserve has to be more than the starting price.")
    if terms.buy_now_cents is None:
        return
    if terms.buy_now_cents * 100 < terms.price_cents * (100 + BUY_NOW_ABOVE_START_PERCENT):
        raise BookkeepingError(
            f"eBay wants the Buy It Now price at least {BUY_NOW_ABOVE_START_PERCENT}% above the starting price."
        )
    if terms.reserve_cents is not None and terms.buy_now_cents < terms.reserve_cents:
        raise BookkeepingError("The Buy It Now price can't be less than the reserve.")


# What eBay gets, and what it gives back


def offer_fields(terms: Terms) -> dict[str, Any]:
    """The part of an offer that says how it sells. The offer's listing policies also get ``offer_policy``."""
    fields: dict[str, Any] = {
        "format": FORMATS[terms.sell_as],
        "availableQuantity": terms.quantity,
        "listingDuration": f"DAYS_{terms.days}" if terms.is_auction else "GTC",
        "pricingSummary": _auction_prices(terms) if terms.is_auction else {"price": amount(terms.price_cents)},
    }
    if terms.starts_at is not None:
        fields["listingStartDate"] = as_utc(terms.starts_at).astimezone(UTC).strftime(EBAY_TIME)
    return fields


def _auction_prices(terms: Terms) -> dict[str, Any]:
    prices = {"auctionStartPrice": amount(terms.price_cents)}
    if terms.reserve_cents is not None:
        prices["auctionReservePrice"] = amount(terms.reserve_cents)
    if terms.buy_now_cents is not None:
        prices["price"] = amount(terms.buy_now_cents)
    return prices


def offer_policy(terms: Terms) -> dict[str, Any]:
    if not terms.takes_offers:
        return {}
    policy: dict[str, Any] = {"bestOfferEnabled": True}
    if terms.lowest_offer_cents is not None:
        policy["autoDeclinePrice"] = amount(terms.lowest_offer_cents)
    return {"bestOfferTerms": policy}


def amount(cents: int) -> dict[str, str]:
    return {"currency": "USD", "value": fmt(cents).replace(",", "")}


def is_auction_offer(offer: dict[str, Any]) -> bool:
    """eBay gives an auction that nobody won the duration GTC and sells it at a fixed price from then on (createOffer,
    ``listingDuration``). It doesn't say whether the format changes too."""
    return offer.get("format") == FORMATS[SellAs.AUCTION] and offer.get("listingDuration") != "GTC"


def is_to_come(start: str | None) -> bool:
    """Whether a start that eBay gives is far enough ahead to publish the offer before it."""
    return bool(start) and datetime.fromisoformat(start.replace("Z", "+00:00")) - utcnow() > SOONEST_START


def sold_count(offer: dict[str, Any]) -> int:
    return int((offer.get("listing") or {}).get("soldQuantity") or 0)


def price_of(offer: dict[str, Any]) -> int:
    """The price in cents of an offer as eBay has it: what an auction starts at, or the fixed price."""
    prices = offer["pricingSummary"]
    starts_at_it = is_auction_offer(offer) or "price" not in prices
    return to_cents((prices["auctionStartPrice"] if starts_at_it else prices["price"])["value"])


# What CARDLOT keeps


def keep(
    session: Session,
    listing_id: str,
    offer: dict[str, Any],
    *,
    is_new: bool,
    is_group: bool,
    kind: str = "",
    group_key: str = "",
) -> None:
    """Remember how this listing sells, from its offer. ``is_group``: of several of the same card. ``is_new``: it
    went up just now, or will at its start. For one that was live already, nobody knows when its auction ends."""
    is_auction = is_auction_offer(offer)
    best_offer = (offer.get("listingPolicies") or {}).get("bestOfferTerms") or {}
    takes_offers = bool(best_offer.get("bestOfferEnabled"))
    start = offer.get("listingStartDate")
    starts_at = datetime.fromisoformat(start.replace("Z", "+00:00")) if start else None
    row = of_item(session, listing_id)
    if row is None:
        if not (is_auction or takes_offers or starts_at or is_group or kind):
            return
        row = EbayListing(ebay_item_id=listing_id, sold_seen=0)
        session.add(row)
    row.is_auction, row.takes_offers, row.starts_at, row.ends_at = is_auction, takes_offers, starts_at, None
    row.kind, row.group_key = kind or row.kind or "", group_key or row.group_key or ""
    row.sold_seen = row.sold_seen if is_new else sold_count(offer)
    row.quantity = offer.get("availableQuantity", 1) + row.sold_seen
    if is_auction and (is_new or starts_at):
        days = int(str(offer["listingDuration"]).removeprefix("DAYS_"))
        row.ends_at = (starts_at or utcnow()) + timedelta(days=days)
    session.flush()


def to_send_back(offer: dict[str, Any]) -> dict[str, Any]:
    """updateOffer replaces the whole offer, so everything eBay has of it goes back."""
    return {key: value for key, value in offer.items() if key not in READ_ONLY_OFFER_FIELDS}


def for_sale(row: EbayListing) -> int:
    """How many of it eBay may still sell, as far as CARDLOT has heard."""
    return max(row.quantity - row.sold_seen, 0)


def of_item(session: Session, listing_id: str) -> EbayListing | None:
    return session.scalars(select(EbayListing).where(EbayListing.ebay_item_id == listing_id)).first()


def auction_cards(session: Session) -> set[int]:
    """Cards in an auction now: what it starts at says nothing about what we ask for the card."""
    query = select(Card.id).join(EbayListing, EbayListing.ebay_item_id == Card.ebay_item_id)
    return set(session.scalars(query.where(Card.status == CardStatus.LISTED, EbayListing.is_auction)))


def own_price_in(session: Session, card: Card) -> str:
    """ "an auction" or "a lot": its listing has a price of its own, which a new asking price never changes. Or ""."""
    row = of_item(session, card.ebay_item_id) if card.ebay_item_id else None
    if row is None:
        return ""
    return "a lot" if row.kind == Kind.LOT else "an auction" if row.is_auction else ""


def words_by_card(session: Session, card_ids: Iterable[int]) -> dict[int, str]:
    """ "Auction, ends Sunday 8:00 PM" for each of these cards that is Listed and isn't simply at a fixed price."""
    query = (
        select(Card.id, EbayListing)
        .join(EbayListing, EbayListing.ebay_item_id == Card.ebay_item_id)
        .where(Card.id.in_(list(card_ids)), Card.status == CardStatus.LISTED)
    )
    found = session.execute(query).all()
    zone = business.clock(session) if found else 0
    return {card_id: words(row, zone) for card_id, row in found}


def words(row: EbayListing, zone: int) -> str:
    now = utcnow()
    parts = ["Auction" if row.is_auction else "Takes offers" if row.takes_offers else "Fixed price"]
    if row.kind:
        parts.insert(0, "In a lot" if row.kind == Kind.LOT else "Pick your card")
    if row.quantity > 1:
        parts.append(f"{for_sale(row)} for sale")
    if row.starts_at is not None and as_utc(row.starts_at) > now:
        parts.append(f"starts {_when(row.starts_at, zone, now)}")
    elif row.ends_at is not None:
        ends = as_utc(row.ends_at)
        parts.append(f"ends {_when(ends, zone, now)}" if ends > now else "over")
    if (row.kind or row.quantity > 1) and "Fixed price" in parts:
        parts.remove("Fixed price")  # the usual way, so it needs no words next to others
    return ", ".join(parts)


def _when(moment: datetime, zone: int, now: datetime) -> str:
    """ "Sunday 8:00 PM", or "January 17, 8:00 PM" when that weekday could mean two days."""
    here, today = us_time.local(zone, as_utc(moment)), us_time.local(zone, now).date()
    clock = here.strftime("%I:%M %p").lstrip("0")
    if here.date() - today < timedelta(days=7):
        return f"{here:%A} {clock}"
    return f"{here:%B} {here.day}, {clock}"


# The usual way for the business


def usual_way(session: Session) -> dict[str, Any]:
    """What the listing form starts with: ``{sell_as, takes_offers, days}``."""
    row = session.get(BusinessChoice, USUAL_WAY)
    return row.value if row else {"sell_as": SellAs.FIXED_PRICE.value, "takes_offers": False, "days": USUAL_DAYS}


def save_usual_way(session: Session, user: User, terms: Terms) -> None:
    way = {"sell_as": terms.sell_as.value, "takes_offers": terms.takes_offers, "days": terms.days}
    if way == usual_way(session):
        return
    said = f"auction, {terms.days} days" if terms.is_auction else "fixed price"
    business_choices.save(
        session, user, USUAL_WAY, way, f"usual way to sell on eBay: {said}{', with offers' * terms.takes_offers}"
    )
