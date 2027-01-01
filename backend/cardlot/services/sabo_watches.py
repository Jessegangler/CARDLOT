"""What Sabo watches for (issue 202, part 1), and what it found.

Sabo only reads: a check counts things and saves what it found, and never changes a card, an entry or a bank line.
Each watch is one entry in WATCHES, so Jesse can add or remove one easily. A watch gives one count ("12 listings have
sat 30 days or more"), never a line per card. A finding stays while its count is above zero and is marked sorted out
by itself when it drops to zero; if it comes back, it is a new finding.

The figures come from the services the app already uses, so Sabo and the other pages agree.
"""

from __future__ import annotations

from collections.abc import Callable, Collection
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from sqlalchemy import Row, func, select
from sqlalchemy.orm import Session

from .. import audit
from ..db import one_of
from ..errors import BookkeepingError, NotFound
from ..models import (
    Card,
    CardStatus,
    EntrySource,
    FeedLine,
    FeedLineStatus,
    JournalEntry,
    Notification,
    Payout,
    PayoutStatus,
    PeriodLock,
    SaboCheck,
    SaboFinding,
    SaboWatchSetting,
    SatTooLongRung,
    ShowStatus,
    User,
    WhatnotShow,
    utcnow,
)
from ..permissions import Permission, may, require
from . import consignments, ebay_health, ebay_terms, features, grading
from .inventory_summary import IN_STOCK_STATUSES, attention
from .lots import lot_figures
from .price_check import check_prices
from .receipts import count_by_entry
from .shipping import count_waiting
from .still_live import count_still_live

HIDE_DAYS = 7
JOBS = ("sales", "acquisitions", "bookkeeping", "operations")


@dataclass(frozen=True)
class Watch:
    """One thing Sabo looks for. ``say`` turns the count (and the number, if any) into the line Sabo shows.
    ``number_words`` says what the number means, e.g. "days"; None means the watch has no number."""

    key: str
    job: str
    about: str  # what it looks for, for "What Sabo watches"
    say: Callable[[int, int | None], str]
    count: Callable[[Session, date, int | None], int]
    link: dict[str, str]  # where its button goes, in the app's link shape
    source: str  # where the figures come from, for the tab
    number: int | None = None
    number_words: str = ""
    number_range: tuple[int, int] = (1, 365)
    bell: bool = False
    # Rings in its own way rather than once per finding: "sat too long" once per purchase, its cheap cards on Mondays.
    rings_itself: bool = False
    # The cards it means, for a watch about cards: its button opens exactly those in Inventory (#264).
    cards: Callable[[Session, date, int | None], list[Card] | list[Row]] | None = None
    # Can't be switched off, and says more than a count: ``tell`` gives its line (#231, step 5).
    always_on: bool = False
    tell: Callable[[Session], str] | None = None
    # Who gets it (#582). SEE_COST also for one that only compares with a cost: its number can be moved to find that
    # cost. Our newest sale of a card counts too, because a show may have split its price by cost.
    needs: Permission = Permission.SEE_BOOKS
    # ``about`` and ``source`` without the names of what the business turned off (#492), for a watch that names any.
    reword: Callable[[Collection[str]], tuple[str, str]] | None = None

    def words(self, off: Collection[str]) -> tuple[str, str]:
        """What it looks for and where its figures come from, as shown to this business."""
        return self.reword(off) if self.reword else (self.about, self.source)


def _plural(count: int, one: str, many: str) -> str:
    return f"{count:,} {one if count == 1 else many}"


def _cards(cards: list[Card]) -> int:
    return sum(card.group_count for card in cards)


def _many(cards: Callable[[Session, date, int | None], list[Card]]) -> Callable[[Session, date, int | None], int]:
    """The count of a watch about cards, counting each card in a group."""
    return lambda session, today, number: _cards(cards(session, today, number))


def _in_status(session: Session, status: CardStatus) -> list[Card]:
    return list(session.scalars(select(Card).where(Card.status == status)))


def _listed_too_long(session: Session, today: date, days: int | None) -> list[Card]:
    before = today - timedelta(days=days or 30)
    listed = _in_status(session, CardStatus.LISTED)
    return [card for card in listed if card.listed_date and card.listed_date <= before]


def _listed_without_price(session: Session, _today: date, _number: int | None) -> list[Card]:
    return [card for card in _in_status(session, CardStatus.LISTED) if card.listed_price_cents is None]


def number_of(session: Session, key: str) -> int:
    """A watch's number as the business set it, or its default."""
    row = session.get(SaboWatchSetting, key)
    return row.number if row is not None and row.number is not None else BY_KEY[key].number


