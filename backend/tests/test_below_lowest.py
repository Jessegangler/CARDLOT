"""#583, "asks": a seller asks for a yes before selling below the lowest price. Every login and card is made up."""

import pytest
from conftest import sign_in
from test_card_shows import EVENTS
from test_roles import add, give, history

from cardlot.db import session_scope
from cardlot.models import Card, Role

URL = "/api/sales/below-lowest"


@pytest.fixture
def approver(client):
    return sign_in(client, "test-approver")


@pytest.fixture
def seller(client):
    add(client, "test-seller", Role.SELLER)
    return sign_in(client, "test-seller")


@pytest.fixture
def card(client, approver):
    """Someone else's, and not to be sold for less than $50."""
    taken = {
        "name": "TEST Owner",
        "start_date": "2026-11-01",
        "fee_basis_points": 2000,
        "cards": [{"description": "TEST theirs", "lowest_price_cents": 5000}],
    }
    assert client.post("/api/consignments/in", json=taken, headers=approver).status_code < 300
    return client.get("/api/inventory/cards", headers=approver).json()[0]["id"]


def sell(client, headers, card, price):
    body = {
        "entry_date": "2026-11-02",
        "reference": f"TEST sale {price}",
        "cards": [{"card_id": card, "price_cents": price}],
        "payment_method": "paypal",
        "buyer_state": "OH",
    }
    return client.post(f"{EVENTS}/direct-sale", json=body, headers=headers)


def ask(client, headers, card, price):
    asked = client.post(URL, json={"card_id": card, "price_cents": price}, headers=headers)
    assert asked.status_code == 201, asked.text
    return asked.json()["id"]


def answer(client, headers, request_id, word):
    return client.post(f"{URL}/{request_id}/{word}", headers=headers)


def bell(client, headers):
    return [each["title"] for each in client.get("/api/notifications", headers=headers).json()]


def status(client, headers, card):
    return client.get(f"/api/inventory/cards/{card}", headers=headers).json()["status"]


def change_card(client, card, **values):
    with session_scope(client.app.state.session_factory) as session:
        for name, value in values.items():
            setattr(session.get(Card, card), name, value)


def test_a_yes_sells_nothing_and_counts_once_for_that_price_or_more(client, approver, seller, card):
    refused = sell(client, seller, card, 4000)
    assert refused.status_code == 403 and refused.json()["ask"] == {"card_id": card, "price_cents": 4000}
    asked = ask(client, seller, card, 4000)
    assert ask(client, seller, card, 4000) == asked  # pressed twice
    still_waits = sell(client, seller, card, 4000)
    assert still_waits.status_code == 403 and "ask" not in still_waits.json()
    [waiting] = client.get(URL, headers=approver).json()
    assert (waiting["price_cents"], waiting["lowest_price_cents"], waiting["asked_by"]) == (4000, 5000, "test-seller")
    assert any("asks to sell" in title for title in bell(client, approver))

    assert answer(client, approver, asked, "yes").status_code == 200
    assert status(client, approver, card) == "hold"
    assert client.get(URL, headers=approver).json() == []
    assert any(title.startswith("Yes: you may sell") for title in bell(client, seller))
    assert not any(title.startswith("Yes: you may sell") for title in bell(client, approver))

    assert sell(client, seller, card, 3999).status_code == 403
    sold = sell(client, seller, card, 4000)
    assert sold.status_code == 200, sold.text
    said = " ".join(history(client, approver))
    assert "Asked to sell below" in said and "Said yes to selling below" in said and "after a yes" in said

    change_card(client, card, status="HOLD")  # as after an undo: it takes a new yes
    assert "ask" in sell(client, seller, card, 4000).json()


def test_no_is_no_and_a_lower_price_is_asked_again(client, approver, seller, card):
    first = ask(client, seller, card, 4000)
    second = ask(client, seller, card, 3000)
    assert answer(client, approver, first, "yes").status_code == 400  # the price changed under the click
    assert answer(client, approver, second, "no").status_code == 200
    assert answer(client, approver, second, "yes").status_code == 400
    assert sell(client, seller, card, 4000).status_code == 403
    assert any(title.startswith("No:") for title in bell(client, seller))


def test_a_yes_is_checked_again_and_is_only_for_who_asked(client, approver, seller, card):
    asked = ask(client, seller, card, 4000)
    change_card(client, card, lowest_price_cents=6000)
    assert client.get(URL, headers=approver).json() == []
    assert answer(client, approver, asked, "yes").status_code == 400

    again = ask(client, seller, card, 4000)
    assert answer(client, approver, again, "yes").status_code == 200
    add(client, "test-seller-2", Role.SELLER)
    assert sell(client, sign_in(client, "test-seller-2"), card, 4000).status_code == 403
    change_card(client, card, lowest_price_cents=7000)
    assert sell(client, seller, card, 4000).status_code == 403

    asked = ask(client, seller, card, 4000)
    change_card(client, card, status="LOST")
    assert answer(client, approver, asked, "yes").status_code == 400


