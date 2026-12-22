"""Compare with Xero (issue #140): the Journal Report against the books, account by account. Made-up journals only."""

from datetime import date, datetime

import pytest
from conftest import BANK, TEST_PASSWORD, get_user, sign_in
from sqlalchemy import func, select
from test_go_live import journal_report, workbook_bytes

from cardlot.db import session_scope
from cardlot.errors import ImportRefused, PermissionDenied
from cardlot.models import Account, AuditLog, JournalEntry, Role
from cardlot.services import go_live
from cardlot.services.auth import create_user
from cardlot.services.xero_comparison import compare

FIRST_DAY = date(2026, 1, 1)
NOV_30 = date(2026, 11, 30)
DEC_31 = date(2026, 12, 31)
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

NOVEMBER_SALE = (1, "TEST November sale", datetime(2026, 11, 10), [(None, BANK, 300, 0), ("4000", "Sales", 0, 300)])
DECEMBER_SALE = (2, "TEST December sale", datetime(2026, 12, 5), [(None, BANK, 500, 0), ("4000", "Sales", 0, 500)])
DECEMBER_FEE = (3, "TEST bank fee", datetime(2026, 12, 9), [("6030", "Bank Fees", 12.34, 0), (None, BANK, 0, 12.34)])


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


@pytest.fixture
def practice_books(session, approver, book):
    """As in issue #141: Xero's history up to November 30, then December entered in CARDLOT."""
    go_live.import_xero_journals(session, approver, journal_report(NOVEMBER_SALE), (FIRST_DAY, NOV_30))
    book(date(2026, 12, 5), BANK, "4000", 50000, "TEST sale")
    session.flush()


def by_code(result):
    return {account.code or account.name: account for account in result.accounts}


def compare_december(session, user, *journals):
    return compare(session, user, journal_report(*journals), FIRST_DAY, DEC_31)


def test_books_that_match_have_no_difference(session, approver, practice_books):
    result = compare_december(session, approver, NOVEMBER_SALE, DECEMBER_SALE)
    assert all(account.matches for account in result.accounts)
    bank = by_code(result)[BANK]
    assert (bank.xero.balance_cents, bank.cardlot.balance_cents) == (80000, 80000)
    assert (bank.xero.month_cents, bank.cardlot.month_cents) == (50000, 50000)
    assert (result.month_from, result.last_journal_date) == (date(2026, 12, 1), date(2026, 12, 5))


def test_one_cent_off_comes_first_with_its_entries_side_by_side(session, approver, practice_books, book):
    book(date(2026, 12, 9), "6030", BANK, 1235, "TEST bank fee")
    book(date(2026, 12, 12), "6000", "2230", 700, "TEST not in Xero")
    result = compare_december(session, approver, NOVEMBER_SALE, DECEMBER_SALE, DECEMBER_FEE)
    assert [account.matches for account in result.accounts] == sorted(account.matches for account in result.accounts)
    bank = by_code(result)[BANK]
    assert (bank.difference_cents, bank.month_difference_cents) == (-1, -1)
    assert [(entry.amount_cents, entry.has_match) for entry in bank.xero_entries] == [(50000, True), (-1234, False)]
    assert [(entry.amount_cents, entry.has_match) for entry in bank.cardlot_entries] == [(50000, True), (-1235, False)]
    assert by_code(result)["6030"].difference_cents == 1
    assert by_code(result)["4000"].matches


def test_an_older_difference_is_not_mistaken_for_a_december_one(session, approver, practice_books):
    older = (9, "TEST older fee", datetime(2026, 10, 1), [("6030", "Bank Fees", 1, 0), (None, BANK, 0, 1)])
    bank = by_code(compare_december(session, approver, NOVEMBER_SALE, older, DECEMBER_SALE))[BANK]
    assert (bank.difference_cents, bank.month_difference_cents) == (100, 0)


