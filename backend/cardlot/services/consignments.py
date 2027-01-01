"""Selling someone else's cards for a fee, and having ours sold by someone else (#294).

In: their cards come into the inventory with a serial but no cost, and are sold like ours. Out: our cards stay in 1290
until the seller sells one; what they then owe us waits in 1200. What a sale books is in consigned_sales.py. Here are
the deals, cards going back, a seller's sales, and paying each other.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload, selectinload

from .. import audit
from ..errors import BookkeepingError, Figures, NotFound, PermissionDenied
from ..models import (
    Card,
    CardStatus,
    Channel,
    Consignment,
    ConsignmentCard,
    ConsignmentDirection,
    ConsignmentPayment,
    Contact,
    EntrySource,
    JournalEntry,
    LowValueMove,
    LowValueMoveKind,
    LowValuePile,
    Sale,
    SaleItem,
    SaleItemOutcome,
    SalePileItem,
    ShowStatus,
    User,
    WhatnotShow,
    WhatnotShowCard,
)
from ..money import dollars
from ..permissions import Permission, may, require
from . import accounts as acct
from . import below_lowest, low_value_cards
from .booking import book
from .card_names import same_name
from .cards import SELLABLE_STATUSES, card_leaving, create_card, load_own_card, take_one_sold
from .consigned_sales import BASIS_POINTS, account_id, fee_cents, leave, open_row
from .ledger import LineInput
from .lot_shares import standing
from .named_piles import save_pile

IN, OUT = ConsignmentDirection.IN, ConsignmentDirection.OUT
# How a sale by a seller is "paid": the money is due, and comes in later as a payment.
PAID_BY_SELLER = "consignment"


@dataclass(frozen=True)
class Terms:
    """The deal. One of the two fees is filled in."""

    due_date: date | None
    fee_basis_points: int | None
    fee_per_card_cents: int | None
    notes: str = ""


@dataclass(frozen=True)
class NewConsignedCard:
    description: str
    lowest_price_cents: int | None = None
    details: Mapping[str, object] = field(default_factory=dict)


@dataclass(frozen=True)
class NewPile:
    """Cards kept by count and not one by one (services/named_piles.py)."""

    name: str
    cards: int
    asking_price_cents: int | None = None


@dataclass(frozen=True)
class CardHandedOver:
    card_id: int
    lowest_price_cents: int | None = None


def take_in(
    session: Session,
    user: User | None,
    *,
    owner: str,
    reach: str,
    start_date: date,
    terms: Terms,
    cards: list[NewConsignedCard],
    piles: Sequence[NewPile] = (),
) -> Consignment:
    """Someone's cards come in to be sold for them. Nothing is booked: they are not ours."""
    require(user, "take in consigned cards", Permission.EDIT_CARDS)
    if not (cards or piles) or any(not card.description.strip() for card in cards):
        raise BookkeepingError("Name at least one card, and give each one a title.")
    deal = _new_deal(session, IN, owner, reach, start_date, terms)
    for new in cards:
        card = create_card(session, new.description.strip(), 0, purchase_date=start_date, details=new.details)
        card.consignment, card.lowest_price_cents = deal, new.lowest_price_cents
        deal.cards.append(ConsignmentCard(card=card))
    for new in piles:
        pile = save_pile(session, user, new.name, new.asking_price_cents, deal=deal)
        low_value_cards.add_cards(session, user, move_date=start_date, cards=new.cards, cost_cents=0, pile_id=pile.id)
    session.flush()
    audit.log(session, user, "consignment.in", "consignment", deal.id, _in_words(deal))
    return deal


def hand_over(
    session: Session,
    user: User | None,
    *,
    seller: str,
    reach: str,
    start_date: date,
    terms: Terms,
    cards: list[CardHandedOver],
) -> tuple[Consignment, list[Card]]:
    """Our cards go to someone who sells them for us. They stay in 1290. Also gives back the cards that were Listed, so
    their eBay listing can be ended."""
    require(user, "hand over cards", Permission.EDIT_CARDS)
    if not cards:
        raise BookkeepingError("Pick at least one card.")
    if len({each.card_id for each in cards}) < len(cards):
        raise BookkeepingError("A card is in the list twice.")
    ours = [load_own_card(session, each.card_id) for each in cards]
    _check_not_in_show(session, ours)
    deal = _new_deal(session, OUT, seller, reach, start_date, terms)
    listed = card_leaving(session, ours, Channel.CONSIGNMENT, whole_groups=True)
    for card, each in zip(ours, cards, strict=True):
        card.status, card.consignment, card.lowest_price_cents = CardStatus.WITH_SELLER, deal, each.lowest_price_cents
        deal.cards.append(ConsignmentCard(card=card))
    session.flush()
    audit.log(session, user, "consignment.out", "consignment", deal.id, _in_words(deal))
    return deal, listed


