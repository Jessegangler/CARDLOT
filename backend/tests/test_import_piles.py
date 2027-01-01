"""A row such as "Dollar box, 400 cards" comes in as a pile kept by count (#481). Every file here is made up."""

from datetime import date, timedelta

import pytest
from conftest import get_user, sign_in
from sqlalchemy import select
from test_inventory_imports import IMPORTS, bring_in, look_at, saved_cards, whole_database
from test_made_up_businesses import inventory_path

from cardlot.db import session_scope
from cardlot.models import LowValuePile
from cardlot.services import consignments, low_value_cards, pile_sales, stock_on_date
from cardlot.services.accounts import PaymentMethod
from cardlot.services.consignments import IN, NewPile, Terms
from cardlot.services.pile_sales import PileCards

PILE = "/api/inventory/low-value"
SHEET = """Card,Paid,Qty,Price,Status
TEST Dollar box,120.00,400,1.00,
TEST Quarter box,30.00,300,,
TEST ten of the same,50.00,10,,
TEST single,25.00,1,,
"""
BOTH = [{"sheet": "TEST", "row": row, "becomes": "pile"} for row in (2, 3)]


@pytest.fixture
def headers(client):
    return sign_in(client, "test-approver")


def piles(client, headers):
    found = client.get(PILE, headers=headers).json()["piles"]
    return {pile["name"]: (pile["cards"], pile["cost_cents"], pile["asking_price_cents"]) for pile in found}


def boxes(preview):
    return [(box["name"], box["becomes"], box["cards_in_pile"]) for box in preview["boxes"]]


def test_big_rows_are_asked_about_and_stay_cards_until_someone_says_pile(client, headers):
    preview = look_at(client, headers, SHEET)
    sheet = preview["boxes"][0]["sheet"]
    assert sheet == BOTH[0]["sheet"]
    assert boxes(preview) == [("TEST Dollar box", "cards", None), ("TEST Quarter box", "cards", None)]
    assert bring_in(client, headers, SHEET).status_code == 200
    assert [card.group_count for card in saved_cards(client)] == [400, 300, 10, 1]
    assert piles(client, headers) == {}


def test_a_row_becomes_a_pile_with_its_count_cost_and_price(client, headers):
    made = bring_in(client, headers, SHEET, boxes=BOTH).json()
    assert (made["cards"], made["rows"], made["cost_cents"], made["pile_cards"]) == (711, 4, 22500, 700)
    assert piles(client, headers) == {"TEST Dollar box": (400, 12000, 100), "TEST Quarter box": (300, 3000, None)}
    assert [card.description for card in saved_cards(client)] == ["TEST ten of the same", "TEST single"]
    # Nothing is booked, so the cost is in the app and not yet in the books, as for every card of a sheet.
    assert client.get(PILE, headers=headers).json()["books"]["inventory_account_cents"] == 0
    again = client.get(IMPORTS, headers=headers).json()[0]
    assert (again["can_undo"], again["pile_cards"]) == (True, 700)


def test_piles_brought_in_after_a_month_ended_were_in_stock_then(client, headers):
    """The starting balances have them, so the month-end check and the accountant's list must too."""
    bring_in(client, headers, SHEET, boxes=BOTH)
    last_month = date.today().replace(day=1) - timedelta(days=1)
    with session_scope(client.app.state.session_factory) as session:
        assert stock_on_date.stock_on(session, last_month).pile == low_value_cards.Pool(700, 15000)
    pile = next(each for each in client.get(PILE, headers=headers).json()["piles"] if each["cards"] == 400)
    [move] = client.get(PILE, params={"pile_id": pile["id"]}, headers=headers).json()["moves"]
    first_day = str(last_month + timedelta(days=1))
    body = {"move_date": first_day, "note": "TEST bought then", "lot": "", "cards": 400, "cost_cents": 12000}
    assert client.put(f"{PILE}/moves/{move['id']}", json=body, headers=headers).status_code == 200
    with session_scope(client.app.state.session_factory) as session:  # a day that a person typed counts
        assert stock_on_date.stock_on(session, last_month).pile == low_value_cards.Pool(300, 3000)


def test_a_file_with_only_a_pile_is_known_again(client, headers):
    only = "Card,Paid,Qty\nTEST Dollar box,120.00,400\n"
    assert bring_in(client, headers, only, boxes=BOTH[:1]).status_code == 200
    assert "already in" in look_at(client, headers, only)["already_in"]


def test_undo_takes_the_piles_out_and_leaves_no_trace(client, headers):
    before = whole_database(client)
    made = bring_in(client, headers, SHEET, boxes=BOTH).json()
    assert client.post(f"{IMPORTS}/{made['id']}/undo", headers=headers).status_code == 200
    assert whole_database(client) == before


