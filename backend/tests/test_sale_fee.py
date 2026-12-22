"""The PayPal or Venmo fee on a sale we take ourselves (#272, part 5). Made-up cards and buyers only."""

from datetime import date

import pytest
from conftest import sign_in
from sqlalchemy import func, select

from cardlot.models import Account, JournalLine
from cardlot.services.completed_sales import completed_sales

URL = "/api/bookkeeping/events"


@pytest.fixture
def headers(client):
    return sign_in(client, "test-approver")


def bought(client, headers):
    purchase = {
        "entry_date": "2026-12-01",
        "reference": "TEST stock",
        "cards": [{"description": "TEST card", "price_cents": 2000}],
        "cards_total_cents": 2000,
        "payment": {"method": "bank"},
        "post_now": True,
    }
    return client.post(f"{URL}/purchase", json=purchase, headers=headers).json()["cards"][0]["id"]


def sale(card_id, **more):
    return {
        "entry_date": "2026-12-15",
        "reference": "TEST direct",
        "cards": [{"card_id": card_id, "price_cents": 5000}],
        "payment_method": "paypal",
        "buyer_state": "OH",
        "post_now": True,
        **more,
    }


def balance(client, name_or_code):
    """Debits minus credits."""
    with client.app.state.session_factory() as session:
        account = session.scalars(
            select(Account).where((Account.code == name_or_code) | (Account.name == name_or_code))
        ).one()
        total = session.scalar(
            select(func.coalesce(func.sum(JournalLine.debit_cents - JournalLine.credit_cents), 0)).where(
                JournalLine.account_id == account.id
            )
        )
        return total


def test_a_50_dollar_card_with_a_2_dollar_paypal_fee(client, headers):
    card_id = bought(client, headers)
    done = client.post(f"{URL}/direct-sale", json=sale(card_id, fee_cents=200), headers=headers)
    assert done.status_code == 200, done.text
    assert balance(client, "4000") == -5000
    assert balance(client, "8201") == 200
    assert balance(client, "PayPal") == 4800
    with client.app.state.session_factory() as session:
        [found] = completed_sales(session, date(2026, 12, 1), date(2026, 12, 31))
        assert (found.net_cents, found.fees_known) == (4800, True)
        assert found.net_cents - 2000 == 2800  # profit $28


def test_the_fee_added_later_is_booked_once(client, headers):
    card_id = bought(client, headers)
    sale_id = client.post(f"{URL}/direct-sale", json=sale(card_id), headers=headers).json()["sale_id"]
    with client.app.state.session_factory() as session:
        [found] = completed_sales(session, date(2026, 12, 1), date(2026, 12, 31))
        assert found.fees_known is False  # profit before fees
    fee = {"fee_cents": 200, "entry_date": "2026-12-16", "post_now": True}
    added = client.post(f"{URL}/sales/{sale_id}/fee", json=fee, headers=headers)
    assert added.status_code == 200, added.text
    again = client.post(f"{URL}/sales/{sale_id}/fee", json=fee, headers=headers)
    assert again.status_code == 400 and "already" in again.json()["detail"]
    assert (balance(client, "8201"), balance(client, "PayPal")) == (200, 4800)


def test_cash_and_zelle_keep_no_fee(client, headers):
    card_id = bought(client, headers)
    refused = client.post(
        f"{URL}/direct-sale", json=sale(card_id, payment_method="zelle", fee_cents=100), headers=headers
    )
    assert refused.status_code == 400 and "Only PayPal and Venmo" in refused.json()["detail"]
    too_much = client.post(f"{URL}/direct-sale", json=sale(card_id, fee_cents=99999), headers=headers)
    assert too_much.status_code == 400


def test_a_venmo_fee_goes_to_6040(client, headers):
    card_id = bought(client, headers)
    client.post(f"{URL}/direct-sale", json=sale(card_id, payment_method="venmo", fee_cents=150), headers=headers)
    assert balance(client, "6040") == 150


@pytest.mark.parametrize("undo", ["reverse", "delete"])
def test_a_fee_undone_in_bookkeeping_leaves_the_sale_and_can_be_added_again(client, headers, undo):
    card_id = bought(client, headers)
    sale_id = client.post(f"{URL}/direct-sale", json=sale(card_id), headers=headers).json()["sale_id"]
    fee = {"fee_cents": 200, "entry_date": "2026-12-16", "post_now": undo == "reverse"}
    entry_id = client.post(f"{URL}/sales/{sale_id}/fee", json=fee, headers=headers).json()["entry_id"]
    if undo == "reverse":
        body = {"reversal_date": "2026-12-17"}
        done = client.post(f"/api/bookkeeping/entries/{entry_id}/reverse", json=body, headers=headers)
    else:
        done = client.delete(f"/api/bookkeeping/entries/{entry_id}", headers=headers)
    assert done.status_code == 200, done.text
    assert balance(client, "8201") == 0
    with client.app.state.session_factory() as session:
        [found] = completed_sales(session, date(2026, 12, 1), date(2026, 12, 31))
        assert (found.net_cents, found.fees_known) == (5000, False)
    fee["post_now"] = True
    again = client.post(f"{URL}/sales/{sale_id}/fee", json=fee, headers=headers)
    assert again.status_code == 200, again.text
    assert (balance(client, "8201"), balance(client, "PayPal")) == (200, 4800)
