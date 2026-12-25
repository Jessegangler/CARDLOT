"""Saving a spreadsheet of cards and undoing it (#433). Every file here is made up."""

import json
import sqlite3
import time
from contextlib import closing
from datetime import date

import pytest
from conftest import sign_in
from sqlalchemy import func, select

from cardlot.db import session_scope
from cardlot.models import (
    Card,
    CardPhoto,
    CardShow,
    CardShowDraft,
    CardStatus,
    Channel,
    InventoryImport,
    JournalEntry,
    PhotoSide,
    WaitingSale,
    WhatnotShowPlan,
)
from cardlot.services import business

PREVIEWS, IMPORTS = "/api/inventory/import-previews", "/api/inventory/imports"
SHEET = """Card,Paid,Shipping,Qty,Sold on,Sold price,Where sold,Bought from,My mood,Lot,Bought
2020 Panini Prizm Justin Herbert #325 PSA 10,100.00,5,1,,,,TEST Shop,sunny,TEST spring,3/20/2026
2018 Topps Update Made Up Player #US300,8,,4,,,,,,TEST Spring,3/20/2026
2021 Topps Chrome Another Player #7,20.50,,1,5/14/2026,30,eBay,,,,
TEST broken,?!,,1,,,,,,,
"""


@pytest.fixture
def headers(client):
    return sign_in(client, "test-approver")


def upload(text, name="TEST.csv"):
    return {"file": (name, text.encode(), "text/csv")}


def look_at(client, headers, text, **choices):
    data = {key: json.dumps(value) for key, value in choices.items()}
    return client.post(PREVIEWS, headers=headers, files=upload(text), data=data).json()


def bring_in(client, headers, text=SHEET, seen=None, **choices):
    data = {key: json.dumps(value) for key, value in choices.items()}
    preview = look_at(client, headers, text, **choices)
    totals = seen or {key: preview["totals"][key] for key in ("cards", "cost_cents")}
    seen = {"seen": preview["seen"]} | totals
    return client.post(IMPORTS, headers=headers, files=upload(text), data=data | seen)


def saved_cards(client):
    with session_scope(client.app.state.session_factory) as session:
        return list(session.scalars(select(Card).order_by(Card.id)))


def rows_of_cards(client):
    path = client.app.state.session_factory.kw["bind"].url.database
    with closing(sqlite3.connect(path)) as books:
        return books.execute("SELECT * FROM cards ORDER BY id").fetchall()


