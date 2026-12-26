"""Each kind of item goes to its own eBay category, with the details and the condition of that category (#436). Made-up
data, and a stand-in for eBay."""

import pytest
from conftest import sign_in
from test_sabo import FakeEbay, add_photo, app_client, connect, list_it
from test_six_sheets import bring_in

from cardlot.db import session_scope
from cardlot.models import Card, CardStatus
from cardlot.services import business_choices
from cardlot.services.ebay_kinds import category_of
from cardlot.services.export_sheets import KIND_WORDS

GAME = {"kind": "game", "sport": "Pokémon", "player": "Testachu", "language": "Japanese", "condition": "Excellent"}


@pytest.fixture
def ebay():
    return FakeEbay()


@pytest.fixture
def client(tmp_path, ebay):
    client = app_client(tmp_path, ebay)
    client.headers = sign_in(client, "test-approver")
    connect(client)
    return client


def add(client, title, photo=True, **facts):
    with session_scope(client.app.state.session_factory) as session:
        card = Card(serial=f"CL-{session.query(Card).count() + 1:06}", description=title, cost_cents=100, **facts)
        session.add(card)
        session.flush()
        card_id = card.id
    if photo:
        assert add_photo(client, card_id).status_code == 200
    return card_id


def preview(client, card_id):
    answer = client.get(f"/api/sabo/cards/{card_id}/listing-preview")
    assert answer.status_code == 200, answer.text
    return answer.json()


def test_a_pokemon_card_is_listed_as_a_game_card(client, ebay):
    ebay.required = {"183454": ["Game", "Graded"], "261328": ["Sport", "Team"]}
    card_id = add(client, "TEST Testachu RC Auto #25", card_number="25", **GAME)
    shown = preview(client, card_id)
    assert (shown["category"], shown["missing"]) == ("Card game singles", [])
    assert list_it(client, card_id, condition="excellent").status_code == 201
    assert ebay.offers[0]["categoryId"] == "183454"
    [item] = ebay.items.values()
    assert item["conditionDescriptors"] == [{"name": "40001", "values": ["400015"]}]  # lightly played
    assert item["product"]["aspects"] == {
        "Game": ["Pokémon TCG"],
        "Character": ["Testachu"],
        "Card Name": ["Testachu"],
        "Card Number": ["25"],
        "Language": ["Japanese"],
        "Graded": ["No"],
    }


def test_a_sealed_box_is_listed_as_new_without_a_grade_or_a_player(client, ebay):
    card_id = add(client, "2025 TEST hobby box", kind="sealed_box", sport="Hockey", set_name="TEST set")
    assert list_it(client, card_id, condition="excellent").status_code == 201
    assert ebay.offers[0]["categoryId"] == "261332"
    [item] = ebay.items.values()
    assert item["condition"] == "NEW" and "conditionDescriptors" not in item
    facts = {"Sport": ["Hockey"], "Set": ["TEST set"], "Year Manufactured": ["2025"], "Configuration": ["Box"]}
    assert item["product"]["aspects"] == facts
    assert "exact item" in item["product"]["description"]


def test_a_sealed_box_needs_its_sport_or_game_because_that_picks_the_category(client):
    shown = preview(client, add(client, "TEST box", kind="sealed_box"))
    assert shown["missing"] == ['eBay needs "Sport": fill in Sport or game on Card details.']
    assert [each["field"] for each in shown["to_fill"]] == ["sport"]


@pytest.mark.parametrize(
    ("kind", "sport", "category"),
    [
        ("sports", "Hockey", "261328"),
        ("game", "TEST new game", "183454"),
        ("other", "", "183050"),
        ("sealed_box", "baseball", "261332"),
        ("sealed_pack", "Hockey", "261331"),
        ("sealed_box", "Pokémon", "261044"),
        ("sealed_pack", "TEST new game", "183456"),
    ],
)
def test_each_kind_has_its_own_category(kind, sport, category):
    assert category_of(Card(kind=kind, sport=sport)).id == category


def test_what_ebay_requires_is_kept_for_each_category(client, ebay):
    ebay.required = {"183454": ["Game", "TEST Rarity"], "261328": ["Sport"]}
    game = add(client, "TEST Testachu", photo=False, **GAME)
    sports = add(client, "TEST card", photo=False, sport="Hockey")
    for _ in range(2):
        assert preview(client, game)["required"] == ["Game", "TEST Rarity"]
        assert preview(client, sports)["required"] == ["Sport"]
    assert ebay.required_asked == 2


def test_a_sheet_says_the_kind_or_the_game(client, tmp_path):
    rows = [
        "Title,Price Paid,Kind,Language,Sport,Year,Set,Card number",
        f"TEST box one,90,{KIND_WORDS['sealed_box']},English,Pokemon,2025,TEST set,",
        "TEST Testachu RC #25,5,,Japanese,pokemon tcg,2025,TEST set,25",
        "TEST card - Sam Testman #8,1,Sports card,,Hockey,2025,TEST set,8",
        "TEST odd thing,1,TEST gadget,,,2025,TEST set,9",
    ]
    path = tmp_path / "test.csv"
    path.write_text("\n".join(rows), encoding="utf-8")
    bring_in(client, client.headers, path)
    with session_scope(client.app.state.session_factory) as session:
        cards = [(card.kind, card.sport, card.language) for card in session.query(Card).order_by(Card.id)]
        odd = session.query(Card).filter_by(description="TEST odd thing").one()
        assert odd.extra_fields == {"Kind": "TEST gadget"} and odd.status == CardStatus.HOLD
        assert business_choices.kinds_sold(session) == ["sports"]  # their own choice stays as it is
    assert cards == [
        ("sealed_box", "Pokémon", "English"),
        ("game", "Pokémon", "Japanese"),
        ("sports", "Hockey", ""),
        ("sports", "", ""),
    ]
