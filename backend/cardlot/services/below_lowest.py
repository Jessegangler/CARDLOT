"""The lowest price of a card, and "asks" (#583): someone who may not go below it asks someone who may for a yes.

A yes sells nothing. It only lets the one who asked save the sale again: this card, for the price they asked for or
more, once. It is void as soon as the card's lowest price changes or anyone sells the card. Nobody answers themselves.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NeedsYes, NotFound, PermissionDenied
from ..models import BelowLowestRequest, Card, CardStatus, RequestState, User, utcnow
from ..money import dollars
from ..permissions import Permission, may, require
from . import notifications
from .cards import SELLABLE_STATUSES, load_card


def check_sale(session: Session, user: User | None, card: Card, price_cents: int) -> None:
    """Before a card is sold for this price. A yes that is needed for it is used up."""
    if request := check_price(session, user, card, price_cents):
        request.state = RequestState.USED
        _log(session, user, "used", request)


def check_price(session: Session, user: User | None, card: Card, price_cents: int) -> BelowLowestRequest | None:
    """Refuse a price below the lowest one, unless they may go below it. Gives back the yes that they need for it."""
    if not _is_below(card, price_cents) or may(user, Permission.SELL_BELOW_LOWEST):
        return None
    require(user, f"sell {card.serial} below its lowest price", Permission.ASK_BELOW_LOWEST)
    request = _open_request(session, user, card)
    if request is None or price_cents < request.price_cents:
        raise NeedsYes(
            f"This is below its lowest price: {card.serial}. Someone who may sell below it has to say yes first.",
            {"card_id": card.id, "price_cents": price_cents},
        )
    if request.state == RequestState.WAITING:
        raise PermissionDenied(f"You asked to sell {card.serial} below its lowest price. It waits for a yes.")
    return request


def ask(session: Session, user: User, card_id: int, price_cents: int) -> BelowLowestRequest:
    """Asking for the same or a higher price again changes nothing. A lower one takes the place of what was asked."""
    require(user, "ask to sell below the lowest price", Permission.ASK_BELOW_LOWEST)
    card = load_card(session, card_id)
    if not _can_be_sold(card):
        raise BookkeepingError(f"{card.serial} is {card.status.value} and cannot be sold.")
    if not _is_below(card, price_cents):
        raise BookkeepingError(f"This isn't below the lowest price of {card.serial}, so you can sell it.")
    before = _open_request(session, user, card)
    if before and price_cents >= before.price_cents:
        return before
    if before:
        before.state = RequestState.REPLACED
    request = BelowLowestRequest(
        card=card, price_cents=price_cents, lowest_price_cents=card.lowest_price_cents, asked_by=user
    )
    session.add(request)
    session.flush()
    _log(session, user, "ask", request)
    notifications.below_lowest_asked(session, _name(user), card.serial)
    return request


def waiting(session: Session, user: User) -> list[BelowLowestRequest]:
    """What this person can say yes or no to, oldest first."""
    if not may(user, Permission.SELL_BELOW_LOWEST):
        return []
    rows = select(BelowLowestRequest).where(
        BelowLowestRequest.state == RequestState.WAITING, BelowLowestRequest.asked_by_id != user.id
    )
    return [each for each in session.scalars(rows.order_by(BelowLowestRequest.id)) if _still_counts(each)]


def answer(session: Session, user: User, request_id: int, is_yes: bool) -> None:
    require(user, "answer this", Permission.SELL_BELOW_LOWEST)
    request = session.get(BelowLowestRequest, request_id)
    if request is None:
        raise NotFound("This question isn't in CARDLOT any more. Nothing was changed. Load this page again.")
    if request.asked_by_id == user.id:
        raise PermissionDenied("You asked this yourself, so someone else has to answer it.")
    if request.state != RequestState.WAITING:
        raise BookkeepingError("This was answered already, asked again with another price, or the card was sold.")
    if is_yes and not _still_counts(request):
        raise BookkeepingError(
            f"{request.card.serial} was sold or changed since this was asked, so there is nothing to say yes to."
        )
    request.state = RequestState.YES if is_yes else RequestState.NO
    request.answered_by_id, request.answered_at = user.id, utcnow()
    _log(session, user, "yes" if is_yes else "no", request)
    notifications.below_lowest_answered(session, request.asked_by, request.card.serial, is_yes)


def _is_below(card: Card, price_cents: int) -> bool:
    return card.lowest_price_cents is not None and price_cents < card.lowest_price_cents


def _can_be_sold(card: Card) -> bool:
    return card.status in SELLABLE_STATUSES or card.status == CardStatus.WITH_SELLER


def _still_counts(request: BelowLowestRequest) -> bool:
    return request.card.lowest_price_cents == request.lowest_price_cents and _can_be_sold(request.card)


def _open_request(session: Session, user: User, card: Card) -> BelowLowestRequest | None:
    """The one they asked last for this card, while it waits or has a yes."""
    rows = select(BelowLowestRequest).where(
        BelowLowestRequest.card_id == card.id,
        BelowLowestRequest.asked_by_id == user.id,
        BelowLowestRequest.state.in_(RequestState.still_open()),
        BelowLowestRequest.lowest_price_cents == card.lowest_price_cents,
    )
    return session.scalars(rows.order_by(BelowLowestRequest.id.desc())).first()


def _name(user: User) -> str:
    return user.display_name or user.username


def _log(session: Session, user: User, what: str, request: BelowLowestRequest) -> None:
    detail = (
        f"{request.card.serial} for {dollars(request.price_cents)}, lowest price "
        f"{dollars(request.lowest_price_cents)}, asked by {_name(request.asked_by)}"
    )
    audit.log(session, user, f"below_lowest.{what}", "card", request.card_id, detail)
