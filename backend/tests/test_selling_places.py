"""#493: a business's own places to sell. "Facebook" keeps nothing, "My website" keeps 3% + $0.30, and "MySlabs" collects
the sales tax itself."""

import pytest
from conftest import get_user, lines_by_account, sign_in
from test_money_accounts import APP, DAY, buy, pay  # noqa: F401 (pay is a fixture)

from cardlot.errors import BookkeepingError
from cardlot.models import CardStatus, Channel, JournalEntry, Sale
from cardlot.services import accounts as acct
from cardlot.services import (
    completed_sales,
    dashboard,
    problems,
    sale_lookup,
    sales,
    sales_tax_returns,
    selling_places,
    year_end,
)
from cardlot.services.payment_fees import UsualFee
from cardlot.services.selling_places import PlaceDetails

BANK = acct.PaymentMethod.BANK
QUARTER = f"{DAY.year}-Q{(DAY.month + 2) // 3}"


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


@pytest.fixture
def places(session, approver, pay):  # noqa: F811
    kinds = {
        "Facebook": PlaceDetails("Facebook", BANK, collects_tax=False),
        "My website": PlaceDetails(" My  website ", pay(APP), collects_tax=False, fee=UsualFee("3.0", 30)),
        "MySlabs": PlaceDetails("MySlabs", acct.PaymentMethod.PAYPAL, collects_tax=True, fee=UsualFee("1")),
    }
    return {name: selling_places.add(session, approver, details) for name, details in kinds.items()}


def sell(session, user, place, fee_cents, card=None, shipping_cents=0, state="MI"):
    card = card or buy(session, user, BANK).cards[0]
    return sales.record_direct_sale(
        session,
        user,
        entry_date=DAY,
        reference="TEST sale",
        cards=[sales.SoldCard(card.id, 10_000)],
        payment_method=acct.PaymentMethod.SHOW_CASH,  # what the place says counts
        buyer_state=state,
        shipping_cents=shipping_cents,
        post_now=True,
        fee_cents=fee_cents,
        place_id=place.id,
    )


def booked(session, sale):
    return lines_by_account(session.get(JournalEntry, sale.entry_id))


def test_a_card_sold_at_each_place_has_the_right_profit_fee_and_tax(session, approver, places):
    before = sales_tax_returns.sales_tax_return(session, "MI", QUARTER)
    on_facebook = sell(session, approver, places["Facebook"], 0)
    on_website = sell(session, approver, places["My website"], 348)  # 3% of $106, and $0.30
    on_myslabs = sell(session, approver, places["MySlabs"], 100)

    cost = {"4000": -10_000, "5000": 5_000, "1290": -5_000}
    bank = acct.BUSINESS_BANK
    assert booked(session, on_facebook) == cost | {bank: 10_600, "2230": -600}
    assert booked(session, on_website) == cost | {APP: 10_600 - 348, "6040": 348, "2230": -600}
    # Its tax never reaches us, and its fee is no PayPal fee.
    assert booked(session, on_myslabs) == cost | {"PayPal": 9_900, "6040": 100}

    done = {sale.channel: sale for sale in completed_sales.completed_sales(session, DAY, DAY)}
    profits = {name: done[place.channel].profit_cents for name, place in places.items()}
    assert profits == {"Facebook": 5_000, "My website": 5_000 - 348, "MySlabs": 4_900}
    assert all(sale.fees_known for sale in done.values())

    by_place = dashboard.sales_by_channel(session, DAY, DAY)
    assert [by_place[place.channel] for place in places.values()] == [10_000] * 3
    after = sales_tax_returns.sales_tax_return(session, "MI", QUARTER)
    assert after.taxable_cents - before.taxable_cents == 20_000
    assert after.tax_collected_cents - before.tax_collected_cents == 1_200

    summary = year_end.tax_summary(session, DAY.year)
    assert summary.place_sales == {"Facebook": 10_000, "My website": 10_000, "MySlabs": 10_000}


