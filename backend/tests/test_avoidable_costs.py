"""Performance > Fees and expenses: avoidable costs."""

from datetime import date

from cardlot.models import Card, CardStatus
from cardlot.services.avoidable_costs import avoidable_costs


def _sold(serial: str, price: int, net: int | None) -> Card:
    return Card(
        serial=serial,
        description=f"TEST {serial}",
        status=CardStatus.SOLD,
        sheet_sold_date=date(2026, 12, 1),
        sheet_sold_price_cents=price,
        sheet_sold_net_cents=net,
    )


def test_lists_lost_cards_and_sales_the_fees_ate(session):
    lost = Card(
        serial="TEST-1",
        description="TEST lost card",
        status=CardStatus.LOST,
        cost_cents=700,
        purchase_fees_cents=50,
        sheet_sold_date=date(2026, 12, 5),
        notes="lost in mail",
    )
    undated = Card(serial="TEST-2", description="TEST undated", status=CardStatus.LOST, cost_cents=100)
    ordinary, half, high = _sold("TEST-3", 1000, 850), _sold("TEST-4", 1000, 500), _sold("TEST-5", 600, 190)
    session.add_all([undated, ordinary, half, high, lost, _sold("TEST-6", 1000, None)])
    session.flush()

    found = [(cost.description, cost.kind, cost.amount_cents, cost.note) for cost in avoidable_costs(session)]
    assert found == [
        ("TEST lost card", "lost_card", 750, "lost in mail"),
        ("TEST TEST-5", "high_fees", 410, ""),
        ("TEST undated", "lost_card", 100, ""),
    ]
