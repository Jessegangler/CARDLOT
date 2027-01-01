"""Every card sold and kept sold, for the dashboards and the Performance tab.

Three sources: sales recorded in the app, cards we traded away, and sales from before the app that came in with the
inventory sheet. A cancelled, returned or fully refunded sale is left out, and so is an undone trade.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import date

from sqlalchemy import Row, or_, select
from sqlalchemy.orm import Bundle, Session

from .. import audit
from ..errors import BookkeepingError
from ..models import Card, CardStatus, Channel, Sale, SaleItem, SaleItemOutcome, User
from ..permissions import Permission, require
from . import selling_places
from .accounts import FEE_ACCOUNT_BY_PAYMENT_METHOD
from .trades import TradedOut, traded_out

# The sheet does not say where a card sold (blueprint: 'Imported, unknown').
UNKNOWN_CHANNEL = "unknown"
PLATFORMS = (Channel.EBAY, Channel.WHATNOT)
# What a ``CompletedSale`` takes from the card, the sale and its line. Loading only these, and not whole records, keeps
# years of sales fast (#480).
CARD_FACTS = Bundle(
    "card",
    Card.id,
    Card.serial,
    Card.description,
    Card.sport,
    Card.lot,
    Card.cost_cents,
    Card.purchase_fees_cents,
    Card.purchase_date,
    Card.player,
    Card.team,
    Card.year,
    Card.is_rookie,
    Card.location,
    Card.sold_channel,
    Card.sheet_sold_date,
    Card.sheet_sold_price_cents,
    Card.sheet_sold_net_cents,
    Card.is_someone_elses.label("is_someone_elses"),
)
SALE_FACTS = Bundle("sale", Sale.channel, Sale.sale_date, Sale.payment_method)
ITEM_FACTS = Bundle(
    "item",
    SaleItem.price_cents,
    SaleItem.cost_cents,
    SaleItem.refunded_cents,
    SaleItem.net_after_fees_cents,
    SaleItem.refund_fees_cents,
    SaleItem.owner_cents,
)


@dataclass(frozen=True)
class CompletedSale:
    card_id: int
    serial: str
    description: str
    sport: str
    lot: str
    channel: str
    sold_date: date
    price_cents: int  # after any partial refund
    net_cents: int  # what the sale brought in: after fees and labels when they are known, else the price
    fees_known: bool
    cost_cents: int  # with the fees paid when buying it, when the sheet gave them
    profit_cents: int
    profit_before_fees_cents: int  # the two prices alone, without any fees
    days_to_sell: int | None  # from purchase to sale; None without a purchase date
    # The card's saved details, for What sells best (#100). Blank when nobody filled them in: the screen then reads
    # them from the title, as before.
    player: str = ""
    team: str = ""
    year: str = ""
    rookie: bool = False
    # Someone else's card: the price, net and profit are only what we kept of it.
    consigned: bool = False
    # Where the card is kept, as its record says now, to find it when packing the order (#366).
    location: str = ""
    # False for a card of ours with no cost in CARDLOT: what it brought in isn't all profit (#326). Someone else's card
    # really cost us nothing.
    cost_known: bool = True
    # Came in with the inventory sheet, which has the fees while Bookkeeping may not. The app books the fees itself.
    from_sheet: bool = False


def completed_sales(session: Session, date_from: date, date_to: date) -> list[CompletedSale]:
    """Cards sold between the dates (both included), oldest first."""
    sales = [_app_sale(row.item, row.sale, row.card) for row in _app_sales(session, date_from, date_to)]
    sales += [_trade_sale(out) for out in traded_out(session) if date_from <= out.trade_date <= date_to]
    sales += [_sheet_sale(card) for card in _cards_sold_before_the_app(session, date_from, date_to)]
    return sorted(sales, key=lambda sale: (sale.sold_date, sale.serial))


def latest_sale(session: Session, card: Card) -> CompletedSale | None:
    """The sale that sold this card, or None when it is not sold (or its sale is not recorded)."""
    if card.status != CardStatus.SOLD:
        return None
    item = session.scalars(
        select(SaleItem)
        .join(Sale)
        .where(SaleItem.card_id == card.id, SaleItem.outcome == SaleItemOutcome.SOLD)
        .order_by(Sale.sale_date.desc(), SaleItem.id.desc())
    ).first()
    if item:
        return _app_sale(item, item.sale, item.card)
    trades = traded_out(session, card_id=card.id)
    if trades:
        return _trade_sale(trades[-1])
    return _sheet_sale(card) if card.sheet_sold_date else None


def set_sheet_channel(session: Session, user: User, card_ids: list[int], channel: Channel) -> int:
    """Say where cards from the inventory sheet sold, which the sheet does not. Returns how many changed."""
    require(user, "edit cards", Permission.BULK_CHANGE)
    cards = list(session.scalars(select(Card).where(Card.id.in_(card_ids), Card.sheet_sold_date.is_not(None))))
    if len(cards) != len(set(card_ids)):
        raise BookkeepingError("Only sales that came in with the inventory sheet can be given a channel here.")
    if channel.place_id is not None:
        selling_places.in_use(session, channel.place_id)
    changed = [card for card in cards if card.sold_channel != channel]
    for card in changed:
        card.sold_channel = channel
    if changed:
        serials = ", ".join(card.serial for card in changed)
        where = selling_places.names(session).get(channel, channel.value)
        audit.log(session, user, "card.sold_channel", "card", "", f"{where}: {serials}")
    return len(changed)


def net_cents(item: SaleItem | Row) -> int:
    """What the sale brought in: after fees and labels for eBay; the price for sales we take ourselves."""
    received = item.price_cents if item.net_after_fees_cents is None else item.net_after_fees_cents
    return received - item.refunded_cents + item.refund_fees_cents - item.owner_cents


def sheet_net_cents(card: Card | Row) -> int:
    """The same for a sale from the sheet: the sold price when the sheet does not say what was left after fees."""
    net = card.sheet_sold_net_cents
    return (card.sheet_sold_price_cents or 0) if net is None else net


def _app_sales(session: Session, date_from: date, date_to: date) -> list[Row]:
    return list(
        session.execute(
            select(ITEM_FACTS, SALE_FACTS, CARD_FACTS)
            .select_from(SaleItem)
            .join(Sale)
            .join(Card)
            .where(
                Sale.sale_date.between(date_from, date_to),
                SaleItem.outcome == SaleItemOutcome.SOLD,
                or_(SaleItem.refunded_cents == 0, SaleItem.refunded_cents < SaleItem.price_cents),
            )
        )
    )


def _cards_sold_before_the_app(session: Session, date_from: date, date_to: date) -> list[Row]:
    return list(
        session.scalars(
            select(CARD_FACTS).where(Card.status == CardStatus.SOLD, Card.sheet_sold_date.between(date_from, date_to))
        )
    )


def _app_sale(item: SaleItem | Row, sale: Sale | Row, card: Card | Row) -> CompletedSale:
    channel = sale.channel
    return _completed(
        card,
        channel.value,
        sale.sale_date,
        price=item.price_cents - item.refunded_cents - item.owner_cents,
        net=net_cents(item),
        cost=item.cost_cents,
        # A platform sale has its fees once its payout is in. Cash and Zelle keep nothing; a PayPal or Venmo sale we
        # took ourselves has its fee once someone enters it (#272), and until then its profit is before fees.
        fees_known=item.net_after_fees_cents is not None
        or (channel not in PLATFORMS and sale.payment_method not in FEE_ACCOUNT_BY_PAYMENT_METHOD),
    )


def _trade_sale(out: TradedOut) -> CompletedSale:
    return _completed(
        out.card,
        Channel.TRADE.value,
        out.trade_date,
        price=out.price_cents,
        net=out.price_cents,
        cost=out.cost_cents,
        fees_known=True,
    )


def _sheet_sale(card: Card | Row) -> CompletedSale:
    channel = card.sold_channel.value if card.sold_channel else UNKNOWN_CHANNEL
    sale = _completed(
        card,
        channel,
        card.sheet_sold_date,
        price=card.sheet_sold_price_cents or 0,
        net=sheet_net_cents(card),
        cost=card.cost_cents,
        fees_known=card.sheet_sold_net_cents is not None,
    )
    return replace(sale, from_sheet=True)


def _completed(
    card: Card | Row, channel: str, sold_date: date, *, price: int, net: int, cost: int, fees_known: bool
) -> CompletedSale:
    cost_with_fees = cost + (card.purchase_fees_cents or 0)
    return CompletedSale(
        card_id=card.id,
        serial=card.serial,
        description=card.description,
        sport=card.sport,
        lot=card.lot,
        channel=channel,
        sold_date=sold_date,
        price_cents=price,
        net_cents=net,
        fees_known=fees_known,
        cost_cents=cost_with_fees,
        profit_cents=net - cost_with_fees,
        profit_before_fees_cents=price - cost,
        days_to_sell=(sold_date - card.purchase_date).days
        if card.purchase_date and not card.is_someone_elses
        else None,
        player=card.player,
        team=card.team,
        year=card.year,
        rookie=card.is_rookie,
        consigned=card.is_someone_elses,
        location=card.location,
        cost_known=card.is_someone_elses or cost_with_fees > 0,
    )
