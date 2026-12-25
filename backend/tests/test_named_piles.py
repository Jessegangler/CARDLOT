"""Piles of low-value cards with a name (#481): each keeps its own count and cost, and the one without a name stays
exactly as it was. Made-up data only, with the figures worked out by hand."""

import pytest
from conftest import sign_in

from cardlot.db import session_scope
from cardlot.services import export_sheets

PILE, EVENTS = "/api/inventory/low-value", "/api/bookkeeping/events"
BOUGHT, SOLD = "2026-12-01", "2026-12-10"


@pytest.fixture
def ask(client):
    headers = sign_in(client, "test-approver")

    def step(method, path, body=None, refused="", **params):
        answer = client.request(method, path, json=body, params=params, headers=headers)
        if refused:
            assert answer.status_code == 400 and refused in answer.json()["detail"], answer.text
        else:
            assert answer.is_success, f"{method} {path}: {answer.text}"
        return answer.json()

    return step


@pytest.fixture
def boxes(ask):
    """100 cards without a pile name for $10.00, 60 of them from a lot, and two boxes: 50 for $20.00, 200 for $10.00."""
    dollar = ask("POST", f"{PILE}/piles", {"name": "TEST dollar box", "asking_price_cents": 100})["id"]
    quarter = ask("POST", f"{PILE}/piles", {"name": "TEST quarter box", "asking_price_cents": 25})["id"]
    add(ask, None, 60, 600, lot="TEST lot")
    add(ask, None, 40, 400)
    add(ask, dollar, 50, 2000)
    add(ask, quarter, 200, 1000)
    return dollar, quarter


def add(ask, pile_id, cards, cost_cents, **more):
    body = {"move_date": BOUGHT, "cards": cards, "cost_cents": cost_cents, "payment": {"method": "bank"}}
    return ask("POST", f"{PILE}/add", body | {"post_now": True, "pile_id": pile_id} | more)


def left(ask, *pile_ids):
    """The cards and cost in each pile. In every state the books must hold what the cards in the app cost."""
    piles = [ask("GET", PILE, **({} if pile_id is None else {"pile_id": pile_id})) for pile_id in pile_ids]
    assert {pile["books"]["difference_cents"] for pile in piles} == {0}
    return [(pile["cards"], pile["cost_cents"]) for pile in piles]


def test_a_sale_from_a_pile_takes_its_own_count_and_cost_and_a_refund_gives_them_back(ask, boxes):
    dollar, quarter = boxes
    before = ask("GET", PILE)
    from_pile = [
        {"count": 10, "price_cents": 1000, "pile_id": dollar},
        {"count": 20, "price_cents": 500, "pile_id": quarter},
    ]
    body = {"entry_date": SOLD, "reference": "TEST sale", "cards": [], "from_pile": from_pile, "post_now": True}
    sale = ask("POST", f"{EVENTS}/direct-sale", body | {"payment_method": "zelle", "buyer_state": "OH"})
    # 10 x $0.40 and 20 x $0.05, so $15.00 brought in $10.00 of profit.
    assert left(ask, dollar, quarter, None) == [(40, 1600), (180, 900), (100, 1000)]
    lines = ask("GET", f"/api/bookkeeping/entries/{sale['entry']['id']}")["lines"]
    assert sum(line["debit_cents"] for line in lines if line["description"].startswith("10 x TEST dollar box")) == 400

    [found] = ask("GET", "/api/bookkeeping/sale-records", search="TEST dollar box")
    item = next(each for each in found["pile_items"] if each["description"] == "TEST dollar box")
    refund = {"pile_item_id": item["id"], "amount_cents": 400, "cards_back": 4}
    body = {"entry_date": SOLD, "refunds": []}
    ask("POST", f"{EVENTS}/sales/{found['id']}/refund", body | {"pile_refunds": [refund], "post_now": True})
    assert left(ask, dollar, quarter, None) == [(44, 1760), (180, 900), (100, 1000)]
    after = ask("GET", PILE)
    of_everything = ("piles", "books")
    assert {key: after[key] for key in after if key not in of_everything} == {
        key: before[key] for key in before if key not in of_everything
    }
    assert ask("GET", "/api/inventory/summary")["low_value"] == {"cards": 324, "cost_cents": 3660}


