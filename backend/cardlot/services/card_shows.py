"""The open card show, kept on the server so any device can pick it up (#220, flowchart B1 C and B4 B).

A buy is booked at once, paid from show cash. A sale is only logged; closing the show books every sale and the cash
count in one entry (``sales.record_show_sales``). Every show, sale and buy has an id made on the device, so the same
one sent twice counts once.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import Card, CardShow, CardShowBuy, CardShowSale, CardShowSaleLine, JournalEntry, User, utcnow
from . import sales
from .accounts import PaymentMethod
from .cards import load_sellable_card
from .ledger import require_writer
from .purchases import NewCard, Payment, record_purchase


@dataclass(frozen=True)
class SaleToLog:
    client_id: str
    payment_method: PaymentMethod
    cards: list[sales.SoldCard]


@dataclass(frozen=True)
class BookedBuy:
    """A buy an older CARDLOT booked while the show was only kept in the browser."""

    client_id: str
    vendor: str
    description: str
    price_cents: int
    entry_id: int
    card_id: int | None


def open_shows(session: Session) -> list[CardShow]:
    return list(session.scalars(select(CardShow).where(CardShow.closed_at.is_(None)).order_by(CardShow.id)))


def load_show(session: Session, show_id: int) -> CardShow:
    show = session.get(CardShow, show_id)
    if show is None:
        raise NotFound(f"Card show {show_id} does not exist.")
    return show


def open_show(
    session: Session,
    user: User | None,
    *,
    client_id: str,
    name: str,
    show_date: date,
    start_cash_cents: int,
    logged: list[SaleToLog] | None = None,
    booked: list[BookedBuy] | None = None,
) -> CardShow:
    """``logged`` and ``booked`` bring along a show that was open in a browser before shows were kept here."""
    require_writer(user, "open card shows")
    known = session.scalars(select(CardShow).where(CardShow.client_id == client_id)).first()
    if known:
        return known
    if not name.strip():
        raise BookkeepingError("Give the show a name.")
    if start_cash_cents < 0:
        raise BookkeepingError("The cash in the box can't be negative.")
    for other in open_shows(session):
        raise BookkeepingError(f"'{other.name}' is still open. Close it first.")
    show = CardShow(client_id=client_id, name=name.strip(), show_date=show_date, start_cash_cents=start_cash_cents)
    session.add(show)
    session.flush()
    for sale in logged or []:
        _keep_logged_sale(session, show, sale)
    for buy in booked or []:
        _keep_booked_buy(session, show, buy)
    audit.log(session, user, "card_show.open", "card_show", show.id, show.name)
    session.flush()
    session.refresh(show)
    return show


def log_sale(session: Session, user: User | None, show: CardShow, sale: SaleToLog) -> None:
    """Only a note until the show is closed. Every card is checked now, while the buyer is still at the table."""
    require_writer(user, "log show sales")
    if session.scalars(select(CardShowSale).where(CardShowSale.client_id == sale.client_id)).first():
        return
    _require_open(show)
    if not sale.cards:
        raise BookkeepingError("Add at least one card to the sale.")
    if sale.payment_method not in sales.SALE_PAYMENT_METHODS:
        raise BookkeepingError(f"A sale can't be paid with {sale.payment_method.value}.")
    taken = [line.card_id for each in show.sales for line in each.lines]
    lines = []
    for sold in sale.cards:
        card = load_sellable_card(session, sold.card_id)
        if sold.price_cents <= 0:
            raise BookkeepingError(f"{card.serial} needs a price.")
        if taken.count(card.id) >= card.group_count:
            raise BookkeepingError(f"{card.serial} is already sold at this show.")
        taken.append(card.id)
        lines.append(CardShowSaleLine(card_id=card.id, description=card.description, price_cents=sold.price_cents))
    show.sales.append(CardShowSale(client_id=sale.client_id, payment_method=sale.payment_method.value, lines=lines))
    session.flush()


def remove_sale(session: Session, user: User | None, show: CardShow, client_id: str) -> None:
    require_writer(user, "remove show sales")
    _require_open(show)
    sale = next((each for each in show.sales if each.client_id == client_id), None)
    if sale is None:
        return  # Already removed, maybe on another device.
    if sale.entry_id is not None:
        raise BookkeepingError("This sale is already in the books. Undo its entry instead.")
    session.delete(sale)
    session.flush()
    session.expire(show, ["sales"])


def buy(
    session: Session,
    user: User | None,
    show: CardShow,
    *,
    client_id: str,
    vendor: str,
    description: str,
    price_cents: int,
    lot: str = "",
) -> None:
    """One card bought with show cash, booked at once as a draft."""
    if session.scalars(select(CardShowBuy).where(CardShowBuy.client_id == client_id)).first():
        return
    _require_open(show)
    if not vendor.strip() or not description.strip() or price_cents <= 0:
        raise BookkeepingError("A buy needs the vendor, the card and the price.")
    bought = record_purchase(
        session,
        user,
        entry_date=show.show_date,
        reference=f"Bought at {show.name} from {vendor.strip()}",
        cards=[NewCard(description.strip(), price_cents)],
        cards_total_cents=price_cents,
        payment=Payment(PaymentMethod.SHOW_CASH),
        lot=lot.strip(),
    )
    row = CardShowBuy(
        client_id=client_id,
        vendor=vendor.strip(),
        description=description.strip(),
        price_cents=price_cents,
        payment_method=PaymentMethod.SHOW_CASH.value,
        card=bought.cards[0],
        entry=bought.entry,
    )
    show.buys.append(row)
    session.flush()


def standing_buys(show: CardShow) -> list[CardShowBuy]:
    """The buys whose entry wasn't reversed."""
    return [each for each in show.buys if each.entry.reversed_by_entry_id is None]


