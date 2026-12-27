"""Several eBay payout files dropped on Reconcile at once (services/payout_batch.py)."""

import json
from datetime import date

import pytest
from conftest import get_user, sign_in
from sqlalchemy import func, select
from test_ebay_payouts import CASE_1, payout_file, stock_card

from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import FeedLine, FeedLineStatus, JournalEntry, Payout, PayoutStatus
from cardlot.services import ebay_payouts, feeds
from cardlot.services.payout_batch import ApprovedPayout, BatchStatus, PayoutFile, approve_payouts, review_files

HEADER = '"Date","Description","Comments","Check Number","Amount","Balance"'


def order_file(ref, serial="", item="20.00", amount=None):
    """A payout of one order with no fees: it comes to the item's price."""
    return payout_file(
        amount or item,
        f'"Dec 10, 2026","Order","TEST-ORDER-{ref}","{item}","Dec 15, 2026","{ref}","--","--",'
        f'"TEST card","{serial}","{item}","0.00","0.00","0.00","{item}","--"',
    )


def as_file(name, text):
    return PayoutFile(name, text.encode())


def bank_lines(session, user, *rows):
    """Statement lines from (date, text, amount), oldest first."""
    body = "\n".join(f'"{day}","{text}","","","{amount}",""' for day, text, amount in rows)
    feeds.import_bank_file(session, user, f"{HEADER}\n{body}\n")
    return feeds.unmatched_lines(session)


def deposit(session, amount_cents):
    return session.scalars(select(FeedLine).where(FeedLine.amount_cents == amount_cents)).one()


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


@pytest.fixture
def two_payouts(session, approver):
    """Two clean payouts, $41.03 and $20.00, each with its deposit at the bank."""
    first, second = stock_card(session, approver), stock_card(session, approver, cost_cents=700)
    bank_lines(session, approver, ("12/16/2026", "EBAY COM ONE", "$41.03"), ("12/16/2026", "EBAY COM TWO", "$20.00"))
    assert first.serial == "CL-000001"
    return [as_file("one.csv", CASE_1), as_file("two.csv", order_file("TEST-PAYOUT-2", second.serial))]


def test_review_finds_each_deposit_and_shows_the_entries_but_saves_nothing(session, approver, two_payouts):
    entries_before = session.scalar(select(func.count(JournalEntry.id)))
    first, second = review_files(session, approver, two_payouts)

    assert [first.status, second.status] == [BatchStatus.READY] * 2
    assert (first.deposit.description, second.deposit.description) == ("EBAY COM ONE", "EBAY COM TWO")
    assert [entry.reference for entry in second.entries] == [
        "eBay Payout TEST-PAYOUT-2",
        "COGS - eBay payout TEST-PAYOUT-2",
    ]
    assert second.entries[1].debit_total_cents == 700
    assert session.scalar(select(func.count(Payout.id))) == 0
    assert session.scalar(select(func.count(JournalEntry.id))) == entries_before


def test_approve_books_and_matches_them_all_and_keeps_the_files(session, approver, two_payouts, tmp_path):
    approved = [ApprovedPayout(row.payout_ref, row.deposit.id) for row in review_files(session, approver, two_payouts)]
    results = approve_payouts(session, approver, two_payouts, approved, tmp_path)

    assert all(result.reconciled for result in results)
    assert {payout.status for payout in session.scalars(select(Payout))} == {PayoutStatus.RECONCILED}
    assert feeds.unmatched_lines(session) == []
    assert len(list((tmp_path / "uploads").iterdir())) == 2


def test_files_with_a_problem_wait_and_do_not_hold_up_the_rest(session, approver, two_payouts):
    files = [
        as_file("not-ebay.csv", '"a","b"\n"1","2"\n'),
        as_file("no-deposit.csv", order_file("TEST-NO-DEPOSIT", item="33.00")),
        as_file("bad-total.csv", order_file("TEST-BAD-TOTAL", amount="19.00")),
        *two_payouts,
        as_file("one-again.csv", CASE_1),
    ]
    rows = {row.file_name: row for row in review_files(session, approver, files)}

    assert rows["one.csv"].status == rows["two.csv"].status == BatchStatus.READY
    assert rows["not-ebay.csv"].status == BatchStatus.BLOCKED
    assert "says $19.00" in rows["bad-total.csv"].reason
    assert "twice" in rows["one-again.csv"].reason
    # Its order has no card, so that comes first; the deposit is looked for once the card is picked.
    assert rows["no-deposit.csv"].status == BatchStatus.NEEDS_A_LOOK

    approved = [ApprovedPayout(row.payout_ref, row.deposit.id) for row in rows.values() if row.deposit]
    assert [result.reconciled for result in approve_payouts(session, approver, files, approved, None)] == [True, True]


