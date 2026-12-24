"""A business year that doesn't start in January (#428): made-up figures, a year from July."""

from __future__ import annotations

from datetime import date

import pytest
from conftest import BANK, get_user

from cardlot.errors import BookkeepingError
from cardlot.services import beside_profit, business, dashboard, periods, statements, year_end

SALES = "4000"
JULY = {"legal_name": "Test Cards LLC", "first_month": 7}


def test_the_books_follow_a_business_year_from_july(session, book):
    approver = get_user(session, "test-approver")
    business.save(session, approver, JULY)
    book(date(2026, 6, 30), BANK, SALES, 10000)  # the last day of business year 2025
    book(date(2026, 7, 1), BANK, SALES, 30000)
    book(date(2027, 6, 30), BANK, SALES, 500)

    sheet = statements.balance_sheet(session, date(2027, 6, 30))
    assert sheet.amounts(statements.CURRENT_YEAR_EARNINGS) == (30500,)
    assert dashboard.dashboard(session, date(2026, 8, 1)).profit_year_to_date.net_profit_cents == 30000
    assert year_end.tax_summary(session, 2025).net_profit_cents == 10000
    months = beside_profit.beside_profit(session, 2026)
    assert (months[0].month, months[-1].month, months[-1].booked) == ("2026-07", "2027-06", 1)
    assert year_end.year_end_package(session, 2026, None)
    june = {check.key: check for check in periods.close_checks(session, "2027-06")}
    assert "lock June" in june["profit_split"].detail
    assert "profit_split" not in {check.key for check in periods.close_checks(session, "2026-12")}
    assert periods.split_year_profit(session, approver, 2026).entry_date == date(2027, 6, 30)


def test_the_first_month_is_fixed_once_a_profit_is_split(session, book):
    approver = get_user(session, "test-approver")
    book(date(2026, 3, 1), BANK, SALES, 900)
    periods.split_year_profit(session, approver, 2026)
    with pytest.raises(BookkeepingError, match="profit is split"):
        business.save(session, approver, JULY)
    # Saving the other details still works.
    assert business.save(session, approver, {"legal_name": "Test Cards LLC"}).first_month == 1
