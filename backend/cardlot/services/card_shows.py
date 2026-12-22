"""The open card show, kept on the server so any device can pick it up (#220, flowchart B1 C and B4 B).

Each buy and each sale is booked at once (#233): posted when Jesse is signed in, a draft for him otherwise. The price a
buyer pays has the sales tax in it. Closing the show books the cash count, and any sale that was logged before sales
were booked one by one: those have their tax on top and no entry yet. Every show, sale and buy has an id made on the
device, so the same one sent twice counts once.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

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
    Role,
    User,
    utcnow,
)
from . import entry_undo, low_value_cards, notifications, sales, show_posting, show_prices
from .accounts import CARD_INVENTORY, PaymentMethod
from .cards import back_with_us, card_leaving, load_sellable_card
from .ledger import require_writer
from .purchases import NewCard, Payment, TradedCard, record_purchase, record_trade

PILE = "Low-value cards"


@dataclass(frozen=True)
class CardToSell:
    """Without a ``card_id`` it is ``count`` cards from the low-value pile, or one that isn't in CARDLOT."""

    card_id: int | None
    paid_cents: int | None = None  # what the buyer pays for this one, tax included, when the seller set it
    count: int = 1
    description: str = ""


@dataclass(frozen=True)
class NewSale:
    """One buyer: what they hand over, tax included, for one card or several."""

    client_id: str
    payment_method: PaymentMethod
    total_cents: int
    cards: list[CardToSell]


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
    """Everything bought from one person, for one price."""

    client_id: str
    vendor: str
    total_cents: int
    cards: list[BoughtCard]
    payment: Payment
    lot: str = ""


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
    logged: list[LoggedSale] | None = None,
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


def sell(session: Session, user: User | None, show: CardShow, sale: NewSale) -> None:
    """Book one buyer's sale at once and mark its cards sold. Only Jesse posts, so for anyone else it is a draft."""
    require_writer(user, "log show sales")
    if session.scalars(select(CardShowSale).where(CardShowSale.client_id == sale.client_id)).first():
        return
    _require_open(show)
    if not sale.cards:
        raise BookkeepingError("Add at least one card to the sale.")
    if sale.total_cents <= 0:
        raise BookkeepingError("Type what the buyer pays.")
    cards = {each.card_id: load_sellable_card(session, each.card_id) for each in sale.cards if each.card_id is not None}
    _check_not_waiting(show, [cards[each.card_id] for each in sale.cards if each.card_id is not None])
    if any(each.count < 1 or (each.card_id is not None and each.count != 1) for each in sale.cards):
        raise BookkeepingError("Say how many cards there are.")
    pile = low_value_cards.pool(session)
    parts = [
        show_prices.Part(
            show_prices.pile_weight(pile, each.count)
            if each.card_id is None
            else show_prices.card_weight(cards[each.card_id]),
            each.paid_cents,
        )
        for each in sale.cards
    ]
    prices, tax_cents = show_prices.split_total(sale.total_cents, parts)
    listed = {card.id for card in card_leaving(session, list(cards.values()), Channel.IN_PERSON)}
    lines = [
        CardShowSaleLine(
            card=cards.get(each.card_id),
            description=cards[each.card_id].description if each.card_id else each.description.strip() or PILE,
            count=each.count,
            price_cents=price,
            was_listed=each.card_id in listed,
            paid_cents=each.paid_cents,
        )
        for each, price in zip(sale.cards, prices, strict=True)
    ]
    from_pile = [line for line in lines if line.card is None]
    taken = _take_from_pile(pile, [line.count for line in from_pile])
    entry = sales.record_show_sale(
        session,
        user,
        show_date=show.show_date,
        reference=f"Show sale: {show.name}",
        cards=[sales.SoldCard(line.card.id, line.price_cents) for line in lines if line.card is not None],
        from_pile=[
            sales.SoldFromPile(f"{line.count:,} x {line.description}", line.price_cents, cost)
            for line, (_, cost) in zip(from_pile, taken, strict=True)
        ],
        tax_cents=tax_cents,
        payment_method=sale.payment_method,
        post_now=_may_post(user),
    )
    for count, cost in taken:
        if count:
            low_value_cards.sold_at_show(session, user, entry=entry, cards=count, cost_cents=cost, note=show.name)
    sold = sum(line.count for line in from_pile)
    if sold > pile.cards:
        notifications.low_value_pile_short(session, sold, pile.cards)
    show.sales.append(
        CardShowSale(
            client_id=sale.client_id,
            payment_method=sale.payment_method.value,
            tax_cents=tax_cents,
            entry=entry,
            lines=lines,
        )
    )
    session.flush()


