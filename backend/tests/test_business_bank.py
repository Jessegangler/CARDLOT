"""#428: the business bank account is the one picked in Settings, not one found by its name."""

from datetime import date

import pytest
from conftest import get_user
from sqlalchemy import select

from cardlot.db import init_db, make_engine, make_session_factory
from cardlot.errors import BookkeepingError
from cardlot.models import Account, EntrySource, Role, User
from cardlot.services import accounts as acct
from cardlot.services import business, chart_admin, ledger
from cardlot.services.accounts import PaymentMethod
from cardlot.services.ledger import LineInput


def _new_bank(session, approver):
    return chart_admin.create_account(session, approver, chart_admin.AccountInput(name="Test Bank", xero_type="Bank"))


def test_the_bank_picked_in_settings_takes_the_money(session):
    approver = get_user(session, "test-approver")
    old = acct.account_id(session, acct.BUSINESS_BANK)
    bank = _new_bank(session, approver)
    business.save(session, approver, {"legal_name": "Test Cards", "bank_account_id": bank.id})

    assert acct.payment_account_id(session, PaymentMethod.BANK) == bank.id
    assert acct.payment_account_id(session, PaymentMethod.ZELLE) == bank.id
    assert chart_admin.is_used_by_posting_rules(bank)
    assert not chart_admin.is_used_by_posting_rules(session.get(type(bank), old))
    assert chart_admin.missing_posting_rule_accounts(session) == []


def test_the_bank_is_fixed_once_money_is_booked_in_it(session):
    approver = get_user(session, "test-approver")
    lines = [
        LineInput(acct.account_id(session, acct.BUSINESS_BANK), debit_cents=500),
        LineInput(acct.account_id(session, acct.CASH_ON_HAND), credit_cents=500),
    ]
    ledger.create_draft(
        session, approver, entry_date=date(2026, 1, 5), reference="Deposit", source=EntrySource.MANUAL, lines=lines
    )
    bank = _new_bank(session, approver)

    with pytest.raises(BookkeepingError, match="can't change"):
        business.save(session, approver, {"legal_name": "Test Cards", "bank_account_id": bank.id})


def test_the_cash_box_cannot_be_the_bank(session):
    approver = get_user(session, "test-approver")
    cash = acct.account_id(session, acct.CASH_ON_HAND)

    with pytest.raises(BookkeepingError, match="from the list"):
        business.save(session, approver, {"legal_name": "Test Cards", "bank_account_id": cash})


def test_a_picked_bank_with_a_code_is_protected_too(session):
    approver = get_user(session, "test-approver")
    coded = chart_admin.AccountInput(name="Test Bank", xero_type="Bank", code="1050")
    bank = chart_admin.create_account(session, approver, coded)
    business.save(session, approver, {"legal_name": "Test Cards", "bank_account_id": bank.id})

    with pytest.raises(BookkeepingError):
        chart_admin.delete_accounts(session, approver, [bank.id])
    with pytest.raises(BookkeepingError):
        chart_admin.archive_accounts(session, approver, [bank.id])
    with pytest.raises(BookkeepingError, match="stay a bank"):
        changed = chart_admin.AccountInput(name="Test Bank", xero_type="Current Asset", code="1050")
        chart_admin.update_account(session, approver, bank.id, changed)


@pytest.mark.parametrize("picked_first", [False, True])
def test_a_new_business_never_gets_our_bank_account(picked_first):
    engine = make_engine("sqlite://")
    init_db(engine)
    with make_session_factory(engine)() as session:
        approver = User(username="test-owner", role=Role.APPROVER)
        session.add(approver)
        session.flush()
        if picked_first:
            bank = _new_bank(session, approver)
            business.save(session, approver, {"legal_name": "Test Cards", "bank_account_id": bank.id})
        chart_admin.add_recommended(session, approver, posting_rule_accounts_only=False)
        names = [account.name for account in business.bank_choices(session)]
        assert names == ["Test Bank" if picked_first else "Business Checking"]
        assert session.get(Account, acct.payment_account_id(session, PaymentMethod.BANK)).name == names[0]
        assert chart_admin.missing_posting_rule_accounts(session) == []


@pytest.mark.parametrize(("is_a_bank", "picked"), [(True, "Business Checking"), (False, "Business Checking 2")])
def test_a_business_checking_of_their_own_is_the_bank(is_a_bank, picked):
    engine = make_engine("sqlite://")
    init_db(engine)
    with make_session_factory(engine)() as session:
        approver = User(username="test-owner", role=Role.APPROVER)
        session.add(approver)
        session.flush()
        kind = "Bank" if is_a_bank else "Current Asset"
        theirs = chart_admin.AccountInput(
            name="Business Checking", xero_type=kind, code="1010" if is_a_bank else "1390"
        )
        chart_admin.create_account(session, approver, theirs)
        chart_admin.add_recommended(session, approver, posting_rule_accounts_only=False)
        assert session.get(Account, acct.payment_account_id(session, PaymentMethod.BANK)).name == picked
        assert acct.BUSINESS_BANK not in session.scalars(select(Account.name)).all()
        assert chart_admin.missing_posting_rule_accounts(session) == []
