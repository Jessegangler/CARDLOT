"""Accounting > Manual journals: what the page lists, and writing, changing and voiding journals."""

from datetime import date

import pytest
from conftest import account_id, account_ids, get_user, sign_in

from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import Channel, EntrySource, EntryStatus, JournalEntry, JournalLine
from cardlot.services import ledger, manual_journals, reports
from cardlot.services.manual_journals import BulkAction, JournalStatus

DAY = date(2026, 12, 15)


def lines(session, cents=500):
    return [
        ledger.LineInput(account_id(session, "5000"), debit_cents=cents, description="TEST card"),
        ledger.LineInput(account_id(session, "1290"), credit_cents=cents),
    ]


def journal(session, reference="TEST journal", post_now=True, cents=500):
    return manual_journals.create_journal(
        session,
        get_user(session, "test-approver"),
        entry_date=DAY,
        reference=reference,
        lines=lines(session, cents),
        post_now=post_now,
    )


def xero_entry(session, number, title, day=DAY):
    entry = JournalEntry(
        entry_date=day,
        reference=f"Xero journal {number}: {title}",
        source=EntrySource.XERO_HISTORY,
        status=EntryStatus.LOCKED,
        lines=[
            JournalLine(account_id=account_id(session, "5000"), debit_cents=100),
            JournalLine(account_id=account_id(session, "1290"), credit_cents=100),
        ],
    )
    session.add(entry)
    session.flush()
    return entry


def listed(session):
    return {(row.narration, row.status) for row in manual_journals.list_journals(session)}


def test_lists_journals_by_hand_cogs_write_offs_and_drafts_but_not_other_booked_entries(session):
    user = get_user(session, "test-approver")
    journal(session, "TEST by hand")

    def other(reference, source, post):
        entry = ledger.create_draft(
            session,
            user,
            entry_date=DAY,
            reference=reference,
            source=source,
            lines=lines(session),
            channel=Channel.EBAY,
        )
        if post:
            ledger.post_entry(session, user, entry)

    other("TEST COGS payout", EntrySource.COGS, post=True)
    other("TEST write-off", EntrySource.WRITE_OFF, post=True)
    other("TEST booked expense", EntrySource.EXPENSE, post=True)
    other("TEST coded bank line", EntrySource.BANK, post=True)
    other("TEST draft expense", EntrySource.EXPENSE, post=False)
    assert listed(session) == {
        ("TEST by hand", JournalStatus.POSTED),
        ("TEST COGS payout", JournalStatus.POSTED),
        ("TEST write-off", JournalStatus.POSTED),
        ("TEST draft expense", JournalStatus.DRAFT),
    }


def test_xero_journals_show_as_xero_lists_them(session):
    xero_entry(session, 1, "eBay")
    xero_entry(session, 2, "COGS - payout TEST-1 - Manual")
    # Edited in Xero: the journal, its reversal, and the journal again.
    xero_entry(session, 3, "COGS - payout TEST-2 - Manual")
    xero_entry(session, 4, "Reversed: COGS - payout TEST-2 - Manual, Reversal of ID 3")
    edited = xero_entry(session, 5, "COGS - payout TEST-2 - Manual", day=date(2026, 12, 10))
    # Voided in Xero: the journal and its reversal.
    xero_entry(session, 6, "COGS - payout TEST-3 - Manual")
    xero_entry(session, 7, "Reversed: COGS - payout TEST-3 - Manual, Reversal of ID 6")

    assert listed(session) == {
        ("COGS - payout TEST-1", JournalStatus.POSTED),
        ("COGS - payout TEST-2", JournalStatus.POSTED),
        ("COGS - payout TEST-3", JournalStatus.VOIDED),
    }
    kept = next(row for row in manual_journals.list_journals(session) if row.narration.endswith("TEST-2"))
    assert (kept.entry.id, kept.xero_journal_id) == (edited.id, 5)


def test_void_takes_the_journal_out_of_every_report_and_shows_once(session):
    entry = journal(session)
    manual_journals.void_journal(session, get_user(session, "test-approver"), entry)
    assert reports.net_by_account(session, DAY, DAY) == {}
    assert listed(session) == {("TEST journal", JournalStatus.VOIDED)}


def test_a_reversal_on_a_later_date_is_its_own_journal(session):
    entry = journal(session)
    ledger.reverse_entry(session, get_user(session, "test-approver"), entry, date(2026, 12, 31))
    assert listed(session) == {
        ("TEST journal", JournalStatus.POSTED),
        ("Reversal of TEST journal", JournalStatus.POSTED),
    }


