"""The inventory database's search, filters and sorting: GET /api/inventory/cards."""

from datetime import date

import pytest
from conftest import sign_in

from cardlot.models import Card, CardStatus

URL = "/api/inventory/cards"

CARDS = [
    {
        "description": "2025 TEST Chrome - Alpha Player",
        "sport": "Baseball",
        "lot": "TEST show",
        "cost_cents": 100,
        "purchase_date": date(2026, 3, 1),
        "status": CardStatus.LISTED,
        "listed_price_cents": 500,
        "assigned_to": "TEST partner",
    },
    {
        "description": "2024 TEST Prizm - beta Player",
        "sport": "Hockey",
        "lot": "TEST show",
        "cost_cents": 2500,
        "purchase_date": date(2026, 6, 1),
        "location": "Binder 1",
    },
    {"description": "TEST Alpha insert", "cost_cents": 900, "status": CardStatus.AT_GRADER},
    {
        "description": "2023 TEST Sold card",
        "sport": "Hockey",
        "lot": "TEST shop",
        "cost_cents": 300,
        "purchase_date": date(2026, 1, 1),
        "status": CardStatus.SOLD,
    },
]


@pytest.fixture
def find(client):
    """Searches with the given parameters and returns the numbers of the cards found, in order."""
    headers = sign_in(client, "test-approver")
    with client.app.state.session_factory() as session:
        session.add_all(Card(serial=f"CL-{number:06d}", **card) for number, card in enumerate(CARDS, start=1))
        session.commit()

    def search(**params):
        response = client.get(URL, params=params, headers=headers)
        assert response.status_code == 200, response.text
        numbers = [int(card["serial"].removeprefix("CL-")) for card in response.json()]
        assert params.get("limit") or response.headers["X-Total-Count"] == str(len(numbers))
        return numbers

    return search


def test_every_word_of_the_search_must_be_somewhere(find):
    assert find(search="alpha") == [1, 3]
    assert find(search=" player chrome ") == [1]
    assert find(search="show prizm") == [2]
    assert find(search="cl-000004") == [4]
    assert find(search="alpha prizm") == []
    assert find(search="%") == []


def test_filters_combine_and_blank_means_not_filled_in(find):
    assert find(sport="Hockey") == [2, 4]
    assert find(sport=["Hockey", ""]) == [2, 3, 4]
    assert find(sport="Hockey", status=["hold", "listed"]) == [2]
    assert find(lot="TEST show", assigned_to="") == [2]
    assert find(location="Binder 1") == [2]


def test_ranges_include_both_ends_and_leave_out_blanks(find):
    assert find(cost_min_cents=300, cost_max_cents=900) == [3, 4]
    assert find(listed_price_max_cents=500) == [1]
    assert find(purchased_from="2026-03-01", purchased_to="2026-06-01") == [1, 2]


def test_sorting_covers_every_page_and_puts_blanks_last(find):
    assert find(sort="cost_cents", descending=True, limit=2) == [2, 3]
    assert find(sort="cost_cents", descending=True, limit=2, offset=2) == [4, 1]
    assert find(sort="description") == [4, 2, 1, 3]
    assert find(sort="sport") == [1, 2, 4, 3]
    assert find(sort="sport", descending=True) == [2, 4, 1, 3]
    assert find(sort="status") == [2, 1, 3, 4]
    # Longest in stock first; the card without a date and the sold one have no days in stock.
    assert find(sort="days_in_stock", descending=True) == [1, 2, 3, 4]
    assert find(sort="days_in_stock") == [2, 1, 3, 4]


def test_filters_on_what_the_title_said(client):
    headers = sign_in(client, "test-approver")
    facts = [
        {
            "player": "Test Alpha",
            "team": "TEST Hawks",
            "year": "2025",
            "is_rookie": True,
            "print_run": "/99",
            "grade": "9.5",
        },
        {"player": "Test Alpha, Test Beta", "year": "2024-25", "listed_date": date(2026, 5, 1), "grade": "10"},
        {"player": "Test Alphason", "year": "2025", "grade": "Authentic"},
        {},
    ]
    with client.app.state.session_factory() as session:
        session.add_all(Card(serial=f"CL-{n:06d}", **fact) for n, fact in enumerate(facts, start=1))
        session.commit()

    def find(**params):
        return [int(card["serial"][-1]) for card in client.get(URL, params=params, headers=headers).json()]

    assert find(player="Test Alpha") == [1, 2]
    assert find(player=["Test Beta", ""]) == [2, 4]
    assert find(player="Test Alpha", year="2025", is_rookie=True) == [1]
    assert find(is_rookie=False) == [2, 3, 4]
    assert find(numbered=True) == [1]
    assert find(numbered=False) == [2, 3, 4]
    assert find(listed_from="2026-05-01", listed_to="2026-05-31") == [2]
    assert find(team="") == [2, 3, 4]
    assert find(sort="grade", descending=True) == [2, 1, 3, 4]
    assert find(sort="grade") == [1, 2, 3, 4]
    choices = client.get(f"{URL}/filter-choices", headers=headers).json()
    assert choices["players"] == ["", "Test Alpha", "Test Alphason", "Test Beta"]


def test_filter_choices_are_the_values_in_use(client, find):
    headers = sign_in(client, "test-approver")
    choices = client.get(f"{URL}/filter-choices", headers=headers).json()
    assert {name: choices[name] for name in ("sports", "lots", "assigned_to", "locations")} == {
        "sports": ["", "Baseball", "Hockey"],
        "lots": ["", "TEST shop", "TEST show"],
        "assigned_to": ["", "TEST partner"],
        "locations": ["", "Binder 1"],
    }


def test_extra_fields_are_found_by_their_words(client, find):
    headers = sign_in(client, "test-approver")
    assert client.get(f"{URL}/filter-choices", headers=headers).json()["extra_fields"] == []
    with client.app.state.session_factory() as session:
        extras = ({"Mood": "Sunny café", "Shelf": "TEST north"}, {"Mood": "rainy"}, {"Shelf": "50% off"})
        for number, extra in enumerate(extras, start=1):
            session.query(Card).filter_by(serial=f"CL-{number:06d}").update({"extra_fields": extra})
        session.commit()
    assert find(search="sunny") == find(search="CAFé alpha") == [1]
    assert find(search="mood") == []  # a heading isn't what a card says
    assert find(search="%") == [3]
    assert find(extra_field="Mood") == [1, 2]
    assert find(extra_field="Shelf", extra_contains="sunny") == []
    assert find(extra_field="Mood", extra_contains="RAIN") == find(extra_contains="rain") == [2]
    assert client.get(f"{URL}/filter-choices", headers=headers).json()["extra_fields"] == ["Mood", "Shelf"]
    cards = client.get(URL, headers=headers).json()
    assert [card["extra_fields"] for card in cards] == [*extras, {}]
    assert client.get(f"{URL}/{cards[0]['id']}", headers=headers).json()["extra_fields"] == extras[0]
    found = client.get("/api/search", params={"q": "sunny"}, headers=headers).json()
    assert "CL-000001" in str(found)


def test_an_unknown_sort_is_refused(client, find):
    headers = sign_in(client, "test-approver")
    assert client.get(URL, params={"sort": "nonsense"}, headers=headers).status_code == 422