def undo_sale(session: Session, user: User | None, show: CardShow, client_id: str) -> None:
    """Take a sale out of the books and put its cards back. A posted entry is reversed, a draft is deleted."""
    require_writer(user, "undo show sales")
    _require_open(show)
    sale = next((each for each in standing_sales(show) if each.client_id == client_id), None)
    if sale is None:
        return  # Already undone, maybe on another device.
    listed = [line.card for line in sale.lines if line.was_listed and line.card is not None]
    if sale.entry is None:
        session.delete(sale)
    else:
        _undo_entry(session, user, sale.entry, show)
    _list_again(session, listed)
    session.flush()
    session.expire(show, ["sales"])


def buy(session: Session, user: User | None, show: CardShow, new: NewBuy) -> None:
    """Book everything bought from one person at once, for one price. Like a sale, only Jesse's own is posted."""
    if session.scalars(select(CardShowBuy).where(CardShowBuy.client_id == new.client_id)).first():
        return
    _require_open(show)
    vendor, names = new.vendor.strip(), [card.description.strip() for card in new.cards]
    if not vendor or not names or not all(names) or new.total_cents <= 0:
        raise BookkeepingError("A buy needs the vendor, the cards and the price.")
    prices = show_prices.split_buy(new.total_cents, [card.price_cents for card in new.cards])
    bought = record_purchase(
        session,
        user,
        entry_date=show.show_date,
        reference=f"Bought at {show.name} from {vendor}",
        cards=[NewCard(name, price) for name, price in zip(names, prices, strict=True)],
        cards_total_cents=new.total_cents,
        payment=new.payment,
        lot=new.lot.strip(),
        post_now=_may_post(user),
    )
    show.buys.append(
        CardShowBuy(
            client_id=new.client_id,
            vendor=vendor,
            description=names[0] if len(names) == 1 else f"{len(names)} cards",
            price_cents=new.total_cents,
            payment_method=new.payment.method.value,
            card=bought.cards[0],
            entry=bought.entry,
        )
    )
    session.flush()