def whole_database(client):
    """Every row of every table, except that the import and its undo stay in the list and in History."""
    path = client.app.state.session_factory.kw["bind"].url.database
    with closing(sqlite3.connect(path)) as books:
        tables = {name for (name,) in books.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        kept = {"inventory_imports", "audit_log"}
        assert kept <= tables
        return {name: sorted(books.execute(f'SELECT * FROM "{name}"'), key=repr) for name in tables - kept}


def test_what_the_preview_showed_is_what_is_saved_and_nothing_is_booked(client, headers):
    response = bring_in(client, headers)
    assert response.status_code == 200, response.text
    made = response.json()
    assert (made["cards"], made["rows"], made["cost_cents"], made["sold_cards"]) == (6, 3, 12850, 1)
    assert (made["rows_left_out"], made["can_undo"]) == (1, True)
    herbert, group, sold = saved_cards(client)
    assert [card.serial for card in (herbert, group, sold)] == ["CL-000001", "CL-000002", "CL-000003"]
    assert (herbert.player, herbert.grader, herbert.grade) == ("Justin Herbert", "PSA", "10")
    assert (herbert.cost_cents, herbert.purchase_fees_cents, herbert.purchase_date) == (10000, 500, date(2026, 3, 20))
    assert herbert.extra_fields == {"My mood": "sunny", "Bought from": "TEST Shop"}
    assert (group.group_count, group.cost_cents, group.lot, group.extra_fields) == (4, 800, herbert.lot, None)
    assert (sold.status, sold.sold_channel, sold.sheet_sold_date) == (CardStatus.SOLD, Channel.EBAY, date(2026, 5, 14))
    assert (sold.sheet_sold_price_cents, sold.sheet_sold_net_cents) == (3000, None)
    with session_scope(client.app.state.session_factory) as session:
        assert session.scalar(select(func.count(JournalEntry.id))) == 0
    history = client.get("/api/audit-log", headers=headers).text
    assert "Brought in a spreadsheet: TEST.csv, 6 cards, $128.50" in history


def test_other_totals_than_the_person_saw_save_nothing(client, headers):
    refused = bring_in(client, headers, seen={"cards": 6, "cost_cents": 12849})
    assert refused.status_code == 400 and "Nothing was saved" in refused.json()["detail"]
    assert "6 cards for $128.50, not the 6 cards for $128.49" in refused.json()["detail"]
    assert saved_cards(client) == [] and client.get(IMPORTS, headers=headers).json() == []


def test_a_row_left_out_is_not_saved(client, headers):
    made = bring_in(client, headers, leave_out=[{"sheet": "TEST", "row": 3}]).json()
    assert (made["cards"], made["cost_cents"], made["rows_left_out"]) == (2, 12050, 2)
    assert len(saved_cards(client)) == 2


def test_the_same_file_is_refused_until_it_is_undone(client, headers):
    first = bring_in(client, headers).json()
    again = bring_in(client, headers)
    assert again.status_code == 400 and "already in: TEST.csv came in on" in again.json()["detail"]
    assert client.post(PREVIEWS, headers=headers, files=upload(SHEET)).json()["already_in"]
    assert client.post(f"{IMPORTS}/{first['id']}/undo", headers=headers).status_code == 200
    assert bring_in(client, headers).status_code == 200


def test_undo_leaves_the_cards_as_they_were(client, headers):
    before_it = "Card,Paid,Lot\nTEST earlier card,1,TEST SPRING\n"
    assert bring_in(client, headers, before_it).status_code == 200
    before = whole_database(client)
    made = bring_in(client, headers).json()
    assert whole_database(client) != before
    assert {card.lot for card in saved_cards(client)} == {"TEST SPRING", ""}  # the spelling that was there stays
    undone = client.post(f"{IMPORTS}/{made['id']}/undo", headers=headers).json()
    assert undone["undone_at"] and not undone["can_undo"]
    assert whole_database(client) == before
    assert client.post(f"{IMPORTS}/{made['id']}/undo", headers=headers).status_code == 400
    assert [row["can_undo"] for row in client.get(IMPORTS, headers=headers).json()] == [False, True]


def list_it(client, headers, card):
    change = {"listed_date": "2026-12-01", "listed_price_cents": 15000}
    assert client.put(f"/api/inventory/cards/{card.id}", headers=headers, json=change).status_code == 200


def put_it_in_a_plan(client, _headers, card):
    with session_scope(client.app.state.session_factory) as session:
        session.add(WhatnotShowPlan(cards=[{"card_id": card.id, "listed": "5"}]))


def put_it_in_a_sale(client, _headers, card):
    with session_scope(client.app.state.session_factory) as session:
        session.add(WaitingSale(buyer_name="TEST Buyer", cards=[{"card_id": card.id, "price_cents": 500}]))


def photograph_it(client, _headers, card):
    with session_scope(client.app.state.session_factory) as session:
        session.add(CardPhoto(card_id=card.id, side=PhotoSide.FRONT, stored_name="TEST.jpg", content_type="image/jpeg"))


@pytest.mark.parametrize(
    ("use", "words"),
    [
        (list_it, "CL-000001 (changed or listed)"),
        (photograph_it, "CL-000001 (has a photo)"),
        (put_it_in_a_plan, "CL-000001 (in a planned Whatnot show)"),
        (put_it_in_a_sale, "CL-000001 (in a sale waiting for payment)"),
    ],
)
def test_a_card_that_was_used_since_blocks_the_undo(client, headers, use, words):
    made = bring_in(client, headers).json()
    use(client, headers, saved_cards(client)[0])
    [recent] = client.get(IMPORTS, headers=headers).json()
    assert not recent["can_undo"] and words in recent["why_not"]
    refused = client.post(f"{IMPORTS}/{made['id']}/undo", headers=headers)
    assert refused.status_code == 400 and words in refused.json()["detail"]
    assert len(saved_cards(client)) == 3


@pytest.mark.parametrize("letters", ["", "TST"])
def test_a_card_in_a_sale_being_typed_at_a_show_blocks_the_undo(client, headers, letters):
    """The half typed sale names its cards by serial, which starts with the business's own letters."""
    with session_scope(client.app.state.session_factory) as session:
        profile = business.profile(session)
        profile.serial_prefix = letters
        session.add(profile)
    made = bring_in(client, headers).json()
    card = saved_cards(client)[0]
    assert card.serial == f"{letters or 'CL'}-000001"
    with session_scope(client.app.state.session_factory) as session:
        show = CardShow(client_id="TEST-show", name="TEST show", show_date=date(2026, 12, 5), start_cash_cents=0)
        session.add(show)
        session.flush()
        content = json.dumps({"cards": [{"id": card.id, "serial": card.serial, "price": "5"}]})
        whose = {"show_id": show.id, "client_id": "TEST-sale", "device_id": "TEST-1", "device": "iPad"}
        session.add(CardShowDraft(kind="sale", content=content, **whose))
    refused = client.post(f"{IMPORTS}/{made['id']}/undo", headers=headers)
    assert refused.status_code == 400
    assert f"{card.serial} (in a sale being typed at a card show)" in refused.json()["detail"]


def test_a_lot_with_several_dates_becomes_a_lot_per_date(client, headers):
    text = "Card,Paid,Lot,Bought\nTEST a,1,Attic find,3/20/2026\nTEST b,2,attic find,2026-04-02\nTEST c,3,Attic find,\n"
    preview = client.post(PREVIEWS, headers=headers, files=upload(text)).json()
    assert "each date gets its own lot" in " ".join(preview["warnings"])
    assert bring_in(client, headers, text).status_code == 200
    lots = [card.lot for card in saved_cards(client)]
    assert lots == ["Attic find (Mar 20, 2026)", "attic find (Apr 2, 2026)", "Attic find"]


def test_a_card_with_a_seller_comes_in_on_hold_with_their_words(client, headers):
    assert bring_in(client, headers, "Card,Paid,Status\nTEST a,1,Consigned with TEST Seller\n").status_code == 200
    [card] = saved_cards(client)
    assert (card.status, card.extra_fields) == (CardStatus.HOLD, {"Status": "Consigned with TEST Seller"})


def test_only_the_approver_saves_and_undoes(client, headers):
    made = bring_in(client, headers).json()
    accountant = sign_in(client, "test-accountant")
    other = "Card,Paid\nTEST other,1\n"
    yes = {"cards": 1, "cost_cents": 100, "seen": "TEST"}
    assert client.post(IMPORTS, headers=accountant, files=upload(other), data=yes).status_code == 403
    assert client.post(f"{IMPORTS}/{made['id']}/undo", headers=accountant).status_code == 403
    assert client.post(IMPORTS, files=upload(other), data=yes).status_code == 401


def test_ten_thousand_rows(client, headers):
    """Says how long it takes, so nobody has to guess (run with ``-s``)."""
    lines = "\n".join(f"2020 Panini Prizm TEST Player #{number},1.25,Note {number}" for number in range(10_000))
    text = f"Card,Paid,Their column\n{lines}\n"
    started = time.perf_counter()
    made = bring_in(client, headers, text, seen={"cards": 10_000, "cost_cents": 1_250_000}).json()
    saved = time.perf_counter()
    client.get(IMPORTS, headers=headers)
    looked = time.perf_counter()
    assert client.post(f"{IMPORTS}/{made['id']}/undo", headers=headers).status_code == 200
    print(f"save {saved - started:.1f} s, list {looked - saved:.1f} s, undo {time.perf_counter() - looked:.1f} s")
    assert saved_cards(client) == []


def test_a_letter_is_not_an_inventory_and_saves_nothing(client, headers):
    before = whole_database(client)
    yes = {"cards": 0, "cost_cents": 0, "seen": "TEST"}
    refused = client.post(IMPORTS, headers=headers, files=upload("Dear all,\n\nthis is a letter.\n"), data=yes)
    assert refused.status_code == 400 and "couldn't find any cards" in refused.json()["detail"]
    assert whole_database(client) == before and client.get(IMPORTS, headers=headers).json() == []


def typed(row, column, value):
    return {"sheet": "TEST", "row": row, "column": column, "value": value}


def test_a_typed_price_joins_the_ready_cards_and_is_saved(client, headers):
    [problem] = look_at(client, headers, SHEET)["problems"]
    assert (problem["row"], problem["columns"]) == (5, [1])  # "?!" under Paid
    fixed = [typed(5, 1, "$1,000.50")]
    preview = look_at(client, headers, SHEET, typed=fixed)
    assert preview["problems"] == []
    assert (preview["totals"]["cards"], preview["totals"]["cost_cents"]) == (7, 12850 + 100050)

    # A save that forgets what was typed, or says something else, is not what the person saw.
    seen = {key: preview["totals"][key] for key in ("cards", "cost_cents")} | {"seen": preview["seen"]}
    for other in ([], [typed(5, 1, "1000.51")]):
        refused = client.post(IMPORTS, headers=headers, files=upload(SHEET), data=seen | {"typed": json.dumps(other)})
        assert refused.status_code == 400 and "Nothing was saved" in refused.json()["detail"]
    named = [*fixed, typed(5, 0, "TEST renamed")]  # the same count and cost, another card
    refused = client.post(IMPORTS, headers=headers, files=upload(SHEET), data=seen | {"typed": json.dumps(named)})
    assert "changed since you looked" in refused.json()["detail"] and saved_cards(client) == []

    made = bring_in(client, headers, typed=fixed).json()
    assert (made["cards"], made["cost_cents"], made["rows_left_out"]) == (7, 112900, 0)
    assert saved_cards(client)[-1].cost_cents == 100050
    with session_scope(client.app.state.session_factory) as session:
        assert session.scalar(select(InventoryImport.choices))["typed"] == [["TEST", 5, 1, "$1,000.50"]]
