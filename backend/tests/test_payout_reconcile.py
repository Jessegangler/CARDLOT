"""Sabo in Reconcile: the eBay payout CSV dropped on its bank line is imported, booked and matched in one step."""

import pytest
from conftest import get_user
from test_ebay_payouts import CASE_1, stock_card

from cardlot.errors import BookkeepingError, ImportRefused, PermissionDenied
from cardlot.models import FeedLineStatus, Payout, PayoutStatus
from cardlot.services import feeds
from cardlot.services.payout_reconcile import reconcile_with_payout_file

HEADER = '"Date","Description","Comments","Check Number","Amount","Balance"'


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def bank_line(session, user, description, amount):
    feeds.import_bank_file(session, user, f'{HEADER}\n"12/16/2026","{description}","","","{amount}",""\n')
    (line,) = feeds.unmatched_lines(session)
    return line


def test_clean_payout_is_booked_and_matched_to_the_line(session, approver):
    stock_card(session, approver)
    line = bank_line(session, approver, "EBAY COM PAYMENTS", "$41.03")  # no payout ID in the bank text

    result = reconcile_with_payout_file(session, approver, line, CASE_1.encode(), "payout.csv", None)

    assert result.reconciled and result.payout.status == PayoutStatus.RECONCILED
    assert line.status == FeedLineStatus.RECONCILED


def test_payout_needing_review_waits_in_payouts(session, approver):
    line = bank_line(session, approver, "EBAY COM PAYMENTS", "$41.03")  # no card in stock: the order needs a look

    result = reconcile_with_payout_file(session, approver, line, CASE_1.encode(), "payout.csv", None)

    assert not result.reconciled and result.payout.status == PayoutStatus.DRAFT
    assert line.status == FeedLineStatus.UNMATCHED


def test_wrong_amount_imports_nothing_and_keeps_no_copy(session, approver, tmp_path):
    line = bank_line(session, approver, "EBAY COM PAYMENTS", "$99.00")
    with pytest.raises(BookkeepingError, match="No payout"):
        reconcile_with_payout_file(session, approver, line, CASE_1.encode(), "payout.csv", tmp_path)
    assert not (tmp_path / "uploads").exists()


def test_the_payout_file_is_kept_once_it_fits(session, approver, tmp_path):
    stock_card(session, approver)
    line = bank_line(session, approver, "EBAY COM PAYMENTS", "$41.03")
    reconcile_with_payout_file(session, approver, line, CASE_1.encode(), "payout.csv", tmp_path)
    assert len(list((tmp_path / "uploads").iterdir())) == 1


def test_other_files_are_refused(session, approver):
    line = bank_line(session, approver, "WHATNOT PAYOUT", "$41.03")
    with pytest.raises(ImportRefused, match="eBay payout CSVs"):
        reconcile_with_payout_file(session, approver, line, b'"a","b"\n"1","2"\n', "whatnot.csv", None)
    assert session.query(Payout).count() == 0


def test_only_the_approver(session, approver):
    line = bank_line(session, approver, "EBAY COM PAYMENTS", "$41.03")
    with pytest.raises(PermissionDenied):
        reconcile_with_payout_file(session, get_user(session, "test-partner"), line, CASE_1.encode(), "p.csv", None)