def tax_cents(line: CardShowSaleLine) -> int:
    return sales.michigan_sales_tax_cents(line.price_cents, sales.MICHIGAN)


def expected_cash_cents(show: CardShow) -> int:
    """What should be in the box: the start, plus cash sales with their tax, minus cash buys."""
    cash = PaymentMethod.SHOW_CASH.value
    taken = [line.price_cents + tax_cents(line) for s in show.sales if s.payment_method == cash for line in s.lines]
    spent = [each.price_cents for each in standing_buys(show) if each.payment_method == cash]
    return show.start_cash_cents + sum(taken) - sum(spent)


def close(session: Session, user: User | None, show: CardShow, counted_cash_cents: int) -> JournalEntry | None:
    """Book the sales and the cash count as one draft, or only the count when nothing was sold. Once."""
    require_writer(user, "close card shows")
    _require_open(show)
    if counted_cash_cents < 0:
        raise BookkeepingError("The cash counted can't be negative.")
    to_book = [
        sales.ShowSale(line.card_id, line.price_cents, PaymentMethod(sale.payment_method))
        for sale in show.sales
        if sale.entry_id is None
        for line in sale.lines
    ]
    if any(sale.card_id is None for sale in to_book):
        raise BookkeepingError("A card in this show's sales is no longer in CARDLOT. Remove that sale first.")
    count = {
        "show_date": show.show_date,
        "reference": f"Show: {show.name}",
        "expected_cash_cents": expected_cash_cents(show),
        "counted_cash_cents": counted_cash_cents,
    }
    if to_book:
        entry = sales.record_show_sales(session, user, sales=to_book, **count)
    else:
        entry = sales.record_show_cash_count(session, user, **count)
    show.entry_id = entry.id if entry else None
    show.counted_cash_cents, show.closed_at = counted_cash_cents, utcnow()
    audit.log(session, user, "card_show.close", "card_show", show.id, f"{show.name}, {len(show.sales)} sales")
    return entry


def _keep_logged_sale(session: Session, show: CardShow, sale: SaleToLog) -> None:
    """Not checked again: a card that can't be sold any more must not lose the rest of the show. Closing the show
    names it, and its sale can be removed."""
    lines = []
    for sold in sale.cards:
        card = session.get(Card, sold.card_id)
        title = card.description if card else "A card that is no longer in CARDLOT"
        lines.append(
            CardShowSaleLine(card_id=card.id if card else None, description=title, price_cents=sold.price_cents)
        )
    show.sales.append(CardShowSale(client_id=sale.client_id, payment_method=sale.payment_method.value, lines=lines))


def _keep_booked_buy(session: Session, show: CardShow, buy: BookedBuy) -> None:
    """A buy whose draft was deleted since is left out, as it is for a buy made here."""
    if session.get(JournalEntry, buy.entry_id) is None:
        return
    card = session.get(Card, buy.card_id) if buy.card_id is not None else None
    session.add(
        CardShowBuy(
            show_id=show.id,
            client_id=buy.client_id,
            vendor=buy.vendor.strip(),
            description=buy.description,
            price_cents=buy.price_cents,
            payment_method=PaymentMethod.SHOW_CASH.value,
            card_id=card.id if card else None,
            entry_id=buy.entry_id,
        )
    )


def _require_open(show: CardShow) -> None:
    if show.closed_at is not None:
        raise BookkeepingError(f"'{show.name}' is already closed.")