def trade(session: Session, user: User | None, show: CardShow, new: NewTrade) -> None:
    """Book a trade at once, as Trade does outside a show. The cash part comes out of the box, or goes into it.
    Everyone at a show counts as a collector, so every trade has the sales tax in it."""
    if session.scalars(select(CardShowBuy).where(CardShowBuy.client_id == new.client_id)).first():
        return
    _require_open(show)
    vendor = new.vendor.strip()
    if not vendor or not new.cards_out or not new.cards_in:
        raise BookkeepingError("A trade needs who it was with, our cards and theirs.")
    ours = [load_sellable_card(session, each.card_id) for each in new.cards_out]
    _check_not_waiting(show, ours)
    listed = card_leaving(session, ours, Channel.TRADE)
    traded = record_trade(
        session,
        user,
        entry_date=show.show_date,
        reference=f"Trade at {show.name} with {vendor}",
        cards_out=new.cards_out,
        cards_in=new.cards_in,
        cash_paid_cents=new.cash_paid_cents,
        cash_received_cents=new.cash_received_cents,
        cash_method=PaymentMethod.SHOW_CASH,
        lot=new.lot.strip(),
        post_now=_may_post(user),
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
    require_writer(user, "undo show buys")
    _require_open(show)
    found = next((each for each in standing_buys(show) if each.client_id == client_id), None)
    if found is None:
        return  # Already undone, maybe on another device.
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


def _inventory_lines(row: CardShowBuy) -> list[JournalLine]:
    return [line for line in row.entry.lines if line.card is not None and line.account.code == CARD_INVENTORY]


def standing_buys(show: CardShow) -> list[CardShowBuy]:
    """The buys whose entry wasn't reversed."""
    return [each for each in show.buys if each.entry.reversed_by_entry_id is None]


def standing_sales(show: CardShow) -> list[CardShowSale]:
    """The sales that weren't undone, here or in Bookkeeping."""
    return [each for each in show.sales if each.entry is None or each.entry.reversed_by_entry_id is None]


def sale_tax_cents(sale: CardShowSale) -> int:
    if sale.tax_cents is not None:
        return sale.tax_cents
    return sum(sales.michigan_sales_tax_cents(line.price_cents, sales.MICHIGAN) for line in sale.lines)


def sale_total_cents(sale: CardShowSale) -> int:
    """What the buyer handed over."""
    return sum(line.price_cents for line in sale.lines) + sale_tax_cents(sale)


def expected_cash_cents(show: CardShow) -> int:
    """What should be in the box: the start, plus cash sales with their tax and cash from trades, minus what we paid."""
    cash = PaymentMethod.SHOW_CASH.value
    taken = [sale_total_cents(each) for each in standing_sales(show) if each.payment_method == cash]
    spent = [each.price_cents - each.received_cents for each in standing_buys(show) if each.payment_method == cash]
    return show.start_cash_cents + sum(taken) - sum(spent)


def close(session: Session, user: User | None, show: CardShow, counted_cash_cents: int) -> JournalEntry | None:
    """Book the cash count, together with any sale that isn't in the books yet. Once."""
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
        entry = sales.record_show_cash_count(session, user, **count, post_now=_may_post(user))
    show.entry_id = entry.id if entry else None
    show.counted_cash_cents, show.closed_at = counted_cash_cents, utcnow()
    audit.log(session, user, "card_show.close", "card_show", show.id, f"{show.name}, {len(standing_sales(show))} sales")
    session.flush()
    if to_post := len(show_posting.waiting(session, show)):
        notifications.show_entries_waiting(session, show.name, to_post)
    return entry


def _may_post(user: User | None) -> bool:
    return user is not None and user.role == Role.APPROVER


def _list_again(session: Session, cards: list[Card]) -> None:
    """The cards of something undone that were Listed before it."""
    back_with_us(session, cards)
    for card in cards:
        if card.status == CardStatus.HOLD:
            card.status = CardStatus.LISTED


def _undo_entry(session: Session, user: User | None, entry: JournalEntry, show: CardShow) -> None:
    """A posted entry is reversed, a draft is deleted."""
    if entry.status == EntryStatus.DRAFT:
        entry_undo.delete_draft(session, user, entry)
    else:
        entry_undo.reverse_entry(session, user, entry, show.show_date)


def last_show(session: Session) -> CardShow | None:
    """The show that was closed last. Until the next one is opened it can be opened again."""
    if open_shows(session):
        return None
    return session.scalars(select(CardShow).order_by(CardShow.id.desc())).first()


def open_again(session: Session, user: User | None, show: CardShow) -> None:
    """Someone forgot a sale. The cash count is taken out of the books, and is counted again at the next closing."""
    require_writer(user, "open a card show again")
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


def _check_not_waiting(show: CardShow, cards: list[Card]) -> None:
    """A sale logged before sales were booked at once still has its card, which looks unsold until the show closes."""
    taken = [line.card_id for sale in show.sales if sale.entry_id is None for line in sale.lines]
    for card in cards:
        if card.id in taken and taken.count(card.id) + cards.count(card) > card.group_count:
            raise BookkeepingError(f"{card.serial} is already sold at this show.")


def _take_from_pile(pile: low_value_cards.Pool, counts: list[int]) -> list[tuple[int, int]]:
    """How many of each count the pile still has, and their cost. The buyer is standing there, so more than it holds
    still sells: the rest has no cost, because we don't know one."""
    taken = []
    for count in counts:
        cards = min(count, pile.cards)
        cost = pile.cost_of(cards) if cards else 0
        taken.append((cards, cost))
        pile = low_value_cards.Pool(pile.cards - cards, pile.cost_cents - cost)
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
    if show.closed_at is not None:
        raise BookkeepingError(f"'{show.name}' is already closed.")