def _sat_too_long(
    session: Session, today: date, cheap: bool, days: int | None = None, dollars: int | None = None
) -> list:
    """The purchases that sat too long (#264). The days for sports without a season are the main watch's number, the
    cheap line is the cheap watch's, in dollars; each watch passes its own and reads the other's."""
    from .sat_too_long import sat_too_long  # here, so the two modules never import each other

    days = days or number_of(session, "sat_too_long")
    dollars = dollars or number_of(session, "sat_too_long_cheap")
    found = sat_too_long(session, today, no_season_days=days, cheap_cents=dollars * 100)
    return [purchase for purchase in found if purchase.cheap is cheap]


def _purchases_sat_too_long(session: Session, today: date, days: int | None) -> int:
    """Purchases with cards that sat unsold through a season, or the days for sports without one (#264): one each."""
    return len(_sat_too_long(session, today, cheap=False, days=days))


def _cheap_cards_sat_too_long(session: Session, today: date, dollars: int | None) -> int:
    """Cards under the cheap line that sat too long, for the Monday summary (#264)."""
    return sum(purchase.cards for purchase in _sat_too_long(session, today, cheap=True, dollars=dollars))


def _cards_of(session: Session, purchases: list) -> list[Row]:
    """What ``card_ids`` needs of each card. Whole cards take seconds when most of a big inventory sat too long."""
    ids = [card_id for purchase in purchases for card_id in purchase.card_ids]
    return list(session.execute(select(Card.id, Card.purchase_date, Card.lot).where(one_of(Card.id, ids))))


def _hold_unassigned(session: Session, _today: date, _number: int | None) -> list[Card]:
    return [card for card in _in_status(session, CardStatus.HOLD) if not card.assigned_to]


def _hold_worth_selling(session: Session, today: date, percent: int | None) -> list[Card]:
    """Cards on Hold that we sold the same card for, away from eBay, at least this percent over what we paid (#265).
    Never asks eBay, and never goes by a price read on eBay."""
    over = 1 + (percent or 0) / 100
    hold = [card for card in _in_status(session, CardStatus.HOLD) if not card.is_someone_elses]
    worth = check_prices(session, None, hold, today).checks if hold else []
    by_id = {card.id: card for card in hold}
    return [
        by_id[check.card_id]
        for check in worth
        if check.market_cents and check.market_cents >= by_id[check.card_id].cost_cents * over
    ]


def is_too_low(price_cents: int | None, worth_cents: int | None, percent: int | None) -> bool:
    """Asking this percent or more under what the card is worth. With nothing to go by, no opinion."""
    under = 1 - (percent or 15) / 100
    return bool(worth_cents) and price_cents is not None and price_cents <= worth_cents * under


def is_too_high(price_cents: int | None, worth_cents: int | None, percent: int | None) -> bool:
    over = 1 + (percent or 25) / 100
    return bool(worth_cents) and price_cents is not None and price_cents >= worth_cents * over


def _listed_and_worth(session: Session, today: date) -> list[tuple[Card, int | None]]:
    """Each listed card of ours with what it's worth: our newest own sale of the same card away from eBay (#265)."""
    in_auction = ebay_terms.auction_cards(session)  # bidders set that price
    listed = [
        card
        for card in _in_status(session, CardStatus.LISTED)
        if not card.is_someone_elses and card.id not in in_auction
    ]
    worth = {check.card_id: check.market_cents for check in check_prices(session, None, listed, today).checks}
    return [(card, worth.get(card.id)) for card in listed] if listed else []


def _listed_too_low(session: Session, today: date, percent: int | None) -> list[Card]:
    worth_each = _listed_and_worth(session, today)
    return [card for card, worth in worth_each if is_too_low(card.listed_price_cents, worth, percent)]


def _listed_too_high(session: Session, today: date, percent: int | None) -> list[Card]:
    worth_each = _listed_and_worth(session, today)
    return [card for card, worth in worth_each if is_too_high(card.listed_price_cents, worth, percent)]


def _used(off: Collection[str], places: tuple[tuple[str, str], ...]) -> str:
    """The words for those places the business still uses, as "a, b and c"; "" when it uses none."""
    words = [word for feature, word in places if feature not in off]
    return " and ".join([", ".join(words[:-1]), words[-1]] if len(words) > 1 else words)


def _hold_worth_selling_words(off: Collection[str]) -> tuple[str, str]:
    ebay = "ebay" not in off
    about = f"Cards on Hold we've sold the same card for, {'away from eBay, ' if ebay else ''}for more than we paid"
    where = _used(off, (("whatnot", "on Whatnot"), ("direct", "by DM"), ("in_person", "in person")))
    source = f"Our own sales {where + ' ' if where else ''}in the last 180 days"
    return about, source + (". eBay's prices are never used" if ebay else "")


def _unshipped_words(off: Collection[str]) -> tuple[str, str]:
    channels = _used(off, (("ebay", "eBay"), ("whatnot", "Whatnot"), ("direct", "DM")))
    sales = f"{channels} sales" if channels else "Sales"
    return "Sold cards that still have to ship", f"{sales}, until someone clicks Shipped"


