"""A refund or return after New Year leaves last year's package alone and shows up in this year's (#372)."""

import csv
import io
import zipfile
from datetime import UTC, date, datetime

import pytest
from conftest import get_user
from sqlalchemy import select

from cardlot.models import AuditLog, Channel, JournalEntry
from cardlot.services import (
    entry_undo,
    low_value_cards,
    pile_sales,
    problems,
    purchases,
    sales,
    sales_tax_returns,
    year_end,
)
from cardlot.services.accounts import PaymentMethod

BOUGHT = date(2026, 12, 1)
SOLD = date(2026, 12, 10)
JANUARY = date(2027, 1, 2)
SOLD_TABLE, REFUNDS, TAX = "cost-of-goods-by-card.csv", "refunds-and-returns.csv", "sales-tax.csv"


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def sell(session, user, group_count=1, cards_sold=1):
    card = purchases.record_purchase(
        session,
        user,
        entry_date=BOUGHT,
        reference="TEST stock",
        cards=[purchases.NewCard("TEST card", 1500, group_count=group_count)],
        cards_total_cents=1500,
        payment=purchases.Payment(PaymentMethod.BANK),
        post_now=True,
    ).cards[0]
    return sales.record_direct_sale(
        session,
        user,
        entry_date=SOLD,
        reference="TEST sale",
        cards=[sales.SoldCard(card.id, 4000)] * cards_sold,
        payment_method=PaymentMethod.ZELLE,
        buyer_state="MI",
        shipping_cents=500,
        post_now=True,
    )


def refund(session, user, sale, day, cents, item=0, **more):
    refunds = [problems.ItemRefund(sale.items[item].id, cents)]
    return problems.refund_sale(session, user, sale_id=sale.id, entry_date=day, refunds=refunds, post_now=True, **more)


def package(session, year):
    session.flush()
    files = zipfile.ZipFile(io.BytesIO(year_end.year_end_package(session, year, None)))
    return {name: list(csv.reader(io.StringIO(files.read(name).decode()))) for name in (SOLD_TABLE, REFUNDS, TAX)}


def test_a_january_return_is_reported_in_january(session, approver):
    sale = sell(session, approver)
    refund(session, approver, sale, date(2026, 12, 20), 1000)  # part of the price, still in December
    december = package(session, 2026)
    assert december[SOLD_TABLE][1][5:8] == ["sold", "40.00", "10.00"]
    assert december[TAX][4][2] == "30.00"

    refund(session, approver, sale, JANUARY, 3000, shipping_refund_cents=500)
    problems.return_received(
        session,
        approver,
        sale_item_id=sale.items[0].id,
        condition_ok=True,
        entry_date=date(2027, 1, 3),
        post_now=True,
    )

    assert package(session, 2026) == december
    january = package(session, 2027)
    rows = [(row[0], row[2], row[6], row[7:]) for row in january[REFUNDS][1:]]
    assert rows == [
        ("2027-01-02", "2026-12-10", "Shipping", ["", "5.00", ""]),
        ("2027-01-02", "2026-12-10", "TEST card", ["30.00", "", ""]),
        ("2027-01-03", "2026-12-10", "TEST card", ["", "", "15.00"]),
    ]
    assert january[SOLD_TABLE][1:] == [] and january[TAX][1][2:5] == ["-30.00", "0.00", "-5.00"]


def test_a_card_traded_away_is_on_the_list_of_cards_sold_also_when_the_trade_is_undone_in_january(session, approver):
    card = sell(session, approver, group_count=2).items[0].card
    trade = purchases.record_trade(
        session,
        approver,
        entry_date=SOLD,
        reference="TEST trade",
        cards_out=[purchases.TradedCard(card.id, 2500)],
        cards_in=[purchases.NewCard("TEST theirs", 2500)],
        post_now=True,
    ).entry
    december = package(session, 2026)
    # 25.00 with its 6% sales tax in it is 23.58.
    assert december[SOLD_TABLE][-1][:2] == ["2026-12-10", "trade"]
    assert december[SOLD_TABLE][-1][4:] == ["TEST card", "traded away", "23.58", "", "7.50", ""]
    undone = entry_undo.reverse_entry(session, approver, trade, JANUARY)
    assert package(session, 2026) == december
    assert package(session, 2027)[REFUNDS][1:] == [
        ["2027-01-02", undone.reference, "2026-12-10", "trade", "", card.serial, "TEST card", "23.58", "", "7.50"]
    ]


@pytest.mark.parametrize("how", ["cancelled", "undone", "one of two", "lost"])
def test_every_way_back_in_january_leaves_december_alone(session, approver, how):
    sale = sell(session, approver, group_count=3, cards_sold=2)
    december = package(session, 2026)
    if how == "cancelled":
        problems.cancel_sale(session, approver, sale_id=sale.id, entry_date=JANUARY, post_now=True)
    elif how == "undone":
        entry_undo.reverse_entry(session, approver, session.get(JournalEntry, sale.entry_id), JANUARY)
    else:
        refund(session, approver, sale, JANUARY, 4000, item=1, card_coming_back=how != "lost")
    assert package(session, 2026) == december
    given_back = [row[7] for row in package(session, 2027)[REFUNDS][1:] if row[6] == "TEST card"]
    assert given_back == (["40.00"] if how in ("one of two", "lost") else ["40.00", "40.00"])


