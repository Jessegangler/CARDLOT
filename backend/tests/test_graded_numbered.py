"""Saying a card isn't graded or numbered, and not letting it hold those details anyway (#483)."""

import csv
import io
from datetime import date

import pytest
from conftest import get_user, sign_in
from openpyxl import Workbook

from cardlot.db import session_scope
from cardlot.errors import BookkeepingError
from cardlot.models import Card
from cardlot.services.cards import check_answers, create_card

BULK = "/api/inventory/cards/bulk"


def _new(session, **details):
    return create_card(
        session, description="TEST card", cost_cents=100, purchase_date=date(2026, 7, 1), details=details
    )


def test_a_card_cannot_hold_what_its_answers_rule_out(session):
    get_user(session, "test-approver")
    kept = _new(session, graded_answer="No", numbered_answer="No", condition="Mint", card_number="220")
    assert kept.card_number == "220"
    assert _new(session, graded_answer="Yes", grader="PSA", grade="10").grade == "10"
    with pytest.raises(BookkeepingError, match="not graded"):
        _new(session, graded_answer="No", grade="10")
    with pytest.raises(BookkeepingError, match="marked graded"):
        _new(session, graded_answer="Yes", condition="Mint")
    with pytest.raises(BookkeepingError, match="not numbered"):
        _new(session, numbered_answer="No", print_run="12/99")


def test_bulk_edit_refuses_an_answer_that_one_card_contradicts(client):
    headers = sign_in(client, "test-approver")
    with session_scope(client.app.state.session_factory) as session:
        ids = [_new(session).id, _new(session, print_run="12/99").id]

    refused = client.patch(
        "/api/inventory/cards/bulk", json={"card_ids": ids, "changes": {"numbered_answer": "No"}}, headers=headers
    )

    assert refused.status_code == 400 and "not numbered" in refused.text
    with session_scope(client.app.state.session_factory) as session:
        assert [session.get(Card, card_id).numbered_answer for card_id in ids] == ["", ""]


IMPORTED = """Title,Card number,Graded,Grader,Grade,Cert number,Numbered,Print run,Condition,Price paid
TEST Sam Testman A,220,No,,,,No,,Mint,1
TEST Sam Testman B,,Yes,PSA,10,,Yes,12/99,,1
TEST Sam Testman C,,,,,,,,,1
TEST Sam Testman D,,,,Raw,,,,,1
TEST Sam Testman E,,,,PSA 10,,,12/99,,1
TEST Sam Testman F PSA 10 /50,220,No,,,,No,,,1
TEST Sam Testman G,220,No,PSA,9,,No,,,1
TEST Sam Testman H,220,,,,,No,12/99,,1
TEST Sam Testman I,,Yes,PSA,9,,,,Near Mint,1
TEST Sam Testman J,,Unknown,,,,Unknown,,,1
TEST Sam Testman K,,,BGS,PSA 10,,0,,,1
"""


def as_excel(text):
    book = Workbook()
    for row in csv.reader(io.StringIO(text)):
        book.active.append([int(cell) if cell.isdecimal() else cell or None for cell in row])
    buffer = io.BytesIO()
    book.save(buffer)
    return buffer.getvalue()


@pytest.mark.parametrize("name", ["TEST.csv", "TEST.xlsx"])
def test_a_spreadsheet_brings_in_the_answers_and_flags_what_contradicts_them(client, name):
    headers = sign_in(client, "test-approver")
    file = {"file": (name, IMPORTED.encode() if name.endswith("csv") else as_excel(IMPORTED))}
    preview = client.post("/api/inventory/import-previews", headers=headers, files=file).json()

    # A "No" next to a grade or a print run: the row waits for a person, with everything it says.
    assert [(row["row"], row["reason"]) for row in preview["problems"]] == [
        (8, "It says it isn't graded, but it also has PSA 9."),
        (9, "It says it isn't numbered, but it also has 12/99."),
        (12, "One cell says PSA, and another says BGS."),
    ]
    assert preview["problems"][0]["values"]["Grade"] == "9" and preview["problems"][1]["values"]["Print run"] == "12/99"
    # The title of F, and the condition of I, are only told.
    assert [row["row"] for row in preview["left_blank"]] == [7, 10]
    assert "The title says PSA 10, but the sheet says it isn't graded" in preview["left_blank"][0]["reason"]

    seen = {key: preview["totals"][key] for key in ("cards", "cost_cents")} | {"seen": preview["seen"]}
    assert client.post("/api/inventory/imports", headers=headers, files=file, data=seen).status_code == 200
    with session_scope(client.app.state.session_factory) as session:
        cards = {card.description.split()[3]: card for card in session.query(Card)}
        saved = {
            letter: (card.graded_answer, f"{card.grader} {card.grade}".strip(), card.numbered_answer, card.print_run)
            for letter, card in cards.items()
        }
        assert saved == {
            "A": ("No", "", "No", ""),
            "B": ("Yes", "PSA 10", "Yes", "12/99"),
            "C": ("", "", "", ""),
            "D": ("No", "", "", ""),
            "E": ("Yes", "PSA 10", "Yes", "12/99"),
            "F": ("No", "", "No", ""),
            "I": ("Yes", "PSA 9", "", ""),
            "J": ("", "", "", ""),
        }
        assert (cards["A"].card_number, cards["A"].condition, cards["F"].card_number) == ("220", "Mint", "220")
        assert (cards["I"].condition, cards["I"].extra_fields) == ("", {"Condition": "Near Mint"})
        for card in cards.values():
            check_answers(card)