def _lots_paid_back(session: Session, today: date, percent: int | None) -> int:
    """Lots at least this percent paid back that still have cards here, or paid back in the last week."""
    share = (percent or 80) / 100
    lots = [lot for lot in lot_figures(session) if lot.cost_cents and not lot.sales_missing]
    nearly = [
        lot
        for lot in lots
        if lot.cards_in_stock and lot.paid_back_on is None and lot.received_cents >= lot.cost_cents * share
    ]
    just = [lot for lot in lots if lot.paid_back_on and lot.paid_back_on >= today - timedelta(days=HIDE_DAYS)]
    return len(nearly) + len(just)


def _missing_purchase_facts(session: Session, _today: date, _number: int | None) -> list[Card]:
    stock = session.scalars(select(Card).where(Card.status.in_(IN_STOCK_STATUSES)))
    return [card for card in stock if not card.is_someone_elses and (card.purchase_date is None or not card.lot)]


def _bank_lines_waiting(session: Session, today: date, days: int | None) -> int:
    before = today - timedelta(days=days or 7)
    waiting = select(func.count()).where(FeedLine.status == FeedLineStatus.UNMATCHED, FeedLine.line_date < before)
    return session.scalar(waiting) or 0


def _payouts_in_draft(session: Session, today: date, days: int | None) -> int:
    payouts = session.scalars(select(Payout).where(Payout.status == PayoutStatus.DRAFT))
    before = today - timedelta(days=days or 3)
    return len([payout for payout in payouts if payout.imported_at.date() < before])


def _last_month_open(session: Session, today: date, day: int | None) -> int:
    if today.day <= (day or 10):
        return 0
    last_month = (today.replace(day=1) - timedelta(days=1)).strftime("%Y-%m")
    locked = session.scalars(select(PeriodLock).where(PeriodLock.month == last_month)).first()
    return 0 if locked else 1


def _expenses_without_receipt(session: Session, _today: date, _number: int | None) -> int:
    with_receipt = set(count_by_entry(session))
    expenses = session.scalars(
        select(JournalEntry.id).where(
            JournalEntry.source == EntrySource.EXPENSE,
            JournalEntry.reversed_by_entry_id.is_(None),
            JournalEntry.reverses_entry_id.is_(None),
        )
    )
    return len([entry_id for entry_id in expenses if entry_id not in with_receipt])


def _shows_without_results(session: Session, today: date, _number: int | None) -> int:
    open_shows = select(func.count()).where(WhatnotShow.status == ShowStatus.OPEN, WhatnotShow.show_date < today)
    return session.scalar(open_shows) or 0


def _shows_coming_up(session: Session, today: date, days: int | None) -> int:
    until = today + timedelta(days=1 if days is None else days)
    planned = select(func.count()).where(
        WhatnotShow.status == ShowStatus.OPEN, WhatnotShow.show_date >= today, WhatnotShow.show_date <= until
    )
    return session.scalar(planned) or 0


def _whatnot_awaiting_payout(session: Session, today: date, _number: int | None) -> int:
    return attention(session, today).whatnot_awaiting_payout


def _grading_due_soon(session: Session, today: date, days: int | None) -> int:
    return grading.due_soon(session, today, 7 if days is None else days)


def _still_live_on_ebay(session: Session, _today: date, _number: int | None) -> int:
    return count_still_live(session)


def _still_to_ship(session: Session, today: date, days: int | None) -> int:
    return count_waiting(session, today, days or 2)


def _ebay_stopped(session: Session, _today: date, _number: int | None) -> int:
    """The cards that could sell twice while CARDLOT can't end eBay listings; 1 when none are listed."""
    problem = ebay_health.problem_now(session)
    if problem is None:
        return 0
    return 1 if problem.kind in ebay_health.LISTINGS_ARE_FINE else max(1, len(ebay_health.cards_at_risk(session)))


def _ebay_words(session: Session) -> str:
    problem = ebay_health.problem_now(session)
    return f"{problem.title}. {problem.body}" if problem else "eBay works again"


def _grading_late(session: Session, today: date, _number: int | None) -> int:
    return grading.late(session, today)


def _consignments_late(session: Session, today: date, _number: int | None) -> int:
    return consignments.late(session, today)


INVENTORY = {"screen": "inventory", "tab": "db"}
WHATNOT = {"screen": "inventory", "tab": "whatnot"}
AT_GRADER = {"screen": "inventory", "tab": "grading"}
EBAY_STOPPED = "ebay_stopped"
SABO_OPERATIONS = {"screen": "sabo", "tab": "ops"}
SAT_TOO_LONG = {"screen": "sabo", "tab": "sell"}  # the list of the cards meant, on Sabo's Sell tab
PRICES = {"screen": "sabo", "tab": "sell"}  # each with its price, what it's worth and where that comes from