def test_editing_a_draft_changes_it_in_place(session):
    entry = journal(session, post_now=False)
    changed = manual_journals.edit_journal(
        session,
        get_user(session, "test-approver"),
        entry,
        entry_date=date(2026, 12, 16),
        reference="TEST changed",
        lines=lines(session, 700),
        post_now=True,
    )
    assert changed.id == entry.id
    assert (changed.reference, changed.debit_total_cents, changed.status) == ("TEST changed", 700, EntryStatus.POSTED)


def test_editing_a_posted_journal_voids_it_and_posts_the_change(session):
    entry = journal(session)
    changed = manual_journals.edit_journal(
        session,
        get_user(session, "test-approver"),
        entry,
        entry_date=DAY,
        reference="TEST changed",
        lines=lines(session, 700),
    )
    assert changed.id != entry.id
    assert reports.net_by_account(session, DAY, DAY)[account_id(session, "5000")] == 700
    assert listed(session) == {("TEST journal", JournalStatus.VOIDED), ("TEST changed", JournalStatus.POSTED)}


@pytest.mark.parametrize("action", [BulkAction.VOID, BulkAction.POST])
def test_a_journal_from_xero_cannot_be_changed(session, action):
    entry = xero_entry(session, 1, "COGS - payout TEST-1 - Manual")
    with pytest.raises(BookkeepingError):
        manual_journals.apply_to_all(session, get_user(session, "test-approver"), action, [entry.id])


def test_only_the_approver_voids(session):
    with pytest.raises(PermissionDenied):
        manual_journals.void_journal(session, get_user(session, "test-partner"), journal(session))


def api_body(ids, **changes):
    body = {
        "entry_date": "2026-12-15",
        "reference": "TEST journal",
        "lines": [
            {"account_id": ids["5000"], "debit_cents": 500, "description": "TEST card"},
            {"account_id": ids["1290"], "credit_cents": 500},
        ],
    }
    return body | changes


def test_bulk_post_is_all_or_nothing(client):
    headers = sign_in(client, "test-approver")
    ids = account_ids(client, headers)
    first = client.post("/api/bookkeeping/entries", json=api_body(ids), headers=headers).json()["id"]
    posted = client.post("/api/bookkeeping/entries", json=api_body(ids, post_now=True), headers=headers).json()["id"]

    refused = client.post(
        "/api/bookkeeping/journals/bulk", json={"action": "post", "entry_ids": [first, posted]}, headers=headers
    )
    assert refused.status_code == 400
    statuses = {row["id"]: row["status"] for row in client.get("/api/bookkeeping/journals", headers=headers).json()}
    assert statuses == {first: "draft", posted: "posted"}


def test_files_notes_and_history_stay_with_an_edited_journal(client):
    headers = sign_in(client, "test-approver")
    ids = account_ids(client, headers)
    entry = client.post("/api/bookkeeping/entries", json=api_body(ids, post_now=True), headers=headers).json()
    receipt = client.post(
        f"/api/bookkeeping/entries/{entry['id']}/receipt",
        files={"file": ("test.pdf", b"%PDF-1.4 TEST", "application/pdf")},
        headers=headers,
    )
    assert receipt.status_code == 201
    notes = client.post(
        f"/api/bookkeeping/journals/{entry['id']}/notes", json={"note": "TEST ask the accountant"}, headers=headers
    ).json()
    assert [row["action"] for row in notes] == ["entry.note", "receipt.attach", "entry.post", "entry.draft"]

    changed = client.put(f"/api/bookkeeping/entries/{entry['id']}", json=api_body(ids), headers=headers).json()
    files = {row["id"]: row["files"] for row in client.get("/api/bookkeeping/journals", headers=headers).json()}
    assert files == {entry["id"]: 0, changed["id"]: 1}


def test_deleting_a_draft_with_a_file_works(client):
    headers = sign_in(client, "test-approver")
    entry = client.post("/api/bookkeeping/entries", json=api_body(account_ids(client, headers)), headers=headers).json()
    client.post(
        f"/api/bookkeeping/entries/{entry['id']}/receipt",
        files={"file": ("test.pdf", b"%PDF-1.4 TEST", "application/pdf")},
        headers=headers,
    )
    assert client.delete(f"/api/bookkeeping/entries/{entry['id']}", headers=headers).status_code == 200
    assert client.get("/api/bookkeeping/journals", headers=headers).json() == []
