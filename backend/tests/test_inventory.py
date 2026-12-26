"""Editing a card's details: PUT /api/inventory/cards/{id} (issue 49)."""

from conftest import sign_in
from sqlalchemy import select

from cardlot.models import AuditLog, Card


def without_search_links(card):
    """A card's page also carries eBay search links (#265), which test_sabo.py covers."""
    return {key: value for key, value in card.items() if not key.endswith("_search_url")}


def bought_card(client, headers, title="TEST Rookie", bought="2026-12-01", lot=""):
    purchase = {
        "entry_date": bought,
        "lot": lot,
        "reference": "TEST stock",
        "cards": [{"description": title, "price_cents": 1500}],
        "cards_total_cents": 1500,
        "payment": {"method": "bank"},
    }
    return client.post("/api/bookkeeping/events/purchase", json=purchase, headers=headers).json()["cards"][0]


def test_only_the_sent_fields_change_and_each_change_is_audited(client):
    headers = sign_in(client, "test-approver")
    card = bought_card(client, headers)
    changes = {"location": " Binder 2 ", "listed_price_cents": 2500, "listed_date": "2026-12-05", "sport": "Hockey"}
    saved = client.put(f"/api/inventory/cards/{card['id']}", json=changes, headers=headers)
    assert saved.status_code == 200
    unchanged = {"sale": None, "photos": [], "ebay_price_problems": [], "not_received_on": None}
    assert without_search_links(saved.json()) == card | changes | unchanged | {"location": "Binder 2"}

    cleared = client.put(f"/api/inventory/cards/{card['id']}", json={"listed_date": None}, headers=headers).json()
    assert cleared["listed_date"] is None and cleared["listed_price_cents"] == 2500

    with client.app.state.session_factory() as session:
        details = list(session.scalars(select(AuditLog.detail).where(AuditLog.action == "card.edit")))
    assert len(details) == 2
    assert "location: (blank) -> Binder 2" in details[0] and details[1].endswith("listed_date: 2026-12-05 -> (blank)")


def test_cost_and_status_stay_read_only(client):
    headers = sign_in(client, "test-approver")
    card = bought_card(client, headers)
    body = {"cost_cents": 1, "status": "sold", "times_shown": 9, "description": "TEST Rookie Auto"}
    saved = client.put(f"/api/inventory/cards/{card['id']}", json=body, headers=headers).json()
    assert without_search_links(saved) == card | {
        "description": "TEST Rookie Auto",
        "sale": None,
        "photos": [],
        "ebay_price_problems": [],
        "not_received_on": None,
    }


def test_bad_edits_are_refused(client):
    headers = sign_in(client, "test-approver")
    card = bought_card(client, headers)
    url = f"/api/inventory/cards/{card['id']}"
    assert client.put(url, json={"description": "  "}, headers=headers).status_code == 422
    assert client.put(url, json={"location": None}, headers=headers).status_code == 422
    assert client.put(url, json={"listed_price_cents": -1}, headers=headers).status_code == 422
    assert client.put("/api/inventory/cards/999", json={"location": "Box"}, headers=headers).status_code == 404

    accountant = sign_in(client, "test-accountant")
    assert client.put(url, json={"location": "Box"}, headers=accountant).status_code == 403


def stock_titles(client, headers, titles):
    purchase = {
        "entry_date": "2026-12-01",
        "reference": "TEST stock",
        "cards": [{"description": title, "price_cents": 100} for title in titles],
        "cards_total_cents": 100 * len(titles),
        "payment": {"method": "bank"},
    }
    assert client.post("/api/bookkeeping/events/purchase", json=purchase, headers=headers).status_code == 200


def suggested(client, headers, search, **params):
    query = {"search": search, **params}
    found = client.get("/api/inventory/cards/title-suggestions", params=query, headers=headers)
    assert found.status_code == 200
    return [(row["title"], row["cards"]) for row in found.json()]


def test_title_suggestions_put_the_best_match_first_and_narrow_with_each_letter(client):
    headers = sign_in(client, "test-approver")
    flagg, kupp, scoop, coach = "2025 TEST Cooper Flagg", "2017 TEST Cooper Kupp", "2020 TEST Scoop", "Coach TEST"
    stock_titles(client, headers, [scoop, scoop, scoop, kupp, flagg, flagg, coach])

    assert suggested(client, headers, "co") == [(coach, 1), (flagg, 2), (kupp, 1), (scoop, 3)]
    assert suggested(client, headers, "COO") == [(flagg, 2), (kupp, 1), (scoop, 3)]
    assert suggested(client, headers, " cooper f ") == [(flagg, 2)]


def test_title_suggestions_follow_the_status_filter(client):
    headers = sign_in(client, "test-approver")
    stock_titles(client, headers, ["TEST Rookie"])
    assert suggested(client, headers, "rook", status=["hold", "listed"]) == [("TEST Rookie", 1)]
    assert suggested(client, headers, "rook", status="sold") == []


def test_title_suggestions_are_capped_and_take_odd_input_literally(client):
    headers = sign_in(client, "test-approver")
    stock_titles(client, headers, [f"TEST Card {number}" for number in range(10)])
    assert len(suggested(client, headers, "test")) == 8
    assert len(suggested(client, headers, "test", limit=9)) == 9
    for search in ("", "  ", "%", "_", "zzz"):
        assert suggested(client, headers, search) == []