WATCHES: list[Watch] = [
    Watch(
        "listed_too_long",
        "sales",
        "Listings that have sat a long time",
        lambda n, days: f"{_plural(n, 'listing has', 'listings have')} sat {days} days or more",
        _many(_listed_too_long),
        INVENTORY,
        "Inventory: each card's listed date",
        number=30,
        number_words="days",
        cards=_listed_too_long,
        needs=Permission.SEE_CARDS,
    ),
    Watch(
        "listed_without_price",
        "sales",
        "Listed cards with no asking price",
        lambda n, _: f"{_plural(n, 'listed card has', 'listed cards have')} no price",
        _many(_listed_without_price),
        INVENTORY,
        "Inventory: listed cards' asking price",
        cards=_listed_without_price,
        needs=Permission.SEE_CARDS,
    ),
    Watch(
        "sat_too_long",
        "sales",
        "Purchases with cards that sat unsold through a season",
        lambda n, _: f"{_plural(n, 'purchase has', 'purchases have')} cards that sat unsold too long",
        _purchases_sat_too_long,
        SAT_TOO_LONG,
        "Inventory: each card's purchase date, sport and lot; the seasons on Sabo's page",
        number=365,
        number_words="days",
        rings_itself=True,
        cards=lambda session, today, days: _cards_of(session, _sat_too_long(session, today, cheap=False, days=days)),
        needs=Permission.SEE_COST,
    ),
    Watch(
        "sat_too_long_cheap",
        "sales",
        "Cheap cards that sat unsold too long",
        lambda n, dollars: (
            f"{_plural(n, 'card', 'cards')} under ${dollars or 20} {'has' if n == 1 else 'have'} sat too long"
        ),
        _cheap_cards_sat_too_long,
        SAT_TOO_LONG,
        "Inventory: cards under the line by asking price, or cost when there is none. Said in the bell on Mondays",
        number=20,
        number_words="dollars",
        number_range=(1, 1000),
        rings_itself=True,
        cards=lambda session, today, dollars: _cards_of(
            session, _sat_too_long(session, today, cheap=True, dollars=dollars)
        ),
        needs=Permission.SEE_COST,
    ),
    Watch(
        "hold_unassigned",
        "sales",
        "Cards on Hold that nobody is assigned to",
        lambda n, _: f"{_plural(n, 'card on Hold has', 'cards on Hold have')} nobody assigned",
        _many(_hold_unassigned),
        INVENTORY,
        "Inventory: Hold cards' Assigned to",
        cards=_hold_unassigned,
        needs=Permission.SEE_CARDS,
    ),
    Watch(
        "hold_worth_selling",
        "sales",
        "Cards on Hold we've sold the same card for, away from eBay, for more than we paid",
        lambda n, percent: (
            f"{_plural(n, 'card on Hold looks', 'cards on Hold look')} worth selling: "
            f"we sold the same card for {percent}% or more over cost"
        ),
        _many(_hold_worth_selling),
        INVENTORY,
        "Our own sales on Whatnot, by DM and in person in the last 180 days. eBay's prices are never used",
        number=20,
        number_words="% over cost",
        number_range=(0, 1000),
        cards=_hold_worth_selling,
        needs=Permission.SEE_COST,
        reword=_hold_worth_selling_words,
    ),
    Watch(
        "listed_too_low",
        "sales",
        "Listed cards that look priced too low",
        lambda n, pct: f"{_plural(n, 'listed card looks', 'listed cards look')} priced {pct}% or more too low",
        _many(_listed_too_low),
        PRICES,
        "Asking price against our own sales of the same card away from eBay, last 180 days. Sabo never changes a price",
        number=15,
        number_words="% under",
        number_range=(1, 90),
        cards=_listed_too_low,
        needs=Permission.SEE_COST,
    ),
    Watch(
        "listed_too_high",
        "sales",
        "Listed cards that look priced too high",
        lambda n, pct: f"{_plural(n, 'listed card looks', 'listed cards look')} priced {pct}% or more too high",
        _many(_listed_too_high),
        PRICES,
        "Asking price against our own sales of the same card away from eBay, last 180 days. Sabo never changes a price",
        number=25,
        number_words="% over",
        number_range=(1, 500),
        cards=_listed_too_high,
        needs=Permission.SEE_COST,
    ),
    Watch(
        "lots_paid_back",
        "acquisitions",
        "Lots nearly or just paid back",
        lambda n, percent: f"{_plural(n, 'lot is', 'lots are')} {percent}% or more paid back, or just paid back",
        _lots_paid_back,
        {"screen": "inventory", "tab": "lots"},
        "Inventory › Lots: money back against each lot's cost",
        number=80,
        number_words="% paid back",
        number_range=(1, 100),
        needs=Permission.SEE_COST,
    ),
    Watch(
        "missing_purchase_facts",
        "acquisitions",
        "Cards in stock with no purchase date or no lot",
        lambda n, _: f"{_plural(n, 'card is', 'cards are')} missing a purchase date or a lot",
        _many(_missing_purchase_facts),
        INVENTORY,
        "Inventory: each card's purchase date and lot",
        cards=_missing_purchase_facts,
        needs=Permission.SEE_CARDS,
    ),
    Watch(
        "bank_lines_waiting",
        "bookkeeping",
        "Bank lines waiting to be reconciled",
        lambda n, days: (
            f"{_plural(n, 'bank line has', 'bank lines have')} waited more than {days} days to be reconciled"
        ),
        _bank_lines_waiting,
        {"screen": "bookkeeping", "books": "reconcile"},
        "Bookkeeping › Reconcile: unmatched bank lines",
        number=7,
        number_words="days",
        bell=True,
    ),
    Watch(
        "payouts_in_draft",
        "bookkeeping",
        "Payouts left as drafts",
        lambda n, days: f"{_plural(n, 'payout has', 'payouts have')} been a draft for more than {days} days",
        _payouts_in_draft,
        {"screen": "bookkeeping", "books": "payouts"},
        "Bookkeeping › Payouts: draft payouts and when they came in",
        number=3,
        number_words="days",
        bell=True,
    ),
    Watch(
        "last_month_open",
        "bookkeeping",
        "Last month not locked yet",
        lambda _n, day: f"Last month is still not locked, and it is past the {_ordinal(day or 10)}",
        _last_month_open,
        {"screen": "bookkeeping", "books": "month"},
        "Bookkeeping › Month-end close: locked months",
        number=10,
        number_words="th of the month",
        number_range=(1, 28),
        bell=True,
    ),
    Watch(
        "expenses_without_receipt",
        "bookkeeping",
        "Expenses with no receipt attached",
        lambda n, _: f"{_plural(n, 'expense has', 'expenses have')} no receipt attached",
        _expenses_without_receipt,
        {"screen": "bookkeeping", "books": "journals"},
        "Bookkeeping: expense entries and their receipts",
    ),
    Watch(
        "shows_without_results",
        "operations",
        "Whatnot shows whose date has passed without results saved",
        lambda n, _: f"{_plural(n, 'Whatnot show has', 'Whatnot shows have')} passed without results saved",
        _shows_without_results,
        WHATNOT,
        "Inventory: Whatnot shows and their results",
        bell=True,
        needs=Permission.SEE_CARDS,
    ),
    Watch(
        "shows_coming_up",
        "operations",
        "Whatnot shows coming up",
        lambda n, days: (
            f"{_plural(n, 'Whatnot show is', 'Whatnot shows are')} on in the next {_plural(days, 'day', 'days')}"
        ),
        _shows_coming_up,
        WHATNOT,
        "Inventory: planned Whatnot shows",
        number=1,
        number_words="days",
        bell=True,
        needs=Permission.SEE_CARDS,
    ),
    Watch(
        "whatnot_awaiting_payout",
        "operations",
        "Cards sold on Whatnot still waiting for their payout",
        lambda n, _: f"{_plural(n, 'card sold on Whatnot waits', 'cards sold on Whatnot wait')} for their payout",
        _whatnot_awaiting_payout,
        {"screen": "bookkeeping", "books": "payouts"},
        "Whatnot results, and the payouts brought in",
        needs=Permission.SEE_CARDS,
    ),
    Watch(
        "grading_due_soon",
        "operations",
        "Cards due back from a grader soon",
        lambda n, days: f"{_plural(n, 'grading submission is', 'grading submissions are')} due back within {days} days",
        _grading_due_soon,
        AT_GRADER,
        "Inventory › At grader: expected return dates",
        number=7,
        number_words="days",
        bell=True,
        needs=Permission.SEE_CARDS,
    ),
    Watch(
        "grading_late",
        "operations",
        "Cards a grader should have sent back by now",
        lambda n, _: f"{_plural(n, 'grading submission is', 'grading submissions are')} past the expected return date",
        _grading_late,
        AT_GRADER,
        "Inventory › At grader: return dates that have passed",
        bell=True,
        needs=Permission.SEE_CARDS,
    ),
    Watch(
        "consignments_late",
        "operations",
        "Consigned cards past the date they were due back",
        lambda n, _: f"{_plural(n, 'consignment is', 'consignments are')} past the date the cards were due back",
        _consignments_late,
        {"screen": "inventory", "tab": "consignment"},
        "Inventory › Consignment: the date each one ends",
        bell=True,
        needs=Permission.SEE_CARDS,
    ),
    Watch(
        "still_live_on_ebay",
        "operations",
        "Cards that left us while still listed on eBay",
        lambda n, _: f"{_plural(n, 'card has', 'cards have')} left us but may still be on sale on eBay",
        _still_live_on_ebay,
        SABO_OPERATIONS,
        "Cards sold, traded or taken off while Listed, until someone ticks that the eBay listing is ended",
        bell=True,
        needs=Permission.SEE_CARDS,
    ),
    Watch(
        "still_to_ship",
        "operations",
        "Sold cards that still have to ship",
        lambda n, days: (
            f"{_plural(n, 'sold card still has', 'sold cards still have')} to ship "
            f"after {_plural(days or 2, 'day', 'days')} or more"
        ),
        _still_to_ship,
        SABO_OPERATIONS,
        "eBay, Whatnot and DM sales, until someone clicks Shipped",
        number=2,
        number_words="days",
        bell=True,
        needs=Permission.SEE_CARDS,
        reword=_unshipped_words,
    ),
    Watch(
        EBAY_STOPPED,
        "operations",
        "Whether CARDLOT can still end eBay listings and see eBay's orders",
        lambda n, _: f"{_plural(n, 'card', 'cards')} could sell twice: CARDLOT can't end eBay listings",
        _ebay_stopped,
        SABO_OPERATIONS,
        "What eBay answered at the last checks. It can't be switched off: a card could sell twice",
        bell=True,
        rings_itself=True,  # ebay_health.keep_notice, at once and not at the next hourly look
        always_on=True,
        tell=_ebay_words,
        needs=Permission.SEE_CARDS,
    ),
]
BY_KEY = {watch.key: watch for watch in WATCHES}