def test_two_months_that_cancel_out_still_do_not_match(session, approver, practice_books):
    """The sale is in November in Xero and in December in CARDLOT: the balance agrees, December does not."""
    wrong_month = (2, "TEST sale", datetime(2026, 11, 30), DECEMBER_SALE[3])
    in_december = (4, "TEST", datetime(2026, 12, 2), [("6030", "Bank Fees", 1, 0), ("6000", "Advertising", 0, 1)])
    bank = by_code(compare_december(session, approver, NOVEMBER_SALE, wrong_month, in_december))[BANK]
    assert (bank.difference_cents, bank.month_difference_cents, bank.matches) == (0, 50000, False)


def test_an_account_on_one_side_only_is_shown(session, approver, practice_books, book):
    book(date(2026, 12, 12), "6000", BANK, 700)
    only_xero = (5, "TEST", datetime(2026, 12, 3), [("6999", "TEST Old Account", 5, 0), (None, BANK, 0, 5)])
    accounts = by_code(compare_december(session, approver, NOVEMBER_SALE, DECEMBER_SALE, only_xero))
    assert (accounts["6999"].in_xero, accounts["6999"].in_cardlot) == (True, False)
    assert (accounts["6999"].name, accounts["6999"].difference_cents) == ("TEST Old Account", -500)
    assert (accounts["6000"].in_xero, accounts["6000"].in_cardlot) == (False, True)
    assert accounts["6000"].difference_cents == 700


def test_something_entered_twice_is_marked_once(session, approver, practice_books, book):
    book(date(2026, 12, 6), BANK, "4000", 50000, "TEST the same sale again")
    bank = by_code(compare_december(session, approver, NOVEMBER_SALE, DECEMBER_SALE))[BANK]
    assert [entry.has_match for entry in bank.cardlot_entries] == [True, False]


@pytest.mark.parametrize(
    ("journals", "message"),
    [
        ([NOVEMBER_SALE], "stops at Nov 10, 2026, before the month you are comparing"),
        ([(6, "TEST", datetime(2027, 1, 2), DECEMBER_SALE[3]), DECEMBER_SALE], "outside the dates you gave"),
        ([(7, "TEST", datetime(2026, 12, 2), [("6030", "Bank Fees", 1, 0)])], "do not balance"),
    ],
)
def test_the_wrong_file_is_refused(session, approver, practice_books, journals, message):
    with pytest.raises(ImportRefused, match=message):
        compare_december(session, approver, *journals)


def test_only_the_approver_can_compare(session, practice_books):
    with pytest.raises(PermissionDenied):
        compare_december(session, get_user(session, "test-partner"), DECEMBER_SALE)


def report_file(*journals):
    return {"file": ("Xero to Dec 31.xlsx", workbook_bytes(journal_report(*journals)), XLSX)}


DATES = {"date_from": "2026-01-01", "date_to": "2026-12-31"}


def test_comparing_saves_nothing(client, tmp_path):
    def saved():
        with session_scope(client.app.state.session_factory) as session:
            counts = [session.scalar(select(func.count()).select_from(t)) for t in (JournalEntry, Account, AuditLog)]
        return counts, sorted(tmp_path.rglob("*"))

    headers = sign_in(client, "test-approver")
    before = saved()
    unknown = (8, "TEST", datetime(2026, 12, 3), [("6999", "TEST Old Account", 5, 0), (None, BANK, 0, 5)])
    response = client.post(
        "/api/bookkeeping/xero-comparison", files=report_file(DECEMBER_SALE, unknown), data=DATES, headers=headers
    )
    assert response.status_code == 200
    assert {account["code"] for account in response.json()["accounts"]} == {"", "4000", "6999"}
    assert saved() == before


def test_another_kind_of_file_or_user_is_refused(client):
    headers = sign_in(client, "test-approver")
    for name, data in (("TEST.csv", b"a,b\n1,2"), ("TEST.xlsx", workbook_bytes([["TEST"]]))):
        response = client.post(
            "/api/bookkeeping/xero-comparison", files={"file": (name, data)}, data=DATES, headers=headers
        )
        assert response.status_code == 400
    with session_scope(client.app.state.session_factory) as session:
        create_user(session, "test-partner", TEST_PASSWORD, Role.PARTNER)
    response = client.post(
        "/api/bookkeeping/xero-comparison",
        files=report_file(DECEMBER_SALE),
        data=DATES,
        headers=sign_in(client, "test-partner"),
    )
    assert response.status_code == 403
