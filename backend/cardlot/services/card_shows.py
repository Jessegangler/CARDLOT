"""The open card show, kept on the server so any device can pick it up (#220, flowchart B1 C and B4 B).

Each buy and each sale gets its entry at once, as a draft, whoever is signed in: the cards leave or enter the inventory,
but the books wait for one OK after the show (show_booking.py, #273). The price a buyer pays has the sales tax in it, or
on top where the business said so (sales_tax.py). Closing the show drafts the cash count too, and any sale that was
logged before sales had an entry of their own: those have their tax on top. Every show, sale and buy has
an id made on the device, so the same one sent twice counts once.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session, object_session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import (
    Card,
    CardShow,
    CardShowBuy,
    CardShowSale,
    CardShowSaleLine,
    CardStatus,
    Channel,
    EntryStatus,
    JournalEntry,
    JournalLine,
    LowValueMove,
    LowValuePile,
    User,
    utcnow,
)
from ..money import split_proportional
from ..permissions import Permission, may, require
from . import (
    ebay_ending,
    entry_undo,
    low_value_cards,
    named_piles,
    notifications,
    sales,
    sales_tax,
    show_drives,
    show_posting,
    show_prices,
)
from .accounts import CARD_INVENTORY, CLEARING, SALE_OF_GOODS, SALES_TAX, PaymentMethod
from .cards import back_with_us, card_leaving, load_sellable_card
from .ledger import post_entry
from .lots import check_lot_date
from .purchases import NewCard, Payment, TradedCard, record_purchase, record_trade

PILE = "Low-value cards"
# As long as their columns.
REFERENCE_LENGTH = JournalEntry.reference.type.length
PERSON_LENGTH = CardShowBuy.vendor.type.length


@dataclass(frozen=True)
class CardToSell:
    """Without a ``card_id`` it is ``count`` cards from a low-value pile, or one that isn't in CARDLOT."""

    card_id: int | None
    paid_cents: int | None = None  # what the buyer pays for this one, tax included, when the seller set it
    count: int = 1
    description: str = ""
    pile_id: int | None = None  # the pile's, when it has a name


@dataclass(frozen=True)
class NewSale:
    """One buyer, for one card or several: what they hand over, tax included. Where the tax comes on top at a show,
    every amount here is without it."""

    client_id: str
    payment_method: PaymentMethod
    total_cents: int
    cards: list[CardToSell]
    buyer: str = ""
    fee_cents: int | None = None  # what the card reader or app keeps of it


@dataclass(frozen=True)
class LoggedSale:
    """A sale that was only logged, in a show an older CARDLOT kept in the browser. Its tax comes on top."""

    client_id: str
    payment_method: PaymentMethod
    cards: list[sales.SoldCard]


@dataclass(frozen=True)
class BoughtCard:
    description: str
    price_cents: int | None = None  # what we paid for this one, when the partner set it


@dataclass(frozen=True)
class NewBuy:
    """Everything bought from one person, for one price: cards, or ``pile_count`` small ones for the low-value pile.
    ``vendor`` may be empty: at a booth, people walk up."""

    client_id: str
    vendor: str
    total_cents: int
    cards: list[BoughtCard]
    payment: Payment
    lot: str = ""
    pile_count: int = 0


@dataclass(frozen=True)
class NewTrade:
    """Our cards for theirs, with cash on top if there was any: from the box, or into it."""

    client_id: str
    vendor: str
    cards_out: list[TradedCard]
    cards_in: list[NewCard]
    cash_paid_cents: int = 0
    cash_received_cents: int = 0
    lot: str = ""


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
    running = CardShow.closed_at.is_(None), CardShow.planned.is_(False)
    return list(session.scalars(select(CardShow).where(*running).order_by(CardShow.id)))


def load_show(session: Session, show_id: int) -> CardShow:
    show = session.get(CardShow, show_id)
    if show is None:
        raise NotFound("This card show isn't in CARDLOT any more. Nothing was changed. Load this page again.")
    return show