def link_of(watch: Watch) -> dict[str, str]:
    """Where its button goes. In Inventory, to exactly the cards it means."""
    return {**watch.link, "watch": watch.key} if watch.cards and watch.link == INVENTORY else watch.link


def watch_for(user: User, key: str) -> Watch | None:
    """None too for a watch this person may not see, as if it didn't exist."""
    watch = BY_KEY.get(key)
    return watch if watch is not None and may(user, watch.needs) else None


def card_ids(
    session: Session, user: User, key: str, today: date, bought: date | None = None, lot: str | None = None
) -> list[int]:
    """The cards one watch means now, with its number as the business set it. ``bought`` and ``lot``: only those of
    one purchase."""
    watch = watch_for(user, key)
    if watch is None or watch.cards is None:
        raise NotFound(f"Sabo has no watch about cards called {key!r}.")
    found = watch.cards(session, today, None if watch.number is None else number_of(session, key))
    return [
        card.id
        for card in found
        if (bought is None or card.purchase_date == bought) and (lot is None or card.lot == lot)
    ]


def _ordinal(day: int) -> str:
    suffix = "th" if 11 <= day % 100 <= 13 else {1: "st", 2: "nd", 3: "rd"}.get(day % 10, "th")
    return f"{day}{suffix}"


@dataclass(frozen=True)
class WatchState:
    watch: Watch
    active: bool
    number: int | None
    bell: bool