def test_a_card_marked_lost_on_new_years_eve_belongs_to_the_old_year(session, approver):
    sale = sell(session, approver)
    sale.channel = Channel.EBAY
    problems.return_received(
        session, approver, sale_item_id=sale.items[0].id, condition_ok=False, entry_date=date(2026, 12, 31)
    )
    session.flush()
    marked = session.scalars(select(AuditLog).where(AuditLog.action == "card.lost")).one()
    marked.at = datetime(2027, 1, 1, 2, tzinfo=UTC)  # 9 PM on December 31 in Michigan
    assert [row[0] for row in package(session, 2026)[REFUNDS][1:]] == ["2026-12-31"]


def test_an_ebay_card_that_comes_back_in_january(session, approver):
    """eBay's refund itself comes with a payout, so the return is what marks the price as given back."""
    sale = sell(session, approver)
    sale.channel = Channel.EBAY
    december = package(session, 2026)
    problems.return_received(
        session, approver, sale_item_id=sale.items[0].id, condition_ok=True, entry_date=JANUARY, post_now=True
    )
    assert package(session, 2026) == december
    assert package(session, 2027)[REFUNDS][1][7:] == ["40.00", "", "15.00"]


def test_a_trade_undone_in_january_leaves_december_alone(session, approver):
    ours = purchases.record_purchase(
        session,
        approver,
        entry_date=BOUGHT,
        reference="TEST stock",
        cards=[purchases.NewCard("TEST ours", 4000)],
        cards_total_cents=4000,
        payment=purchases.Payment(PaymentMethod.BANK),
        post_now=True,
    ).cards[0]
    entry = purchases.record_trade(
        session,
        approver,
        entry_date=SOLD,
        reference="TEST trade",
        cards_out=[purchases.TradedCard(ours.id, 10000)],
        cards_in=[purchases.NewCard("TEST theirs", 8000)],
        cash_received_cents=2000,
        cash_method=PaymentMethod.SHOW_CASH,
        post_now=True,
    ).entry
    december = sales_tax_returns.sales_tax_return(session, "MI", "2026-Q4")

    entry_undo.reverse_entry(session, approver, entry, JANUARY)

    after = sales_tax_returns.sales_tax_return(session, "MI", "2026-Q4")
    assert after.taxable_cents == december.taxable_cents == 9434
    january = sales_tax_returns.sales_tax_return(session, "MI", "2027-Q1")
    assert (january.taxable_cents, january.tax_collected_cents) == (-9434, -566)


def test_low_value_cards_that_come_back_in_january(session, approver):
    low_value_cards.add_cards(session, approver, move_date=BOUGHT, cards=100, cost_cents=1000)
    sale = pile_sales.record_direct_sale(
        session,
        approver,
        entry_date=SOLD,
        reference="TEST sale",
        cards=[],
        from_pile=[pile_sales.PileCards(10, 2000, "TEST commons")],
        payment_method=PaymentMethod.ZELLE,
        buyer_state="MI",
        post_now=True,
    )
    december = package(session, 2026)
    back = [problems.PileRefund(sale.pile_items[0].id, 800, 4)]
    problems.refund_sale(
        session, approver, sale_id=sale.id, entry_date=JANUARY, refunds=[], pile_refunds=back, post_now=True
    )
    assert package(session, 2026) == december
    january = package(session, 2027)[REFUNDS]
    assert january[1][6:] == ["10 x TEST commons, kept by count", "8.00", "", "0.40"]
    assert sales_tax_returns.sales_tax_return(session, "MI", "2026-Q4").taxable_cents == 2000


def sell_two_pile_lines(session, approver):
    """Two lines from the pile with the same words, as a quick sale at a show has them."""
    low_value_cards.add_cards(session, approver, move_date=BOUGHT, cards=100, cost_cents=1000)
    return pile_sales.record_direct_sale(
        session,
        approver,
        entry_date=SOLD,
        reference="TEST sale",
        cards=[],
        from_pile=[pile_sales.PileCards(5, 1000), pile_sales.PileCards(5, 600)],
        payment_method=PaymentMethod.ZELLE,
        buyer_state="MI",
        post_now=True,
    )


def test_two_pile_lines_alike_each_bring_back_their_own_cost(session, approver):
    sale = sell_two_pile_lines(session, approver)
    problems.cancel_sale(session, approver, sale_id=sale.id, entry_date=JANUARY, post_now=True)
    rows = [row[7:] for row in package(session, 2027)[REFUNDS][1:]]
    assert rows == [["10.00", "", "0.50"], ["6.00", "", "0.50"]]


def test_refunding_one_of_two_alike_pile_lines_leaves_the_other_for_later(session, approver):
    sale = sell_two_pile_lines(session, approver)
    for day, item, cents, cards in ((date(2026, 12, 20), 0, 1000, 0), (JANUARY, 1, 600, 5)):
        back = [problems.PileRefund(sale.pile_items[item].id, cents, cards)]
        problems.refund_sale(
            session, approver, sale_id=sale.id, entry_date=day, refunds=[], pile_refunds=back, post_now=True
        )
    assert sales_tax_returns.sales_tax_return(session, "MI", "2026-Q4").taxable_cents == 600
    assert sales_tax_returns.sales_tax_return(session, "MI", "2027-Q1").taxable_cents == -600
    assert [row[7:] for row in package(session, 2027)[REFUNDS][1:]] == [["6.00", "", "0.50"]]