def change(session: Session, user: User | None, deal: Consignment, *, reach: str, terms: Terms) -> None:
    """A new end date, fee or note. The fee counts for sales from now on; what is already sold keeps its own.
    Someone who may not see the fee doesn't send one, and it stays."""
    require(user, "change consignments", Permission.EDIT_CARDS)
    if not may(user, Permission.SEE_COST):
        if terms.fee_basis_points is not None or terms.fee_per_card_cents is not None:
            raise PermissionDenied("You can't change the fee: you may not see it. Leave it out, and it stays as it is.")
        terms = replace(terms, fee_basis_points=deal.fee_basis_points, fee_per_card_cents=deal.fee_per_card_cents)
    _check_terms(deal.start_date, terms)
    deal.contact.reach = reach.strip()
    _set_terms(deal, terms)
    session.flush()
    audit.log(session, user, "consignment.change", "consignment", deal.id, _in_words(deal))


def give_back(session: Session, user: User | None, deal: Consignment, card_ids: list[int], day: date) -> list[Card]:
    """Unsold cards go back: theirs leave our inventory, ours are on Hold again. All of them or none, and nothing is
    booked. Gives back the ones that were Listed, so their eBay listing can be ended."""
    require(user, "give back consigned cards", Permission.EDIT_CARDS)
    rows = _open_rows(session, deal, card_ids)
    if day < deal.start_date:
        raise BookkeepingError("A card can't go back before it was handed over.")
    if deal.direction == IN:
        _check_not_in_show(session, [row.card for row in rows])
    listed = card_leaving(session, [row.card for row in rows], Channel.CONSIGNMENT, whole_groups=True)
    for row in rows:
        if deal.direction == IN:
            row.ended_date, row.card.status = day, CardStatus.LOST
        else:
            leave(session, row.card, day)
            row.card.status = CardStatus.HOLD
    session.flush()
    serials = ", ".join(row.card.serial for row in rows)
    where = f"back to {deal.contact.name}" if deal.direction == IN else f"back from {deal.contact.name}"
    audit.log(session, user, "consignment.end", "consignment", deal.id, f"{serials}, {where}")
    return listed


def lost(
    session: Session,
    user: User | None,
    deal: Consignment,
    *,
    card_id: int,
    owed_cents: int,
    entry_date: date,
    post_now: bool = False,
) -> JournalEntry | None:
    """We lost or damaged someone else's card. What we agreed to pay its owner is a loss, and money we owe them."""
    require(user, "write off cards", Permission.BULK_CHANGE)
    if deal.direction != IN:
        raise BookkeepingError("Write off a card of ours under Returns.")
    [row] = _open_rows(session, deal, [card_id])
    row.ended_date, row.card.status = entry_date, CardStatus.LOST
    audit.log(session, user, "consignment.end", "consignment", deal.id, f"{row.card.serial}, lost or damaged")
    if not owed_cents:
        session.flush()
        return None
    words = f"Lost, belonged to {deal.contact.name}: {row.card.description}"
    entry = book(
        session,
        user,
        entry_date=entry_date,
        reference=f"Lost {row.card.serial}, consigned by {deal.contact.name}"[:160],
        source=EntrySource.CONSIGNMENT,
        channel=Channel.CONSIGNMENT,
        contact_id=deal.contact_id,
        lines=[
            LineInput(acct.account_id(session, acct.COST_OF_GOODS_SOLD), debit_cents=owed_cents, description=words),
            LineInput(account_id(session, acct.OWED_TO_CONSIGNORS), credit_cents=owed_cents, description=words),
        ],
        post_now=post_now,
    )
    row.lost_owed_cents, row.lost_entry_id = owed_cents, entry.id
    session.flush()
    return entry


