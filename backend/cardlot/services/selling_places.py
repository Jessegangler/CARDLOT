"""The business's own places to sell, beside eBay, Whatnot, direct and in person (#493): Facebook, its own website, COMC
or a counter in a shop. Every sale there is typed in, and its money lands in the account the place pays into, after its
fee. A place is taken off the list, never deleted, so past sales keep their place."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import ColumnElement, String, or_, select, type_coerce, update
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import OWN_PLACE, Card, Channel, Sale, SellingPlace, User
from ..permissions import Permission, require
from . import accounts as acct
from . import payment_fees
from .payment_fees import UsualFee

NAME_LENGTH = SellingPlace.name.type.length
OUR_CHANNELS = (Channel.DIRECT, Channel.IN_PERSON)
TAKEN_NAMES = {"ebay", "whatnot", "direct", "in person", "trade", "consignment", "card show inventory"}


@dataclass(frozen=True)
class PlaceDetails:
    name: str
    payment_method: acct.PaymentMethod  # the account it pays into
    collects_tax: bool  # it collects the sales tax and sends it to the state, as eBay does
    fee: UsualFee = UsualFee()


def places(session: Session) -> list[SellingPlace]:
    """Every place there ever was, the ones in use first."""
    return list(session.scalars(select(SellingPlace).order_by(SellingPlace.hidden_at.is_not(None), SellingPlace.id)))


def names(session: Session) -> dict[str, str]:
    """Each place's name by its channel, as a sale saves it: "place:3"."""
    return {place.channel.value: place.name for place in places(session)}


def usual_fee(place: SellingPlace) -> UsualFee:
    return UsualFee(place.fee_percent, place.fee_fixed_cents)


def sold_at(session: Session, channel: str) -> str:
    return f"sold at {names(session).get(channel, 'one of your own places')}"


def in_use(session: Session, place_id: int) -> SellingPlace:
    place = session.get(SellingPlace, place_id)
    if place is None or place.hidden_at:
        raise BookkeepingError("That place to sell isn't on your list. Refresh the page and pick it again.")
    return place


def is_own_sale(channel: Channel) -> bool:
    """We took the sale and its money ourselves, so it can be refunded here. eBay's and Whatnot's come with payouts."""
    return channel in OUR_CHANNELS or channel.place_id is not None


def own_sales() -> ColumnElement[bool]:
    """``is_own_sale``, to pick sales with."""
    return or_(Sale.channel.in_(OUR_CHANNELS), _at_a_place())


def sales_we_tax() -> ColumnElement[bool]:
    """The sales whose sales tax is ours to collect."""
    return or_(Sale.channel.in_(OUR_CHANNELS), _at_a_place() & Sale.place_collects_tax.is_(False))


def do_we_tax(sale: Sale) -> bool:
    """``sales_we_tax``, for one sale."""
    return is_own_sale(sale.channel) and not sale.place_collects_tax


def _at_a_place() -> ColumnElement[bool]:
    return type_coerce(Sale.channel, String).startswith(OWN_PLACE)


def keeps_fee(sale: Sale) -> bool:
    return sale.channel.place_id is not None or acct.keeps_fee(acct.PaymentMethod(sale.payment_method))


def fee_account(sale: Sale) -> str:
    """Where the fee of a sale that ``keeps_fee`` is booked. A place's own fee is no fee of PayPal's, also when it pays
    into PayPal."""
    if sale.channel.place_id is not None:
        return acct.MERCHANT_FEES
    return acct.fee_account(acct.PaymentMethod(sale.payment_method))


def add(session: Session, user: User | None, details: PlaceDetails) -> SellingPlace:
    require(user, "add a place to sell", Permission.BUSINESS)
    place = SellingPlace()
    _fill(session, place, details)
    session.add(place)
    session.flush()
    _log(session, user, place, "added")
    return place


def change(session: Session, user: User | None, place_id: int, details: PlaceDetails) -> SellingPlace:
    """For sales from now on: each past sale keeps its fee, its tax and the account it was paid into."""
    require(user, "change a place to sell", Permission.BUSINESS)
    place = _load(session, place_id)
    old_name = place.name
    _fill(session, place, details)
    if place.name != old_name:  # the cards meant for it are still meant for it
        session.execute(update(Card).where(Card.assigned_to == old_name).values(assigned_to=place.name))
    session.flush()
    _log(session, user, place, "changed")
    return place


def show(session: Session, user: User | None, place_id: int, *, on: bool) -> SellingPlace:
    require(user, "change a place to sell", Permission.BUSINESS)
    place = _load(session, place_id)
    if on != (place.hidden_at is None):
        place.hidden_at = None if on else datetime.now(UTC)
        _log(session, user, place, "back on the list" if on else "taken off the list")
    return place


def _load(session: Session, place_id: int) -> SellingPlace:
    place = session.get(SellingPlace, place_id)
    if place is None:
        raise NotFound("There is no such place to sell.")
    return place


def _fill(session: Session, place: SellingPlace, details: PlaceDetails) -> None:
    name = " ".join(details.name.split())
    if not 0 < len(name) <= NAME_LENGTH:
        raise BookkeepingError(f"Give the place a name of at most {NAME_LENGTH} letters.")
    others = {each.name.lower() for each in places(session) if each is not place}
    if name.lower() in TAKEN_NAMES | others:
        raise BookkeepingError(f"There is a {name} already. Two places with one name can't be told apart in reports.")
    if not acct.can_be_paid_into(session, details.payment_method):
        raise BookkeepingError("Pick the account it pays into. That can't be a credit card or an owner's own money.")
    fee = payment_fees.checked(details.fee, name)
    place.name, place.payment_method, place.collects_tax = name, details.payment_method.value, details.collects_tax
    place.fee_percent, place.fee_fixed_cents = fee.percent, fee.fixed_cents


def _log(session: Session, user: User | None, place: SellingPlace, what: str) -> None:
    pays_into = acct.payment_name(session, acct.PaymentMethod(place.payment_method))
    tax = "it collects the sales tax" if place.collects_tax else "we collect the sales tax"
    said = f"{place.name} {what}: {payment_fees.words(usual_fee(place))}, pays into {pays_into}, {tax}"
    audit.log(session, user, "selling_place.save", "selling_place", place.id, said)
