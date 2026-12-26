"""Buying and selling at a show table, by our own sales away from eBay (#153). All cards and prices are made up."""

import pytest
from conftest import sign_in
from test_sabo import TITLE, add_card, app_client, our_sale

from cardlot.models import Channel
from cardlot.services.table_prices import most_to_pay


@pytest.fixture
def client(tmp_path):
    client = app_client(tmp_path, None)
    client.headers = sign_in(client, "test-partner")
    return client


def buy(client, asked_cents, title=TITLE):
    answer = client.post("/api/sabo/buy-check", json={"title": title, "asked_cents": asked_cents})
    assert answer.status_code == 200, answer.text
    return answer.json()


def table(client, *card_ids):
    answer = client.post("/api/sabo/table-prices", json={"card_ids": card_ids})
    assert answer.status_code == 200, answer.text
    return {price["card_id"]: (price["asking_cents"], price["lowest_cents"]) for price in answer.json()}


def test_the_most_to_pay_leaves_room_for_fees_our_part_and_supplies():
    assert most_to_pay(10_000) == 5_425  # 55% of $100, less 75 cents
    assert most_to_pay(100) == 0


@pytest.mark.parametrize(
    ("asked_cents", "verdict"), [(5_425, "buy"), (5_426, "counter"), (7_052, "counter"), (7_053, "pass")]
)
def test_buy_counter_or_pass(client, asked_cents, verdict):
    our_sale(client, Channel.WHATNOT, 10_000)
    found = buy(client, asked_cents)
    assert (found["verdict"], found["most_to_pay_cents"]) == (verdict, 5_425)
    assert (found["own_sale"]["price_cents"], found["own_sale"]["where"]) == (10_000, "on Whatnot")


def test_without_an_allowed_sale_it_gives_no_advice(client):
    our_sale(client, Channel.EBAY, 10_000)
    our_sale(client, Channel.WHATNOT, 10_000, title=f"PSA 10 {TITLE}")
    found = buy(client, 100)
    assert (found["verdict"], found["most_to_pay_cents"], found["own_sale"]) == ("unknown", None, None)
    assert "LH_Sold=1" in found["sold_search_url"]
    our_sale(client, title="Sam Testman")
    vague = buy(client, 100, title="Sam Testman")
    assert vague["title_too_vague"] and vague["verdict"] == "unknown"


def test_the_run_sheet_asks_what_we_sold_one_for_and_never_goes_below_what_leaves_us_something(client):
    cheap = add_card(client, cost_cents=1_001)
    dear = add_card(client, cost_cents=8_000)
    never_sold = add_card(client, "2024 Panini Prizm Pat Placeholder #7", cost_cents=0)
    our_sale(client, Channel.IN_PERSON, 4_000)
    assert table(client, cheap, dear, never_sold) == {
        cheap: (3_999, 1_252),
        dear: (10_000, 10_000),  # it cost us more than they go for
        never_sold: (None, None),
    }
