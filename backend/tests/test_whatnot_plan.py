"""The Whatnot show still being planned, kept on the server (#262). Made-up cards only."""

from conftest import sign_in

from cardlot.models import Card, CardStatus

PLAN = "/api/whatnot/plan"


def stock(client, headers, count):
    purchase = {
        "entry_date": "2026-12-01",
        "reference": "TEST stock",
        "cards": [{"description": f"TEST card {n}", "price_cents": 500} for n in range(count)],
        "cards_total_cents": 500 * count,
        "payment": {"method": "bank"},
    }
    return [
        card["id"]
        for card in client.post("/api/bookkeeping/events/purchase", json=purchase, headers=headers).json()["cards"]
    ]


def plan(card_ids, version=None, **more):
    return {
        "name": "TEST stream",
        "show_date": "2026-12-30",
        "giveaway_cards": 3,
        "cards": [{"card_id": card_id, "listed": "20"} for card_id in card_ids],
        "version": version,
        **more,
    }


def test_a_half_made_plan_is_there_for_every_partner_and_is_not_a_show(client):
    lucas = sign_in(client, "test-approver")
    first, second = stock(client, lucas, 2)
    assert client.get(PLAN, headers=lucas).json() is None

    saved = client.put(PLAN, json=plan([first]), headers=lucas)
    assert saved.status_code == 200, saved.text
    assert saved.json()["version"] == 1 and saved.json()["cards"][0]["serial"]
    client.put(PLAN, json=plan([first, second, first], version=1, name="TEST stream 2"), headers=lucas)

    other = sign_in(client, "test-accountant")
    shown = client.get(PLAN, headers=other).json()
    assert (shown["name"], shown["show_date"], shown["giveaway_cards"]) == ("TEST stream 2", "2026-12-30", 3)
    assert [card["card_id"] for card in shown["cards"]] == [first, second]  # picked once
    assert all(card["listed"] == "20" and card["gone"] == "" for card in shown["cards"])

    assert client.get("/api/whatnot/shows?status=open", headers=lucas).json() == []
    assert client.get("/api/inventory/summary", headers=lucas).json()["attention"]["whatnot_awaiting_payout"] == 0
    with client.app.state.session_factory() as session:
        assert {session.get(Card, card_id).status for card_id in (first, second)} == {CardStatus.HOLD}


def test_two_people_saving_at_once_dont_lose_work_silently(client):
    headers = sign_in(client, "test-approver")
    [card_id] = stock(client, headers, 1)
    client.put(PLAN, json=plan([card_id]), headers=headers)
    client.put(PLAN, json=plan([], version=1), headers=headers)
    stale = client.put(PLAN, json=plan([card_id], version=1), headers=headers)
    assert stale.status_code == 409 and "changed the Whatnot plan" in stale.json()["detail"]
    assert client.get(PLAN, headers=headers).json()["cards"] == []
    assert client.put(PLAN, json=plan([card_id]), headers=headers).status_code == 409  # a second new plan


def test_a_planned_card_that_is_sold_says_so(client):
    headers = sign_in(client, "test-approver")
    [card_id] = stock(client, headers, 1)
    client.put(PLAN, json=plan([card_id]), headers=headers)
    with client.app.state.session_factory() as session:
        session.get(Card, card_id).status = CardStatus.SOLD
        session.commit()
    assert client.get(PLAN, headers=headers).json()["cards"][0]["gone"] == "sold"


def test_the_plan_goes_when_the_show_is_saved_and_the_accountant_only_reads(client):
    headers = sign_in(client, "test-approver")
    [card_id] = stock(client, headers, 1)
    client.put(PLAN, json=plan([card_id]), headers=headers)
    accountant = sign_in(client, "test-accountant")
    assert client.put(PLAN, json=plan([], version=1), headers=accountant).status_code == 403
    assert client.delete(PLAN, params={"version": 1}, headers=accountant).status_code == 403

    assert client.delete(PLAN, params={"version": 1}, headers=headers).json() == {"dropped": True}
    assert client.get(PLAN, headers=headers).json() is None
    assert client.delete(PLAN, params={"version": 1}, headers=headers).status_code == 200  # already gone