def test_a_sale_waiting_for_payment_keeps_the_yes_until_it_is_paid(client, approver, seller, card):
    answer(client, approver, ask(client, seller, card, 4000), "yes")
    body = {"buyer_name": "TEST Buyer", "buyer_state": "OH", "cards": [{"card_id": card, "price_cents": 4000}]}
    waiting = client.post("/api/sales/waiting", json=body, headers=seller)
    assert waiting.status_code == 201, waiting.text
    paid = client.post(
        f"/api/sales/waiting/{waiting.json()['id']}/paid", json={"paid_on": "2026-11-02"}, headers=seller
    )
    assert paid.status_code == 200, paid.text


def test_a_sale_by_anyone_ends_the_yes_and_what_still_waits(client, approver, seller, card):
    add(client, "test-seller-2", Role.SELLER)
    other = sign_in(client, "test-seller-2")
    answer(client, approver, ask(client, seller, card, 4000), "yes")
    unanswered = ask(client, other, card, 3000)
    body = {"buyer_name": "TEST Buyer", "buyer_state": "OH", "cards": [{"card_id": card, "price_cents": 4000}]}
    waiting = client.post("/api/sales/waiting", json=body, headers=seller).json()["id"]
    paid = client.post(f"/api/sales/waiting/{waiting}/paid", json={"paid_on": "2026-11-02"}, headers=approver)
    assert paid.status_code == 200, paid.text

    change_card(client, card, status="HOLD")  # it came back
    assert "ask" in sell(client, seller, card, 4000).json()
    assert client.get(URL, headers=approver).json() == []
    assert answer(client, approver, unanswered, "yes").status_code == 400


def test_a_whatnot_sale_ends_the_yes_too(client, approver, seller, card):
    answer(client, approver, ask(client, seller, card, 4000), "yes")
    picked = [{"card_id": card, "listed_cents": 5000}]
    show = {"name": "TEST stream", "show_date": "2026-11-02", "cards": picked}
    made = client.post("/api/whatnot/shows", json=show, headers=approver)
    assert made.status_code < 300, made.text
    results = {"results": [{"card_id": card, "result": "sold", "sold_cents": 4000}]}
    saved = client.post(f"/api/whatnot/shows/{made.json()['id']}/results", json=results, headers=approver)
    assert saved.status_code < 300, saved.text
    change_card(client, card, status="HOLD")
    assert "ask" in sell(client, seller, card, 4000).json()


def test_nobody_answers_themselves(client, approver, seller, card):
    asked = ask(client, approver, card, 4000)
    assert client.get(URL, headers=approver).json() == []
    for word in ("yes", "no"):
        refused = answer(client, approver, asked, word)
        assert refused.status_code == 403 and "yourself" in refused.json()["detail"]
    add(client, "test-manager", Role.MANAGER)
    assert answer(client, sign_in(client, "test-manager"), asked, "yes").status_code == 200


def test_who_may_ask_and_who_may_answer(client, approver, seller, card):
    asked = ask(client, seller, card, 4000)
    assert answer(client, seller, asked, "yes").status_code == 403
    assert client.get(URL, headers=seller).json() == []
    add(client, "test-accountant-2", Role.ACCOUNTANT)
    accountant = sign_in(client, "test-accountant-2")
    assert answer(client, accountant, asked, "yes").status_code == 403
    assert not any("asks to sell" in title for title in bell(client, accountant))

    # Yes, asks or no, for one person.
    partner_id = add(client, "test-partner", Role.PARTNER)
    partner = sign_in(client, "test-partner")
    less = {"role": "partner", "removed": ["sell_below_lowest"]}
    assert give(client, approver, partner_id, **less).status_code == 200
    refused = sell(client, partner, card, 4000)
    assert refused.status_code == 403 and "ask" not in refused.json()
    assert give(client, approver, partner_id, **less, added=["ask_below_lowest"]).status_code == 200
    assert "ask" in sell(client, partner, card, 4000).json()


def test_who_may_do_it_may_let_others_ask(client, approver, seller):
    """Someone who adds people has "yes" and not "asks", which is less."""
    boss_id = add(client, "test-boss", Role.MANAGER)
    assert give(client, approver, boss_id, role="manager", added=["people"]).status_code == 200
    other_id = add(client, "test-other", Role.LISTER)
    boss = sign_in(client, "test-boss")
    assert give(client, boss, other_id, role="seller").status_code == 200
    assert client.post(f"/api/users/{other_id}/see-as", headers=boss).status_code == 200
