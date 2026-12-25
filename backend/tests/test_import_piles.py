"""A row such as "Dollar box, 400 cards" comes in as a pile kept by count (#481). Every file here is made up."""

import pytest
from conftest import sign_in
from test_inventory_imports import IMPORTS, bring_in, look_at, saved_cards, whole_database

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
