"""What stands next to the profit on Performance › What we kept: GET /api/performance/beside-profit."""

from datetime import date

from conftest import BANK, account_id, get_user, sign_in
from test_performance import buy

from cardlot.models import EntrySource
from cardlot.services.beside_profit import beside_profit
from cardlot.services.booking import book as book_entry
from cardlot.services.ledger import LineInput


def test_only_money_paid_for_cards_tax_on_sales_and_draws_count(session, book):
    def entry(day, *lines):
        """Each line is an account and what it is debited; a minus is a credit."""
        book_entry(
            session,
            get_user(session, "test-approver"),
            entry_date=day,
            reference="TEST",
            source=EntrySource.MANUAL,
            lines=[
                LineInput(account_id(session, code), debit_cents=max(cents, 0), credit_cents=max(-cents, 0))
                for code, cents in lines
            ],
            post_now=True,
        )

    book(date(2026, 10, 1), "1290", BANK, 5000)
    entry(date(2026, 10, 2), ("1290", 3000), ("4000", -2000), (BANK, -1000))  # a trade with $10 on top
    book(date(2026, 10, 3), "1290", "3100", 9000)  # cards an owner put in
    entry(date(2026, 10, 4), ("4000", 2000), ("2230", 120), (BANK, -2120), ("1290", 700), ("5000", -700))  # a refund
    entry(date(2026, 10, 5), (BANK, 10600), ("4000", -10000), ("2230", -600))
    book(date(2026, 10, 6), "2230", BANK, 300)  # the state is paid
    book(date(2026, 10, 7), "3200", BANK, 4000)
    book(date(2026, 12, 31), "3100", "3200", 4000)  # the draws are closed

    months = beside_profit(session, 2026)
    october = months[9]
    assert [october.new_cards_cents, october.sales_tax_cents, october.draws_cents] == [6000, 480, 4000]
    assert (months[11].draws_cents, months[11].booked, months[10].booked) == (0, 1, 0)


def test_drafts_and_undone_purchases_do_not_count(client):
    headers = sign_in(client, "test-approver")
    cards = [{"description": "TEST Rookie", "price_cents": 1500}]
    buy(client, headers, "2026-11-02", cards, post=False)
    undone = buy(client, headers, "2026-11-05", cards)
    reversal = {"reversal_date": "2026-11-05"}
    client.post(f"/api/bookkeeping/entries/{undone['id']}/reverse", json=reversal, headers=headers)

    months = client.get("/api/performance/beside-profit", params={"year": 2026}, headers=headers).json()
    assert len(months) == 12
    assert (months[10]["new_cards_cents"], months[10]["drafts"], months[10]["booked"]) == (0, 1, 2)