def test_bulk_edit_clears_a_print_run_only_when_asked_and_undo_brings_it_back(client):
    headers = sign_in(client, "test-approver")
    with session_scope(client.app.state.session_factory) as session:
        ids = [
            _new(session, print_run="12/99", numbered_answer="Yes", grader="PSA", grade="10", card_number="220").id,
            _new(session).id,
        ]

    def details():
        with session_scope(client.app.state.session_factory) as session:
            return [
                (card.numbered_answer, card.print_run, card.grade, card.card_number)
                for card in (session.get(Card, card_id) for card_id in ids)
            ]

    before = details()
    change = {"card_ids": ids, "changes": {"numbered_answer": "No"}}
    assert client.patch(BULK, json=change, headers=headers).status_code == 400
    assert details() == before
    agreed = change | {"clear": {str(ids[0]): {"print_run": "12/99"}}}

    # The other card got a print run after the person looked, and then the first one got another: neither was agreed to.
    for card_id, print_run in ((ids[1], "7/25"), (ids[0], "13/99")):
        path = f"/api/inventory/cards/{card_id}"
        old = client.get(path, headers=headers).json()["print_run"]
        assert client.put(path, json={"print_run": print_run}, headers=headers).status_code == 200
        changed_since = details()
        refused = client.patch(BULK, json=agreed, headers=headers)
        assert refused.status_code == 400 and print_run in refused.text and "Nothing was changed" in refused.text
        assert details() == changed_since
        assert client.put(path, json={"print_run": old}, headers=headers).status_code == 200

    done = client.patch(BULK, json=agreed, headers=headers)
    assert done.status_code == 200, done.text
    assert details() == [("No", "", "10", "220"), ("No", "", "", "")]
    assert client.post(f"{BULK}/undo", json={"items": done.json()["undo"]}, headers=headers).status_code == 200
    assert details() == before


def test_bulk_edit_keeps_every_other_detail_and_can_say_unknown_again(client):
    headers = sign_in(client, "test-approver")
    with session_scope(client.app.state.session_factory) as session:
        graded = [_new(session, graded_answer="Yes", grader="PSA", grade="9").id for _ in range(4)]
        ids = [*graded, _new(session, graded_answer="No", condition="Mint").id]

    def grading():
        with session_scope(client.app.state.session_factory) as session:
            cards = [session.get(Card, card_id) for card_id in ids]
            return [(card.graded_answer, card.grader, card.grade, card.condition) for card in cards]

    before = grading()
    shared_grade = {"card_ids": ids, "changes": {"grade": "10"}, "clear": {str(ids[4]): {"grade": "10"}}}
    assert client.patch(BULK, json=shared_grade, headers=headers).status_code == 400
    moved = client.patch(BULK, json={"card_ids": ids, "changes": {"location": "Box 3"}}, headers=headers)
    assert moved.status_code == 200 and grading() == before
    unknown = client.patch(BULK, json={"card_ids": ids, "changes": {"graded_answer": ""}}, headers=headers)
    assert unknown.status_code == 200
    assert grading() == [("", *rest) for _answer, *rest in before]


def test_an_undo_that_would_leave_a_contradiction_changes_nothing(client):
    headers = sign_in(client, "test-approver")
    with session_scope(client.app.state.session_factory) as session:
        card_id = _new(session, graded_answer="Yes", grade="10").id
    clear = {"card_ids": [card_id], "changes": {"graded_answer": "No"}, "clear": {str(card_id): {"grade": "10"}}}
    undo = client.patch(BULK, json=clear, headers=headers).json()["undo"]
    path = f"/api/inventory/cards/{card_id}"
    assert client.put(path, json={"condition": "Mint"}, headers=headers).status_code == 200
    assert client.post(f"{BULK}/undo", json={"items": undo}, headers=headers).status_code == 400
    card = client.get(path, headers=headers).json()
    assert (card["graded_answer"], card["grade"], card["condition"]) == ("No", "", "Mint")


def test_a_numbered_column_of_zeros_and_ones_says_no_with_a_zero(client):
    headers = sign_in(client, "test-approver")
    sheet = "Title,Card number,Numbered,Price paid\nTEST Sam Testman A,220,0,1\nTEST Sam Testman B,221,1,1\n"
    file = {"file": ("TEST.csv", sheet.encode())}
    preview = client.post("/api/inventory/import-previews", headers=headers, files=file).json()
    assert [card["details"]["numbered_answer"] for card in preview["cards"]] == ["No", "Yes"]


def test_undo_works_when_the_edit_put_another_spelling_on_a_name(client):
    headers = sign_in(client, "test-approver")
    with session_scope(client.app.state.session_factory) as session:
        for _ in range(3):
            _new(session, location="Box 3")
        card_id = _new(session, print_run="12/99", location="Box 1").id
    path = f"/api/inventory/cards/{card_id}"
    before = client.get(path, headers=headers).json()
    edit = {
        "card_ids": [card_id],
        "changes": {"numbered_answer": "No", "location": "box 3"},
        "clear": {str(card_id): {"print_run": "12/99"}},
    }
    done = client.patch(BULK, json=edit, headers=headers).json()
    saved = client.get(path, headers=headers).json()
    assert (saved["print_run"], saved["location"]) == ("", "Box 3")
    undone = client.post(f"{BULK}/undo", json={"items": done["undo"]}, headers=headers)
    assert undone.status_code == 200, undone.text
    assert client.get(path, headers=headers).json() == before
