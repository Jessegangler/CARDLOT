"""The same inventory sheet again, with new rows (#433): nothing comes in twice, and what is unsure is asked."""

import time

import pytest
from conftest import sign_in
from test_inventory_imports import IMPORTS, bring_in, look_at, rows_of_cards, saved_cards, upload

from cardlot.db import session_scope
from cardlot.models import Card

HEADINGS = "SKU,Card,Paid,Bought,Cert,Grader,eBay item number\n"
FIRST = """A1,2020 Panini Prizm Justin Herbert #325,100.00,3/20/2026,,,
A2,2018 Topps Update Made Up Player #US300,8,3/21/2026,,,
,2021 Topps Chrome Another Player #7,20.50,3/22/2026,00441234,PSA,
,2022 Donruss Fourth Person #12,5,3/23/2026,,,112233445566
"""


@pytest.fixture
def headers(client):
    return sign_in(client, "test-approver")


def titles(client):
    return [card.description for card in saved_cards(client)]


def asked(preview):
    return {doubt["kind"]: [row["row"] for row in doubt["first_rows"]] for doubt in preview["again"]["doubts"]}


def test_a_sheet_that_grew_brings_in_only_the_new_rows(client, headers):
    assert bring_in(client, headers, HEADINGS + FIRST).status_code == 200
    before = rows_of_cards(client)
    # Prices and words changed since, and Excel dropped the zeros of the certificate number.
    grown = FIRST.replace("100.00", "90.00").replace("#325", "#325 Silver").replace("00441234", "441234")
    grown = HEADINGS + "A3,2023 Bowman New Person #1,1.25,4/1/2026,,,\n" + grown
    preview = look_at(client, headers, grown)
    again = preview["again"]
    assert (again["sure"]["cards"], again["in_file"]["cards"], preview["totals"]["cards"]) == (4, 5, 1)
    assert (again["left_out"]["cost_cents"], preview["totals"]["cost_cents"], again["doubts"]) == (12350, 125, [])
    made = bring_in(client, headers, grown).json()
    assert (made["cards"], made["rows_already_in"], made["rows_left_out"]) == (1, 4, 0)
    assert rows_of_cards(client)[:4] == before
    assert client.post(f"{IMPORTS}/{made['id']}/undo", headers=headers).status_code == 200
    assert rows_of_cards(client) == before


def test_cards_that_came_in_another_way_are_found_too(client, headers):
    with session_scope(client.app.state.session_factory) as session:
        session.add(Card(serial="CL-000001", description="2021 Chrome Another Player #7", cert_number="00441234"))
    preview = look_at(client, headers, HEADINGS + FIRST)
    assert (preview["again"]["sure"]["cards"], preview["totals"]["cards"]) == (1, 3)
    other_grader = look_at(client, headers, HEADINGS + FIRST.replace("PSA", "SGC"))
    assert other_grader["again"]["sure"]["cards"] == 1  # the card in CARDLOT doesn't say who graded it
    with session_scope(client.app.state.session_factory) as session:
        session.query(Card).update({"grader": "SGC"})
    assert look_at(client, headers, HEADINGS + FIRST)["again"]["sure"]["cards"] == 0


def test_what_is_unsure_is_asked_and_stays_out_until_someone_says_so(client, headers):
    no_number = ",2019 Select Fifth Person #9,3,3/24/2026,,,\n"
    assert bring_in(client, headers, HEADINGS + FIRST + no_number).status_code == 200
    changed = FIRST.replace("2018 Topps Update Made Up Player #US300", "2024 Score Somebody Else #44")
    changed = HEADINGS + changed + no_number * 2
    preview = look_at(client, headers, changed)
    # The second copy of the card without a number is one more than there was, so it is new.
    assert asked(preview) == {"other_card": [3], "looks_the_same": [6]}
    assert (preview["totals"]["cards"], preview["again"]["left_out"]["cards"]) == (1, 5)
    row = {"sheet": "TEST", "row": 3, "bring_in": True}
    by_row = look_at(client, headers, changed, bring_in_rows=[row])
    assert (by_row["totals"]["cards"], by_row["totals"]["cost_cents"]) == (2, 1100)
    both = {"bring_in_doubts": ["other_card", "looks_the_same"], "bring_in_rows": [row | {"bring_in": False}]}
    assert bring_in(client, headers, changed, **both).json()["cards"] == 2
    assert titles(client)[-2:] == ["2019 Select Fifth Person #9"] * 2


def test_a_number_that_several_cards_share(client, headers):
    box = "SKU,Card,Paid\nBox 3,2020 Prizm First Person #1,1\nBox 3,2020 Prizm Second Person #2,2\n"
    assert look_at(client, headers, box)["totals"]["cards"] == 2  # a number twice in one new sheet drops nothing
    assert bring_in(client, headers, box).status_code == 200
    grown = box.replace("#2,2", "#2,2.50") + "Box 3,2020 Prizm Third Person #3,3\n"
    preview = look_at(client, headers, grown)
    assert preview["again"]["sure"]["cards"] == 1  # the same number, title, cost and date
    assert (asked(preview), preview["totals"]["cards"]) == ({"shared_number": [3, 4]}, 0)