def open_show(
    session: Session,
    user: User | None,
    *,
    client_id: str,
    name: str,
    show_date: date,
    start_cash_cents: int,
    place: str = "",
    logged: list[LoggedSale] | None = None,
    booked: list[BookedBuy] | None = None,
) -> CardShow:
    """``logged`` and ``booked`` bring along a show that was open in a browser before shows were kept here."""
    require(user, "open card shows", Permission.SELL)
    if booked:
        require(user, "record purchases", Permission.BUY)
    known = session.scalars(select(CardShow).where(CardShow.client_id == client_id)).first()
    if known:
        return known
    _check_can_start(session, start_cash_cents)
    show = CardShow(
        client_id=client_id,
        name=_show_name(name),
        show_date=show_date,
        place=place.strip(),
        start_cash_cents=start_cash_cents,
    )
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


def plan_show(
    session: Session, user: User | None, *, client_id: str, name: str, show_date: date, place: str = ""
) -> CardShow:
    """An event made ahead of time. ``start_show`` opens it on the day."""
    require(user, "plan card shows", Permission.SELL, Permission.TEAM)
    known = session.scalars(select(CardShow).where(CardShow.client_id == client_id)).first()
    if known:
        return known
    show = CardShow(client_id=client_id, planned=True, start_cash_cents=0)
    change_plan(session, user, show, name=name, show_date=show_date, place=place)
    audit.log(session, user, "card_show.plan", "card_show", show.id, show.name)
    return show


def change_plan(
    session: Session, user: User | None, show: CardShow, *, name: str, show_date: date, place: str = ""
) -> None:
    require(user, "plan card shows", Permission.SELL, Permission.TEAM)
    _require_planned(show)
    show.name, show.show_date, show.place = _show_name(name), show_date, place.strip()
    session.add(show)
    session.flush()


def set_tax_place(session: Session, user: User | None, show: CardShow, state: str, place: str) -> None:
    """``state`` empty is the business's own. In a state where we don't collect, nothing is taxed."""
    require(user, "say where a card show is", Permission.SELL, Permission.TEAM)
    if show.closed_at is not None or standing_sales(show) or any(traded_cards(each) for each in standing_buys(show)):
        raise BookkeepingError("Something was sold or traded at this show already, so its sales tax can't change.")
    state, place = state.strip().upper(), " ".join(place.split())
    if not sales_tax.has_place(session, state, place):
        raise BookkeepingError("Pick a place from the list in Settings, under My business.")
    show.tax_state, show.tax_place = state, place
    audit.log(session, user, "card_show.tax_place", "card_show", show.id, f"{show.name}: {place or state or 'home'}")
    session.flush()


def start_show(session: Session, user: User | None, show: CardShow, start_cash_cents: int | None) -> None:
    """Without ``start_cash_cents`` it has no cash box: we only go there to shop."""
    require(user, "open card shows", Permission.SELL)
    if not show.planned:
        return  # Already started, maybe on another device.
    _check_can_start(session, start_cash_cents or 0)
    show.planned, show.start_cash_cents = False, start_cash_cents or 0
    show.has_cash_box = start_cash_cents is not None
    audit.log(session, user, "card_show.open", "card_show", show.id, show.name)
    session.flush()


def drop_plan(session: Session, user: User | None, show: CardShow) -> None:
    require(user, "delete planned card shows", Permission.SELL, Permission.TEAM)
    _require_planned(show)
    audit.log(session, user, "card_show.drop_plan", "card_show", show.id, show.name)
    session.delete(show)
    session.flush()


def _require_planned(show: CardShow) -> None:
    if not show.planned:
        raise BookkeepingError(f"'{show.name}' has already started.")


def _show_name(name: str) -> str:
    if not name.strip():
        raise BookkeepingError("Give the show a name.")
    return name.strip()


def _check_can_start(session: Session, start_cash_cents: int) -> None:
    if start_cash_cents < 0:
        raise BookkeepingError("The cash in the box can't be negative.")
    for other in open_shows(session):
        raise BookkeepingError(f"'{other.name}' is still open. Close it first.")


