"""Showing the cards of one spreadsheet import alone, with the right totals (#481)."""

import pytest
from conftest import sign_in
from test_inventory_imports import IMPORTS, SHEET, bring_in
from test_same_sheet_again import FIRST, HEADINGS

from cardlot.db import session_scope
from cardlot.models import Card, InventoryImport

CARDS = "/api/inventory/cards"
BACK_ROOM = "Card,Paid,Qty\nTEST back room card,2.50,1\nTEST back room box,7,10\n"


@pytest.fixture
def headers(client):
    return sign_in(client, "test-approver")


def shown(client, headers, *names, **filters):
    """The rows, cards and cost of what the filter shows, and the names the rows say they came in with."""
    found = client.get(CARDS, headers=headers, params={"came_in_with": names} | filters)
    totals = tuple(int(found.headers[f"X-Total-{each}"]) for each in ("Count", "Cards", "Cost-Cents"))
    return totals, {card["came_in_with"] for card in found.json()}


def choices(client, headers):
    return client.get(f"{CARDS}/filter-choices", headers=headers).json()["imports"]


def rename(client, headers, made, name):
    return client.patch(f"{IMPORTS}/{made['id']}", headers=headers, json={"name": name})


def test_two_sheets_are_each_shown_alone_with_their_own_totals(client, headers):
    with session_scope(client.app.state.session_factory) as session:
        session.add(Card(serial="CL-000001", description="TEST bought by hand", cost_cents=300))
    assert choices(client, headers) == []  # no sheet yet, so nothing to choose
    store = bring_in(client, headers, SHEET).json()
    back_room = bring_in(client, headers, BACK_ROOM).json()  # another sheet with the same file name
    assert [store["name"], back_room["name"]] == ["TEST", "TEST (2)"]
    assert shown(client, headers, "TEST") == ((3, 6, 12850), {"TEST"})
    assert (store["cards"], store["cost_cents"]) == (6, 12850)
    assert shown(client, headers, "TEST (2)") == ((2, 11, 950), {"TEST (2)"})
    assert shown(client, headers, "") == ((1, 1, 300), {""})
    assert shown(client, headers, "TEST", status="sold")[0] == (1, 1, 2050)
    # The totals are of every match, not only of the page that was asked for.
    assert shown(client, headers, limit=1)[0] == (6, 18, 14100)
    assert shown(client, headers, "nothing like it") == ((0, 0, 0), set())

    assert rename(client, headers, back_room, " Back room ").json() == {"name": "Back room"}
    assert choices(client, headers) == ["", "Back room", "TEST"]
    assert shown(client, headers, "Back room")[0] == (2, 11, 950)
    assert shown(client, headers, "Back room", "TEST")[0] == (5, 17, 13800)
    assert rename(client, headers, back_room, "  ").status_code == 400
    assert rename(client, sign_in(client, "test-accountant"), back_room, "TEST").status_code == 403


def test_a_name_never_stands_in_the_way_of_an_undo(client, headers):
    made = bring_in(client, headers, SHEET).json()
    rename(client, headers, made, "Store")
    assert client.post(f"{IMPORTS}/{made['id']}/undo", headers=headers).status_code == 200
    assert (choices(client, headers), shown(client, headers, "Store")[0]) == ([], (0, 0, 0))
    assert bring_in(client, headers, SHEET).json()["name"] == "TEST"  # free again


def test_the_same_sheet_with_new_rows_goes_by_the_name_it_was_given(client, headers):
    made = bring_in(client, headers, HEADINGS + FIRST).json()
    rename(client, headers, made, "Store")
    grown = bring_in(client, headers, HEADINGS + FIRST + "A3,2023 Bowman New Person #1,1.25,4/1/2026,,,\n").json()
    assert (grown["cards"], grown["name"]) == (1, "Store")
    assert shown(client, headers, "Store")[0] == (5, 5, 13350 + 125)
    client.post(f"{IMPORTS}/{grown['id']}/undo", headers=headers)
    assert shown(client, headers, "Store")[0] == (4, 4, 13350)


def test_an_import_from_before_names_goes_by_its_file(client, headers):
    bring_in(client, headers, SHEET)
    with session_scope(client.app.state.session_factory) as session:
        session.query(InventoryImport).update({"name": ""})
    assert choices(client, headers) == ["TEST.csv"]
    assert shown(client, headers, "TEST.csv") == ((3, 6, 12850), {"TEST.csv"})