def sold_by_seller(
    session: Session,
    user: User | None,
    deal: Consignment,
    *,
    card_id: int,
    sale_date: date,
    price_cents: int,
    fee: int | None = None,
    post_now: bool = False,
) -> Sale:
    """A seller sold our card: the whole price is our sale, their fee is 6070, the cost goes 1290 -> 5000, and what
    they owe us waits in 1200. No sales tax: the one who sells to the buyer collects it. ``fee`` is what they really
    kept, when it isn't what the deal says."""
    require(user, "record sales", Permission.SELL)
    if deal.direction != OUT:
        raise BookkeepingError("Sell this card like our own: the owner's part is worked out by itself.")
    [row] = _open_rows(session, deal, [card_id])
    if sale_date < deal.start_date:
        raise BookkeepingError("The card can't be sold before it was handed over.")
    kept = fee_cents(deal, price_cents) if fee is None else fee
    if price_cents <= 0 or not 0 <= kept <= price_cents:
        raise BookkeepingError("Type what it sold for, and a fee that is not more than that.")
    card = row.card
    below_lowest.check_sale(session, user, card, price_cents)
    cost = take_one_sold(card, Channel.CONSIGNMENT)
    words = f"{card.description}, sold by {deal.contact.name}"[:255]

    def line(code: str, debit: int = 0, credit: int = 0) -> LineInput:
        return LineInput(
            account_id(session, code), debit_cents=debit, credit_cents=credit, description=words, card_id=card.id
        )

    entry = book(
        session,
        user,
        entry_date=sale_date,
        reference=f"{card.serial} sold by {deal.contact.name}"[:160],
        source=EntrySource.SALE,
        channel=Channel.CONSIGNMENT,
        contact_id=deal.contact_id,
        lines=[
            line(acct.ACCOUNTS_RECEIVABLE, debit=price_cents - kept),
            line(acct.COMMISSIONS_PAID, debit=kept),
            line(acct.SALE_OF_GOODS, credit=price_cents),
            line(acct.COST_OF_GOODS_SOLD, debit=cost),
            line(acct.CARD_INVENTORY, credit=cost),
        ],
        post_now=post_now,
    )
    item = SaleItem(
        card=card,
        price_cents=price_cents,
        cost_cents=cost,
        net_after_fees_cents=price_cents - kept,
        consignment_id=deal.id,
    )
    sale = Sale(
        channel=Channel.CONSIGNMENT,
        sale_date=sale_date,
        payment_method=PAID_BY_SELLER,
        entry_id=entry.id,
        items=[item],
    )
    session.add(sale)
    session.flush()
    return sale


def pay(
    session: Session,
    user: User | None,
    *,
    contact_id: int,
    direction: ConsignmentDirection,
    amount_cents: int,
    payment_method: acct.PaymentMethod,
    paid_date: date,
    is_back: bool = False,
    post_now: bool = False,
) -> ConsignmentPayment:
    """In: we pay an owner what we owe them. Out: a seller pays us. ``is_back`` is the other way around, for what was
    paid too much, as after a refund (#727). The entry is on the money account, so the bank line is matched to it in
    Reconcile."""
    require(user, "record consignment payments", Permission.BUY)
    contact = session.get(Contact, contact_id)
    if contact is None:
        raise NotFound("This contact isn't in CARDLOT any more. Nothing was changed. Load this page again.")
    # What we pay can go on a credit card; what we are paid can't come in on one.
    we_pay = (direction == IN) != is_back
    pays_with_card = we_pay and payment_method.money_account_id is not None
    if not pays_with_card and not acct.can_be_paid_into(session, payment_method):
        raise BookkeepingError(f"This can't be paid by {acct.payment_name(session, payment_method)}.")
    open_cents = balances(session, direction).get(contact_id, 0) * (-1 if is_back else 1)
    if not 0 < amount_cents <= open_cents:
        raise BookkeepingError(f"Type an amount up to what is still open: {dollars(max(open_cents, 0))}.", Figures.COST)
    money = acct.payment_account_id(session, payment_method)
    if direction == IN:
        owed, about = account_id(session, acct.OWED_TO_CONSIGNORS), "consigned cards"
    else:
        owed, about = acct.account_id(session, acct.ACCOUNTS_RECEIVABLE), "our cards"
    debit, credit = (owed, money) if we_pay else (money, owed)
    back = " back" if is_back else ""
    reference = f"Paid {contact.name}{back} for {about}" if we_pay else f"{contact.name} paid{back} for {about}"
    entry = book(
        session,
        user,
        entry_date=paid_date,
        reference=reference[:160],
        source=EntrySource.CONSIGNMENT,
        channel=Channel.CONSIGNMENT,
        contact_id=contact_id,
        lines=[LineInput(debit, debit_cents=amount_cents), LineInput(credit, credit_cents=amount_cents)],
        post_now=post_now,
    )
    payment = ConsignmentPayment(
        contact_id=contact_id,
        direction=direction,
        paid_date=paid_date,
        amount_cents=-amount_cents if is_back else amount_cents,
        payment_method=payment_method.value,
        entry=entry,
    )
    session.add(payment)
    session.flush()
    return payment