def test_a_sale_there_can_be_refunded_with_its_fee(session, approver, places):
    sale = sell(session, approver, places["My website"], 348)
    refund = problems.refund_sale(
        session,
        approver,
        sale_id=sale.id,
        entry_date=DAY,
        refunds=[problems.ItemRefund(sale.items[0].id, 10_000)],
        fee_returned_cents=348,
        post_now=True,
    )
    assert lines_by_account(refund) == {"4000": 10_000, "2230": 600, APP: 348 - 10_600, "6040": -348}
    assert refund.channel == places["My website"].channel
    assert sale_lookup.waiting_item_ids(session) == {sale.items[0].id}
    assert sale.items[0].card.status == CardStatus.SOLD


def test_changing_a_place_leaves_past_sales_alone(session, approver, places):
    website = places["My website"]
    sale = sell(session, approver, website, 348)
    meant_for_it = buy(session, approver, BANK).cards[0]
    meant_for_it.assigned_to = "My website"
    selling_places.change(session, approver, website.id, PlaceDetails("Our shop", BANK, collects_tax=True))
    session.expire_all()

    assert (sale.tax_cents, sale.place_collects_tax, sale.payment_method) == (600, False, pay_name(session))
    assert selling_places.names(session)[sale.channel] == "Our shop"
    assert meant_for_it.assigned_to == "Our shop"
    selling_places.show(session, approver, website.id, on=False)
    with pytest.raises(BookkeepingError, match="isn't on your list"):
        sell(session, approver, website, 0)
    assert session.query(Sale).one().channel == website.channel


def pay_name(session):
    return f"account:{acct.account_id(session, APP)}"


def test_the_fee_is_always_typed(session, approver, places):
    with pytest.raises(BookkeepingError, match="Type what Facebook kept"):
        sell(session, approver, places["Facebook"], None)


@pytest.mark.parametrize("name", ["", "eBay", "in person", "FACEBOOK", "x" * 41])
def test_a_name_that_is_empty_or_taken_is_refused(session, approver, places, name):
    with pytest.raises(BookkeepingError):
        selling_places.add(session, approver, PlaceDetails(name, BANK, collects_tax=False))


def test_a_place_keeps_its_own_name(session, approver, places):
    facebook = places["Facebook"]
    selling_places.change(session, approver, facebook.id, PlaceDetails("facebook", BANK, collects_tax=False))
    assert facebook.name == "facebook"


def test_the_words_in_the_database_are_what_they_were(session, approver, places):
    sale = sell(session, approver, places["Facebook"], 0)
    saved = session.connection().exec_driver_sql("SELECT channel FROM sales").scalar()
    assert saved == sale.channel.value == f"place:{places['Facebook'].id}"
    entries = set(session.connection().exec_driver_sql("SELECT DISTINCT channel FROM journal_entries").scalars())
    assert entries == {"NONE", saved}
    assert Channel.saved_as("IN_PERSON") is Channel.IN_PERSON
    for wrong in ("place:0", "place:", "place:1x", "shop"):
        with pytest.raises(ValueError):
            Channel(wrong)


def test_places_over_the_api(client):
    headers = sign_in(client, "test-approver")
    body = {"name": "Facebook", "payment_method": "bank", "collects_tax": False}
    added = client.post("/api/business/selling-places", json=body, headers=headers)
    assert added.status_code == 200, added.text
    [place] = added.json()["places"]
    assert place == body | {
        "id": place["id"],
        "channel": f"place:{place['id']}",
        "active": True,
        "fee": {"percent": "0", "fixed_cents": 0},
    }
    url = f"/api/business/selling-places/{place['id']}"
    changed = client.put(url, json=body | {"fee": {"percent": "3", "fixed_cents": 30}}, headers=headers).json()
    assert changed["places"][0]["fee"] == {"percent": "3", "fixed_cents": 30}
    assert client.put(f"{url}/on", json={"on": False}, headers=headers).json()["places"][0]["active"] is False
    wrong = {"entry_date": "2026-11-01", "reference": "TEST", "cards": [], "cards_total_cents": 0}
    wrong |= {"payment": {"method": "bank"}, "channel": place["channel"]}
    assert client.post("/api/bookkeeping/events/purchase", json=wrong, headers=headers).status_code == 422