def watch_states(session: Session) -> list[WatchState]:
    """Every watch with the business's settings, or its defaults where nobody changed it."""
    saved = {row.watch: row for row in session.scalars(select(SaboWatchSetting))}
    states = []
    for watch in WATCHES:
        row = saved.get(watch.key)
        if row is None or watch.always_on:
            states.append(WatchState(watch, True, watch.number, watch.bell))
        else:
            number = row.number if watch.number is not None and row.number is not None else watch.number
            states.append(WatchState(watch, row.active, number, row.bell))
    return states


def states_for(session: Session, user: User) -> list[WatchState]:
    """The watches this person may see."""
    return [state for state in watch_states(session) if may(user, state.watch.needs)]


def change_watch(
    session: Session,
    user: User,
    key: str,
    *,
    active: bool | None = None,
    number: int | None = None,
    bell: bool | None = None,
) -> WatchState:
    """Any partner may change a watch; the accountant's login can't. Each change shows in History."""
    require(user, "change what Sabo watches", Permission.LIST_ON_EBAY)
    watch = watch_for(user, key)
    if watch is None:
        raise NotFound(f"Sabo has no watch called {key!r}.")
    if watch.always_on and (active is False or bell is False):
        raise BookkeepingError(f'"{watch.about}" is always on: a card could sell twice without it.')
    if number is not None:
        if watch.number is None:
            raise BookkeepingError(f'"{watch.about}" has no number to change.')
        low, high = watch.number_range
        if not low <= number <= high:
            raise BookkeepingError(f"Pick a number from {low} to {high}.")
    state = next(state for state in watch_states(session) if state.watch.key == key)
    row = session.get(SaboWatchSetting, key)
    if row is None:
        row = SaboWatchSetting(watch=key, active=state.active, number=state.number, bell=state.bell)
        session.add(row)
    changes = []
    if active is not None and active != state.active:
        row.active = active
        changes.append("on" if active else "off")
    if number is not None and number != state.number:
        row.number = number
        changes.append(f"{state.number} -> {number} {watch.number_words}")
    if bell is not None and bell != state.bell:
        row.bell = bell
        changes.append("rings the bell" if bell else "no bell")
    if changes:
        audit.log(session, user, "sabo.watch", "sabo_watch", key, f"{watch.about}: {', '.join(changes)}")
    session.flush()
    return next(state for state in watch_states(session) if state.watch.key == key)