def balances(session: Session, direction: ConsignmentDirection) -> dict[int, int]:
    """Still to be paid, by person: what we owe each owner, or what each seller owes us. Below zero when too much was
    paid, for example because a sale was refunded after we paid its owner."""
    open_cents: dict[int, int] = defaultdict(int)
    amount = SaleItem.owner_cents if direction == IN else SaleItem.net_after_fees_cents
    sold = (
        select(Consignment.contact_id, func.sum(amount))
        .join(Consignment, Consignment.id == SaleItem.consignment_id)
        .where(Consignment.direction == direction)
        .group_by(Consignment.contact_id)
    )
    if direction == OUT:
        sold = sold.where(SaleItem.outcome == SaleItemOutcome.SOLD)
    for contact_id, cents in session.execute(sold):
        open_cents[contact_id] += int(cents or 0)
    losses = (
        select(Consignment.contact_id, func.sum(ConsignmentCard.lost_owed_cents))
        .join(ConsignmentCard)
        .where(Consignment.direction == direction)
        .group_by(Consignment.contact_id)
    )
    from_piles = (
        select(Consignment.contact_id, func.sum(SalePileItem.owner_cents))
        .join(Consignment, Consignment.id == SalePileItem.consignment_id)
        .where(Consignment.direction == direction)
        .group_by(Consignment.contact_id)
    )
    lost_from_piles = (
        standing(select(Consignment.contact_id, func.sum(LowValueMove.owed_cents)))
        .join(LowValuePile, LowValuePile.id == LowValueMove.pile_id)
        .join(Consignment, Consignment.id == LowValuePile.consignment_id)
        .where(Consignment.direction == direction)
        .group_by(Consignment.contact_id)
    )
    for query in (losses, from_piles, lost_from_piles):
        for contact_id, cents in session.execute(query):
            open_cents[contact_id] += int(cents or 0)
    for payment in payments(session, direction):
        open_cents[payment.contact_id] -= payment.amount_cents
    return dict(open_cents)


def payments(session: Session, direction: ConsignmentDirection) -> list[ConsignmentPayment]:
    """Those that still stand, newest first."""
    return list(
        session.scalars(
            select(ConsignmentPayment)
            .join(JournalEntry, JournalEntry.id == ConsignmentPayment.entry_id)
            .where(ConsignmentPayment.direction == direction, JournalEntry.reversed_by_entry_id.is_(None))
            .order_by(ConsignmentPayment.paid_date.desc(), ConsignmentPayment.id.desc())
        )
    )


def all_consignments(session: Session) -> list[Consignment]:
    """Newest first."""
    return list(
        session.scalars(
            select(Consignment)
            .options(joinedload(Consignment.contact), selectinload(Consignment.cards).joinedload(ConsignmentCard.card))
            .order_by(Consignment.start_date.desc(), Consignment.id.desc())
        )
    )


def their_piles(session: Session) -> list[LowValuePile]:
    return list(session.scalars(select(LowValuePile).where(LowValuePile.consignment_id.is_not(None))))


@dataclass(frozen=True)
class PileSoFar:
    """What became of someone else's pile: how many cards are left, sold, given back and lost, and the money."""

    left: int
    sold: int
    price_cents: int  # after refunds
    owner_cents: int
    given_back: int
    lost: int
    lost_owed_cents: int


def pile_so_far(session: Session, pile: LowValuePile) -> PileSoFar:
    items = session.scalars(select(SalePileItem).where(SalePileItem.pile_id == pile.id)).all()
    sums = select(LowValueMove.kind, func.sum(LowValueMove.cards), func.sum(LowValueMove.owed_cents))
    rows = session.execute(standing(sums).where(LowValueMove.pile_id == pile.id).group_by(LowValueMove.kind))
    moved = {kind: (-cards, owed) for kind, cards, owed in rows}
    lost, owed = moved.get(LowValueMoveKind.LOST, (0, 0))
    return PileSoFar(
        left=low_value_cards.pool(session, pile_id=pile.id).cards,
        sold=sum(item.count - item.returned for item in items),
        price_cents=sum(item.price_cents - item.refunded_cents for item in items),
        owner_cents=sum(item.owner_cents for item in items),
        given_back=moved.get(LowValueMoveKind.WENT_BACK, (0, 0))[0],
        lost=lost,
        lost_owed_cents=owed,
    )