def test_a_pile_that_was_used_since_blocks_the_undo(client, headers):
    made = bring_in(client, headers, SHEET, boxes=BOTH).json()
    pile_id = client.get(PILE, headers=headers).json()["piles"][0]["id"]
    out = {"move_date": "2026-12-20", "cards": 1, "pile_id": pile_id, "note": "TEST"}
    assert client.post(f"{PILE}/lost", json=out, headers=headers).status_code == 201
    refused = client.post(f"{IMPORTS}/{made['id']}/undo", headers=headers)
    assert refused.status_code == 400 and "TEST Dollar box (changed)" in refused.json()["detail"]


RIGHT = {"cards": 390, "cost_cents": 11000}
PAID = {"cards": 400, "cost_cents": 12000, "keep_payment": False, "payment": {"method": "zelle"}, "post_now": True}


@pytest.mark.parametrize("typed", [RIGHT, PAID])
def test_cards_that_were_corrected_since_block_the_undo(client, headers, typed):
    made = bring_in(client, headers, SHEET, boxes=BOTH).json()
    pile = next(each for each in client.get(PILE, headers=headers).json()["piles"] if each["cards"] == 400)
    [move] = client.get(PILE, params={"pile_id": pile["id"]}, headers=headers).json()["moves"]
    body = {key: move[key] for key in ("move_date", "note", "lot")} | typed
    answer = client.put(f"{PILE}/moves/{move['id']}", json=body, headers=headers)
    assert answer.status_code == 200, answer.text
    refused = client.post(f"{IMPORTS}/{made['id']}/undo", headers=headers)
    assert refused.status_code == 400 and "TEST Dollar box (changed)" in refused.json()["detail"]
    assert piles(client, headers)["TEST Dollar box"][:2] == (typed["cards"], typed["cost_cents"])


@pytest.mark.parametrize("typed", [("TEST Bargain box", 100), ("TEST Dollar box", 200)])
def test_another_name_or_price_for_the_pile_blocks_the_undo(client, headers, typed):
    made = bring_in(client, headers, SHEET, boxes=BOTH).json()
    pile = next(each for each in client.get(PILE, headers=headers).json()["piles"] if each["cards"] == 400)
    body = dict(zip(("name", "asking_price_cents"), typed, strict=True))
    answer = client.put(f"{PILE}/piles/{pile['id']}", json=body, headers=headers)
    assert answer.status_code == 200, answer.text
    refused = client.post(f"{IMPORTS}/{made['id']}/undo", headers=headers)
    assert refused.status_code == 400 and f"{typed[0]} (changed)" in refused.json()["detail"]
    assert piles(client, headers)[typed[0]] == (400, 12000, typed[1])


def test_the_same_pile_in_a_newer_sheet_stays_out_until_someone_adds_it(client, headers):
    bring_in(client, headers, SHEET, boxes=BOTH)
    newer = "Card,Paid,Qty\nTEST dollar  box,10.00,50\nTEST new card,5.00,1\n"
    preview = look_at(client, headers, newer)
    assert boxes(preview) == [("TEST dollar box", "out", 400)]
    assert (preview["totals"]["cards"], preview["again"]["left_out"]["cards"]) == (1, 50)
    made = bring_in(client, headers, newer, boxes=BOTH[:1]).json()
    assert made["cards"] == 51
    assert piles(client, headers)["TEST Dollar box"] == (450, 13000, 100)
    # Undo gives back the pile it was added to, and doesn't take the pile away.
    assert client.post(f"{IMPORTS}/{made['id']}/undo", headers=headers).status_code == 200
    assert piles(client, headers)["TEST Dollar box"] == (400, 12000, 100)


def test_a_pile_never_takes_the_name_of_someone_elses(client, headers):
    theirs = {"name": "TEST Owner", "start_date": "2026-12-01", "fee_basis_points": 2000}
    theirs["piles"] = [{"name": "TEST Dollar box", "cards": 5}]
    assert client.post("/api/consignments/in", json=theirs, headers=headers).status_code == 201
    assert boxes(look_at(client, headers, SHEET))[0] == ("TEST Dollar box", "cards", None)
    assert "TEST Owner" in look_at(client, headers, SHEET, boxes=BOTH)["detail"]