def sell(session: Session, user: User | None, show: CardShow, sale: NewSale, *, correcting: bool = False) -> None:
    """Draft the entry of one buyer's sale and mark its cards sold.
    ``correcting``: it takes the place of another one (show_changes.py), which a closed show allows too."""
    require(user, "log show sales", Permission.SELL)
    if session.scalars(select(CardShowSale).where(CardShowSale.client_id == sale.client_id)).first():
        return
    if not correcting:
        _require_open(show)
    if not sale.cards:
        raise BookkeepingError("Add at least one card to the sale.")
    if sale.total_cents <= 0:
        raise BookkeepingError("Type what the buyer pays.")
    cards = {each.card_id: load_sellable_card(session, each.card_id) for each in sale.cards if each.card_id is not None}
    _check_not_waiting(show, [cards[each.card_id] for each in sale.cards if each.card_id is not None])
    if any(each.count < 1 or (each.card_id is not None and each.count != 1) for each in sale.cards):
        raise BookkeepingError("Say how many cards there are.")
    piles = _piles_of(session, sale)
    pools = {pile_id: low_value_cards.pool(session, pile_id=pile_id) for pile_id in piles}
    by_cost = may(user, Permission.SEE_COST)
    parts = [
        show_prices.Part(
            show_prices.pile_weight(pools[each.pile_id], each.count, by_cost=by_cost)
            if each.card_id is None
            else show_prices.card_weight(cards[each.card_id], by_cost=by_cost),
            each.paid_cents,
        )
        for each in sale.cards
    ]
    tax = sales_tax.show_rule(session, show)
    prices, tax_cents = show_prices.split_total(sale.total_cents, parts, tax)
    listed = {card.id for card in card_leaving(session, list(cards.values()), Channel.IN_PERSON)}
    lines = [
        CardShowSaleLine(
            card=cards.get(each.card_id),
            pile_id=each.pile_id if each.card_id is None else None,
            description=cards[each.card_id].description if each.card_id else _pile_line_name(each, piles),
            count=each.count,
            price_cents=price,
            was_listed=each.card_id in listed,
            paid_cents=each.paid_cents,
        )
        for each, price in zip(sale.cards, prices, strict=True)
    ]
    from_pile = [line for line in lines if line.card is None]
    taken = _take_from_piles(pools, from_pile)
    entry = sales.record_show_sale(
        session,
        user,
        show_date=show.show_date,
        reference=_sale_reference(show, lines, sale.buyer.strip()),
        cards=[sales.SoldCard(line.card.id, line.price_cents) for line in lines if line.card is not None],
        from_pile=[
            sales.SoldFromPile(
                line.count,
                line.description,
                line.price_cents,
                cost,
                piles[line.pile_id].consignment if line.pile_id else None,
            )
            for line, (_, cost) in zip(from_pile, taken, strict=True)
        ],
        tax_state=tax.state,
        tax_cents=tax_cents,
        payment_method=sale.payment_method,
        fee_cents=sale.fee_cents,
    )
    for line, (count, cost) in zip(from_pile, taken, strict=True):
        if count:
            low_value_cards.sold_by_count(
                session, user, entry=entry, cards=count, cost_cents=cost, note=show.name, pile_id=line.pile_id
            )
    for pile_id, pool in pools.items():
        sold = sum(line.count for line in from_pile if line.pile_id == pile_id)
        if sold > pool.cards:
            pile = piles[pile_id]
            notifications.low_value_pile_short(session, sold, pool.cards, pile.name if pile else "")
    show.sales.append(
        CardShowSale(
            client_id=sale.client_id,
            payment_method=sale.payment_method.value,
            buyer=sale.buyer.strip(),
            tax_cents=tax_cents,
            fee_cents=sale.fee_cents,
            entry=entry,
            lines=lines,
        )
    )
    session.flush()


def undo_sale(session: Session, user: User | None, show: CardShow, client_id: str) -> None:
    """Take a sale out of the books and put its cards back. A posted entry is reversed, a draft is deleted."""
    sale = next((each for each in standing_sales(show) if each.client_id == client_id), None)
    if sale is None:
        return  # Already undone, maybe on another device.
    require(user, "undo show sales", Permission.REFUND)
    booked = show_posting.is_booked(session, show)
    take_back_sale(session, user, show, sale)
    count_again(session, user, show, booked=booked)


def take_back_sale(session: Session, user: User | None, show: CardShow, sale: CardShowSale) -> None:
    require(user, "undo show sales", Permission.SELL, Permission.REFUND)
    _check_can_take_back(show, sale.entry)
    listed = [line.card for line in sale.lines if line.was_listed and line.card is not None]
    if sale.entry is None:
        session.delete(sale)
    else:
        _undo_entry(session, user, sale.entry, show)
    _list_again(session, listed)
    session.flush()
    session.expire(show, ["sales"])


