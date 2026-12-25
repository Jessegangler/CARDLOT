"""Checks whether the payouts in a Whatnot Ledger can be booked (issue #139, "The rule that keeps the books safe").

Whatnot doesn't say which orders a payout covers. Our reading: every Completed row after the previous payout, up to
this one. So a payout is only ready when those rows add up to it to the cent, and every sale has its line in a weekly
report that adds up too. Otherwise it says exactly what is missing. Nothing here saves or books anything.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from enum import StrEnum

from ..money import dollars
from .whatnot_payout import LedgerRow, LedgerStatus, LedgerType, WeeklyRow, WeeklyType, WhatnotFiles, monday_of

# The Ledger's time zone isn't known. Any zone on earth is at most 14 hours ahead of UTC and 12 behind it.
MOST_AHEAD_OF_UTC = timedelta(hours=14)
MOST_BEHIND_UTC = timedelta(hours=12)
NO_DATE_LAST = datetime.max.replace(tzinfo=UTC)

# Which weekly lines can belong to a Ledger row. A type we don't know may fit too; the payout then waits because of it.
FITTING_TYPES = {
    LedgerType.SALES: (WeeklyType.ORDER_EARNINGS, WeeklyType.ORDER_REFUND, WeeklyType.UNKNOWN),
    LedgerType.TIP: (WeeklyType.TIPS, WeeklyType.UNKNOWN),
    LedgerType.ADJUSTMENT: (WeeklyType.ORDER_REFUND, WeeklyType.SHIPPING_CHARGE, WeeklyType.UNKNOWN),
}


class Problem(StrEnum):
    DOES_NOT_ADD_UP = "does_not_add_up"
    FIRST_PAYOUT_NOT_PROVEN = "first_payout_not_proven"
    MISSING_WEEKLY_REPORT = "missing_weekly_report"
    SALE_NOT_IN_REPORT = "sale_not_in_report"
    MORE_THAN_ONE_MATCH = "more_than_one_match"
    WEEKLY_LINE_DOES_NOT_ADD_UP = "weekly_line_does_not_add_up"
    UNKNOWN_TYPE = "unknown_type"
    UNKNOWN_STATUS = "unknown_status"
    NOT_US_DOLLARS = "not_us_dollars"
    FAILED_PAYOUT = "failed_payout"


@dataclass(frozen=True)
class Reason:
    problem: Problem
    message: str


@dataclass
class PayoutRow:
    """One Ledger row under a payout, with its weekly line if there is exactly one that fits."""

    ledger: LedgerRow
    weekly: WeeklyRow | None = None
    reasons: list[Reason] = field(default_factory=list)
    missing_weeks: list[date] = field(default_factory=list)
    note: str = ""  # worth showing, but the payout doesn't wait for it

    def stop(self, problem: Problem, message: str) -> None:
        """The payout with this row has to wait. The message goes on after naming the row."""
        self.reasons.append(Reason(problem, f"{_describe(self.ledger)} {message}"))


@dataclass
class WhatnotPayout:
    payout: LedgerRow
    rows: list[PayoutRow]
    reasons: list[Reason]  # why it can't be booked yet; empty means ready

    @property
    def ready(self) -> bool:
        return not self.reasons

    @property
    def amount_cents(self) -> int:
        """The money that goes to the bank. The Ledger may write it with a plus or a minus."""
        return abs(self.payout.amount_cents)

    @property
    def rows_total_cents(self) -> int:
        return sum(row.ledger.amount_cents for row in self.rows)

    @property
    def missing_weeks(self) -> list[date]:
        """The Mondays of the weekly reports that may be missing."""
        return sorted({week for row in self.rows for week in row.missing_weeks})


@dataclass
class WhatnotCheck:
    payouts: list[WhatnotPayout]
    after_last_payout: list[PayoutRow]  # still in the Whatnot balance
    processing: list[LedgerRow]  # held by Whatnot, so in no payout yet


def check_payouts(files: WhatnotFiles) -> WhatnotCheck:
    """Put each Completed row under its payout, join it to its weekly line, and say what each payout still needs."""
    completed = [row for row in files.ledger if row.status == LedgerStatus.COMPLETED]
    # A payout comes after the rows of the same second, because it covers everything up to it.
    completed.sort(key=lambda row: (row.completed_at, row.type == LedgerType.PAYOUT))
    joined = _join([row for row in completed if row.type != LedgerType.PAYOUT], files.weekly)
    joined_rows = iter(joined)

    payouts: list[WhatnotPayout] = []
    waiting: list[PayoutRow] = []
    for row in completed:
        if row.type != LedgerType.PAYOUT:
            waiting.append(next(joined_rows))
            continue
        payout = WhatnotPayout(payout=row, rows=waiting, reasons=[])
        payout.reasons = _total_reasons(payout, is_first=not payouts)
        payout.reasons += dict.fromkeys(reason for joined_row in waiting for reason in joined_row.reasons)
        payouts.append(payout)
        waiting = []
    _flag_unknown_statuses(payouts, files.ledger)
    _flag_failed_payouts(payouts, [row.ledger for row in joined])
    return WhatnotCheck(
        payouts=payouts,
        after_last_payout=waiting,
        processing=[row for row in files.ledger if row.status == LedgerStatus.PROCESSING],
    )


def unique_weekly_rows(reports: list[list[WeeklyRow]]) -> list[WeeklyRow]:
    """All weekly lines, where a line that is in several reports counts once.

    With a transaction ID that is easy. Without one, two equal lines in one report are two real ones (two tips of
    $1.00), so we keep as many as the report with the most of them has.
    """
    kept: dict[object, list[WeeklyRow]] = {}
    for report in reports:
        in_report: dict[object, list[WeeklyRow]] = defaultdict(list)
        for row in report:
            in_report[(row.transaction_id, row.booking_facts) if row.transaction_id else row].append(row)
        for key, rows in in_report.items():
            real = rows[:1] if rows[0].transaction_id else rows
            if len(real) > len(kept.get(key, [])):
                kept[key] = real
    # Oldest first: with equal tips, an early row then never takes the only line that fits a later one.
    return sorted((row for rows in kept.values() for row in rows), key=lambda row: row.completed_at or NO_DATE_LAST)


def _join(ledger_rows: list[LedgerRow], reports: list[list[WeeklyRow]]) -> list[PayoutRow]:
    """Join over the whole Ledger at once, oldest first, so a weekly line can never serve two payouts."""
    weeks_given = {row.week_start for report in reports for row in report}
    by_order: dict[str, list[WeeklyRow]] = defaultdict(list)
    for weekly in unique_weekly_rows(reports):
        by_order[weekly.order_id].append(weekly)

    used: set[int] = set()
    joined = []
    for ledger in ledger_rows:
        row = PayoutRow(ledger)
        joined.append(row)
        if ledger.type == LedgerType.UNKNOWN:
            row.stop(Problem.UNKNOWN_TYPE, "has a type CARDLOT doesn't know.")
            continue
        same_order = by_order[ledger.order_id]
        fitting = [weekly for weekly in same_order if _fits(ledger, weekly)]
        free = [weekly for weekly in fitting if id(weekly) not in used]
        if not free:
            _explain_no_match(row, weeks_given)
        elif len({weekly.booking_facts for weekly in fitting}) > 1:
            row.stop(Problem.MORE_THAN_ONE_MATCH, "fits more than one line in the weekly reports.")
        else:
            # Several lines that book the same (two tips of $1.00) can stand in for each other.
            row.weekly = free[0]
            used.add(id(free[0]))
            if len(fitting) > 1:
                row.note = f"{len(fitting)} equal lines in the weekly reports fit this row."
            _check_weekly_line(row, row.weekly)
    return joined


def _fits(ledger: LedgerRow, weekly: WeeklyRow) -> bool:
    if weekly.amount_cents != ledger.amount_cents or weekly.type not in FITTING_TYPES[ledger.type]:
        return False
    if ledger.order_id:
        return True
    if weekly.completed_at is None or ledger.completed_at is None:
        return False
    earliest, latest = _possible_utc(ledger.completed_at)
    return earliest <= weekly.completed_at.replace(tzinfo=None) <= latest


def _possible_utc(ledger_time: datetime) -> tuple[datetime, datetime]:
    return ledger_time - MOST_AHEAD_OF_UTC, ledger_time + MOST_BEHIND_UTC


def _explain_no_match(row: PayoutRow, weeks_given: set[date]) -> None:
    possible_weeks = sorted({monday_of(moment) for moment in _possible_utc(row.ledger.completed_at)})
    row.missing_weeks = [week for week in possible_weeks if week not in weeks_given]
    if row.missing_weeks:
        # Without the row's name, so that a week that many rows wait for is asked for once.
        weeks = " or ".join(_week_name(week) for week in row.missing_weeks)
        row.reasons.append(Reason(Problem.MISSING_WEEKLY_REPORT, f"Add the weekly report for {weeks}."))
    elif row.ledger.type == LedgerType.SALES:
        row.stop(Problem.SALE_NOT_IN_REPORT, "has no line of its own with that order and amount in the weekly reports.")
    else:
        # The Ledger has the whole amount of a tip or a charge, so only what kind of charge it is stays open.
        row.note = "Not in the weekly reports."


def _check_weekly_line(row: PayoutRow, weekly: WeeklyRow) -> None:
    if weekly.type == WeeklyType.UNKNOWN:
        row.stop(Problem.UNKNOWN_TYPE, f"is '{weekly.raw_type}' in the weekly report, a type CARDLOT doesn't know.")
    if weekly.currency != "USD":
        row.stop(Problem.NOT_US_DOLLARS, f"is in '{weekly.currency}' in the weekly report, not in US dollars.")
    if not weekly.adds_up:
        rest = dollars(weekly.price_cents - sum(weekly.fees_cents))
        row.stop(Problem.WEEKLY_LINE_DOES_NOT_ADD_UP, f"has a price less fees of {rest} in the weekly report.")


def _total_reasons(payout: WhatnotPayout, is_first: bool) -> list[Reason]:
    if payout.rows_total_cents == payout.amount_cents:
        return []
    totals = f"its rows add up to {dollars(payout.rows_total_cents)}, not {dollars(payout.amount_cents)}"
    if is_first:
        text = (
            f"This is the first payout in the Ledger file and {totals}. Earlier rows may be cut off, because an export "
            "covers at most 31 days, so it can't be proven. Export a Ledger that starts before the previous payout."
        )
        return [Reason(Problem.FIRST_PAYOUT_NOT_PROVEN, text)]
    # The export filters on the Created Date, so an old sale that completed late can be missing here as well.
    text = f"The payout doesn't add up: {totals}. A sale made before the first day of the Ledger file would be missing."
    return [Reason(Problem.DOES_NOT_ADD_UP, text)]


def _flag_unknown_statuses(payouts: list[WhatnotPayout], ledger_rows: list[LedgerRow]) -> None:
    """A row that is neither Processing nor Completed may or may not count, so the next payout after it waits."""
    for row in ledger_rows:
        if row.status != LedgerStatus.UNKNOWN:
            continue
        moment = row.completed_at or row.created_at
        payout = next((payout for payout in payouts if payout.payout.completed_at >= moment), None)
        if payout:
            text = f"{_describe(row)} has the status '{row.raw_status}', which CARDLOT doesn't know."
            payout.reasons.append(Reason(Problem.UNKNOWN_STATUS, text))


def _flag_failed_payouts(payouts: list[WhatnotPayout], other_rows: list[LedgerRow]) -> None:
    """A failed payout comes back into the balance. How it looks isn't known, so all that may be one wait."""
    if len({payout.payout.amount_cents > 0 for payout in payouts}) > 1:
        text = "Some payouts in this Ledger have a plus and others a minus, so one may be a failed payout coming back."
        for payout in payouts:
            payout.reasons.append(Reason(Problem.FAILED_PAYOUT, text))
    for row in other_rows:
        speaks_of_payout = "payout" in f"{row.raw_type} {row.message}".casefold()
        # A fee for a payout also speaks of it, but takes money off. A sale may just have the word in its title.
        comes_back = row.type == LedgerType.UNKNOWN or (row.type == LedgerType.ADJUSTMENT and row.amount_cents > 0)
        if not (speaks_of_payout and comes_back):
            continue
        text = f"{_describe(row)} may be a failed payout coming back."
        for payout in payouts:
            holds_the_row = any(joined.ledger is row for joined in payout.rows)
            same_amount_before = (
                payout.amount_cents == abs(row.amount_cents) and payout.payout.completed_at <= row.completed_at
            )
            if holds_the_row or same_amount_before:
                payout.reasons.append(Reason(Problem.FAILED_PAYOUT, text))


def _describe(row: LedgerRow) -> str:
    order = f", order {row.order_id}" if row.order_id else ""
    return f"The {row.raw_type or 'untyped'} row of {dollars(row.amount_cents)} (Ledger line {row.row_number}{order})"


def _week_name(monday: date) -> str:
    sunday = monday + timedelta(days=6)
    end = f"{sunday:%B} {sunday.day}" if sunday.month != monday.month else str(sunday.day)
    return f"{monday:%B} {monday.day} to {end}"
