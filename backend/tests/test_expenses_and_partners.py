"""Expenses, mileage, other income, partner money and transfers (B6, B1 C, B7 C)."""

from datetime import date
from decimal import Decimal

import pytest
from conftest import account_id, get_user, lines_by_account, sign_in

from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import EntryStatus
from cardlot.services import expenses, partners, purchases
from cardlot.services.accounts import Partner, PaymentMethod

DAY = date(2026, 8, 8)
BANK = "JLJCARDLOT LLC"


@pytest.fixture
def partner(session):
    return get_user(session, "test-partner")


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def test_case_5_card_show_cash(session, approver):
    """B10 F case 5: $1,000 out, $340 spent on cards, $660 back. 1280 ends at zero."""
    out = partners.record_transfer(
        session,
        approver,
        entry_date=DAY,
        from_account_id=account_id(session, BANK),
        to_account_id=account_id(session, "1280"),
        amount_cents=100000,
        post_now=True,
    )
    buy = purchases.record_purchase(
        session,
        approver,
        entry_date=DAY,
        reference="TEST show buy",
        cards=[purchases.NewCard("TEST card", 34000)],
        cards_total_cents=34000,
        payment=purchases.Payment(PaymentMethod.SHOW_CASH),
        post_now=True,
    )
    back = partners.record_transfer(
        session,
        approver,
        entry_date=DAY,
        from_account_id=account_id(session, "1280"),
        to_account_id=account_id(session, BANK),
        amount_cents=66000,
        post_now=True,
    )
    assert lines_by_account(out) == {"1280": 100000, BANK: -100000}
    assert lines_by_account(buy.entry) == {"1290": 34000, "1280": -34000}
    cash_total = sum(lines_by_account(entry).get("1280", 0) for entry in (out, buy.entry, back))
    assert cash_total == 0


def test_transfer_only_between_money_accounts(session, partner):
    with pytest.raises(BookkeepingError, match="money accounts"):
        partners.record_transfer(
            session,
            partner,
            entry_date=DAY,
            from_account_id=account_id(session, BANK),
            to_account_id=account_id(session, "4000"),
            amount_cents=100,
        )


def test_expense_category_sets_account_and_tax(session, partner):
    entry = expenses.record_expense(
        session,
        partner,
        entry_date=DAY,
        reference="TEST supplies",
        category=expenses.ExpenseCategory.SHIPPING_SUPPLIES,
        amount_cents=2000,
        sales_tax_cents=120,
        payment_method=PaymentMethod.BANK,
    )
    assert lines_by_account(entry) == {"6351": 2000, "6391": 120, BANK: -2120}


def test_unknown_expense_goes_to_clearing(session, partner):
    entry = expenses.record_expense(
        session,
        partner,
        entry_date=DAY,
        reference="TEST ?",
        category=expenses.ExpenseCategory.UNKNOWN,
        amount_cents=999,
        payment_method=PaymentMethod.BANK,
    )
    assert lines_by_account(entry) == {"9000": 999, BANK: -999}


def test_monthly_mileage_owed_to_driver(session, partner):
    trips = [
        expenses.Trip(DAY, Decimal("100.4"), Decimal("72.5"), parking_cents=500, purpose="TEST show"),
        expenses.Trip(DAY, Decimal("10"), Decimal("72.5"), tolls_cents=150, purpose="TEST shop"),
    ]
    entry = expenses.post_monthly_mileage(
        session, partner, entry_date=date(2026, 8, 31), partner=Partner.LUCAS, trips=trips
    )
    assert [t.amount_cents for t in trips] == [7279 + 500, 725 + 150]
    assert lines_by_account(entry) == {"6440": 8654, "2220": -8654}


def test_youtube_income(session, partner):
    entry = expenses.record_other_income(
        session,
        partner,
        entry_date=DAY,
        reference="TEST AdSense",
        kind=expenses.OtherIncomeKind.YOUTUBE_ADSENSE,
        amount_cents=1234,
    )
    assert lines_by_account(entry) == {BANK: 1234, "4200": -1234}


def test_contributions_credit_the_partner_capital(session, partner):
    services = partners.record_contribution(
        session,
        partner,
        entry_date=DAY,
        partner=Partner.JESSE,
        contribution_type=partners.ContributionType.SERVICES,
        value_cents=50000,
        how_valued="TEST hours x rate",
    )
    assert lines_by_account(services) == {"6101": 50000, "3100": -50000}
    cards = partners.contribute_cards(
        session,
        partner,
        entry_date=DAY,
        partner=Partner.JAREN,
        cards=[purchases.NewCard("TEST card", 2500)],
        how_valued="TEST comps",
    )
    assert lines_by_account(cards) == {"1290": 2500, "3120": -2500}
    with pytest.raises(BookkeepingError, match="how the value"):
        partners.record_contribution(
            session,
            partner,
            entry_date=DAY,
            partner=Partner.JESSE,
            contribution_type=partners.ContributionType.CASH,
            value_cents=100,
            how_valued="",
        )


def test_draw_is_approver_only_and_posted(session, partner, approver):
    with pytest.raises(PermissionDenied):
        partners.record_draw(
            session, partner, entry_date=DAY, partner=Partner.LUCAS, amount_cents=100, agreement_note="ok"
        )
    entry = partners.record_draw(
        session,
        approver,
        entry_date=DAY,
        partner=Partner.LUCAS,
        amount_cents=10000,
        agreement_note="TEST all three agreed",
    )
    assert entry.status == EntryStatus.POSTED
    assert lines_by_account(entry) == {"3210": 10000, BANK: -10000}


def test_pay_back_partner(session, partner):
    entry = partners.pay_back_partner(session, partner, entry_date=DAY, partner=Partner.LUCAS, amount_cents=8654)
    assert lines_by_account(entry) == {"2220": 8654, BANK: -8654}


def test_contributed_cards_come_back_in_order_over_http(client):
    headers = sign_in(client, "test-approver")
    body = {
        "entry_date": "2026-12-15",
        "partner": "lucas",
        "cards": [{"description": "TEST one", "price_cents": 2500}, {"description": "TEST two", "price_cents": 100}],
        "how_valued": "TEST sold prices. Lucas paid $5.00 for them.",
        "post_now": True,
    }
    path = "/api/bookkeeping/events/contribution-cards"
    result = client.post(path, json=body, headers=headers).json()
    assert result["entry"]["status"] == "posted" and result["entry"]["total_cents"] == 2600
    assert [(c["description"], c["cost_cents"]) for c in result["cards"]] == [("TEST one", 2500), ("TEST two", 100)]
    assert client.post(path, json={**body, "cards": []}, headers=headers).status_code == 400