@dataclass(frozen=True)
class Found:
    """One line in Sabo's box."""

    finding: SaboFinding
    watch: Watch
    text: str


def run_checks(session: Session, today: date, now: datetime | None = None) -> list[SaboFinding]:
    """Look once at everything Sabo watches and save what changed. Returns the findings that are new this time.
    Only reads the books: it adds or closes rows in sabo_findings, and adds a notice for a new finding whose watch
    rings the bell. A finding that stays gets no second notice; one that is sorted out and comes back gets a new one.
    One that was found before someone ticked Bell gets its notice at the next check, unless it is put off.
    So even the first look at a full inventory sends at most one notice per watch."""
    now = now or utcnow()
    still_open = select(SaboFinding).where(SaboFinding.resolved_at.is_(None))
    open_rows = {row.watch: row for row in session.scalars(still_open)}
    new = []
    for state in watch_states(session):
        row = open_rows.get(state.watch.key)
        count = state.watch.count(session, today, state.number) if state.active else 0
        if count and row is None:
            row = SaboFinding(watch=state.watch.key, count=count, first_seen_at=now, last_seen_at=now)
            session.add(row)
            new.append(row)
        elif count and row is not None:
            row.count, row.last_seen_at = count, now
        elif row is not None:
            row.resolved_at = now
            continue
        if row is None or not state.bell or row.rang_at is not None or state.watch.rings_itself:
            continue
        if row.hidden_until is None or row.hidden_until <= today:
            session.add(_notice(session, state, count))
            row.rang_at = now
    _ring_sat_too_long(session, today, watch_states(session))
    ebay_health.keep_notice(session, now)
    session.add(SaboCheck(checked_at=now))
    session.flush()
    return new


def _ring_sat_too_long(session: Session, today: date, states: list[WatchState]) -> None:
    """Each purchase that sat too long rings once, all those found at one check in one notice; cards under the
    cheap line only in one line on Mondays (#264). Nothing rings for a watch that is off, has no bell, or is put off."""
    by_key = {state.watch.key: state for state in states}
    open_rows = {
        row.watch: row for row in session.scalars(select(SaboFinding).where(SaboFinding.resolved_at.is_(None)))
    }

    def may_ring(key: str) -> bool:
        state, row = by_key[key], open_rows.get(key)
        hidden = row is not None and row.hidden_until is not None and row.hidden_until > today
        return state.active and state.bell and not hidden

    if may_ring("sat_too_long"):
        rung = {
            (row.purchase_date, row.lot)
            for row in session.scalars(select(SatTooLongRung).where(SatTooLongRung.kind == "purchase"))
        }
        new = [p for p in _sat_too_long(session, today, cheap=False) if (p.purchase_date, p.lot) not in rung]
        if new:
            session.add(_purchases_notice(session, new))
            session.add_all(SatTooLongRung(kind="purchase", purchase_date=p.purchase_date, lot=p.lot) for p in new)
    cheap = by_key["sat_too_long_cheap"]
    said_this_monday = select(SatTooLongRung.id).where(
        SatTooLongRung.kind == "weekly", SatTooLongRung.purchase_date == today
    )
    if today.weekday() == 0 and may_ring(cheap.watch.key) and session.scalar(said_this_monday) is None:
        session.add(SatTooLongRung(kind="weekly", purchase_date=today, lot=""))
        count = _cheap_cards_sat_too_long(session, today, cheap.number)
        if count:
            session.add(_notice(session, cheap, count))


def bought_together(session: Session) -> dict[tuple[date | None, str], int]:
    """How many cards each purchase had, sold ones too, by its date and lot."""
    totals = select(Card.purchase_date, Card.lot, func.sum(Card.group_count)).group_by(Card.purchase_date, Card.lot)
    return {(bought, lot): cards for bought, lot, cards in session.execute(totals)}


def purchase_words(purchase, totals: dict[tuple[date | None, str], int]) -> str:
    """ "31 of the 50 cards from TEST show (August 2025) haven't sold". ``totals`` is ``bought_together``."""
    total = totals[purchase.purchase_date, purchase.lot]
    bought = f"{purchase.purchase_date:%B %Y}"
    where = (
        f"{purchase.lot} ({bought})"
        if purchase.lot
        else f"the purchase of {purchase.purchase_date:%b} {purchase.purchase_date.day}, {purchase.purchase_date.year}"
    )
    if purchase.cards == total:
        verb = "hasn't" if purchase.cards == 1 else "haven't"
        return f"{_plural(purchase.cards, 'card', 'cards')} from {where} {verb} sold"
    return f"{purchase.cards} of the {total} cards from {where} haven't sold"