def test_a_sport_can_go_on_every_card_of_the_player(client):
    headers = sign_in(client, "test-approver")
    card = bought_card(client, headers, "2025 TEST Chrome Sam Testman #1")
    same_player = bought_card(client, headers, "2024 TEST Prizm sam testman RC")
    other_player = bought_card(client, headers, "2025 TEST Chrome Joe Testman #2")

    def sport_of(each):
        return client.get(f"/api/inventory/cards/{each['id']}", headers=headers).json()["sport"]

    url = f"/api/inventory/cards/{card['id']}"
    body = {"sport": "Basketball", "sport_for_player": "Sam Testman"}
    assert without_search_links(client.put(url, json=body, headers=headers).json()) == card | {
        "sport": "Basketball",
        "sale": None,
        "photos": [],
        "ebay_price_problems": [],
        "not_received_on": None,
    }
    assert [sport_of(each) for each in (card, same_player, other_player)] == ["Basketball", "Basketball", ""]
    with client.app.state.session_factory() as session:
        details = list(session.scalars(select(AuditLog.detail).where(AuditLog.action == "card.edit")))
    assert details == [f"{each['serial']}; sport: (blank) -> Basketball" for each in (card, same_player)]

    # Clearing a sport, or changing it without a name, stays on the one card.
    client.put(url, json={"sport": "", "sport_for_player": "Sam Testman"}, headers=headers)
    client.put(url, json={"sport": "Hockey"}, headers=headers)
    assert [sport_of(card), sport_of(same_player)] == ["Hockey", "Basketball"]


def test_a_player_name_too_short_to_be_one_is_refused(client):
    headers = sign_in(client, "test-approver")
    card = bought_card(client, headers)
    body = {"sport": "Hockey", "sport_for_player": " a "}
    assert client.put(f"/api/inventory/cards/{card['id']}", json=body, headers=headers).status_code == 422


def test_a_lot_never_mixes_purchase_dates(client):
    headers = sign_in(client, "test-approver")
    first = bought_card(client, headers, lot="TEST Purchase 1")
    same_day = bought_card(client, headers)
    later = bought_card(client, headers, bought="2026-12-02")

    def change(card, **changes):
        return client.put(f"/api/inventory/cards/{card['id']}", json=changes, headers=headers)

    assert change(same_day, lot="test purchase 1").json()["lot"] == "TEST Purchase 1"
    refused = change(later, lot="TEST purchase 1")
    assert refused.status_code == 400 and "bought on 2026-12-01" in refused.json()["detail"]
    untouched = client.get(f"/api/inventory/cards/{later['id']}", headers=headers).json()
    assert without_search_links(untouched) == later | {
        "sale": None,
        "photos": [],
        "ebay_price_problems": [],
        "not_received_on": None,
    }
    assert change(first, purchase_date="2026-12-02").status_code == 400
    # Out of the lot, the date can change. A card alone in its lot can change too.
    assert change(same_day, lot="", purchase_date="2026-12-02").status_code == 200
    assert change(first, purchase_date="2026-12-02").status_code == 200


def test_a_purchase_on_another_date_cannot_go_in_an_existing_lot(client):
    headers = sign_in(client, "test-approver")
    bought_card(client, headers, lot="TEST Purchase 1")
    purchase = {
        "entry_date": "2026-12-02",
        "reference": "TEST stock",
        "cards": [{"description": "TEST late card", "price_cents": 1500}],
        "cards_total_cents": 1500,
        "payment": {"method": "bank"},
        "lot": "TEST Purchase 1",
    }
    refused = client.post("/api/bookkeeping/events/purchase", json=purchase, headers=headers)
    assert refused.status_code == 400
    assert len(client.get("/api/inventory/cards", headers=headers).json()) == 1


def test_a_sheet_lot_with_mixed_dates_works_as_before(client):
    headers = sign_in(client, "test-approver")
    card, other = bought_card(client, headers), bought_card(client, headers, bought="2026-12-02")
    with client.app.state.session_factory() as session:
        for card_id in (card["id"], other["id"]):
            session.get(Card, card_id).lot = "TEST sheet lot"
        session.commit()
    details = {"lot": "TEST sheet lot", "purchase_date": "2026-12-01", "location": "Binder 2"}
    details |= {"sport": "Hockey", "listed_price_cents": 2500}
    saved = client.put(f"/api/inventory/cards/{card['id']}", json=details, headers=headers)
    assert saved.status_code == 200
    assert without_search_links(saved.json()) == card | details | {
        "sale": None,
        "photos": [],
        "ebay_price_problems": [],
        "not_received_on": None,
    }
    sale = {
        "entry_date": "2026-12-05",
        "reference": "TEST sale",
        "cards": [{"card_id": card["id"], "price_cents": 2500}],
        "payment_method": "paypal",
        "buyer_state": "OH",
    }
    assert client.post("/api/bookkeeping/events/direct-sale", json=sale, headers=headers).status_code == 200
    kept = client.get("/api/inventory/cards", params={"lot": "TEST sheet lot"}, headers=headers).json()
    assert len(kept) == 2
