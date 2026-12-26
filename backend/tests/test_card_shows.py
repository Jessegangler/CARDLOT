"""Card shows kept on the server (#220, part 3). Every card and show is made up."""

import pytest
from conftest import TEST_PASSWORD, sign_in
from sqlalchemy import func, select

from cardlot.models import Account, Card, CardStatus, EntryStatus, JournalEntry, JournalLine, PeriodLock, Role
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


def sale(*card_ids, total=2120, key="test-sale-1", paid="show_cash"):
    cards = [{"card_id": card_id} for card_id in card_ids]
    return {"client_id": key, "payment_method": paid, "total_cents": total, "cards": cards}


def buy(*titles, total=3000, key="test-buy-1", paid="show_cash", **more):
    """A title, or a title and its price when it was set."""
    named = [(each, None) if isinstance(each, str) else each for each in titles]
    cards = [{"description": title, "price_cents": price} for title, price in named]
    payment = {"method": paid} | more
    return {"client_id": key, "vendor": "TEST Vendor", "total_cents": total, "cards": cards, "payment": payment}


def logged(card_id, price=2000, key="test-sale-1", paid="show_cash"):
    """A sale of an older CARDLOT, not booked yet: the tax comes on top of its price."""
    return {"client_id": key, "payment_method": paid, "cards": [{"card_id": card_id, "price_cents": price}]}


def say_ok(client, headers, path):
    """The final OK on the bookkeeping page, for what it shows now."""
    version = client.get(f"{path}/booking", headers=headers).json()["version"]
    return client.post(f"{path}/book", json={"version": version}, headers=headers)


def finished(client, headers, path, counted):
    """Counts the cash, and gives the OK."""
    client.post(f"{path}/close", json={"counted_cash_cents": counted}, headers=headers)
    answer = say_ok(client, headers, path)
    assert answer.status_code == 200, answer.text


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


