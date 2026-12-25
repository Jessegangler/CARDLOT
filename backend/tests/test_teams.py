"""The teams the Team box offers for each sport (#484)."""

import pytest
from conftest import get_user, sign_in
from test_graded_numbered import BULK, as_excel

from cardlot.db import session_scope
from cardlot.models import Card
from cardlot.services.cards import create_card


def test_each_sport_lists_its_own_teams(client):
    teams = client.get("/api/inventory/teams", headers=sign_in(client, "test-approver")).json()
    baseball = {each["team"] for each in teams["Baseball"]}
    assert "Atlanta Braves" in baseball and "Atlanta Hawks" not in baseball


SHEETS = {
    "TEST.csv": """Title,Sport,Team,Price paid
TEST card A,Baseball,Atlanta Braves,1
TEST card B,MLB,Detroit Tigers,1
TEST card C,basketball,,1
TEST card D,,TEST Owls,1
TEST card E,Basketball,Atlanta Braves,1
TEST card F,Baseball,TEST Owls,1
TEST card G,,Atlanta Braves,1
TEST card H Detroit Pistons,Baseball,,1
""",
    "TEST.xlsx": """Club,Title,Price paid,Sport
Atlanta Braves,TEST card A,1,Baseball
Detroit Tigers,TEST card B,1,MLB
,TEST card C,1,basketball
TEST Owls,TEST card D,1,
Atlanta Braves,TEST card E,1,Basketball
TEST Owls,TEST card F,1,Baseball
Atlanta Braves,TEST card G,1,
,TEST card H Detroit Pistons,1,Baseball
""",
}


@pytest.mark.parametrize("name", SHEETS)
def test_a_spreadsheet_brings_in_sport_and_team_and_lists_what_does_not_fit(client, name):
    headers = sign_in(client, "test-approver")
    file = {"file": (name, SHEETS[name].encode() if name.endswith("csv") else as_excel(SHEETS[name]))}
    preview = client.post("/api/inventory/import-previews", headers=headers, files=file).json()
    assert preview["problems"] == []
    assert [(row["row"], row["reason"]) for row in preview["left_blank"]] == [
        (5, "It has a team but no sport. Pick the sport on the card."),
        (6, "The team belongs to another sport. Both are kept."),
    ]
    shown = [(card["details"]["sport"], card["details"]["team"]) for card in preview["cards"]]

    seen = {key: preview["totals"][key] for key in ("cards", "cost_cents")} | {"seen": preview["seen"]}
    assert client.post("/api/inventory/imports", headers=headers, files=file, data=seen).status_code == 200
    with session_scope(client.app.state.session_factory) as session:
        cards = {card.description.split()[2]: card for card in session.query(Card)}
        saved = {letter: (card.sport, card.team) for letter, card in cards.items()}
        ids = {letter: card.id for letter, card in cards.items()}
        assert cards["B"].extra_fields == {"Sport": "MLB"}
    assert saved == {
        "A": ("Baseball", "Atlanta Braves"),
        "B": ("Baseball", "Detroit Tigers"),
        "C": ("Basketball", ""),
        "D": ("", "TEST Owls"),
        "E": ("Basketball", "Atlanta Braves"),
        "F": ("Baseball", "TEST Owls"),
        "G": ("Baseball", "Atlanta Braves"),
        "H": ("Baseball", ""),
    }
    assert shown == list(saved.values())

    moved = {"card_ids": list(ids.values()), "changes": {"location": "Box 3"}}
    assert client.patch(BULK, json=moved, headers=headers).status_code == 200
    with session_scope(client.app.state.session_factory) as session:
        assert {letter: (session.get(Card, i).sport, session.get(Card, i).team) for letter, i in ids.items()} == saved


def test_a_new_sport_in_bulk_clears_only_teams_that_do_not_fit_when_asked_and_undo_brings_them_back(client):
    headers = sign_in(client, "test-approver")
    with session_scope(client.app.state.session_factory) as session:
        get_user(session, "test-approver")
        ids = [
            create_card(session, "TEST card", 100, details={"sport": "Baseball", "team": team}).id
            for team in ("Atlanta Braves", "TEST Owls", "")
        ]

    def teams():
        with session_scope(client.app.state.session_factory) as session:
            return [(session.get(Card, card_id).sport, session.get(Card, card_id).team) for card_id in ids]

    before = teams()
    change = {"card_ids": ids, "changes": {"sport": "Basketball"}}
    for not_agreed in ({}, {ids[0]: {"team": "Detroit Tigers"}}):
        refused = client.patch(BULK, json=change | {"clear": not_agreed}, headers=headers)
        assert refused.status_code == 400 and "can't be marked Basketball" in refused.text
        assert teams() == before
    done = client.patch(BULK, json=change | {"clear": {ids[0]: {"team": "Atlanta Braves"}}}, headers=headers)
    assert done.status_code == 200, done.text
    assert teams() == [("Basketball", ""), ("Basketball", "TEST Owls"), ("Basketball", "")]
    assert client.post(f"{BULK}/undo", json={"items": done.json()["undo"]}, headers=headers).status_code == 200
    assert teams() == before


@pytest.mark.parametrize(
    ("others", "changes", "saved"),
    [
        ({"sport": "basketball"}, {"sport": "Basketball"}, ("basketball", "")),
        ({"location": "Box 3"}, {"sport": "Basketball", "location": "box 3"}, ("Basketball", "Box 3")),
    ],
)
def test_undo_brings_a_cleared_team_back_when_a_name_got_another_spelling(client, others, changes, saved):
    headers = sign_in(client, "test-approver")
    with session_scope(client.app.state.session_factory) as session:
        for _ in range(3):
            create_card(session, "TEST card", 100, details=others)
        card_id = create_card(session, "TEST card", 100, details={"sport": "Baseball", "team": "Atlanta Braves"}).id
    path = f"/api/inventory/cards/{card_id}"
    before = client.get(path, headers=headers).json()
    edit = {"card_ids": [card_id], "changes": changes, "clear": {card_id: {"team": "Atlanta Braves"}}}
    done = client.patch(BULK, json=edit, headers=headers).json()
    card = client.get(path, headers=headers).json()
    assert (card["team"], card["sport"], card["location"]) == ("", *saved)
    undone = client.post(f"{BULK}/undo", json={"items": done["undo"]}, headers=headers)
    assert undone.status_code == 200, undone.text
    assert client.get(path, headers=headers).json() == before
