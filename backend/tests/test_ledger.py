"""Ledger core: balanced drafts, posting, reversing, roles and the audit log (flowchart B0)."""

from datetime import date

import pytest
from conftest import account_id, get_user
from sqlalchemy import select

from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import Account, AccountKind, AuditLog, EntrySource, EntryStatus
from cardlot.services import ledger
from cardlot.services.chart import add_recommended_accounts

ENTRY_DATE = date(2026, 12, 15)
BANK = "JLJCARDLOT LLC"


def purchase_lines(db, card_cents=4699, shipping_cents=600, tax_cents=282):
    """B10 F case 2 (eBay purchase): 1290 +46.99, 5300 +6.00, 6391 +2.82, bank -55.81."""
    return [
        ledger.LineInput(account_id(db, "1290"), debit_cents=card_cents, description="TEST card"),
        ledger.LineInput(account_id(db, "5300"), debit_cents=shipping_cents),
        ledger.LineInput(account_id(db, "6391"), debit_cents=tax_cents),
        ledger.LineInput(account_id(db, BANK), credit_cents=card_cents + shipping_cents + tax_cents),
    ]


def make_draft(db, user_name="test-partner", lines=None):
    return ledger.create_draft(
        db,
        get_user(db, user_name),
        entry_date=ENTRY_DATE,
        reference="TEST purchase",
        source=EntrySource.PURCHASE,
        lines=lines or purchase_lines(db),
    )


def test_chart_has_xero_accounts_and_new_ones(session):
    by_code = {a.code: a for a in session.scalars(select(Account))}
    assert by_code["1290"].kind == AccountKind.ASSET
    assert by_code["5000"].kind == AccountKind.COST
    assert {"4111", "6042", "6046"} <= by_code.keys()
    assert not by_code["4300"].active and not by_code["5900"].active
    assert session.scalars(select(Account).where(Account.name == "Venmo")).one().is_bank


def test_seeding_twice_adds_nothing(session):
    assert add_recommended_accounts(session) == []


def test_partner_can_draft_and_approver_posts(session):
    entry = make_draft(session)
    assert entry.status == EntryStatus.DRAFT
    ledger.post_entry(session, get_user(session, "test-approver"), entry)
    assert entry.status == EntryStatus.POSTED
    assert entry.debit_total_cents == entry.credit_total_cents == 5581


@pytest.mark.parametrize("username", ["test-partner", "test-accountant"])
def test_only_approver_posts(session, username):
    entry = make_draft(session)
    with pytest.raises(PermissionDenied):
        ledger.post_entry(session, get_user(session, username), entry)


def test_unbalanced_entry_is_refused(session):
    lines = purchase_lines(session)
    lines[-1] = ledger.LineInput(account_id(session, BANK), credit_cents=1)
    with pytest.raises(BookkeepingError, match="two sides differ"):
        make_draft(session, lines=lines)


@pytest.mark.parametrize(
    "bad_line",
    [
        {"debit_cents": 100, "credit_cents": 100},
        {"debit_cents": 0, "credit_cents": 0},
        {"debit_cents": -100},
        {"debit_cents": 1.5},
    ],
)
def test_bad_line_amounts_are_refused(session, bad_line):
    lines = [ledger.LineInput(account_id(session, "1290"), **bad_line), *purchase_lines(session)]
    with pytest.raises(BookkeepingError):
        make_draft(session, lines=lines)


def test_inactive_account_is_refused(session):
    lines = [
        ledger.LineInput(account_id(session, "4300"), debit_cents=100),
        ledger.LineInput(account_id(session, BANK), credit_cents=100),
    ]
    with pytest.raises(BookkeepingError, match="not in use"):
        make_draft(session, lines=lines)


def test_reverse_mirrors_and_links(session):
    approver = get_user(session, "test-approver")
    entry = ledger.post_entry(session, approver, make_draft(session))
    reversal = ledger.reverse_entry(session, approver, entry, date(2026, 12, 20))
    assert reversal.status == EntryStatus.POSTED
    assert reversal.reverses_entry_id == entry.id and entry.reversed_by_entry_id == reversal.id
    assert [(line.debit_cents, line.credit_cents) for line in reversal.lines] == [
        (line.credit_cents, line.debit_cents) for line in entry.lines
    ]
    with pytest.raises(BookkeepingError, match="reversed already"):
        ledger.reverse_entry(session, approver, entry, date(2026, 12, 21))


def test_posted_entry_cannot_be_deleted_and_draft_cannot_be_reversed(session):
    approver = get_user(session, "test-approver")
    draft = make_draft(session)
    with pytest.raises(BookkeepingError, match="draft"):
        ledger.reverse_entry(session, approver, draft, ENTRY_DATE)
    ledger.post_entry(session, approver, draft)
    with pytest.raises(BookkeepingError, match="Reverse it"):
        ledger.delete_draft(session, approver, draft)


def test_every_change_is_audited(session):
    approver = get_user(session, "test-approver")
    entry = ledger.post_entry(session, approver, make_draft(session))
    ledger.reverse_entry(session, approver, entry, ENTRY_DATE)
    actions = list(session.scalars(select(AuditLog.action).order_by(AuditLog.id)))
    assert actions == ["entry.draft", "entry.post", "entry.draft", "entry.reverse"]