def test_a_payout_already_booked_is_blocked(session, approver, two_payouts):
    row = review_files(session, approver, two_payouts)[0]
    approve_payouts(session, approver, two_payouts, [ApprovedPayout(row.payout_ref, row.deposit.id)], None)
    first, second = review_files(session, approver, two_payouts)
    assert first.status == BatchStatus.BLOCKED and "already booked" in first.reason
    assert second.status == BatchStatus.READY


def test_a_clean_payout_with_no_deposit_yet_is_blocked(session, approver):
    card = stock_card(session, approver)
    bank_lines(session, approver, ("11/01/2026", "EBAY COM", "$20.00"))  # weeks too early to be this payout
    (row,) = review_files(session, approver, [as_file("a.csv", order_file("TEST-A", card.serial))])
    assert row.status == BatchStatus.BLOCKED and "No open $20.00 deposit" in row.reason


def test_two_possible_deposits_wait_for_a_pick(session, approver):
    card = stock_card(session, approver)
    lines = bank_lines(session, approver, ("12/16/2026", "EBAY A", "$20.00"), ("12/17/2026", "EBAY B", "$20.00"))
    files = [as_file("a.csv", order_file("TEST-A", card.serial))]
    (row,) = review_files(session, approver, files)
    assert row.status == BatchStatus.PICK_DEPOSIT and row.deposit is None
    assert {line.id for line in row.deposits} == {line.id for line in lines}

    (result,) = approve_payouts(session, approver, files, [ApprovedPayout("TEST-A", lines[1].id)], None)
    assert result.reconciled and lines[0].status == FeedLineStatus.UNMATCHED


def test_the_payout_id_in_the_bank_text_settles_it(session, approver):
    card = stock_card(session, approver)
    bank_lines(session, approver, ("12/16/2026", "EBAY PTEST-A", "$20.00"), ("12/17/2026", "EBAY B", "$20.00"))
    (row,) = review_files(session, approver, [as_file("a.csv", order_file("TEST-A", card.serial))])
    assert row.status == BatchStatus.READY and row.deposit.description == "EBAY PTEST-A"


def test_a_deposit_that_does_not_say_ebay_waits_for_a_pick(session, approver):
    card = stock_card(session, approver)
    bank_lines(session, approver, ("12/16/2026", "MOBILE DEPOSIT", "$20.00"))
    (row,) = review_files(session, approver, [as_file("a.csv", order_file("TEST-A", card.serial))])
    assert row.status == BatchStatus.PICK_DEPOSIT and "does not say eBay" in row.reason


def test_two_payouts_that_fit_one_deposit_both_wait_and_only_one_can_take_it(session, approver):
    cards = [stock_card(session, approver), stock_card(session, approver)]
    (line,) = bank_lines(session, approver, ("12/16/2026", "EBAY COM", "$20.00"))
    refs = ["TEST-A", "TEST-B"]
    files = [as_file(f"{ref}.csv", order_file(ref, card.serial)) for ref, card in zip(refs, cards, strict=True)]
    assert {row.status for row in review_files(session, approver, files)} == {BatchStatus.PICK_DEPOSIT}

    first, second = approve_payouts(session, approver, files, [ApprovedPayout(ref, line.id) for ref in refs], None)
    assert first.reconciled
    assert not second.reconciled and "already" in second.problem
    assert [payout.payout_ref for payout in session.scalars(select(Payout))] == ["TEST-A"]


def test_an_order_with_no_card_goes_to_payouts_as_a_draft(session, approver):
    files = [as_file("a.csv", order_file("TEST-A"))]
    (row,) = review_files(session, approver, files)
    assert row.status == BatchStatus.NEEDS_A_LOOK and "no card" in row.reason
    (result,) = approve_payouts(session, approver, files, [ApprovedPayout("TEST-A", None)], None)
    assert not result.reconciled and result.payout.status == PayoutStatus.DRAFT


