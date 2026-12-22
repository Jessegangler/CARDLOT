"""Direct and show sales (B4) and what happens when they go wrong (B5)."""

from datetime import date

import pytest
from conftest import get_user, lines_by_account

from cardlot.errors import BookkeepingError
from cardlot.models import CardStatus, SaleItemOutcome
from cardlot.services import problems, purchases, sales
from cardlot.services.accounts import PaymentMethod

DAY = date(2026, 12, 15)


@pytest.fixture
def partner(session):
    return get_user(session, "test-partner")


def stock(session, user, cost_cents=1500, group_count=1):
    result = purchases.record_purchase(
        session,
        user,
        entry_date=DAY,
        reference="TEST stock",
        cards=[purchases.NewCard("TEST card", cost_cents, group_count)],
        cards_total_cents=cost_cents,
        payment=purchases.Payment(PaymentMethod.BANK),
    )
    return result.cards[0]


def direct_sale(session, user, card, buyer_state="MI", method=PaymentMethod.PAYPAL):
    return sales.record_direct_sale(
        session,
        user,
        entry_date=DAY,
        reference="TEST direct",
        cards=[sales.SoldCard(card.id, 4000)],
        payment_method=method,
        buyer_state=buyer_state,
        shipping_cents=500,
    )


def entry_of(session, sale):
    from cardlot.models import JournalEntry

    return session.get(JournalEntry, sale.entry_id)


def test_case_7_direct_sale_to_michigan_buyer(session, partner):
    card = stock(session, partner)
    sale = direct_sale(session, partner, card)
    assert sale.tax_cents == 240
    assert lines_by_account(entry_of(session, sale)) == {
        "PayPal": 4740,
        "4000": -4000,
        "4110": -500,
        "2230": -240,
        "5000": 1500,
        "1290": -1500,
    }
    assert card.status == CardStatus.SOLD


def test_out_of_state_buyer_pays_no_tax(session, partner):
    sale = direct_sale(session, partner, stock(session, partner), buyer_state="OH")
    assert sale.tax_cents == 0


def test_card_cannot_be_sold_twice(session, partner):
    card = stock(session, partner)
    direct_sale(session, partner, card)
    with pytest.raises(BookkeepingError, match="cannot be sold"):
        direct_sale(session, partner, card)


def test_selling_from_a_group_uses_cost_per_card(session, partner):
    group = stock(session, partner, cost_cents=1000, group_count=3)
    direct_sale(session, partner, group)
    assert (group.group_count, group.cost_cents, group.status) == (2, 667, CardStatus.HOLD)
    direct_sale(session, partner, group)
    direct_sale(session, partner, group)
    assert (group.cost_cents, group.status) == (334, CardStatus.SOLD)


def test_show_sales_one_entry_with_cash_short_to_clearing(session, partner):
    cards = [stock(session, partner, 1000), stock(session, partner, 2000)]
    entry = sales.record_show_sales(
        session,
        partner,
        show_date=DAY,
        reference="TEST show",
        sales=[
            sales.ShowSale(cards[0].id, 2000, PaymentMethod.SHOW_CASH),
            sales.ShowSale(cards[1].id, 5000, PaymentMethod.VENMO),
        ],
        expected_cash_cents=2120,
        counted_cash_cents=2100,
    )
    assert lines_by_account(entry) == {
        "1280": 2120 - 20,
        "Venmo": 5300,
        "4000": -7000,
        "2230": -420,
        "5000": 3000,
        "1290": -3000,
        "9000": 20,
    }


def test_cancel_puts_everything_back(session, partner):
    card = stock(session, partner)
    sale = direct_sale(session, partner, card)
    entry = problems.cancel_sale(session, partner, sale_id=sale.id, entry_date=DAY)
    assert lines_by_account(entry) == {
        "4000": 4000,
        "4110": 500,
        "2230": 240,
        "PayPal": -4740,
        "1290": 1500,
        "5000": -1500,
    }
    assert card.status == CardStatus.HOLD and card.cost_cents == 1500


def test_refund_card_comes_back_then_return_ok(session, partner):
    card = stock(session, partner)
    sale = direct_sale(session, partner, card)
    item = sale.items[0]
    refund = problems.refund_sale(
        session,
        partner,
        sale_id=sale.id,
        entry_date=DAY,
        refunds=[problems.ItemRefund(item.id, 4000)],
        shipping_refund_cents=500,
        fee_returned_cents=100,
    )
    assert lines_by_account(refund) == {"4000": 4000, "4110": 500, "2230": 240, "PayPal": -4740 + 100, "8201": -100}
    back = problems.return_received(session, partner, sale_item_id=item.id, condition_ok=True, entry_date=DAY)
    assert lines_by_account(back) == {"1290": 1500, "5000": -1500}
    assert card.status == CardStatus.HOLD and item.outcome == SaleItemOutcome.RETURNED


