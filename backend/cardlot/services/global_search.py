"""Search from anywhere (issue 148): a few cards, sales, payouts, entries and receipts that match one search, with the
total of each kind. Pages are found by the screen itself, from its menus. Documents and contacts are left out until
there is a screen to open them on."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date

from sqlalchemy import Select, func, or_, select
from sqlalchemy.orm import Session

from ..models import Card, CardStatus, JournalEntry, Payout, Receipt, Sale, SaleItem, User
from ..permissions import Permission, may
from .card_search import CardFilters, matching_cards
from .show_prices import cards_that_share_a_price
from .text_search import contains_text, match_rank

SHOWN_PER_KIND = 5
AMOUNT = re.compile(r"^\$?(\d{1,7})(?:\.(\d{1,2}))?$")
DAY_FORMATS = (
    re.compile(r"^(?P<y>\d{4})-(?P<m>\d{1,2})-(?P<d>\d{1,2})$"),
    re.compile(r"^(?P<m>\d{1,2})/(?P<d>\d{1,2})/(?P<y>\d{4})$"),
)


@dataclass
class Found:
    """One result. ``card_id``, ``entry_id`` or ``payout_id`` says what clicking it opens."""

    kind: str
    title: str
    detail: str = ""
    card_id: int | None = None
    entry_id: int | None = None
    payout_id: int | None = None


@dataclass
class Group:
    kind: str
    total: int
    results: list[Found] = field(default_factory=list)


def search_everything(session: Session, user: User, text: str) -> list[Group]:
    """Only kinds with at least one match that this person may see, in the order the bar shows them. A kind they may not
    see isn't looked for at all: its total would say that there is one."""
    text = " ".join(text.split())
    if not text:
        return []
    sees_cost = may(user, Permission.SEE_COST)
    groups = [_cards(session, text, sees_cost), _sales(session, text, sees_cost)]
    if may(user, Permission.SEE_BOOKS):
        groups += [_payouts(session, text), _entries(session, text), _receipts(session, text)]
    return [group for group in groups if group.total]


def amount_cents(text: str) -> int | None:
    """'$25', '25.5' or '25.50' as cents; None when the text is not an amount."""
    match = AMOUNT.match(text.replace(",", ""))
    if match is None:
        return None
    return int(match[1]) * 100 + int((match[2] or "0").ljust(2, "0"))


def day(text: str) -> date | None:
    """'2026-12-01' or '12/1/2026'; None when the text is not a date."""
    for pattern in DAY_FORMATS:
        match = pattern.match(text)
        if match:
            try:
                return date(int(match["y"]), int(match["m"]), int(match["d"]))
            except ValueError:
                return None
    return None


def _count(session: Session, query: Select) -> int:
    return session.scalar(select(func.count()).select_from(query.order_by(None).subquery())) or 0


def _cards(session: Session, text: str, sees_cost: bool) -> Group:
    query = matching_cards(CardFilters(search=text), with_extra_fields=sees_cost)
    exact_serial_first = Card.serial != text.upper()
    ordered = query.order_by(exact_serial_first, match_rank(text, Card.description), Card.description, Card.id)
    cards = session.scalars(ordered.limit(SHOWN_PER_KIND))
    found = [Found("card", card.description or card.serial, _card_detail(card), card_id=card.id) for card in cards]
    return Group("card", _count(session, query), found)


def _card_detail(card: Card) -> str:
    return f"{card.serial} · {card.status.value.replace('_', ' ')}"