def test_what_is_seen_changes_when_the_pile_does(client, headers):
    bring_in(client, headers, SHEET, boxes=BOTH)
    newer = "Card,Paid,Qty\nTEST Dollar box,10.00,50\nTEST new card,5.00,1\n"
    seen = look_at(client, headers, newer)["seen"]
    more = {"move_date": "2026-12-20", "cards": 1, "cost_cents": 0, "payment": None}
    more["pile_id"] = client.get(PILE, headers=headers).json()["piles"][0]["id"]
    assert client.post(f"{PILE}/add", json=more, headers=headers).status_code == 201
    assert look_at(client, headers, newer)["seen"] != seen


def test_a_sold_row_is_never_a_pile(client, headers):
    sold = "Card,Paid,Qty,Status\nTEST Dollar box,120.00,400,sold\nTEST single,25.00,1,\n"
    assert look_at(client, headers, sold, boxes=BOTH[:1])["boxes"] == []


def bring_in_business(client, headers, folder, name, ours):
    """Their own sheet, with the rows named in ``ours`` as piles and every other big row left out."""
    text = inventory_path(name, folder).read_text(encoding="utf-8-sig")
    asked = look_at(client, headers, text)["boxes"]
    answers = [{key: box[key] for key in ("sheet", "row")} for box in asked]
    for answer, box in zip(answers, asked, strict=True):
        answer["becomes"] = "pile" if box["name"] in ours else "out"
    made = bring_in(client, headers, text, boxes=answers)
    assert made.status_code == 200, made.text
    return made.json()


def sell(session, name, cards, price_cents):
    pile_id = session.scalar(select(LowValuePile.id).where(LowValuePile.name == name))
    pile_sales.record_direct_sale(
        session,
        get_user(session, "test-approver"),
        entry_date=date(2026, 11, 28),
        reference="TEST sale",
        cards=[],
        from_pile=[PileCards(cards, price_cents, pile_id=pile_id)],
        payment_method=PaymentMethod.ZELLE,
        buyer_state="OH",
        post_now=True,
    )


def test_the_texas_boxes_come_in_as_piles_and_sell_at_their_cost(client, headers, tmp_path):
    """By hand: $36 for 120, $40 for 200 and $90 for 60. S1, S3 and S4 of their month cost $9, $9 and $18."""
    names = ("dollar box - football rookies", "dollar box - baseball", "five dollar box")
    made = bring_in_business(client, headers, tmp_path, "texas_couple", names)
    assert (made["cards"], made["cost_cents"], made["pile_cards"]) == (388, 78250, 380)
    with session_scope(client.app.state.session_factory) as session:
        for name, cards, price_cents in zip(names, (30, 45, 12), (3000, 4500, 6000), strict=True):
            sell(session, name, cards, price_cents)
    left = {name: pile[:2] for name, pile in piles(client, headers).items()}
    assert left == {names[0]: (90, 2700), names[1]: (155, 3100), names[2]: (48, 7200)}


def test_the_florida_piles_sell_and_owe_the_consignors_what_was_worked_out_by_hand(client, headers, tmp_path):
    """The pile sales of their month: S1 for DUNE, S4 and S5 for KELP, S8 for SHORE, S2 and S7 from the house's own."""
    made = bring_in_business(client, headers, tmp_path, "florida_consignment", ("quarter box", "dollar box"))
    assert made["pile_cards"] == 1400
    theirs = {
        "DUNE": {"1991 Score baseball commons": 2400},
        "KELP": {"basketball base commons": 3200, "football inserts": 640},
        "SHORE": {"Pokémon bulk - commons & uncommons": 1800},
    }
    with session_scope(client.app.state.session_factory) as session:
        for owner, boxes_of in theirs.items():
            consignments.take_in(
                session,
                get_user(session, "test-approver"),
                owner=owner,
                reach="",
                start_date=date(2026, 11, 1),
                terms=Terms(due_date=None, fee_basis_points=3000, fee_per_card_cents=None),
                cards=[],
                piles=[NewPile(name, cards, asking_price_cents=None) for name, cards in boxes_of.items()],
            )
        sell(session, "1991 Score baseball commons", 300, 3000)
        sell(session, "quarter box", 100, 2500)
        sell(session, "basketball base commons", 400, 6000)
        sell(session, "football inserts", 40, 3005)
        sell(session, "dollar box", 60, 6000)
        sell(session, "Pokémon bulk - commons & uncommons", 250, 2500)
        owed = consignments.balances(session, IN)
        by_owner = {session.get(consignments.Contact, key).name: cents for key, cents in owed.items()}
        assert by_owner == {"DUNE": 2100, "KELP": 6303, "SHORE": 1750}
        assert low_value_cards.all_piles(session).cards == 1240
    ours = {name: pile[:2] for name, pile in piles(client, headers).items() if name in ("quarter box", "dollar box")}
    assert ours == {"quarter box": (900, 4500), "dollar box": (340, 6800)}