def test_a_file_with_several_payouts_is_one_row_each(session, approver):
    cards = [stock_card(session, approver), stock_card(session, approver)]
    texts = [
        order_file(ref, card.serial, item) for ref, card, item in zip("AB", cards, ("20.00", "30.00"), strict=True)
    ]
    both = "\n".join([*texts[0].strip().splitlines()[2:], texts[1].strip().splitlines()[-1]])
    bank_lines(session, approver, ("12/16/2026", "EBAY COM", "$20.00"), ("12/16/2026", "EBAY COM", "$30.00"))
    rows = review_files(session, approver, [as_file("month.csv", both)])
    assert [(row.payout_ref, row.status) for row in rows] == [("A", BatchStatus.READY), ("B", BatchStatus.READY)]


def test_nothing_ticked_and_not_the_approver_are_refused(session, approver, two_payouts):
    with pytest.raises(BookkeepingError, match="Tick"):
        approve_payouts(session, approver, two_payouts, [], None)
    with pytest.raises(PermissionDenied):
        review_files(session, get_user(session, "test-partner"), two_payouts)


def test_over_http_nothing_is_saved_until_everything_approved_is_done(client):
    """On a real file, where SQLite could save part of the work early (db.start_transaction)."""
    headers = sign_in(client, "test-approver")
    upload = [("files", ("a.csv", order_file("TEST-A"), "text/csv"))]
    (row,) = client.post("/api/bookkeeping/payout-batch/review", headers=headers, files=upload).json()
    assert (row["payout_ref"], row["status"], row["net_cents"]) == ("TEST-A", "needs_a_look", 2000)
    assert client.get("/api/bookkeeping/payouts", headers=headers).json() == []

    approve = "/api/bookkeeping/payout-batch/approve"
    bad = client.post(approve, headers=headers, files=upload, data={"approved": "nonsense"})
    assert bad.status_code == 400
    choices = json.dumps([{"payout_ref": "TEST-A"}, {"payout_ref": "TEST-NOT-IN-THE-FILES"}])
    assert client.post(approve, headers=headers, files=upload, data={"approved": choices}).status_code == 400
    assert client.get("/api/bookkeeping/payouts", headers=headers).json() == []

    choices = json.dumps([{"payout_ref": "TEST-A"}])
    (result,) = client.post(approve, headers=headers, files=upload, data={"approved": choices}).json()
    (payout,) = client.get("/api/bookkeeping/payouts", headers=headers).json()
    assert result["payout_id"] == payout["id"] and payout["status"] == "draft"


def days_booked(session, payout):
    return {session.get(JournalEntry, each).entry_date for each in (payout.entry_id, payout.cogs_entry_id)}


def test_the_entries_get_the_day_the_bank_shows_also_when_it_is_picked(session, approver, tmp_path):
    cards = [stock_card(session, approver) for _ in range(2)]
    rows = [("12/18/2026", "EBAY COM ONE", "$20.00"), ("12/21/2026", "EBAY COM TWO", "$20.00")]
    bank_lines(session, approver, *rows)
    files = [as_file(f"{ref}.csv", order_file(ref, card.serial)) for ref, card in zip("AB", cards, strict=True)]
    lines = {line.line_date.day: line.id for line in feeds.unmatched_lines(session)}
    picked = [ApprovedPayout("A", lines[21]), ApprovedPayout("B", lines[18])]

    booked = [result.payout for result in approve_payouts(session, approver, files, picked, tmp_path)]

    assert [days_booked(session, payout) for payout in booked] == [{date(2026, 12, 21)}, {date(2026, 12, 18)}]


def test_a_draft_follows_the_bank_and_a_posted_payout_keeps_its_day(session, approver):
    first, second = stock_card(session, approver), stock_card(session, approver)
    drafts = [
        ebay_payouts.import_ebay_file(session, None, order_file(ref, card.serial), by_itself=True)[0]
        for ref, card in (("TEST-EARLY", first), ("TEST-LATE", second))
    ]
    ebay_payouts.approve_payout(session, approver, drafts[0])
    named = [("12/18/2026", f"EBAY COM {payout.payout_ref}", "$20.00") for payout in drafts]
    bank_lines(session, approver, *named)
    assert drafts[0].status == PayoutStatus.RECONCILED

    ebay_payouts.approve_payout(session, approver, drafts[1])

    assert days_booked(session, drafts[0]) == {date(2026, 12, 16)}
    assert days_booked(session, drafts[1]) == {date(2026, 12, 18)}