def _purchases_notice(session: Session, purchases: list) -> Notification:
    totals = bought_together(session)
    lines = [purchase_words(purchase, totals) for purchase in purchases]
    title = lines[0] if len(lines) == 1 else f"{len(lines)} purchases have cards that sat unsold too long"
    advice = "Try a lower price on the listed ones, and list or take the rest to a show. Sabo only suggests."
    return Notification(
        title=f"Sabo: {title}"[:255],
        body="\n".join([*lines, advice] if len(lines) > 1 else [advice]),
        screen=notice_screen(SAT_TOO_LONG),
        kind="sabo_sales",
    )


def _notice(session: Session, state: WatchState, count: int) -> Notification:
    """One notice under the bell, of the watch's job's kind, so each person can switch Sabo's news off by job."""
    watch = state.watch
    _, source = watch.words(features.turned_off(session))
    return Notification(
        title=f"Sabo: {watch.say(count, state.number)}",
        body=f"Sabo found this on its check ({source}). Change what Sabo watches on Sabo's page.",
        screen=notice_screen(link_of(watch)),
        kind=f"sabo_{watch.job}",
    )


def notice_screen(link: dict[str, str]) -> str:
    """Where the notice opens, in the one word notifications keep: a Bookkeeping screen, "inventory" or "sabo". With
    the page after a colon where it matters: "inventory:<watch>" for exactly its cards, "sabo:sell" for the list."""
    if "books" in link:
        return link["books"]
    page = link.get("watch") or (link.get("tab") if link["screen"] == "sabo" else None)
    return f"{link['screen']}:{page}" if page else link["screen"]


def suggestions(session: Session, user: User, today: date) -> list[Found]:
    """What Sabo found and is still true, newest first, leaving out what someone put off with "Not now"."""
    states = {state.watch.key: state for state in states_for(session, user)}
    rows = session.scalars(
        select(SaboFinding)
        .where(SaboFinding.resolved_at.is_(None))
        .order_by(SaboFinding.first_seen_at.desc(), SaboFinding.id.desc())
    )
    found = []
    for row in rows:
        state = states.get(row.watch)
        if state is None or not state.active:
            continue
        if row.hidden_until and row.hidden_until > today and can_put_off(session, state.watch):
            continue
        tell = state.watch.tell
        found.append(Found(row, state.watch, tell(session) if tell else state.watch.say(row.count, state.number)))
    return found


def can_put_off(session: Session, watch: Watch) -> bool:
    """ "Not now" isn't for the eBay watch while cards could sell twice."""
    if not watch.always_on:
        return True
    problem = ebay_health.problem_now(session)
    if problem is None or problem.kind in ebay_health.LISTINGS_ARE_FINE:
        return True
    return not ebay_health.cards_at_risk(session)


def look_at_ebay_watch(session: Session) -> None:
    """Right after each eBay check, without waiting for the hourly look: open, update or close its line and its
    notice."""
    now = utcnow()
    count = _ebay_stopped(session, now.date(), None)
    row = session.scalars(
        select(SaboFinding).where(SaboFinding.watch == EBAY_STOPPED, SaboFinding.resolved_at.is_(None))
    ).first()
    if count and row is None:
        session.add(SaboFinding(watch=EBAY_STOPPED, count=count, first_seen_at=now, last_seen_at=now))
    elif count:
        row.count, row.last_seen_at = count, now
    elif row is not None:
        row.resolved_at = now
    ebay_health.keep_notice(session, now)


def last_checked(session: Session) -> datetime | None:
    return session.scalar(select(func.max(SaboCheck.checked_at)))


def not_now(session: Session, user: User, finding_id: int, today: date) -> SaboFinding:
    """Hide a line for a week. It comes back after that if it still applies."""
    require(user, "put off Sabo's suggestions", Permission.LIST_ON_EBAY)
    row = session.get(SaboFinding, finding_id)
    if row is None or row.resolved_at is not None or (row.watch in BY_KEY and watch_for(user, row.watch) is None):
        raise NotFound("That suggestion is already sorted out.")
    if row.watch in BY_KEY and not can_put_off(session, BY_KEY[row.watch]):
        raise BookkeepingError("This one can't be put off while cards could sell twice on eBay.")
    row.hidden_until = today + timedelta(days=HIDE_DAYS)
    about = BY_KEY[row.watch].about if row.watch in BY_KEY else row.watch
    audit.log(session, user, "sabo.not_now", "sabo_finding", row.id, f"{about}: not now, for {HIDE_DAYS} days")
    return row