def test_what_leaves_a_pile_never_touches_another_and_can_be_undone(ask, boxes):
    dollar, quarter = boxes
    out = {"move_date": SOLD, "pile_id": dollar, "post_now": True}
    moves = [
        ask("POST", f"{PILE}/binders", {**out, "cards": 10, "description": "TEST binder"}),
        ask("POST", f"{PILE}/giveaways", {**out, "cards": 5}),
        ask("POST", f"{PILE}/lost", {**out, "cards": 5, "note": "TEST water"}),
    ]
    assert ask("GET", f"{PILE}/count", on=SOLD, pile_id=dollar) == {"cards": 30, "cost_cents": 1200}
    counted = {"count_date": SOLD, "counted": 32, "are_gone": False, "pile_id": dollar}
    moves.append(ask("POST", f"{PILE}/count", counted))
    assert left(ask, dollar, quarter, None) == [(32, 1200), (200, 1000), (100, 1000)]
    [first] = [move for move in ask("GET", PILE, pile_id=dollar)["moves"] if move["kind"] == "added"]
    ask("DELETE", f"{PILE}/moves/{first['id']}", refused="already went into")
    for move in reversed(moves):
        ask("DELETE", f"{PILE}/moves/{move['id']}")
    assert left(ask, dollar, quarter, None) == [(50, 2000), (200, 1000), (100, 1000)]


def test_more_than_the_pile_holds_or_a_lot_is_refused(ask, boxes):
    dollar, _quarter = boxes
    out = {"move_date": SOLD, "cards": 51, "pile_id": dollar}
    ask("POST", f"{PILE}/giveaways", out, refused="Only 50 low-value cards are left")
    waiting = {
        "buyer_name": "TEST buyer",
        "cards": [],
        "from_pile": [{"count": 51, "price_cents": 1, "pile_id": dollar}],
    }
    ask("POST", "/api/sales/waiting", waiting, refused="Only 50 low-value cards are left")
    binder = {**out, "cards": 1, "description": "TEST binder", "lot": "TEST lot"}
    ask("POST", f"{PILE}/binders", binder, refused="go by lot")
    # A lot can't claim the cost of a box: only the $4.00 in no pile and no lot is free.
    ask("PUT", f"{PILE}/lots", {"lot": "TEST other lot", "cost_cents": 401}, refused="$4.00")
    ask("POST", f"{PILE}/piles", {"name": "test  Dollar box"}, refused="already")


def test_a_count_of_a_pile_that_does_not_exist_says_so(client, boxes):
    headers = sign_in(client, "test-approver")
    for are_gone in (True, False):
        body = {"count_date": SOLD, "counted": 5, "are_gone": are_gone, "pile_id": 999}
        answer = client.post(f"{PILE}/count", json=body, headers=headers)
        assert (answer.status_code, answer.json()["detail"]) == (404, "That pile does not exist.")
    assert client.get(f"{PILE}/count", params={"on": SOLD, "pile_id": 999}, headers=headers).status_code == 404


def test_download_everything_names_the_pile_of_every_row(client, ask, boxes):
    dollar, _quarter = boxes
    from_pile = [{"count": 2, "price_cents": 200, "pile_id": dollar}, {"count": 3, "price_cents": 30}]
    body = {"entry_date": SOLD, "reference": "TEST sale", "cards": [], "from_pile": from_pile, "post_now": True}
    ask("POST", f"{EVENTS}/direct-sale", body | {"payment_method": "zelle", "buyer_state": "OH"})

    def rows(sheets, name, *headings):
        sheet = next(sheet for sheet in sheets if sheet.name == name)
        columns = {column.title: column.value for column in sheet.columns}
        return [tuple(columns[heading](row) for heading in headings) for row in sheet.rows]

    with session_scope(client.app.state.session_factory) as session:
        moves = rows(export_sheets.low_value_cards(session), "Low-value cards", "Pile", "Cards in or out")
        sold = rows(export_sheets.sales(session), "Low-value cards sold", "Pile", "Cards")
    bought = [("", 60), ("", 40), ("TEST dollar box", 50), ("TEST quarter box", 200)]
    assert sorted(moves) == sorted([*bought, ("TEST dollar box", -2), ("", -3)])
    assert sold == [("TEST dollar box", 2), ("", 3)]


def test_a_waiting_sale_leaves_its_own_pile_once_it_is_paid(ask, boxes):
    dollar, quarter = boxes
    from_pile = [{"count": 50, "price_cents": 5000, "pile_id": dollar}]
    fields = {"buyer_name": "TEST buyer", "buyer_state": "OH", "payment_method": "zelle", "cards": []}
    waiting = ask("POST", "/api/sales/waiting", fields | {"from_pile": from_pile})
    assert left(ask, dollar) == [(50, 2000)]
    ask("POST", f"/api/sales/waiting/{waiting['id']}/paid", {"paid_on": SOLD})
    assert left(ask, dollar, quarter, None) == [(0, 0), (200, 1000), (100, 1000)]
