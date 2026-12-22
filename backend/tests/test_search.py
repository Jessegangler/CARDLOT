"""Search from anywhere: GET /api/search (issue 148). Every name, number and file here is made up."""

import time
from datetime import date

from conftest import sign_in
from test_receipts import JPEG, make_entry

from cardlot.models import Card, CardStatus, Channel, Payout
from cardlot.services.global_search import amount_cents, day


def add(client, *rows):
    with client.app.state.session_factory() as session:
        session.add_all(rows)
        session.commit()


def group(found, kind):
    return next((g for g in found.json()["groups"] if g["kind"] == kind), None)


def test_an_exact_serial_comes_first(client):
    headers = sign_in(client, "test-approver")
    add(
        client,
        Card(serial="CL-004120", description="TEST CL-000412 lookalike"),
        Card(serial="CL-000412", description="TEST Rookie Auto"),
    )
    cards = group(client.get("/api/search", params={"q": "cl-000412"}, headers=headers), "card")
    assert cards["results"][0]["title"] == "TEST Rookie Auto" and cards["results"][0]["card_id"]


def test_a_sold_card_a_payout_and_a_receipt_can_each_be_found(client):
    headers = sign_in(client, "test-approver")
    add(
        client,
        Card(
            serial="CL-000900",
            description="TEST Zebra Refractor",
            status=CardStatus.SOLD,
            sheet_sold_date=date(2026, 11, 3),
            sheet_sold_price_cents=4250,
        ),
        Payout(channel=Channel.EBAY, payout_ref="TESTPAYOUT77", deposit_date=date(2026, 12, 2), net_cents=9900),
    )
    entry_id = make_entry(client, headers)
    client.post(
        f"/api/bookkeeping/entries/{entry_id}/receipt",
        files={"file": ("test-staples-receipt.jpg", JPEG, "image/jpeg")},
        headers=headers,
    )

    sold = client.get("/api/search", params={"q": "zebra"}, headers=headers)
    assert group(sold, "card")["total"] == 1
    sale = group(sold, "sale")["results"][0]
    assert sale["detail"] == "Sold 2026-11-03 for $42.50" and sale["card_id"]
    assert group(client.get("/api/search", params={"q": "$42.50"}, headers=headers), "sale")["total"] == 1
    assert group(client.get("/api/search", params={"q": "11/3/2026"}, headers=headers), "sale")["total"] == 1

    payout = group(client.get("/api/search", params={"q": "testpayout77"}, headers=headers), "payout")
    assert payout["results"][0]["payout_id"] and payout["total"] == 1

    receipt = group(client.get("/api/search", params={"q": "staples"}, headers=headers), "receipt")
    assert receipt["results"][0]["entry_id"] == entry_id


def test_nothing_found_and_an_empty_search_return_no_groups(client):
    headers = sign_in(client, "test-approver")
    assert client.get("/api/search", params={"q": "nothing like this"}, headers=headers).json()["groups"] == []
    assert client.get("/api/search", params={"q": "   "}, headers=headers).json() == {"query": "", "groups": []}


def test_every_signed_in_person_can_search_and_no_one_else(client):
    add(client, Card(serial="CL-000001", description="TEST Card"))
    assert client.get("/api/search", params={"q": "test"}).status_code == 401
    accountant = sign_in(client, "test-accountant")
    assert group(client.get("/api/search", params={"q": "test"}, headers=accountant), "card")["total"] == 1


def test_it_stays_quick_with_five_thousand_cards(client):
    headers = sign_in(client, "test-approver")
    add(client, *(Card(serial=f"CL-{n:06d}", description=f"TEST Player {n} Prizm") for n in range(5000)))
    started = time.perf_counter()
    found = client.get("/api/search", params={"q": "player 49"}, headers=headers)
    took = time.perf_counter() - started
    print(f"search over 5,000 cards took {took * 1000:.0f} ms")
    assert group(found, "card")["total"] == 199 and took < 1


def test_amounts_and_dates_are_read():
    assert amount_cents("$1,250.5") == 125050 and amount_cents("25") == 2500 and amount_cents("judge") is None
    assert day("2026-12-01") == date(2026, 12, 1) and day("12/1/2026") == date(2026, 12, 1)
    assert day("13/40/2026") is None