def _sales(session: Session, text: str, sees_cost: bool) -> Group:
    """Sales in the app, and sales from before it (kept on the sold card), by card, order number, amount or date.
    Without ``sees_cost``, a price that was split by what the cards cost is neither shown nor found."""
    cents, on = amount_cents(text), day(text)
    app = (
        select(SaleItem.id, SaleItem.card_id, Sale.sale_date, SaleItem.price_cents)
        .join(Sale, SaleItem.sale_id == Sale.id)
        .join(Card, SaleItem.card_id == Card.id)
    )
    app_match = [contains_text(text, Card.serial, Card.description, Sale.order_number)]
    if cents is not None:
        by_price = SaleItem.price_cents == cents
        if not sees_cost:
            found_by_price = session.scalars(select(SaleItem.card_id).where(by_price)).all()
            by_price &= SaleItem.card_id.not_in(cards_that_share_a_price(session, found_by_price))
        app_match.append(by_price)
    if on is not None:
        app_match.append(Sale.sale_date == on)
    app = app.where(or_(*app_match))

    in_app = select(SaleItem.card_id)
    sheet = select(Card).where(
        Card.status == CardStatus.SOLD, Card.sheet_sold_date.is_not(None), Card.id.not_in(in_app)
    )
    sheet_match = [contains_text(text, Card.serial, Card.description)]
    if cents is not None:
        sheet_match.append(Card.sheet_sold_price_cents == cents)
    if on is not None:
        sheet_match.append(Card.sheet_sold_date == on)
    sheet = sheet.where(or_(*sheet_match))

    rows = [
        (sold_on, price, card_id)
        for _, card_id, sold_on, price in session.execute(app.order_by(Sale.sale_date.desc()).limit(SHOWN_PER_KIND))
    ]
    rows += [
        (card.sheet_sold_date, card.sheet_sold_price_cents or 0, card.id)
        for card in session.scalars(sheet.order_by(Card.sheet_sold_date.desc()).limit(SHOWN_PER_KIND))
    ]
    rows = sorted(rows, key=lambda row: row[0], reverse=True)[:SHOWN_PER_KIND]
    shown_ids = [row[2] for row in rows]
    titles = dict(session.execute(select(Card.id, Card.description).where(Card.id.in_(shown_ids))).all())
    unsaid = set() if sees_cost else cards_that_share_a_price(session, shown_ids)
    found = [
        Found(
            "sale",
            titles.get(card_id) or "Sold card",
            f"Sold {sold_on}" if card_id in unsaid else f"Sold {sold_on} for {_money(price)}",
            card_id=card_id,
        )
        for sold_on, price, card_id in rows
    ]
    return Group("sale", _count(session, app) + _count(session, sheet), found)


def _payouts(session: Session, text: str) -> Group:
    query = select(Payout).where(contains_text(text, Payout.payout_ref, Payout.file_name))
    payouts = session.scalars(query.order_by(Payout.deposit_date.desc(), Payout.id.desc()).limit(SHOWN_PER_KIND))
    found = [
        Found(
            "payout",
            payout.payout_ref,
            f"{payout.channel.value} · {_money(payout.net_cents)} · {payout.deposit_date}",
            payout_id=payout.id,
        )
        for payout in payouts
    ]
    return Group("payout", _count(session, query), found)


def _entries(session: Session, text: str) -> Group:
    query = select(JournalEntry).where(contains_text(text, JournalEntry.reference))
    entries = session.scalars(
        query.order_by(match_rank(text, JournalEntry.reference), JournalEntry.entry_date.desc()).limit(SHOWN_PER_KIND)
    )
    found = [
        Found("entry", entry.reference, f"{entry.entry_date} · {entry.status.value}", entry_id=entry.id)
        for entry in entries
    ]
    return Group("entry", _count(session, query), found)


def _receipts(session: Session, text: str) -> Group:
    query = select(Receipt).where(contains_text(text, Receipt.file_name))
    receipts = session.scalars(query.order_by(Receipt.uploaded_at.desc()).limit(SHOWN_PER_KIND))
    found = [Found("receipt", receipt.file_name, "Receipt", entry_id=receipt.entry_id) for receipt in receipts]
    return Group("receipt", _count(session, query), found)


def _money(cents: int) -> str:
    return f"${cents / 100:,.2f}"