def lot_name(session: Session, show: CardShow) -> str:
    """The lot for what we buy here, unless someone types another one: the show's name. A lot is one purchase date, so
    when an earlier show had the same name, this one gets its date too."""
    try:
        check_lot_date(session, show.name, show.show_date)
    except BookkeepingError:
        day = show.show_date
        return f"{show.name}, {day:%b} {day.day}, {day.year}"
    return show.name


def lot_of(session: Session, buy: CardShowBuy) -> str:
    """The lot its cards went in. Small cards have theirs on their move into the low-value pile."""
    if buy.pile_count:
        return session.scalar(select(LowValueMove.lot).where(LowValueMove.entry_id == buy.entry_id)) or ""
    return buy.card.lot if buy.card else ""


def buy(session: Session, user: User | None, show: CardShow, new: NewBuy, *, correcting: bool = False) -> None:
    """Draft the entry of everything bought from one person, for one price. The cards are in stock at once."""
    if session.scalars(select(CardShowBuy).where(CardShowBuy.client_id == new.client_id)).first():
        return
    if not correcting:
        _require_open(show)
    vendor, names = _person(new.vendor, show), [card.description.strip() for card in new.cards]
    if bool(names) == bool(new.pile_count) or not all(names) or new.pile_count < 0 or new.total_cents <= 0:
        raise BookkeepingError("A buy needs the price, and cards or a count for the low-value pile.")
    reference = f"Bought at {show.name} from {vendor}"[:REFERENCE_LENGTH]
    row = CardShowBuy(
        client_id=new.client_id,
        vendor=vendor,
        price_cents=new.total_cents,
        payment_method=new.payment.method.value,
    )
    if new.payment.method == PaymentMethod.PARTNER_PERSONAL:
        row.partner, row.personal_choice = new.payment.partner or "", new.payment.personal_choice or ""
    if new.pile_count:
        check_lot_date(session, new.lot.strip(), show.show_date)
        added = low_value_cards.add_cards(
            session,
            user,
            move_date=show.show_date,
            cards=new.pile_count,
            cost_cents=new.total_cents,
            note=show.name,
            payment=new.payment,
            reference=reference,
            lot=new.lot,
        )
        row.description, row.pile_count, row.entry = PILE, new.pile_count, added.entry
        show.buys.append(row)
        session.flush()
        return
    prices = show_prices.split_buy(new.total_cents, [card.price_cents for card in new.cards])
    bought = record_purchase(
        session,
        user,
        entry_date=show.show_date,
        reference=reference,
        cards=[NewCard(name, price) for name, price in zip(names, prices, strict=True)],
        cards_total_cents=new.total_cents,
        payment=new.payment,
        lot=new.lot.strip(),
    )
    row.description = names[0] if len(names) == 1 else f"{len(names)} cards"
    row.card, row.entry = bought.cards[0], bought.entry
    show.buys.append(row)
    session.flush()


def trade(session: Session, user: User | None, show: CardShow, new: NewTrade, *, correcting: bool = False) -> None:
    """Draft the entry of a trade, as Trade does outside a show. The cash part comes out of the box, or goes into it.
    Everyone at a show counts as a collector, so every trade has the sales tax of the show in it."""
    if session.scalars(select(CardShowBuy).where(CardShowBuy.client_id == new.client_id)).first():
        return
    if not correcting:
        _require_open(show)
    vendor = _person(new.vendor, show)
    if not new.cards_out or not new.cards_in:
        raise BookkeepingError("A trade needs our cards and theirs.")
    ours = [load_sellable_card(session, each.card_id) for each in new.cards_out]
    _check_not_waiting(show, ours)
    listed = card_leaving(session, ours, Channel.TRADE)
    traded = record_trade(
        session,
        user,
        entry_date=show.show_date,
        reference=f"Trade at {show.name} with {vendor}"[:REFERENCE_LENGTH],
        cards_out=new.cards_out,
        cards_in=new.cards_in,
        cash_paid_cents=new.cash_paid_cents,
        cash_received_cents=new.cash_received_cents,
        cash_method=PaymentMethod.SHOW_CASH,
        lot=new.lot.strip(),
        tax=sales_tax.show_rule(session, show),
    )
    count = len(new.cards_in)
    show.buys.append(
        CardShowBuy(
            client_id=new.client_id,
            vendor=vendor,
            description=traded.cards[0].description if count == 1 else f"{count} cards",
            price_cents=new.cash_paid_cents,
            received_cents=new.cash_received_cents,
            payment_method=PaymentMethod.SHOW_CASH.value,
            listed_out=" ".join(card.serial for card in listed),
            card=traded.cards[0],
            entry=traded.entry,
        )
    )
    session.flush()


