"""Pokémon, other card games and sealed boxes beside sports cards (#436). Made-up data only."""

from datetime import date, timedelta

from conftest import get_user, sign_in

from cardlot.models import Card, CardKind
from cardlot.services import business_choices, export_sheets, sat_too_long

PURCHASE = {
    "entry_date": "2026-12-01",
    "reference": "TEST stock",
    "cards": [
        {
            "description": "TEST Testachu #25",
            "price_cents": 500,
            "kind": "game",
            "sport": "Pokémon",
            "player": "Testachu",
            "language": "Japanese",
        },
        {"description": "2025 TEST hobby box", "price_cents": 9000, "kind": "sealed_box", "sport": "Hockey"},
        {"description": "2025 TEST - Sam Testman #8", "price_cents": 100, "sport": "Hockey", "player": "Sam Testman"},
    ],
    "cards_total_cents": 9600,
    "payment": {"method": "bank"},
}


def test_a_game_card_and_a_sealed_box_are_added_and_found(client):
    headers = sign_in(client, "test-approver")
    saved = client.post("/api/bookkeeping/events/purchase", json=PURCHASE, headers=headers)
    assert saved.status_code == 200, saved.text

    def found(**params):
        cards = client.get("/api/inventory/cards", params=params, headers=headers).json()
        return [(card["kind"], card["sport"], card["language"]) for card in cards]

    game, box, single = ("game", "Pokémon", "Japanese"), ("sealed_box", "Hockey", ""), ("sports", "Hockey", "")
    assert found(kind="game") == [game] and found(search="testachu") == [game]
    assert found(kind=["sealed_box", "sports"], sport="Hockey") == [box, single]
    assert found(language="Japanese") == [game]
    choices = client.get("/api/inventory/cards/filter-choices", headers=headers).json()
    assert (choices["kinds"], choices["languages"]) == (["game", "sealed_box", "sports"], ["", "Japanese"])

    changed = client.put("/api/inventory/cards/3", json={"kind": "other"}, headers=headers)
    assert changed.json()["kind"] == "other"
    assert client.put("/api/inventory/cards/3", json={"kind": "TEST"}, headers=headers).status_code == 422


def test_the_business_says_what_it_sells(client):
    headers = sign_in(client, "test-approver")
    assert client.get("/api/business", headers=headers).json()["kinds"] == ["sports"]
    saved = client.put("/api/business/kinds", json=["game", "sports"], headers=headers)
    assert saved.json() == ["sports", "game"]
    assert client.get("/api/business", headers=headers).json()["kinds"] == ["sports", "game"]
    assert client.put("/api/business/kinds", json=[], headers=headers).status_code == 400


def test_only_a_sports_card_goes_out_of_season(session):
    today = date(2026, 6, 1)
    session.add_all(
        Card(serial=f"CL-00000{place}", kind=kind, sport="Hockey", lot=kind, purchase_date=today - timedelta(days=days))
        for place, (kind, days) in enumerate([(CardKind.SPORTS, 300), (CardKind.SEALED_BOX, 300), (CardKind.GAME, 400)])
    )
    session.flush()
    seasons = {found.lot: rows[0].owned for found, rows in sat_too_long.with_their_cards(session, today, by_cost=True)}
    assert seasons == {"game": "Owned 400 days"}


def test_the_download_says_the_kind_only_when_there_is_another_one(session):
    session.add(Card(serial="CL-000001"))
    session.flush()
    assert export_sheets._kind_columns(session) == []
    box = Card(serial="CL-000002", kind=CardKind.SEALED_BOX, language="English")
    session.add(box)
    session.flush()
    assert [column.value(box) for column in export_sheets._kind_columns(session)] == ["Sealed box", "English"]
    business_choices.save_kinds_sold(session, get_user(session, "test-approver"), [CardKind.GAME])
    assert business_choices.kinds_sold(session) == ["game"]