def test_sales_logged_before_they_were_booked_one_by_one_are_booked_at_closing_as_before(client, headers):
    first, second, third, fourth = bought(client, headers, "TEST A", "TEST B", "TEST C", "TEST D")
    show = opened(client, headers, sales=[logged(first), logged(second, 4500, "test-sale-2", "venmo")])
    path = f"{URL}/{show['id']}"

    with client.app.state.session_factory() as session:
        create_user(session, "test-partner", TEST_PASSWORD, Role.PARTNER)
        session.commit()
    phone = sign_in(client, "test-partner")
    there = client.get(f"{URL}/open", headers=phone).json()
    assert [(s["payment_method"], s["tax_cents"]) for s in there["sales"]] == [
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
    entries = count_entries(client)
    for _ in range(2):
        sold = client.post(f"{path}/sales", json=sale(card), headers=headers).json()
    assert len(sold["sales"]) == 1 and count_entries(client) == entries + 1
    entries += 1
    for _ in range(2):
        sold = client.post(f"{path}/buys", json=buy("TEST new"), headers=headers).json()
    assert len(sold["buys"]) == 1 and count_entries(client) == entries + 1
    assert sold["expected_cash_cents"] == 10000 + 2120 - 3000

    count = {"counted_cash_cents": 9120}
    assert client.post(f"{path}/close", json=count, headers=headers).status_code == 200
    entries = count_entries(client)
    again = client.post(f"{path}/close", json=count, headers=headers)
    assert again.status_code == 400 and "already closed" in again.json()["detail"]
    late = client.post(f"{path}/sales", json=sale(card, key="test-sale-9"), headers=headers)
    assert late.status_code == 400 and count_entries(client) == entries


def cards_now(client, *card_ids):
    with client.app.state.session_factory() as session:
        cards = [session.get(Card, card_id) for card_id in card_ids]
        return [(card.status, card.group_count, card.cost_cents) for card in cards]


def balances(client):
    """What each account holds in the books, drafts left out."""
    query = (
        select(Account.name, func.sum(JournalLine.debit_cents - JournalLine.credit_cents))
        .join(JournalLine, JournalLine.account_id == Account.id)
        .join(JournalEntry, JournalEntry.id == JournalLine.entry_id)
        .where(JournalEntry.status == EntryStatus.POSTED)
        .group_by(Account.name)
    )
    with client.app.state.session_factory() as session:
        return {name: cents for name, cents in session.execute(query) if cents}


def test_a_card_is_sold_once_and_a_group_as_often_as_it_has_cards(client, headers):
    [single] = bought(client, headers, "TEST A")
    [group] = bought(client, headers, "TEST base", group_count=2)
    path = f"{URL}/{opened(client, headers)['id']}/sales"
    answers = [
        client.post(path, json=sale(card, key=f"test-sale-{n}"), headers=headers).status_code
        for n, card in enumerate([single, single, group, group, group])
    ]
    assert answers == [200, 400, 200, 200, 400]
    client.delete(f"{path}/test-sale-2", headers=headers)
    both = sale(group, group, key="test-sale-7")
    assert client.post(path, json=both, headers=headers).status_code == 400  # one of the two is still sold
    client.delete(f"{path}/test-sale-3", headers=headers)
    assert cards_now(client, group) == [(CardStatus.HOLD, 2, 1000)]
    assert client.post(path, json=both, headers=headers).status_code == 200
    assert client.post(path, json=sale(single, total=0, key="test-sale-8"), headers=headers).status_code == 400


def test_a_card_in_a_sale_that_waits_for_closing_cant_be_sold_again(client, headers):
    [single] = bought(client, headers, "TEST A")
    [group] = bought(client, headers, "TEST base", group_count=2)
    waiting = [logged(single), logged(group, key="test-sale-2")]
    path = f"{URL}/{opened(client, headers, sales=waiting)['id']}/sales"
    refused = client.post(path, json=sale(single, key="test-sale-3"), headers=headers)
    assert refused.status_code == 400 and "already sold at this show" in refused.json()["detail"]
    assert client.post(path, json=sale(group, group, key="test-sale-4"), headers=headers).status_code == 400
    assert client.post(path, json=sale(group, key="test-sale-5"), headers=headers).status_code == 200


def test_a_sale_is_in_the_books_after_the_ok_with_the_tax_out_of_the_price(client, headers):
    first, second = bought(client, headers, "TEST A", "TEST B")
    show = opened(client, headers)
    path = f"{URL}/{show['id']}"
    before = balances(client)
    sold = client.post(f"{path}/sales", json=sale(first, second, total=1000), headers=headers).json()
    [one] = sold["sales"]
    assert (one["total_cents"], one["tax_cents"], [line["price_cents"] for line in one["lines"]]) == (
        1000,
        57,
        [472, 471],
    )
    assert sold["expected_cash_cents"] == 10000 + 1000
    assert [status for status, *_ in cards_now(client, first, second)] == [CardStatus.SOLD] * 2
    # Closing drafts only the count, never the sale again. The books wait for the OK.
    entries = count_entries(client)
    closed = client.post(f"{path}/close", json={"counted_cash_cents": 11000}, headers=headers).json()
    assert closed["closed"] and closed["entry_id"] is None and count_entries(client) == entries
    assert balances(client) == before
    assert say_ok(client, headers, path).status_code == 200
    after = balances(client)
    assert {name: after.get(name, 0) - before.get(name, 0) for name in after if after[name] != before.get(name)} == {
        "Cash-on-Hand": 1000,
        "Sale of Goods": -943,
        "Sales Tax": -57,
        "Cost of Goods Sold": 2000,
        "Card Inventory": -2000,
    }


def test_undo_puts_back_the_cards_the_box_and_the_books(client, headers):
    first, second = bought(client, headers, "TEST A", "TEST B")
    with client.app.state.session_factory() as session:
        session.get(Card, first).status = CardStatus.LISTED
        session.commit()
    path = f"{URL}/{opened(client, headers)['id']}"
    before = balances(client)
    sold = client.post(f"{path}/sales", json=sale(first, second), headers=headers).json()
    assert [line["was_listed"] for line in sold["sales"][0]["lines"]] == [True, False]
    assert [line["paid_cents"] for line in sold["sales"][0]["lines"]] == [None, None]
    for _ in range(2):
        undone = client.delete(f"{path}/sales/test-sale-1", headers=headers).json()
        assert undone["sales"] == [] and undone["expected_cash_cents"] == 10000
    assert balances(client) == before
    assert [status for status, *_ in cards_now(client, first, second)] == [CardStatus.LISTED, CardStatus.HOLD]
    corrected = sale(first, second, key="test-sale-2")
    corrected["cards"][0]["paid_cents"] = 1500
    [again] = client.post(f"{path}/sales", json=corrected, headers=headers).json()["sales"]
    assert [(line["paid_cents"], line["price_cents"]) for line in again["lines"]] == [(1500, 1415), (None, 585)]


def test_a_sale_undone_before_the_ok_leaves_no_trace(client, headers):
    [card] = bought(client, headers, "TEST A")
    path = f"{URL}/{opened(client, headers)['id']}"
    before, entries = balances(client), count_entries(client)
    client.post(f"{path}/sales", json=sale(card), headers=headers)
    assert balances(client) == before and count_entries(client) == entries + 1
    [shown] = client.get("/api/inventory/cards", headers=headers).json()
    assert (shown["status"], shown["show_to_wrap_up"]) == ("sold", "TEST show")
    assert client.delete(f"{path}/sales/test-sale-1", headers=headers).json()["sales"] == []
    assert count_entries(client) == entries and cards_now(client, card)[0][0] == CardStatus.HOLD
    assert client.get(f"/api/inventory/cards/{card}", headers=headers).json()["show_to_wrap_up"] == ""


def test_a_sale_undone_in_bookkeeping_leaves_the_show(client, headers):
    """Otherwise closing the show would book it a second time."""
    [card] = bought(client, headers, "TEST A")
    path = f"{URL}/{opened(client, headers)['id']}"
    client.post(f"{path}/sales", json=sale(card), headers=headers)
    with client.app.state.session_factory() as session:
        draft = session.scalars(select(JournalEntry).order_by(JournalEntry.id.desc())).first().id
    assert client.delete(f"/api/bookkeeping/entries/{draft}", headers=headers).status_code == 200
    assert client.get(f"{URL}/open", headers=headers).json()["sales"] == []

    client.post(f"{path}/sales", json=sale(card, key="test-sale-2"), headers=headers)
    with client.app.state.session_factory() as session:
        posted = session.scalars(select(JournalEntry).order_by(JournalEntry.id.desc())).first().id
    # Jesse can still post one by itself in Bookkeeping.
    assert client.post(f"/api/bookkeeping/entries/{posted}/post", headers=headers).status_code == 200
    reverse = {"reversal_date": "2026-12-20"}
    answer = client.post(f"/api/bookkeeping/entries/{posted}/reverse", json=reverse, headers=headers)
    assert answer.status_code < 300, answer.text
    show = client.get(f"{URL}/open", headers=headers).json()
    assert show["sales"] == [] and show["expected_cash_cents"] == 10000


LOW_VALUE = "/api/inventory/low-value"


def pile_of(client, headers, cards, cost_cents):
    added = {"move_date": "2026-11-01", "cards": cards, "cost_cents": cost_cents, "payment": {"method": "bank"}}
    assert client.post(f"{LOW_VALUE}/add", json=added | {"post_now": True}, headers=headers).status_code == 201


def pile(client, headers):
    """How many cards are left, their cost, and what 1290 has that no card accounts for."""
    now = client.get(LOW_VALUE, headers=headers).json()
    return now["cards"], now["cost_cents"], now["books"]["difference_cents"]


def test_500_cards_from_the_pile_for_10_dollars_and_undo(client, headers):
    pile_of(client, headers, 2000, 10000)
    before = pile(client, headers)
    books = balances(client)
    path = f"{URL}/{opened(client, headers)['id']}"
    body = sale(total=1000) | {"cards": [{"count": 500}]}
    [sold] = client.post(f"{path}/sales", json=body, headers=headers).json()["sales"]
    assert [(line["count"], line["price_cents"], line["description"]) for line in sold["lines"]] == [
        (500, 943, "Low-value cards")
    ]
    assert pile(client, headers)[:2] == (1500, 7500)
    finished(client, headers, path, 11000)
    assert pile(client, headers)[2] == before[2]
    after = balances(client)
    assert after["Cost of Goods Sold"] - books.get("Cost of Goods Sold", 0) == 2500
    assert after.get("Advertising") == books.get("Advertising")

    # Only the sale itself can be undone, so its other cards never stay behind.
    move = client.get(LOW_VALUE, headers=headers).json()["moves"][0]
    refused = client.delete(f"{LOW_VALUE}/moves/{move['id']}", headers=headers)
    assert refused.status_code == 400 and "in Events" in refused.json()["detail"]
    client.post(f"{path}/open-again", headers=headers)
    client.delete(f"{path}/sales/test-sale-1", headers=headers)
    assert pile(client, headers) == before and balances(client) == books


def test_a_sale_says_which_pile_its_cards_came_from(client, headers):
    pile_of(client, headers, 100, 500)
    box = client.post(f"{LOW_VALUE}/piles", json={"name": "TEST dollar box"}, headers=headers).json()["id"]
    added = {"move_date": "2026-11-01", "cards": 10, "cost_cents": 200, "payment": {"method": "bank"}, "pile_id": box}
    assert client.post(f"{LOW_VALUE}/add", json=added | {"post_now": True}, headers=headers).status_code == 201

    def left():
        named = client.get(LOW_VALUE, params={"pile_id": box}, headers=headers).json()
        return pile(client, headers)[:2], (named["cards"], named["cost_cents"])

    path = f"{URL}/{opened(client, headers)['id']}"
    body = sale(total=1000) | {"cards": [{"count": 4, "pile_id": box}, {"count": 20}, {"count": 8, "pile_id": box}]}
    [sold] = client.post(f"{path}/sales", json=body, headers=headers).json()["sales"]
    assert [(line["description"], line["pile_id"]) for line in sold["lines"]] == [
        ("TEST dollar box", box),
        ("Low-value cards", None),
        ("TEST dollar box", box),
    ]
    assert left() == ((80, 400), (0, 0))
    titles = [one["title"] for one in client.get("/api/notifications", headers=headers).json()]
    assert "12 low-value cards sold, but TEST dollar box had 10" in titles
    client.delete(f"{path}/sales/test-sale-1", headers=headers)
    assert left() == ((100, 500), (10, 200))
    missing = client.post(f"{path}/sales", json=body | {"cards": [{"count": 1, "pile_id": 999}]}, headers=headers)
    assert missing.status_code == 404


def test_cards_and_the_pile_in_one_sale_split_as_in_jesses_example(client, headers):
    pile_of(client, headers, 1000, 10000)
    cards = bought(client, headers, "TEST A", "TEST B", "TEST C")
    with client.app.state.session_factory() as session:
        for card_id, asking in zip(cards, (6000, 1200, 800), strict=True):
            session.get(Card, card_id).listed_price_cents = asking
        session.commit()
    path = f"{URL}/{opened(client, headers)['id']}"
    body = sale(*cards, total=6000)
    body["cards"].append({"count": 20})
    [sold] = client.post(f"{path}/sales", json=body, headers=headers).json()["sales"]
    assert [line["price_cents"] for line in sold["lines"]] == [4142, 690, 690, 138]
    assert sold["tax_cents"] == 340


def test_more_than_the_pile_holds_still_sells_and_tells_jesse(client, headers):
    pile_of(client, headers, 10, 100)
    path = f"{URL}/{opened(client, headers)['id']}"
    body = sale(total=500) | {"cards": [{"count": 8}, {"count": 5, "description": "TEST Bazooka box"}]}
    assert client.post(f"{path}/sales", json=body, headers=headers).status_code == 200
    assert pile(client, headers)[:2] == (0, 0)
    notices = client.get("/api/notifications", headers=headers).json()
    assert [one["title"] for one in notices] == ["13 low-value cards sold, but the pile had 10"]
    # Nothing is left, and a card CARDLOT doesn't know still sells, without a made-up cost.
    unknown = sale(total=500, key="test-sale-2") | {"cards": [{"description": "TEST Unknown card"}]}
    assert client.post(f"{path}/sales", json=unknown, headers=headers).status_code == 200
    client.delete(f"{path}/sales/test-sale-1", headers=headers)
    assert pile(client, headers) == (10, 100, 0)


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
    show = opened(client, headers, sales=[logged(sold), logged(999, key="test-sale-2", paid="venmo")], buys=buys)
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


def test_several_cards_are_bought_from_one_person_for_one_price(client, headers):
    show = opened(client, headers)
    path = f"{URL}/{show['id']}/buys"
    saved = client.post(path, json=buy(("TEST star", 2000), "TEST B", "TEST C", total=3001), headers=headers).json()
    [bought] = saved["buys"]
    assert [(card["description"], card["price_cents"]) for card in bought["cards"]] == [
        ("TEST star", 2000),
        ("TEST B", 501),
        ("TEST C", 500),
    ]
    assert (bought["description"], bought["price_cents"], saved["expected_cash_cents"]) == ("3 cards", 3001, 6999)
    lines = entry_lines(client, bought["entry_id"])
    assert [line[:3] for line in lines] == [
        ("Card Inventory", 2000, 0),
        ("Card Inventory", 501, 0),
        ("Card Inventory", 500, 0),
        ("Cash-on-Hand", 0, 3001),
    ]
    with client.app.state.session_factory() as session:
        assert session.get(JournalEntry, bought["entry_id"]).status == EntryStatus.DRAFT

    after = client.delete(f"{path}/test-buy-1", headers=headers).json()
    assert (after["buys"], after["expected_cash_cents"]) == ([], 10000)
    with client.app.state.session_factory() as session:
        assert session.scalar(select(func.count()).select_from(Card)) == 0
    assert client.delete(f"{path}/test-buy-1", headers=headers).status_code == 200  # twice does nothing


@pytest.mark.parametrize(
    ("paid", "more", "account"),
    [
        ("venmo", {}, "Venmo"),
        ("paypal", {}, "PayPal"),
        ("bank", {}, "JLJCARDLOT LLC"),
        ("partner_personal", {"partner": "lucas", "personal_choice": "pay_back"}, "Due to Member"),
    ],
)
def test_only_cash_changes_what_should_be_in_the_box(client, headers, paid, more, account):
    show = opened(client, headers)
    saved = client.post(f"{URL}/{show['id']}/buys", json=buy("TEST A", "TEST B", paid=paid, **more), headers=headers)
    [bought] = saved.json()["buys"]
    assert (saved.json()["expected_cash_cents"], bought["payment_method"]) == (10000, paid)
    assert account in entry_lines(client, bought["entry_id"])[-1][0]


def test_a_buy_that_does_not_add_up_or_has_since_been_sold_is_refused(client, headers):
    show = opened(client, headers)
    path = f"{URL}/{show['id']}"
    for wrong in (
        buy(("TEST A", 4000), "TEST B"),
        buy(("TEST A", 1000), ("TEST B", 1000)),
        buy(("TEST A", -100), "TEST B"),
        buy(),
        buy("TEST A", " "),
        buy("TEST A", total=0),
        buy("TEST A", paid="partner_personal"),
    ):
        assert client.post(f"{path}/buys", json=wrong, headers=headers).status_code == 400
    assert count_entries(client) == 0

    [bought] = client.post(f"{path}/buys", json=buy("TEST A"), headers=headers).json()["buys"]
    client.post(f"{path}/sales", json=sale(bought["cards"][0]["card_id"]), headers=headers)
    refused = client.delete(f"{path}/buys/test-buy-1", headers=headers)
    assert refused.status_code == 400 and "Undo that first" in refused.json()["detail"]


def test_a_trade_at_the_show_takes_its_cash_from_the_box(client, headers):
    ours, other = bought(client, headers, "TEST ours", "TEST other")
    with client.app.state.session_factory() as session:
        session.get(Card, ours).status = CardStatus.LISTED
        session.commit()
    show = opened(client, headers)
    path = f"{URL}/{show['id']}"
    trade = {
        "client_id": "test-trade-1",
        "vendor": "TEST Vendor",
        "cards_out": [{"card_id": ours, "credit_cents": 3000}, {"card_id": other, "credit_cents": 500}],
        "cards_in": [
            {"description": "TEST theirs", "price_cents": 4000},
            {"description": "TEST theirs too", "price_cents": 500},
        ],
        "cash_paid_cents": 1000,
        "lot": "TEST Vendor Purchase 1",
    }
    entries = count_entries(client)
    for _ in range(2):
        saved = client.post(f"{path}/trades", json=trade, headers=headers).json()
    assert count_entries(client) == entries + 1
    [traded] = saved["buys"]
    assert (saved["expected_cash_cents"], traded["price_cents"], traded["lot"]) == (9000, 1000, trade["lot"])
    assert [card["description"] for card in traded["cards"]] == ["TEST theirs", "TEST theirs too"]
    assert [(card["description"], card["was_listed"]) for card in traded["cards_out"]] == [
        ("TEST ours", True),
        ("TEST other", False),
    ]
    # The same entry as Trade makes outside a show, with the cash from the box and not from the bank.
    assert [line[:3] for line in entry_lines(client, traded["entry_id"])] == [
        ("Sale of Goods", 0, 2831),
        ("Cost of Goods Sold", 1000, 0),
        ("Card Inventory", 0, 1000),
        ("Sale of Goods", 0, 471),
        ("Cost of Goods Sold", 1000, 0),
        ("Card Inventory", 0, 1000),
        ("Card Inventory", 4000, 0),
        ("Card Inventory", 500, 0),
        ("Cash-on-Hand", 0, 1000),
        ("Sales Tax", 0, 198),
    ]

    after = client.delete(f"{path}/buys/test-trade-1", headers=headers).json()
    assert (after["buys"], after["expected_cash_cents"]) == ([], 10000)
    with client.app.state.session_factory() as session:
        cards = {card.id: card.status for card in session.scalars(select(Card))}
    assert cards == {ours: CardStatus.LISTED, other: CardStatus.HOLD}


def test_cash_they_pay_us_in_a_trade_goes_into_the_box_and_its_tax_into_the_return(client, headers):
    def tax_figures():
        quarter = client.get("/api/bookkeeping/sales-tax/MI/2026-Q4", headers=headers).json()
        return quarter["taxable_cents"], quarter["tax_collected_cents"], quarter["tax_owed_cents"]

    [ours] = bought(client, headers, "TEST ours")
    show = opened(client, headers)
    before = balances(client)
    trade = {
        "client_id": "test-trade-1",
        "vendor": "TEST Sam",
        "cards_out": [{"card_id": ours, "credit_cents": 10000}],
        "cards_in": [{"description": "TEST theirs", "price_cents": 8000}],
        "cash_received_cents": 2000,
    }
    path = f"{URL}/{show['id']}"
    saved = client.post(f"{path}/trades", json=trade, headers=headers).json()
    assert saved["expected_cash_cents"] == 12000
    assert tax_figures()[1:] == (0, 0)  # not before the OK
    finished(client, headers, path, 12000)
    assert (saved["buys"][0]["price_cents"], saved["buys"][0]["received_cents"]) == (0, 2000)
    assert tax_figures() == (9434, 566, 566)
    undone = client.delete(f"{URL}/{show['id']}/buys/test-trade-1", headers=headers).json()
    assert undone["expected_cash_cents"] == 10000
    assert tax_figures() == (0, 0, 0)
    after = balances(client)
    # The box was counted with the $20 in it, so now that is over, to explain.
    assert after.pop("Clearing Account") == -2000 and after.pop("Cash-on-Hand") == before.pop("Cash-on-Hand", 0) + 2000
    assert after == before


def test_a_trade_that_is_not_complete_is_refused(client, headers):
    [ours] = bought(client, headers, "TEST ours")
    show = opened(client, headers)
    good = {
        "client_id": "test-trade-1",
        "vendor": "TEST Vendor",
        "cards_out": [{"card_id": ours, "credit_cents": 3000}],
        "cards_in": [{"description": "TEST theirs", "price_cents": 3000}],
    }
    for wrong in (
        {"cards_out": []},
        {"cards_in": []},
        {"cash_paid_cents": 100},
        {"cash_paid_cents": -100, "cards_in": [{"description": "TEST theirs", "price_cents": 2900}]},
        {"cards_out": [{"card_id": ours, "credit_cents": 3000}] * 2},
    ):
        assert client.post(f"{URL}/{show['id']}/trades", json=good | wrong, headers=headers).status_code == 400, wrong
    with client.app.state.session_factory() as session:
        assert session.get(Card, ours).status == CardStatus.HOLD


def test_a_closed_show_can_be_opened_again_until_the_next_one(client, headers):
    [first, second] = bought(client, headers, "TEST A", "TEST B")
    show = opened(client, headers)
    path = f"{URL}/{show['id']}"
    client.post(f"{path}/sales", json=sale(first), headers=headers)
    finished(client, headers, path, 12100)  # $0.20 short
    made = client.get(f"{path}/results", headers=headers).json()
    assert (made["can_open_again"], made["cash"]["counted_cents"], made["cash"]["difference_cents"]) == (
        True,
        12100,
        -20,
    )
    assert (made["profit_cents"], made["cards_without_cost"]) == (2000 - 1000, 0)

    again = client.post(f"{path}/open-again", headers=headers).json()
    assert (again["closed"], again["entry_id"], again["counted_cash_cents"], len(again["sales"])) == (
        False,
        None,
        None,
        1,
    )
    assert client.post(f"{path}/open-again", headers=headers).status_code == 200  # twice does nothing
    client.post(f"{path}/sales", json=sale(second, key="test-sale-2"), headers=headers)
    closed = client.post(f"{path}/close", json={"counted_cash_cents": 14240}, headers=headers).json()
    assert closed["entry_id"] is None  # the count matches, and the one from before is reversed
    with client.app.state.session_factory() as session:
        [count] = session.scalars(select(JournalEntry).where(JournalEntry.reference == "Show: TEST show"))
        assert count.reversed_by_entry_id is not None

    opened(client, headers, key="test-show-2", name="TEST next")
    refused = client.post(f"{path}/open-again", headers=headers)
    assert refused.status_code == 400 and "stays closed" in refused.json()["detail"]
    assert not client.get(f"{path}/results", headers=headers).json()["can_open_again"]


def test_history_plays_the_recap_once_a_show_is_in_the_books(client, headers):
    [first, second] = bought(client, headers, "TEST A", "TEST B")
    show = opened(client, headers)
    path = f"{URL}/{show['id']}"

    def closings():
        events = client.get("/api/audit-log", headers=headers).json()["events"]
        return [(each["text"], each["recap"]) for each in events if each["text"].startswith("Closed the card show")]

    client.post(f"{path}/sales", json=sale(first), headers=headers)
    client.post(f"{path}/close", json={"counted_cash_cents": 12120}, headers=headers)
    before = ("Closed the card show TEST show, 1 sales", False)
    assert closings() == [before]
    say_ok(client, headers, path)
    assert closings() == [("Closed the card show TEST show, 1 sales. It's a wrap!", True)]

    client.post(f"{path}/open-again", headers=headers)
    assert closings() == [before]
    client.post(f"{path}/sales", json=sale(second, key="test-sale-2"), headers=headers)
    client.post(f"{path}/close", json={"counted_cash_cents": 14240}, headers=headers)
    say_ok(client, headers, path)
    assert closings() == [("Closed the card show TEST show, 2 sales. It's a wrap!", True), before]


def test_the_profit_leaves_out_cards_without_a_known_cost(client, headers):
    [card, ours] = bought(client, headers, "TEST A", "TEST ours")
    pile_of(client, headers, 100, 500)
    show = opened(client, headers)
    path = f"{URL}/{show['id']}"
    for key, body in {
        "test-sale-1": sale(card),  # $20.00 for a $10.00 card
        "test-sale-2": {"cards": [{"count": 40}], "total_cents": 1060, "payment_method": "venmo"},  # $10.00, cost $2.00
        "test-sale-3": {"cards": [{"count": 100}], "total_cents": 2120, "payment_method": "venmo"},  # only 60 were left
    }.items():
        saved = client.post(f"{path}/sales", json=body | {"client_id": key}, headers=headers)
        assert saved.status_code == 200, saved.text
    trade = {
        "client_id": "test-trade-1",
        "vendor": "TEST Sam",
        "cards_out": [{"card_id": ours, "credit_cents": 1378}],  # $13.00 and tax. It cost $10.00
        "cards_in": [{"description": "TEST theirs", "price_cents": 1578}],
        "cash_paid_cents": 200,
    }
    assert client.post(f"{path}/trades", json=trade, headers=headers).status_code == 200
    client.post(f"{path}/close", json={"counted_cash_cents": 11920}, headers=headers)
    made = client.get(f"{path}/results", headers=headers).json()
    assert (made["profit_cents"], made["cards_without_cost"]) == (1000 + 800 + 300, 100)


def drafts(client):
    with client.app.state.session_factory() as session:
        return set(session.scalars(select(JournalEntry.id).where(JournalEntry.status == EntryStatus.DRAFT)))


def whole_show(client, headers):
    """A sale, a buy, a trade and a count that is $1.20 short, entered by a partner. Gives their login and the path."""
    [first, ours] = bought(client, headers, "TEST A", "TEST ours")
    with client.app.state.session_factory() as session:
        create_user(session, "test-partner", TEST_PASSWORD, Role.PARTNER)
        session.commit()
    partner = sign_in(client, "test-partner")
    path = f"{URL}/{opened(client, partner)['id']}"
    client.post(f"{path}/sales", json=sale(first), headers=partner)
    client.post(f"{path}/buys", json=buy("TEST C"), headers=partner)
    trade = {
        "client_id": "test-trade-1",
        "vendor": "TEST Sam",
        "cards_out": [{"card_id": ours, "credit_cents": 1060}],
        "cards_in": [{"description": "TEST theirs", "price_cents": 1060}],
    }
    assert client.post(f"{path}/trades", json=trade, headers=partner).status_code == 200
    return partner, path


def test_any_owner_books_the_whole_show_with_one_ok(client, headers):
    partner, path = whole_show(client, headers)
    to_wrap_up = f"{URL}/to-wrap-up"
    assert [show["finished"] for show in client.get(to_wrap_up, headers=headers).json()] == [False]
    assert say_ok(client, partner, path).status_code == 400  # not while the show is on
    before = balances(client)
    client.post(f"{path}/close", json={"counted_cash_cents": 9000}, headers=partner)
    assert balances(client) == before  # nothing goes in before the OK
    assert [show["finished"] for show in client.get(to_wrap_up, headers=headers).json()] == [True]

    page = client.get(f"{path}/booking", headers=partner).json()
    assert [(each["client_id"], each["what"]) for each in page["entries"]] == [
        ("test-sale-1", "Sold TEST A for $21.20, cash"),
        ("test-buy-1", "Bought TEST C for $30.00, cash"),
        ("test-trade-1", "Traded TEST ours for TEST theirs"),
        ("", "The cash count"),
    ]
    assert not page["booked"] and [(part["label"], part["cents"]) for part in page["totals"]] == [
        ("Cash box", 2120 - 3000 - 120),
        ("Sales, without the tax", 2000 + 1000),
        ("Sales tax we owe", 120 + 60),
        ("What the cards that left had cost", 2000),
        ("Cards in stock, at cost", 3000 + 1060 - 2000),
        ("Cash short, to explain", 120),
    ]
    assert say_ok(client, partner, path).json()["booked"]
    assert say_ok(client, headers, path).status_code == 200  # twice does nothing
    assert client.get(to_wrap_up, headers=headers).json() == []
    assert len(drafts(client)) == 1  # only the purchase the cards came from
    assert balances(client)["Cash-on-Hand"] - before.get("Cash-on-Hand", 0) == 2120 - 3000 - 120


def test_the_ok_counts_only_for_what_was_on_the_screen(client, headers):
    partner, path = whole_show(client, headers)
    client.post(f"{path}/close", json={"counted_cash_cents": 9120}, headers=partner)
    seen = client.get(f"{path}/booking", headers=partner).json()["version"]
    client.delete(f"{path}/buys/test-buy-1", headers=headers)  # on another device
    before = balances(client)
    late = client.post(f"{path}/book", json={"version": seen}, headers=partner)
    assert late.status_code == 400 and "was changed" in late.json()["detail"]
    assert balances(client) == before


def test_one_entry_that_cant_be_booked_stops_all_of_them(client, headers):
    partner, path = whole_show(client, headers)
    client.post(f"{path}/close", json={"counted_cash_cents": 9000}, headers=partner)
    before, waiting = balances(client), drafts(client)
    with client.app.state.session_factory() as session:
        session.add(PeriodLock(month="2026-12", locked_by_id=1))
        session.commit()
    refused = say_ok(client, partner, path)
    assert refused.status_code == 400 and "locked" in refused.json()["detail"]
    assert balances(client) == before and drafts(client) == waiting


def test_a_partner_books_nothing_but_the_show(client, headers):
    """The OK is only for a show's own entries. Bookkeeping stays Jesse's."""
    partner, path = whole_show(client, headers)
    entry = client.get(path, headers=partner).json()["sales"][0]["entry_id"]
    assert client.post(f"/api/bookkeeping/entries/{entry}/post", headers=partner).status_code == 403
    client.post(f"{path}/close", json={"counted_cash_cents": 9120}, headers=partner)
    say_ok(client, partner, path)
    reverse = {"reversal_date": "2026-12-20"}
    answer = client.post(f"/api/bookkeeping/entries/{entry}/reverse", json=reverse, headers=partner)
    assert answer.status_code == 403


def test_a_change_never_loses_sales_that_share_the_entry_of_the_count(client, headers):
    """Sales from before they had an entry of their own are booked with the count (record_show_sales)."""
    [old, new] = bought(client, headers, "TEST old", "TEST new")
    path = f"{URL}/{opened(client, headers, sales=[logged(old)])['id']}"
    client.post(f"{path}/sales", json=sale(new, key="test-sale-2"), headers=headers)
    finished(client, headers, path, 14240)
    before = balances(client)
    same_cash = sale(new, key="test-sale-5") | {"buyer": "TEST Sam"}
    assert client.put(f"{path}/sales/test-sale-2", json=same_cash, headers=headers).status_code == 200
    assert balances(client) == before
    refused = client.put(f"{path}/sales/test-sale-5", json=sale(new, total=1060, key="test-sale-3"), headers=headers)
    assert refused.status_code == 400 and "Open the show again" in refused.json()["detail"]
    assert balances(client) == before
    client.post(f"{path}/open-again", headers=headers)
    changed = client.put(f"{path}/sales/test-sale-5", json=sale(new, total=1060, key="test-sale-3"), headers=headers)
    assert changed.status_code == 200 and len(changed.json()["sales"]) == 2