def undo_buy(session: Session, user: User | None, show: CardShow, client_id: str) -> None:
    """Take a buy or a trade out of the books, and its cards out of the inventory. Our traded cards come back."""
    found = next((each for each in standing_buys(show) if each.client_id == client_id), None)
    if found is None:
        return  # Already undone, maybe on another device.
    booked = show_posting.is_booked(session, show)
    take_back_buy(session, user, show, found)
    low_value_cards.require_possible_pool(session)
    count_again(session, user, show, booked=booked)


def take_back_buy(session: Session, user: User | None, show: CardShow, found: CardShowBuy) -> None:
    require(user, "undo show buys", Permission.BUY)
    _check_can_take_back(show, found.entry)
    listed = [card for card in traded_cards(found) if card.serial in found.listed_out.split()]
    _undo_entry(session, user, found.entry, show)
    _list_again(session, listed)
    session.flush()
    session.expire(show, ["buys"])


def bought_cards(row: CardShowBuy) -> list[JournalLine]:
    """The cards of a buy and what each cost: its lines in the books that brought a card in."""
    return [line for line in _inventory_lines(row) if line.debit_cents]


def traded_cards(row: CardShowBuy) -> list[Card]:
    """Our cards that went out, when the buy was a trade."""
    return [line.card for line in _inventory_lines(row) if line.credit_cents]


def trade_credits(row: CardShowBuy) -> list[tuple[Card, int]]:
    """Our cards in a trade, and what each counted for: its price in the books plus its share of the tax."""
    ours = [line for line in row.entry.lines if line.card is not None and line.account.books_as == SALE_OF_GOODS]
    prices = [line.credit_cents for line in ours]
    tax = sum(line.credit_cents for line in row.entry.lines if line.account.books_as == SALES_TAX)
    shares = split_proportional(tax, prices) if tax else [0] * len(ours)
    return [(line.card, price + share) for line, price, share in zip(ours, prices, shares, strict=True)]


def _inventory_lines(row: CardShowBuy) -> list[JournalLine]:
    return [line for line in row.entry.lines if line.card is not None and line.account.books_as == CARD_INVENTORY]


def standing_buys(show: CardShow) -> list[CardShowBuy]:
    """The buys whose entry wasn't reversed."""
    return [each for each in show.buys if each.entry.reversed_by_entry_id is None]


def standing_sales(show: CardShow) -> list[CardShowSale]:
    """The sales that weren't undone, here or in Bookkeeping."""
    return [each for each in show.sales if each.entry is None or each.entry.reversed_by_entry_id is None]


def sale_tax_cents(sale: CardShowSale) -> int:
    if sale.tax_cents is not None:
        return sale.tax_cents
    tax = sales_tax.show_rule(object_session(sale), sale.show)
    return sum(tax.on_top(line.price_cents) for line in sale.lines)


def sale_total_cents(sale: CardShowSale) -> int:
    """What the buyer handed over."""
    return sum(line.price_cents for line in sale.lines) + sale_tax_cents(sale)


def expected_cash_cents(show: CardShow) -> int:
    """What should be in the box: the start, plus cash sales with their tax and cash from trades, minus what we paid."""
    cash = PaymentMethod.SHOW_CASH.value
    taken = [sale_total_cents(each) for each in standing_sales(show) if each.payment_method == cash]
    spent = [each.price_cents - each.received_cents for each in standing_buys(show) if each.payment_method == cash]
    return show.start_cash_cents + sum(taken) - sum(spent)