def test_refund_buyer_keeps_card(session, partner):
    card = stock(session, partner)
    sale = direct_sale(session, partner, card)
    problems.refund_sale(
        session,
        partner,
        sale_id=sale.id,
        entry_date=DAY,
        refunds=[problems.ItemRefund(sale.items[0].id, 4000)],
        card_coming_back=False,
    )
    assert card.status == CardStatus.LOST and sale.items[0].outcome == SaleItemOutcome.LOST_OR_REFUNDED


def test_partial_refund_keeps_card_sold_and_refunds_tax_share(session, partner):
    card = stock(session, partner)
    sale = direct_sale(session, partner, card)
    entry = problems.refund_sale(
        session, partner, sale_id=sale.id, entry_date=DAY, refunds=[problems.ItemRefund(sale.items[0].id, 1000)]
    )
    assert lines_by_account(entry) == {"4000": 1000, "2230": 60, "PayPal": -1060}
    assert card.status == CardStatus.SOLD


def test_chargeback_fee_and_refund_limits(session, partner):
    sale = direct_sale(session, partner, stock(session, partner))
    entry = problems.refund_sale(
        session,
        partner,
        sale_id=sale.id,
        entry_date=DAY,
        refunds=[problems.ItemRefund(sale.items[0].id, 4000)],
        card_coming_back=False,
        dispute_fee_cents=1500,
    )
    assert lines_by_account(entry)["8201"] == 1500
    with pytest.raises(BookkeepingError, match="not an open item"):
        problems.refund_sale(
            session, partner, sale_id=sale.id, entry_date=DAY, refunds=[problems.ItemRefund(sale.items[0].id, 1)]
        )


def test_zelle_sale_has_no_fee_account(session, partner):
    sale = direct_sale(session, partner, stock(session, partner), method=PaymentMethod.ZELLE)
    with pytest.raises(BookkeepingError, match="no fees"):
        problems.refund_sale(
            session,
            partner,
            sale_id=sale.id,
            entry_date=DAY,
            refunds=[problems.ItemRefund(sale.items[0].id, 4000)],
            dispute_fee_cents=100,
        )


def test_write_off_needs_reason_and_moves_cost(session, partner):
    card = stock(session, partner)
    with pytest.raises(BookkeepingError, match="reason"):
        problems.write_off_card(session, partner, card_id=card.id, reason=" ", entry_date=DAY)
    entry = problems.write_off_card(session, partner, card_id=card.id, reason="water damage", entry_date=DAY)
    assert lines_by_account(entry) == {"5000": 1500, "1290": -1500}
    assert card.status == CardStatus.LOST


def test_cancel_after_a_partial_refund_gives_back_only_the_rest(session, partner):
    sale = direct_sale(session, partner, stock(session, partner))
    refund = problems.refund_sale(
        session,
        partner,
        sale_id=sale.id,
        entry_date=DAY,
        refunds=[problems.ItemRefund(sale.items[0].id, 1000)],
        shipping_refund_cents=200,
    )
    cancel = problems.cancel_sale(session, partner, sale_id=sale.id, entry_date=DAY)
    assert lines_by_account(refund) == {"4000": 1000, "4110": 200, "2230": 60, "PayPal": -1260}
    assert lines_by_account(cancel) == {
        "4000": 3000,
        "4110": 300,
        "2230": 180,
        "PayPal": -3480,
        "1290": 1500,
        "5000": -1500,
    }


def test_nothing_is_refunded_twice(session, partner):
    sale = direct_sale(session, partner, stock(session, partner))
    item_id = sale.items[0].id

    def refund(refunds, shipping=0):
        return problems.refund_sale(
            session, partner, sale_id=sale.id, entry_date=DAY, refunds=refunds, shipping_refund_cents=shipping
        )

    with pytest.raises(BookkeepingError, match="only once"):
        refund([problems.ItemRefund(item_id, 4000), problems.ItemRefund(item_id, 4000)])
    refund([problems.ItemRefund(item_id, 1000)], shipping=500)
    with pytest.raises(BookkeepingError, match="shipping refund"):
        refund([problems.ItemRefund(item_id, 1000)], shipping=1)


def test_small_refunds_never_return_more_tax_than_was_charged(session, partner):
    sale = direct_sale(session, partner, stock(session, partner))
    entries = [
        problems.refund_sale(
            session, partner, sale_id=sale.id, entry_date=DAY, refunds=[problems.ItemRefund(sale.items[0].id, cents)]
        )
        for cents in (9, 9, 9, 3973)
    ]
    assert sum(lines_by_account(entry).get("2230", 0) for entry in entries) == sale.tax_cents
