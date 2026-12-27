"""#432: a business with several banks, a credit card, another cash box or another payment app."""

from datetime import date

import pytest
from conftest import BANK, account_id, get_user, lines_by_account, sign_in

from cardlot.errors import BookkeepingError
from cardlot.models import EntrySource, EntryStatus, FeedLine, JournalEntry
from cardlot.services import accounts as acct
from cardlot.services import (
    beside_profit,
    chart_admin,
    dashboard,
    expenses,
    feeds,
    partners,
    problems,
    purchases,
    sales,
)
from cardlot.services.reports import net_by_account

DAY = date(2026, 12, 3)
CARD, APP = "Test Credit Card", "Test Pay App"


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


@pytest.fixture
def pay(session, approver):
    """``pay(name)`` is the payment method that stands for a money account of its own."""
    for name, kind in ((CARD, "Credit Card"), (APP, "Bank")):
        chart_admin.create_account(session, approver, chart_admin.AccountInput(name=name, xero_type=kind))
    return lambda name: acct.PaymentMethod(f"account:{account_id(session, name)}")


def buy(session, user, method, cents=5000):
    return purchases.record_purchase(
        session,
        user,
        entry_date=DAY,
        reference="TEST cards",
        cards=[purchases.NewCard("TEST card", cents)],
        cards_total_cents=cents,
        payment=purchases.Payment(method),
        post_now=True,
    )


def statement_line(session, account, cents):
    line = FeedLine(
        account_id=account_id(session, account),
        line_date=DAY,
        description="TEST payment",
        amount_cents=cents,
        dedup_key=f"{account}|{cents}",
    )
    session.add(line)
    session.flush()
    return line


def test_cards_bought_on_a_credit_card_are_owed_until_it_is_paid_off(session, approver, pay):
    bought = buy(session, approver, pay(CARD))
    assert lines_by_account(bought.entry) == {"1290": 5000, CARD: -5000}

    from_bank = statement_line(session, BANK, -5000)
    paid_off = feeds.create_from_line(session, approver, from_bank, account_id(session, CARD), "Paid the card")
    assert paid_off.source == EntrySource.TRANSFER
    assert lines_by_account(paid_off) == {CARD: 5000, BANK: -5000}

    # The card's own statement shows the same payment. It is the same transfer, not a second one.
    on_card = statement_line(session, CARD, 5000)
    assert feeds.suggest(session, on_card).entry_ids == (paid_off.id,)
    feeds.match_line(session, approver, on_card, [paid_off.id])
    assert paid_off.status == EntryStatus.RECONCILED

    net = net_by_account(session, date(2026, 1, 1), date(2026, 12, 31))
    assert net == {account_id(session, "1290"): 5000, account_id(session, BANK): -5000}


def test_what_is_bought_on_a_card_is_spent_on_cards_but_leaves_no_money_until_it_is_paid(session, approver, pay):
    buy(session, approver, pay(CARD))
    assert sum(month.new_cards_cents for month in beside_profit.beside_profit(session, DAY.year)) == 5000
    assert dashboard.cash_flow(session, DAY)[-1].money_out_cents == 0
    partners.record_transfer(
        session,
        approver,
        entry_date=DAY,
        from_account_id=account_id(session, BANK),
        to_account_id=account_id(session, CARD),
        amount_cents=5000,
        post_now=True,
    )
    assert dashboard.cash_flow(session, DAY)[-1].money_out_cents == 5000


def test_a_buyer_pays_into_another_app_and_gets_it_back_from_there(session, approver, pay):
    [card] = buy(session, approver, acct.PaymentMethod.BANK).cards
    sale = sell(session, approver, card, pay(APP))
    refund = problems.cancel_sale(session, approver, sale_id=sale.id, entry_date=DAY, post_now=True)
    booked = [session.get(JournalEntry, entry_id) for entry_id in (sale.entry_id, refund.id)]
    assert [lines_by_account(entry)[APP] for entry in booked] == [9000, -9000]


def sell(session, user, card, method):
    return sales.record_direct_sale(
        session,
        user,
        entry_date=DAY,
        reference="TEST sale",
        cards=[sales.SoldCard(card.id, 9000)],
        buyer_state="OH",
        payment_method=method,
        post_now=True,
    )


def test_money_cannot_come_in_on_a_credit_card(session, approver, pay):
    [card] = buy(session, approver, acct.PaymentMethod.BANK).cards
    with pytest.raises(BookkeepingError, match=f"cannot be paid by {CARD}"):
        sell(session, approver, card, pay(CARD))
    with pytest.raises(BookkeepingError, match="can't come in"):
        expenses.record_other_income(
            session,
            approver,
            entry_date=DAY,
            reference="TEST",
            kind=expenses.OtherIncomeKind.INTEREST,
            amount_cents=100,
            received_by=pay(CARD),
        )


@pytest.mark.parametrize("not_one_of_ours", ["1290", "4000"])
def test_only_a_money_account_can_pay(session, approver, not_one_of_ours):
    method = acct.PaymentMethod(f"account:{account_id(session, not_one_of_ours)}")
    with pytest.raises(BookkeepingError, match="Pick another one"):
        buy(session, approver, method)


@pytest.mark.parametrize("nonsense", ["account:", "account:0", "account:12 ", "account:1234567890", "card"])
def test_anything_else_is_no_payment_method(nonsense):
    with pytest.raises(ValueError):
        acct.PaymentMethod(nonsense)


def test_the_forms_offer_the_other_accounts_only(session, pay):
    assert [(each.name, each.is_credit_card) for each in acct.payment_accounts(session)] == [(CARD, True), (APP, False)]


def test_over_http_it_is_added_offered_and_paid_with(client):
    signed_in = sign_in(client, "test-approver")
    new = {"name": CARD, "xero_type": "Credit Card"}
    added = client.post("/api/bookkeeping/accounts", json=new, headers=signed_in).json()
    assert (added["kind"], added["is_bank"], added["is_credit_card"]) == ("liability", False, True)
    [offered] = client.get("/api/business", headers=signed_in).json()["payment_accounts"]
    assert offered == {"payment": f"account:{added['id']}", "name": CARD, "is_credit_card": True, "active": True}
    body = {
        "entry_date": "2026-12-03",
        "reference": "TEST",
        "category": "postage_and_labels",
        "amount_cents": 700,
    }
    url = "/api/bookkeeping/events/expense"
    paid = client.post(url, json=body | {"payment": {"method": offered["payment"]}}, headers=signed_in)
    assert paid.status_code == 200, paid.text
    nonsense = client.post(url, json=body | {"payment": {"method": "account:x"}}, headers=signed_in)
    assert nonsense.status_code == 422
