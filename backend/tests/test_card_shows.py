"""Card shows kept on the server (#220, part 3). Every card and show is made up."""

import pytest
from conftest import TEST_PASSWORD, sign_in
from sqlalchemy import func, select

from cardlot.models import Account, Card, CardStatus, JournalEntry, JournalLine, Role
from cardlot.services.auth import create_user

URL = "/api/card-shows"
EVENTS = "/api/bookkeeping/events"


@pytest.fixture
def headers(client):
    return sign_in(client, "test-approver")


def bought(client, headers, *titles, group_count=1):
    cards = [{"description": title, "price_cents": 1000, "group_count": group_count} for title in titles]
    purchase = {
        "entry_date": "2026-11-01",
        "reference": "TEST stock",
        "cards": cards,
        "cards_total_cents": 1000 * len(titles),
        "payment": {"method": "bank"},
    }
    saved = client.post(f"{EVENTS}/purchase", json=purchase, headers=headers).json()["cards"]
    return [card["id"] for card in saved]


def opened(client, headers, key="test-show-1", **more):
    body = {"client_id": key, "name": "TEST show", "show_date": "2026-12-20", "start_cash_cents": 10000} | more
    response = client.post(URL, json=body, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def sale(card_id, price=2000, key="test-sale-1", paid="show_cash"):
    return {"client_id": key, "payment_method": paid, "cards": [{"card_id": card_id, "price_cents": price}]}


def entry_lines(client, entry_id):
    query = (
        select(Account.name, JournalLine.debit_cents, JournalLine.credit_cents, JournalLine.card_id)
        .join(Account, Account.id == JournalLine.account_id)
        .where(JournalLine.entry_id == entry_id)
        .order_by(JournalLine.id)
    )
    with client.app.state.session_factory() as session:
        return [tuple(row) for row in session.execute(query)]


def count_entries(client):
    with client.app.state.session_factory() as session:
        return session.scalar(select(func.count()).select_from(JournalEntry))


def test_a_show_opened_on_one_device_is_closed_on_another_with_the_same_entry_as_before(client, headers):
    first, second, third, fourth = bought(client, headers, "TEST A", "TEST B", "TEST C", "TEST D")
    show = opened(client, headers)
    path = f"{URL}/{show['id']}"
    client.post(f"{path}/sales", json=sale(first, 2000), headers=headers)
    client.post(f"{path}/sales", json=sale(second, 4500, "test-sale-2", "venmo"), headers=headers)

    with client.app.state.session_factory() as session:
        create_user(session, "test-partner", TEST_PASSWORD, Role.PARTNER)
        session.commit()
    phone = sign_in(client, "test-partner")
    there = client.get(f"{URL}/open", headers=phone).json()
    assert [(s["payment_method"], s["lines"][0]["tax_cents"]) for s in there["sales"]] == [
        ("show_cash", 120),
        ("venmo", 270),
    ]
    assert there["expected_cash_cents"] == 10000 + 2120
    before = count_entries(client)
    closed = client.post(f"{path}/close", json={"counted_cash_cents": 12100}, headers=phone).json()
    assert closed["closed"] and count_entries(client) == before + 1
    assert client.get(f"{URL}/open", headers=headers).json() is None

    # What show mode sent before, for two other cards at the same prices.
    old = {
        "entry_date": "2026-12-20",
        "reference": "Show: TEST show",
        "expected_cash_cents": 12120,
        "counted_cash_cents": 12100,
        "sales": [
            {"card_id": third, "price_cents": 2000, "payment_method": "show_cash"},
            {"card_id": fourth, "price_cents": 4500, "payment_method": "venmo"},
        ],
    }
    same = client.post(f"{EVENTS}/show-sales", json=old, headers=phone).json()["entry"]
    twin = {first: third, second: fourth, None: None}
    ours = [(*line[:3], twin[line[3]]) for line in entry_lines(client, closed["entry_id"])]
    assert ours == entry_lines(client, same["id"])


def test_nothing_is_logged_or_booked_twice(client, headers):
    [card] = bought(client, headers, "TEST A")
    show = opened(client, headers)
    assert opened(client, headers)["id"] == show["id"]
    path = f"{URL}/{show['id']}"
    for _ in range(2):
        logged = client.post(f"{path}/sales", json=sale(card), headers=headers).json()
    assert len(logged["sales"]) == 1
    entries = count_entries(client)
    buy = {"client_id": "test-buy-1", "vendor": "TEST Vendor", "description": "TEST new", "price_cents": 3000}
    for _ in range(2):
        logged = client.post(f"{path}/buys", json=buy, headers=headers).json()
    assert len(logged["buys"]) == 1 and count_entries(client) == entries + 1
    assert logged["expected_cash_cents"] == 10000 + 2120 - 3000

    count = {"counted_cash_cents": 9120}
    assert client.post(f"{path}/close", json=count, headers=headers).status_code == 200
    entries = count_entries(client)
    again = client.post(f"{path}/close", json=count, headers=headers)
    assert again.status_code == 400 and "already closed" in again.json()["detail"]
    late = client.post(f"{path}/sales", json=sale(card, key="test-sale-9"), headers=headers)
    assert late.status_code == 400 and count_entries(client) == entries


def test_a_card_is_sold_once_and_a_group_as_often_as_it_has_cards(client, headers):
    [single] = bought(client, headers, "TEST A")
    [group] = bought(client, headers, "TEST base", group_count=2)
    path = f"{URL}/{opened(client, headers)['id']}/sales"
    answers = [
        client.post(path, json=sale(card, key=f"test-sale-{n}"), headers=headers).status_code
        for n, card in enumerate([single, single, group, group, group])
    ]
    assert answers == [200, 400, 200, 200, 400]
    assert client.post(path, json=sale(group, 0, "test-sale-8"), headers=headers).status_code == 400
    with client.app.state.session_factory() as session:
        assert {card.status for card in session.scalars(select(Card))} == {CardStatus.HOLD}  # only notes so far
    both = sale(group, key="test-sale-7") | {"cards": [{"card_id": group, "price_cents": 100}] * 2}
    client.delete(f"{path}/test-sale-2", headers=headers)
    assert client.post(path, json=both, headers=headers).status_code == 400  # one of the two is still logged
    client.delete(f"{path}/test-sale-3", headers=headers)
    assert client.post(path, json=both, headers=headers).status_code == 200
    left = client.delete(f"{path}/test-sale-0", headers=headers).json()
    assert len(left["sales"]) == 1
    assert client.delete(f"{path}/test-sale-0", headers=headers).status_code == 200
    closed = client.post(path.replace("sales", "close"), json={"counted_cash_cents": 10212}, headers=headers)
    assert closed.status_code == 200, closed.text


def test_only_one_show_is_open_and_an_empty_one_books_only_a_wrong_count(client, headers):
    show = opened(client, headers)
    other = {"client_id": "test-show-2", "name": "TEST 2", "show_date": "2026-12-21", "start_cash_cents": 0}
    refused = client.post(URL, json=other, headers=headers)
    assert refused.status_code == 400 and "TEST show" in refused.json()["detail"]
    closed = client.post(f"{URL}/{show['id']}/close", json={"counted_cash_cents": 10000}, headers=headers).json()
    assert closed["entry_id"] is None
    second = client.post(URL, json=other, headers=headers).json()
    closed = client.post(f"{URL}/{second['id']}/close", json={"counted_cash_cents": 500}, headers=headers).json()
    assert closed["entry_id"] is not None
    assert client.post(f"{URL}/999/close", json={"counted_cash_cents": 0}, headers=headers).status_code == 404


def test_a_show_from_the_browser_comes_along_without_booking_its_buys_again(client, headers):
    [sold] = bought(client, headers, "TEST A")
    purchase = {
        "entry_date": "2026-12-20",
        "reference": "Bought at TEST show from TEST Vendor",
        "cards": [{"description": "TEST new", "price_cents": 3000}],
        "cards_total_cents": 3000,
        "payment": {"method": "show_cash"},
    }
    booked = client.post(f"{EVENTS}/purchase", json=purchase, headers=headers).json()
    entries = count_entries(client)
    buy = {"description": "TEST new", "price_cents": 3000, "vendor": "TEST Vendor", "entry_id": booked["entry"]["id"]}
    buys = [
        buy | {"client_id": "test-buy-1", "card_id": booked["cards"][0]["id"]},
        buy | {"client_id": "test-buy-2", "entry_id": 999},  # its draft was deleted since
    ]
    show = opened(client, headers, sales=[sale(sold), sale(999, key="test-sale-2", paid="venmo")], buys=buys)
    assert (len(show["sales"]), len(show["buys"]), show["expected_cash_cents"]) == (2, 1, 10000 + 2120 - 3000)
    assert count_entries(client) == entries
    path = f"{URL}/{show['id']}"
    refused = client.post(f"{path}/close", json={"counted_cash_cents": 0}, headers=headers)
    assert refused.status_code == 400 and "no longer in CARDLOT" in refused.json()["detail"]
    client.delete(f"{path}/sales/test-sale-2", headers=headers)

    client.delete(f"/api/bookkeeping/entries/{booked['entry']['id']}", headers=headers)
    assert client.get(f"{URL}/open", headers=headers).json()["buys"] == []


def test_a_reader_cant_change_a_show(client, headers):
    [card] = bought(client, headers, "TEST A")
    path = f"{URL}/{opened(client, headers)['id']}"
    reader = sign_in(client, "test-accountant")
    assert client.post(f"{path}/sales", json=sale(card), headers=reader).status_code >= 400
    assert client.post(f"{path}/close", json={"counted_cash_cents": 0}, headers=reader).status_code >= 400