def sale_items(session: Session) -> dict[tuple[int, int], list[SaleItem]]:
    """The sales that still stand, by consignment and card. A pile of the same card can sell one at a time."""
    found: dict[tuple[int, int], list[SaleItem]] = defaultdict(list)
    standing = (SaleItemOutcome.SOLD, SaleItemOutcome.LOST_OR_REFUNDED)
    for item in session.scalars(
        select(SaleItem)
        .where(SaleItem.consignment_id.is_not(None), SaleItem.outcome.in_(standing))
        .options(joinedload(SaleItem.sale))
        .order_by(SaleItem.id)
    ):
        found[item.consignment_id, item.card_id].append(item)
    return found


def is_open(row: ConsignmentCard) -> bool:
    """Still to be sold: on our shelf when it is theirs, with the seller when it is ours."""
    if row.ended_date is not None:
        return False
    here = SELLABLE_STATUSES if row.consignment.direction == IN else {CardStatus.WITH_SELLER}
    return row.card.status in here


def late(session: Session, today: date) -> int:
    piles = low_value_cards.each_pile(session)
    return sum(
        bool(
            deal.due_date
            and deal.due_date < today
            and (
                any(is_open(row) for row in deal.cards)
                or any(pile.id in piles and piles[pile.id].cards for pile in deal.piles)
            )
        )
        for deal in all_consignments(session)
    )


def load(session: Session, consignment_id: int) -> Consignment:
    deal = session.get(Consignment, consignment_id)
    if deal is None:
        raise NotFound("This consignment isn't in CARDLOT any more. Nothing was changed. Load this page again.")
    return deal


def _open_rows(session: Session, deal: Consignment, card_ids: list[int]) -> list[ConsignmentCard]:
    if not card_ids:
        raise BookkeepingError("Pick at least one card.")
    rows = []
    for card_id in dict.fromkeys(card_ids):
        card = session.get(Card, card_id)
        if card is None or card.consignment_id != deal.id:
            raise BookkeepingError("That card is not in this consignment any more.")
        row = next((each for each in deal.cards if each.card_id == card_id and is_open(each)), None)
        if row is None:
            raise BookkeepingError(f"{card.serial} was already sold or given back.")
        rows.append(open_row(session, card))
    return rows


def _new_deal(
    session: Session, direction: ConsignmentDirection, name: str, reach: str, start_date: date, terms: Terms
) -> Consignment:
    if not name.strip():
        raise BookkeepingError("Say who it is with.")
    _check_terms(start_date, terms)
    contact = next((each for each in session.scalars(select(Contact)) if same_name(each.name, name)), None)
    if contact is None:
        contact = Contact(name=" ".join(name.split()))
        session.add(contact)
    contact.reach = reach.strip() or contact.reach or ""
    deal = Consignment(direction=direction, contact=contact, start_date=start_date)
    _set_terms(deal, terms)
    session.add(deal)
    session.flush()
    return deal


def _set_terms(deal: Consignment, terms: Terms) -> None:
    deal.due_date, deal.notes = terms.due_date, terms.notes.strip()
    deal.fee_basis_points, deal.fee_per_card_cents = terms.fee_basis_points, terms.fee_per_card_cents


def _check_terms(start_date: date, terms: Terms) -> None:
    if (terms.fee_basis_points is None) == (terms.fee_per_card_cents is None):
        raise BookkeepingError("The fee is a percentage or an amount per card. Fill in one of the two.")
    if not 0 <= (terms.fee_basis_points or 0) <= BASIS_POINTS or (terms.fee_per_card_cents or 0) < 0:
        raise BookkeepingError("The fee must be from 0% to 100%, or an amount that is not below zero.")
    if terms.due_date and terms.due_date < start_date:
        raise BookkeepingError("The end date is before the day the cards were handed over.")


def _check_not_in_show(session: Session, cards: list[Card]) -> None:
    picked = select(WhatnotShowCard).join(WhatnotShow).where(WhatnotShow.status == ShowStatus.OPEN)
    row = session.scalars(picked.where(WhatnotShowCard.card_id.in_([card.id for card in cards]))).first()
    if row:
        raise BookkeepingError(f"{row.card.serial} is picked for {row.show.name}. Save that show's results first.")


def _in_words(deal: Consignment) -> str:
    if deal.fee_per_card_cents is not None:
        fee = f"{dollars(deal.fee_per_card_cents)} a card"
    else:
        fee = f"{(deal.fee_basis_points or 0) / 100:g}%"
    count = len(deal.cards)
    piles = "".join(f", {pile.name}" for pile in deal.piles)
    return f"{count} card{'' if count == 1 else 's'}{piles}, {deal.contact.name}, fee {fee}"