def close(session: Session, user: User | None, show: CardShow, counted_cash_cents: int | None) -> JournalEntry | None:
    """Draft the entry of the cash count, together with any sale that has no entry yet. Once. Nothing is counted when
    the show has no cash box."""
    require(user, "close card shows", Permission.SELL)
    _require_open(show)
    if show.has_cash_box and counted_cash_cents is None:
        raise BookkeepingError("Count the cash in the box first.")
    if not show.has_cash_box:
        counted_cash_cents = None
    if counted_cash_cents is not None and counted_cash_cents < 0:
        raise BookkeepingError("The cash counted can't be negative.")
    to_book = [
        sales.ShowSale(line.card_id, line.price_cents, PaymentMethod(sale.payment_method), show.tax_state)
        for sale in show.sales
        if sale.entry_id is None
        for line in sale.lines
    ]
    if any(sale.card_id is None for sale in to_book):
        raise BookkeepingError("A card in this show's sales is no longer in CARDLOT. Remove that sale first.")
    expected = expected_cash_cents(show)
    count = {
        "show_date": show.show_date,
        "reference": f"Show: {show.name}",
        "expected_cash_cents": expected,
        "counted_cash_cents": expected if counted_cash_cents is None else counted_cash_cents,
    }
    if to_book:
        entry = sales.record_show_sales(session, user, sales=to_book, **count)
    else:
        entry = sales.record_show_cash_count(session, user, **count)
    show.entry_id = entry.id if entry else None
    show.counted_cash_cents, show.closed_at = counted_cash_cents, utcnow()
    audit.log(session, user, "card_show.close", "card_show", show.id, f"{show.name}, {len(standing_sales(show))} sales")
    session.flush()
    if show_posting.waiting(session, show):
        notifications.show_waits_for_ok(session, show.name)
    show_drives.remind(session)
    return entry


def count_again(session: Session, user: User | None, show: CardShow, *, booked: bool) -> None:
    """After a change in a closed show: the cash stays as it was counted, but what it should have been may be another
    amount now. Then what was over or short is worked out again. ``booked``: the show was in the books before the
    change, so this goes there too."""
    if show.closed_at is None or show.counted_cash_cents is None:
        return
    difference = show.counted_cash_cents - expected_cash_cents(show)
    entry = session.get(JournalEntry, show.entry_id) if show.entry_id else None
    if entry is not None and entry.reversed_by_entry_id is not None:
        entry = None
    # Read from 9000: in an entry that also has sales, the cash lines are theirs too.
    lines = [line for line in entry.lines if line.account.books_as == CLEARING] if entry else []
    if difference == sum(line.credit_cents - line.debit_cents for line in lines):
        return
    if entry is not None and any(line.account.books_as == SALE_OF_GOODS for line in entry.lines):
        # Sales logged by an older CARDLOT share this entry (record_show_sales), so taking it back would lose them.
        raise BookkeepingError(
            "Some of this show's sales were booked together with its cash count. Open the show again, change this one, "
            "and finish it again."
        )
    show.entry_id = None
    if entry is not None:
        _check_may_undo(entry)
        _undo_entry(session, user, entry, show)
    counted = sales.record_show_cash_count(
        session,
        user,
        show_date=show.show_date,
        reference=f"Show: {show.name}",
        expected_cash_cents=expected_cash_cents(show),
        counted_cash_cents=show.counted_cash_cents,
    )
    if counted and booked:
        post_entry(session, user, counted, at_show=True)
    show.entry_id = counted.id if counted else None
    session.flush()


def _check_can_take_back(show: CardShow, entry: JournalEntry | None) -> None:
    if entry is None:
        _require_open(show)  # Logged by an older CARDLOT: closing the show booked it together with the others.
        return
    _check_may_undo(entry)


def _check_may_undo(entry: JournalEntry) -> None:
    if entry.status == EntryStatus.DRAFT:
        return
    if entry.status == EntryStatus.RECONCILED:
        raise BookkeepingError("This one is already matched to a line from the bank, so it can't be changed here.")


def _person(typed: str, show: CardShow) -> str:
    return typed.strip() or f"Unknown seller at {show.name}"[:PERSON_LENGTH]