def test_two_numbers_that_disagree_are_asked(client, headers):
    card = "{},2022 Donruss Fourth Person #12,5,3/23/2026,{},PSA,112233445566\n"
    assert bring_in(client, headers, HEADINGS + card.format("A1", "") + card.format("A2", "55501")).status_code == 200
    # A third copy from the same eBay listing, and a certificate that belongs to another card.
    sheet = HEADINGS + card.format("A3", "") + card.format("A1", "55501")
    preview = look_at(client, headers, sheet)
    assert preview["again"]["sure"]["cards"] == 0
    assert asked(preview) == {"shared_number": [2], "other_number": [3]}


def test_the_save_is_refused_when_other_cards_are_in_than_the_person_saw(client, headers):
    seen = look_at(client, headers, "SKU,Card,Paid\nA1,TEST a,1\nA2,TEST b,1\n")
    assert bring_in(client, headers, "SKU,Card,Paid\nA1,TEST a,1\n").status_code == 200
    late = {"cards": seen["totals"]["cards"], "cost_cents": seen["totals"]["cost_cents"], "seen": seen["seen"]}
    files = upload("SKU,Card,Paid\nA1,TEST a,1\nA2,TEST b,1\n")
    refused = client.post(IMPORTS, headers=headers, files=files, data=late)
    assert refused.status_code == 400 and "Nothing was saved" in refused.json()["detail"]
    late["cards"], late["cost_cents"] = 1, 100  # the same count, but not the same cards
    refused = client.post(IMPORTS, headers=headers, files=files, data=late)
    assert refused.status_code == 400 and "changed since you looked" in refused.json()["detail"]
    assert titles(client) == ["TEST a"]


def test_corrected_columns_are_read_the_same_way_next_time(client, headers):
    def fields(preview):
        return {column["heading"]: column["field"] for column in preview["sheets"][0]["columns"]}

    sheet = "Card,Money,Mood,Price\nTEST {0},1,sunny {0},9\n"
    corrections = [
        {"sheet": "TEST", "column": 1, "field": "cost_cents"},
        {"sheet": "TEST", "column": 2, "field": "location"},
        {"sheet": "TEST", "column": 3, "field": "leave_out"},
    ]
    made = bring_in(client, headers, sheet.format("a"), corrections=corrections).json()
    confirmed = {"Card": "description", "Money": "cost_cents", "Mood": "location", "Price": "leave_out"}
    preview = look_at(client, headers, sheet.format("b"))
    assert fields(preview) == confirmed
    assert {column["why"] for column in preview["sheets"][0]["columns"]} == {"As last time."}
    # A person's own choice still wins, other headings are another layout, and an undone import is forgotten.
    mood = [{"sheet": "TEST", "column": 2, "field": None}]
    assert fields(look_at(client, headers, sheet.format("b"), corrections=mood))["Mood"] is None
    other = look_at(client, headers, sheet.format("b").replace("Mood", "My mood"))
    assert not any(column["as_last_time"] for column in other["sheets"][0]["columns"])
    client.post(f"{IMPORTS}/{made['id']}/undo", headers=headers)
    assert fields(look_at(client, headers, sheet.format("b"))) != confirmed


def test_ten_thousand_rows_against_ten_thousand_cards(client, headers):
    """Says how long it takes (run with ``-s``). Half have their own number, the others share one or have none."""

    def rows(start, stop):
        numbers = (f"N{at}" if at % 2 else "Box 3" if at % 4 else "" for at in range(start, stop))
        return "".join(
            f"{number},2020 Panini Prizm TEST Player #{at},1.25\n" for at, number in enumerate(numbers, start=start)
        )

    assert bring_in(client, headers, "SKU,Card,Paid\n" + rows(0, 10_000)).status_code == 200
    grown = "SKU,Card,Paid\n" + rows(24, 10_024)
    started = time.perf_counter()
    preview = look_at(client, headers, grown)
    read = time.perf_counter()
    assert preview["again"]["in_file"]["cards"] == 10_000
    assert sorted(doubt["kind"] for doubt in preview["again"]["doubts"]) == ["looks_the_same", "shared_number"]
    assert preview["totals"]["cards"] == 18  # 12 with a number of their own and 6 without any
    totals = preview["totals"]
    made = bring_in(client, headers, grown, seen={key: totals[key] for key in ("cards", "cost_cents")})
    assert made.json()["rows_already_in"] == 9_982
    print(f"preview {read - started:.1f} s, preview and save {time.perf_counter() - read:.1f} s")
