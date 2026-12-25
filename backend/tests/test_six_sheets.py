"""The spreadsheets of the six made-up businesses (#442) come into CARDLOT as they are (#433).

What should come out is in each ``expected.json``, which was worked out by hand. No column is changed first. The big
seller also has Pokémon, which CARDLOT doesn't fully handle yet (#436). What doesn't work yet is an expected failure
here, so the results keep showing it.
"""

import pytest
from conftest import sign_in
from test_inventory_imports import IMPORTS, PREVIEWS, whole_database
from test_made_up_businesses import BUSINESSES, inventory_path, new_york_rows, read_csv, read_json

from cardlot.db import session_scope
from cardlot.ebay import SPORTS_CARD_SINGLES_CATEGORY
from cardlot.models import Card, CardStatus
from cardlot.services.ebay_listing import listing_preview

CARDS = "/api/inventory/cards"
MIXED_SHOP = "new_york_big"


@pytest.fixture(scope="module")
def scratch(tmp_path_factory):
    return tmp_path_factory.mktemp("six_sheets")


@pytest.fixture
def headers(client):
    return sign_in(client, "test-approver")


def look_at(client, headers, path):
    answer = client.post(PREVIEWS, headers=headers, files={"file": (path.name, path.read_bytes())})
    assert answer.status_code == 200, answer.text
    return answer.json()


def bring_in(client, headers, path):
    """Says yes to exactly what the preview showed, as a person does."""
    preview = look_at(client, headers, path)
    seen = {key: preview["totals"][key] for key in ("cards", "cost_cents")} | {"seen": preview["seen"]}
    answer = client.post(IMPORTS, headers=headers, files={"file": (path.name, path.read_bytes())}, data=seen)
    assert answer.status_code == 200, answer.text
    return answer.json()


@pytest.mark.parametrize("name", BUSINESSES)
def test_their_sheet_comes_in_as_it_is_and_can_be_undone(client, headers, scratch, name):
    expected = read_json(name, "expected.json")["inventory_file"]
    before = whole_database(client)
    made = bring_in(client, headers, inventory_path(name, scratch))
    assert (made["cards"], made["cost_cents"]) == (expected["cards"], expected["cost_cents"])
    assert (made["sold_cards"], made["rows_left_out"]) == (expected["already_sold"], 0)
    with session_scope(client.app.state.session_factory) as session:
        saved = session.query(Card.group_count, Card.cost_cents, Card.status).all()
    in_stock = sum(count for count, _, status in saved if status != CardStatus.SOLD)
    assert (in_stock, sum(cost for _, cost, _ in saved)) == (expected["in_stock"], expected["cost_cents"])
    assert client.post(f"{IMPORTS}/{made['id']}/undo", headers=headers).status_code == 200
    assert whole_database(client) == before


def pokemon_rows(path):
    """Read by hand from their file: each Pokémon card's own number and what it cost in cents."""
    games = {row[0]: row[1] for row in read_csv(path)[1:]}
    return {number: cost for number, _, cost, _, _ in new_york_rows(path) if games[number] == "Pokémon"}


@pytest.fixture
def some_rows(scratch):
    """The heading and the first 1,000 rows of the mixed shop's sheet, which are in no order."""
    path = scratch / "some_rows.csv"
    rows = inventory_path(MIXED_SHOP, scratch).read_text(encoding="utf-8-sig").splitlines()[:1001]
    path.write_text("\n".join(rows), encoding="utf-8")
    return path


def test_the_mixed_shop_keeps_every_pokemon_card_and_its_game(client, headers, some_rows):
    expected = pokemon_rows(some_rows)
    assert 0 < len(expected) < 1000
    bring_in(client, headers, some_rows)
    asked = {"extra_field": "Game", "extra_contains": "Pokémon", "limit": 1}
    found = client.get(CARDS, headers=headers, params=asked)
    assert found.status_code == 200, found.text
    assert int(found.headers["X-Total-Count"]) == len(expected)
    with session_scope(client.app.state.session_factory) as session:
        cards = [card for card in session.query(Card) if card.extra_fields["Game"] == "Pokémon"]
        assert sum(card.cost_cents for card in cards) == sum(expected.values())


@pytest.mark.xfail(strict=True, reason="#436: every card goes to eBay's category for sports cards")
def test_a_pokemon_card_is_not_listed_as_a_sports_card(client, headers, some_rows):
    bring_in(client, headers, some_rows)
    with session_scope(client.app.state.session_factory) as session:
        card = next(card for card in session.query(Card) if card.extra_fields["Game"] == "Pokémon")
        category = listing_preview(session, None, card).category_id
    assert category != SPORTS_CARD_SINGLES_CATEGORY