def _sale_reference(show: CardShow, lines: list[CardShowSaleLine], buyer: str) -> str:
    """Names the cards and the buyer, so two sales of the same amount can be told apart in Reconcile."""
    first = lines[0]
    what = f"{first.count:,} x {first.description}" if first.count > 1 else first.description
    more = f" and {len(lines) - 1} more" if len(lines) > 1 else ""
    to = f", to {buyer}" if buyer else ""
    start = f"Show sale: {show.name}: "[: REFERENCE_LENGTH // 2]
    room = REFERENCE_LENGTH - len(start) - len(more) - len(to[: PERSON_LENGTH // 2])
    return f"{start}{what[:room]}{more}{to[: PERSON_LENGTH // 2]}"


def _list_again(session: Session, cards: list[Card]) -> None:
    """The cards of something undone that were Listed before it."""
    over = {card.id for card in cards if ebay_ending.listing_is_over(session, card)}  # ended when it was sold
    back_with_us(session, cards)
    for card in cards:
        if card.status == CardStatus.HOLD and card.id not in over:
            card.status = CardStatus.LISTED


def _undo_entry(session: Session, user: User | None, entry: JournalEntry, show: CardShow) -> None:
    """A posted entry is reversed, a draft is deleted."""
    if entry.status == EntryStatus.DRAFT:
        entry_undo.delete_draft(session, user, entry, at_show=True)
    else:
        entry_undo.reverse_entry(session, user, entry, show.show_date, at_show=True)


def last_show(session: Session) -> CardShow | None:
    """The show that was closed last. Until the next one is opened it can be opened again."""
    if open_shows(session):
        return None
    closed = select(CardShow).where(CardShow.closed_at.is_not(None))
    return session.scalars(closed.order_by(CardShow.closed_at.desc())).first()


def open_again(session: Session, user: User | None, show: CardShow) -> None:
    """Someone forgot a sale. The cash count is taken out of the books, and is counted again at the next closing."""
    require(user, "open a card show again", Permission.SELL)
    if show.closed_at is None:
        return
    if last_show(session) is not show:
        raise BookkeepingError("Another show was opened since, so this one stays closed.")
    entry = session.get(JournalEntry, show.entry_id) if show.entry_id else None
    show.entry_id = show.counted_cash_cents = show.closed_at = None
    if entry is not None and entry.reversed_by_entry_id is None:
        _undo_entry(session, user, entry, show)
    audit.log(session, user, "card_show.open_again", "card_show", show.id, show.name)
    session.flush()
    show_drives.remind(session)


def _check_not_waiting(show: CardShow, cards: list[Card]) -> None:
    """A sale logged before sales were booked at once still has its card, which looks unsold until the show closes."""
    taken = [line.card_id for sale in show.sales if sale.entry_id is None for line in sale.lines]
    for card in cards:
        if card.id in taken and taken.count(card.id) + cards.count(card) > card.group_count:
            raise BookkeepingError(f"{card.serial} is already sold at this show.")


def _piles_of(session: Session, sale: NewSale) -> dict[int | None, LowValuePile | None]:
    """The piles this sale takes cards from. None is the one without a name."""
    from_pile = [each for each in sale.cards if each.card_id is None]
    piles = {each.pile_id: named_piles.check_pile(session, each.pile_id) for each in from_pile}
    for each in from_pile:
        pile = piles[each.pile_id]
        # Someone else's cards cost us nothing, so nothing says how much of one price is theirs.
        if pile and pile.consignment and each.paid_cents is None and len(sale.cards) > 1:
            raise BookkeepingError(f"Type what the buyer pays for the cards from {pile.name}: they are someone else's.")
    return piles


def _pile_line_name(each: CardToSell, piles: dict[int | None, LowValuePile | None]) -> str:
    pile = piles[each.pile_id]
    return each.description.strip() or (pile.name if pile else PILE)


def _take_from_piles(
    pools: dict[int | None, low_value_cards.Pool], lines: list[CardShowSaleLine]
) -> list[tuple[int, int]]:
    """How many of each line its pile still has, and their cost. The buyer is standing there, so more than it holds
    still sells: the rest has no cost, because we don't know one."""
    left = dict(pools)
    taken = []
    for line in lines:
        pool = left[line.pile_id]
        cards = min(line.count, pool.cards)
        cost = pool.cost_of(cards) if cards else 0
        taken.append((cards, cost))
        left[line.pile_id] = low_value_cards.Pool(pool.cards - cards, pool.cost_cents - cost)
    return taken


def _keep_logged_sale(session: Session, show: CardShow, sale: LoggedSale) -> None:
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
    if show.planned:
        raise BookkeepingError(f"'{show.name}' hasn't started yet.")
    if show.closed_at is not None:
        raise BookkeepingError(f"'{show.name}' is already closed.")
