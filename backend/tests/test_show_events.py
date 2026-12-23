"""Events: planning a show, changing anything in it, and what it made (#273). Every card and show is made up."""

from datetime import date

import pytest
from conftest import TEST_PASSWORD, sign_in
from sqlalchemy import select
from test_card_shows import EVENTS, URL, balances, bought, buy, cards_now, drafts, finished, opened, pile_of, sale

from cardlot.models import AuditLog, Card, CardStatus, FeedLine, JournalEntry, Notification, Role, Sale
from cardlot.services import accounts as acct
from cardlot.services import show_money
from cardlot.services.auth import create_user

EXPENSE = "/api/bookkeeping/events/expense"
PLAN = {"client_id": "test-plan-1", "name": "TEST Novi", "show_date": "2027-01-10", "place": "TEST hall"}


@pytest.fixture
def headers(client):
    return sign_in(client, "test-approver")


@pytest.fixture
def partner(client):
    with client.app.state.session_factory() as session:
        create_user(session, "test-partner", TEST_PASSWORD, Role.PARTNER)
        session.commit()
    return sign_in(client, "test-partner")


def pile_sale(count, total=1060, key="test-sale-1", buyer=""):
    cards = [{"count": count}]
    return {"client_id": key, "payment_method": "show_cash", "total_cents": total, "cards": cards, "buyer": buyer}


def trade(ours, theirs="TEST theirs", value=3000, key="test-trade-1", **cash):
    cards_in = [{"description": theirs, "price_cents": value + cash.get("cash_paid_cents", 0)}]
    cards_in[0]["price_cents"] -= cash.get("cash_received_cents", 0)
    cards_out = [{"card_id": ours, "credit_cents": value}]
    return {"client_id": key, "vendor": "TEST Sam", "cards_out": cards_out, "cards_in": cards_in} | cash


def pile_now(client, headers):
    pile = client.get("/api/inventory/low-value", headers=headers).json()
    return pile["cards"], pile["cost_cents"]


def test_a_planned_show_is_listed_started_and_then_takes_sales(client, headers):
    [card] = bought(client, headers, "TEST A")
    planned = client.post(f"{URL}/plan", json=PLAN, headers=headers).json()
    assert client.post(f"{URL}/plan", json=PLAN, headers=headers).json()["id"] == planned["id"]  # sent twice
    path = f"{URL}/{planned['id']}"
    assert client.get(f"{URL}/open", headers=headers).json() is None
    refused = client.post(f"{path}/sales", json=sale(card), headers=headers)
    assert refused.status_code == 400 and "hasn't started" in refused.json()["detail"]

    change = {"name": "TEST Novi 2", "show_date": "2027-01-11", "place": ""}
    assert client.put(path, json=change, headers=headers).json()["name"] == "TEST Novi 2"
    [event] = client.get("/api/events", headers=headers).json()
    assert (event["type"], event["state"], event["name"]) == ("card_show", "planned", "TEST Novi 2")

    started = client.post(f"{path}/start", json={"start_cash_cents": 5000}, headers=headers).json()
    assert (started["state"], started["expected_cash_cents"]) == ("open", 5000)
    assert client.delete(path, headers=headers).status_code == 400  # it runs now
    client.post(f"{path}/sales", json=sale(card), headers=headers)
    [event] = client.get("/api/events", headers=headers).json()
    assert (event["state"], event["sales"], event["sold_cents"]) == ("open", 1, 2120)


def test_a_plan_can_be_dropped_and_a_second_show_cant_start_beside_an_open_one(client, headers):
    first = client.post(f"{URL}/plan", json=PLAN, headers=headers).json()
    second = client.post(f"{URL}/plan", json=PLAN | {"client_id": "test-plan-2"}, headers=headers).json()
    start = {"start_cash_cents": 0}
    assert client.post(f"{URL}/{first['id']}/start", json=start, headers=headers).status_code == 200
    assert client.post(f"{URL}/{second['id']}/start", json=start, headers=headers).status_code == 400
    assert client.delete(f"{URL}/{second['id']}", headers=headers).status_code == 200
    assert client.get(f"{URL}/{second['id']}", headers=headers).status_code == 404
    assert (
        client.post(f"{URL}/plan", json=PLAN | {"client_id": "test-plan-3", "name": " "}, headers=headers).status_code
        == 400
    )


def test_5_typed_after_50_ends_up_as_if_5_was_typed_first(client, headers):
    pile_of(client, headers, 1000, 5000)
    path = f"{URL}/{opened(client, headers)['id']}"
    before, pile = balances(client), pile_now(client, headers)
    client.post(f"{path}/sales", json=pile_sale(5), headers=headers)
    right = balances(client), pile_now(client, headers)
    client.delete(f"{path}/sales/test-sale-1", headers=headers)
    assert (balances(client), pile_now(client, headers)) == (before, pile)

    client.post(f"{path}/sales", json=pile_sale(50, key="test-sale-2"), headers=headers)
    fixed = pile_sale(5, key="test-sale-3", buyer="TEST Pat")
    shown = client.put(f"{path}/sales/test-sale-2", json=fixed, headers=headers).json()
    assert (balances(client), pile_now(client, headers)) == right
    [only] = shown["sales"]
    assert (only["buyer"], only["lines"][0]["count"]) == ("TEST Pat", 5)
    assert [change["was"].startswith("Sold 50 x ") for change in only["changes"]] == [True]
    again = client.put(f"{path}/sales/test-sale-2", json=fixed, headers=headers)  # its answer got lost
    assert again.status_code == 200 and len(again.json()["sales"][0]["changes"]) == 1
    late = client.put(f"{path}/sales/test-sale-2", json=pile_sale(7, key="test-sale-4"), headers=headers)
    assert late.status_code == 400 and "Someone else" in late.json()["detail"]


def test_a_change_that_is_refused_changes_nothing(client, headers):
    [first, second] = bought(client, headers, "TEST A", "TEST B")
    path = f"{URL}/{opened(client, headers)['id']}"
    client.post(f"{path}/sales", json=sale(first), headers=headers)
    client.post(f"{path}/sales", json=sale(second, key="test-sale-2"), headers=headers)
    before = balances(client), client.get(path, headers=headers).json()
    refused = client.put(f"{path}/sales/test-sale-1", json=sale(second, key="test-sale-3"), headers=headers)
    assert refused.status_code == 400
    assert (balances(client), client.get(path, headers=headers).json()) == before


def test_a_changed_buy_keeps_the_serial_and_the_details_of_its_cards(client, headers):
    path = f"{URL}/{opened(client, headers)['id']}"
    [made] = client.post(f"{path}/buys", json=buy("TEST A", "TEST B"), headers=headers).json()["buys"]
    old_id = made["cards"][0]["card_id"]
    with client.app.state.session_factory() as session:
        card = session.get(Card, old_id)
        card.notes = "TEST note"
        serial = card.serial
        session.commit()
    fixed = buy("TEST A", "TEST B again", "TEST C", total=2000, key="test-buy-2")
    [now] = client.put(f"{path}/buys/test-buy-1", json=fixed, headers=headers).json()["buys"]
    assert (now["price_cents"], len(now["cards"]), len(now["changes"])) == (2000, 3, 1)
    with client.app.state.session_factory() as session:
        cards = [session.get(Card, card["card_id"]) for card in now["cards"]]
        assert (cards[0].serial, cards[0].notes) == (serial, "TEST note")
        assert len({card.serial for card in cards}) == 3
        assert not any(card.serial.startswith("changing") for card in cards)
        assert session.get(Card, old_id) is None or cards[0].id == old_id


def test_a_trade_is_changed_from_cash_to_us_to_an_even_swap(client, headers):
    [ours] = bought(client, headers, "TEST ours")
    path = f"{URL}/{opened(client, headers)['id']}"
    shown = client.post(f"{path}/trades", json=trade(ours, cash_received_cents=1000), headers=headers).json()
    assert shown["expected_cash_cents"] == 11000
    shown = client.put(f"{path}/trades/test-trade-1", json=trade(ours, key="test-trade-2"), headers=headers).json()
    [now] = shown["buys"]
    assert (shown["expected_cash_cents"], now["received_cents"], now["cards_out"][0]["credit_cents"]) == (
        10000,
        0,
        3000,
    )
    assert "they paid $10.00" in now["changes"][0]["was"]
    [card] = cards_now(client, ours)
    assert card[0] == CardStatus.SOLD


def test_small_cards_bought_at_the_booth_go_in_the_pile_without_a_name(client, headers):
    pile_of(client, headers, 100, 500)
    path = f"{URL}/{opened(client, headers)['id']}"
    small = {**buy(total=2000), "vendor": "", "pile_count": 300, "lot": "TEST show"}
    shown = client.post(f"{path}/buys", json=small, headers=headers).json()
    assert (shown["buys"][0]["pile_count"], shown["expected_cash_cents"]) == (300, 8000)
    assert pile_now(client, headers) == (400, 2500)
    assert shown["buys"][0]["lot"] == "TEST show"
    client.delete(f"{path}/buys/test-buy-1", headers=headers)
    assert pile_now(client, headers) == (100, 500)
    both = {**buy("TEST A", key="test-buy-2"), "pile_count": 5}
    assert client.post(f"{path}/buys", json=both, headers=headers).status_code == 400


def test_a_buy_a_partner_paid_says_who_and_what_for(client, headers):
    path = f"{URL}/{opened(client, headers)['id']}"
    paid = buy("TEST A", paid="partner_personal", partner="jaren", personal_choice="pay_back")
    [made] = client.post(f"{path}/buys", json=paid, headers=headers).json()["buys"]
    assert (made["partner"], made["personal_choice"]) == ("jaren", "pay_back")


def test_changing_a_closed_show_books_its_cash_count_again(client, headers):
    [first] = bought(client, headers, "TEST A")
    show = opened(client, headers)
    path = f"{URL}/{show['id']}"
    client.post(f"{path}/sales", json=sale(first), headers=headers)
    finished(client, headers, path, 11060)
    assert client.get(path, headers=headers).json()["entry_id"] is not None  # $10.60 short
    wrong = balances(client)
    changed = client.put(
        f"{path}/sales/test-sale-1", json=sale(first, total=1060, key="test-sale-2"), headers=headers
    ).json()
    assert (changed["closed"], changed["entry_id"], changed["expected_cash_cents"]) == (True, None, 11060)
    assert balances(client)["Cash-on-Hand"] == wrong["Cash-on-Hand"]  # the box holds what was counted
    with client.app.state.session_factory() as session:
        [line] = session.scalars(select(AuditLog).where(AuditLog.action == "card_show.change"))
        assert "Sold TEST A for $21.20" in line.detail and "$10.60" in line.detail
        dates = set(session.scalars(select(JournalEntry.entry_date).where(JournalEntry.reference.like("Show%"))))
    assert {str(each) for each in dates} == {"2026-12-20"}


def test_a_change_waits_for_the_ok_before_it_and_is_booked_at_once_after_it(client, headers, partner):
    [first] = bought(client, headers, "TEST A")
    path = f"{URL}/{opened(client, headers)['id']}"
    client.post(f"{path}/sales", json=sale(first), headers=headers)
    client.post(f"{path}/close", json={"counted_cash_cents": 11060}, headers=headers)
    before = balances(client)
    fixed = sale(first, total=1060, key="test-sale-2")
    assert client.put(f"{path}/sales/test-sale-1", json=fixed, headers=partner).status_code == 200
    assert balances(client) == before
    finished(client, partner, path, 11060)
    booked, waiting = balances(client), drafts(client)
    assert booked["Sale of Goods"] == -1000

    fixed = sale(first, total=2120, key="test-sale-3")
    assert client.put(f"{path}/sales/test-sale-2", json=fixed, headers=partner).status_code == 200
    after = balances(client)
    assert (after["Sale of Goods"], after["Clearing Account"]) == (-2000, 1060)  # and $10.60 short now
    assert after["Cash-on-Hand"] == booked["Cash-on-Hand"] and drafts(client) == waiting


def test_the_results_of_a_whole_show(client, headers):
    [first, second, swap] = bought(client, headers, "TEST A", "TEST B", "TEST swap")
    show = opened(client, headers, place="TEST hall")
    path = f"{URL}/{show['id']}"
    client.post(f"{path}/sales", json=sale(first), headers=headers)
    client.post(f"{path}/sales", json=sale(second, total=5300, key="test-sale-2", paid="venmo"), headers=headers)
    client.post(f"{path}/buys", json=buy("TEST C", ("TEST D", 2500)), headers=headers)
    client.post(f"{path}/trades", json=trade(swap, cash_received_cents=1000), headers=headers)
    made = client.get(f"{path}/results", headers=headers).json()
    assert (made["state"], made["people"], made["place"]) == ("open", 4, "TEST hall")
    assert made["cash"] == {
        "start_cents": 10000,
        "expected_cents": 10120,
        "counted_cents": None,
        "difference_cents": None,
    }
    client.post(f"{path}/close", json={"counted_cash_cents": 10100}, headers=headers)

    made = client.get(f"{path}/results", headers=headers).json()
    assert made["cash"]["difference_cents"] == -20
    sales = made["sales"]
    assert (sales["count"], sales["cards"], sales["total_cents"], sales["tax_cents"]) == (2, 2, 7420, 420)
    assert sales["paid"] == [
        {"payment_method": "show_cash", "count": 1, "cents": 2120},
        {"payment_method": "venmo", "count": 1, "cents": 5300},
    ]
    assert (made["buys"]["count"], made["buys"]["cards"], made["buys"]["total_cents"]) == (1, 2, 3000)
    trades = made["trades"]
    assert (trades["count"], trades["they_paid"], trades["even"], trades["cash_in_cents"]) == (1, 1, 0, 1000)
    assert (trades["value_out_cents"], trades["tax_cents"]) == (3000, 170)
    # 20 + 50 for two sales and 28.30 for the trade, after tax, minus 10 each for what the cards cost.
    assert (made["profit_cents"], made["cards_without_cost"]) == (2000 + 5000 + 2830 - 3000, 0)
    assert (made["best_sale"]["description"], made["best_sale"]["profit_cents"]) == ("TEST B", 4000)
    assert made["best_pickup"]["cost_cents"] == 2500
    assert (made["best_hour"]["sales"], made["best_hour"]["total_cents"]) == (2, 7420)
    assert made["money_to_arrive"] == [{"payment_method": "venmo", "count": 1, "cents": 5300}]
    assert (made["waiting_entries"], made["previous_show_id"]) == (5, None)

    after = f"{URL}/{opened(client, headers, key='test-show-2')['id']}/results"
    assert client.get(after, headers=headers).json()["previous_show_id"] == show["id"]


def test_a_refund_after_the_show_leaves_the_sale_but_not_its_money(client, headers):
    [first, second] = bought(client, headers, "TEST A", "TEST B")
    path = f"{URL}/{opened(client, headers)['id']}"
    client.post(f"{path}/sales", json=sale(first), headers=headers)
    client.post(f"{path}/sales", json=sale(second, total=5300, key="test-sale-2", paid="venmo"), headers=headers)
    finished(client, headers, path, 12120)

    def results():
        return client.get(f"{path}/results", headers=headers).json()

    assert results()["refunds"] is None
    with client.app.state.session_factory() as session:
        venmo = session.scalars(select(Sale).where(Sale.payment_method == "venmo")).one()
        sale_id, item_id = venmo.id, venmo.items[0].id

    def refund(cents):
        body = {"entry_date": "2026-12-22", "refunds": [{"sale_item_id": item_id, "amount_cents": cents}]}
        saved = client.post(f"{EVENTS}/sales/{sale_id}/refund", json=body, headers=headers)
        assert saved.status_code < 300, saved.text

    refund(1000)  # of the $50.00 before tax
    made = results()
    assert made["refunds"] == {"count": 1, "total_cents": 1060, "left_cents": 7420 - 1060}
    assert made["money_to_arrive"] == [{"payment_method": "venmo", "count": 1, "cents": 4240}]
    assert (made["best_sale"]["price_cents"], made["best_sale"]["profit_cents"]) == (4000, 3000)
    assert made["profit_cents"] == 2000 + 4000 - 2000

    refund(4000)
    assert results()["profit_cents"] == 2000 - 2000  # the card isn't back yet
    body = {"entry_date": "2026-12-23", "condition_ok": True}
    back = client.post(f"{EVENTS}/sale-items/{item_id}/return-received", json=body, headers=headers)
    assert back.status_code < 300, back.text
    made = results()
    assert (made["sales"]["count"], made["sales"]["total_cents"]) == (2, 7420)
    assert made["refunds"] == {"count": 1, "total_cents": 5300, "left_cents": 2120}
    assert made["best_sale"]["description"] == "TEST A" and made["money_to_arrive"] == []
    assert made["profit_cents"] == 2000 - 1000


def test_an_empty_show_has_results_and_one_that_does_not_exist_has_none(client, headers):
    made = client.get(f"{URL}/{opened(client, headers)['id']}/results", headers=headers).json()
    assert (made["people"], made["best_sale"], made["best_pickup"], made["best_hour"]) == (0, None, None, None)
    assert client.get(f"{URL}/999/results", headers=headers).status_code == 404


def test_a_shopping_trip_has_no_cash_box_and_its_cards_get_the_lot_of_the_event(client, headers):
    path = f"{URL}/{client.post(f'{URL}/plan', json=PLAN, headers=headers).json()['id']}"
    started = client.post(f"{path}/start", json={}, headers=headers).json()
    assert (started["has_cash_box"], started["lot"], started["expected_cash_cents"]) == (False, "TEST Novi", 0)
    client.post(f"{path}/buys", json=buy("TEST A") | {"lot": started["lot"]}, headers=headers)

    closed = client.post(f"{path}/close", json={}, headers=headers).json()
    assert (closed["closed"], closed["counted_cash_cents"], closed["entry_id"]) == (True, None, None)
    page = client.get(f"{path}/booking", headers=headers).json()
    assert len(page["entries"]) == 1  # the buy, and nothing over or short
    assert client.post(f"{path}/book", json={"version": page["version"]}, headers=headers).status_code == 200
    assert client.get(f"{path}/results", headers=headers).json()["state"] == "done"

    # The same show a year later. A lot has one purchase date, so it can't be the same lot.
    again = PLAN | {"client_id": "test-plan-2", "show_date": "2028-01-09"}
    assert client.post(f"{URL}/plan", json=again, headers=headers).json()["lot"] == "TEST Novi, Jan 9, 2028"


def test_a_show_with_a_cash_box_cant_be_finished_without_counting_it(client, headers):
    show = opened(client, headers)
    refused = client.post(f"{URL}/{show['id']}/close", json={}, headers=headers)
    assert refused.status_code == 400 and "Count the cash" in refused.json()["detail"]


def test_a_bank_line_of_a_show_waits_for_its_ok_and_is_never_booked_twice(client, headers):
    path = f"{URL}/{opened(client, headers)['id']}"
    client.post(f"{path}/buys", json=buy("TEST A", total=3000, paid="venmo"), headers=headers)
    with client.app.state.session_factory() as session:
        venmo, shipping = (acct.account_id(session, name) for name in (acct.VENMO, acct.SHIPPING_AND_POSTAGE))
        for at, (day, cents) in enumerate([(21, -3000), (21, -3100), (28, -3000)]):  # only the first one is the buy
            line = FeedLine(account_id=venmo, line_date=date(2026, 12, day), description="TEST", amount_cents=cents)
            line.dedup_key = f"test-{at}"
            session.add(line)
        session.commit()

    def line_now():
        lines = client.get("/api/bookkeeping/feed-lines", headers=headers).json()
        assert [each["suggestion"] for each in lines if each["id"] != 1] == [None, None]
        return next(each for each in lines if each["id"] == 1)

    assert line_now()["suggestion"] | {"kind": "show", "label": "TEST show", "show_id": 1} == line_now()["suggestion"]
    code = {"account_id": shipping, "description": "TEST"}
    refused = client.post("/api/bookkeeping/feed-lines/1/create", json=code, headers=headers)
    assert refused.status_code == 400 and "TEST show" in refused.json()["detail"]

    client.post(f"{path}/close", json={"counted_cash_cents": 10000}, headers=headers)
    assert line_now()["suggestion"]["kind"] == "show"  # finished, but without the OK
    version = client.get(f"{path}/booking", headers=headers).json()["version"]
    client.post(f"{path}/book", json={"version": version}, headers=headers)
    found = line_now()["suggestion"]
    assert found["kind"] == "entry"
    match = {"entry_ids": found["entry_ids"]}
    assert client.post("/api/bookkeeping/feed-lines/1/match", json=match, headers=headers).status_code == 200


def test_one_notice_says_what_never_came_a_week_after_a_show(client, headers):
    cards = bought(client, headers, "TEST A", "TEST B", "TEST C")
    path = f"{URL}/{opened(client, headers)['id']}"
    for at, card in enumerate(cards):  # three times the same amount, the hard case
        client.post(f"{path}/sales", json=sale(card, key=f"test-sale-{at}", paid="venmo"), headers=headers)
    add_line = {"description": "TEST", "file_name": "TEST"}

    def notices_after(day=None, cents=0):
        with client.app.state.session_factory() as session:
            if day:
                line = FeedLine(line_date=date(2026, 12, day), amount_cents=cents, **add_line)
                line.account_id, line.dedup_key = acct.account_id(session, acct.VENMO), f"test-{day}"
                session.add(line)
                session.flush()
            show_money.notice_missing_money(session)
            session.commit()
            return list(session.scalars(select(Notification.title).where(Notification.kind == "show_money")))

    assert notices_after(21, 2120) == []
    finished(client, headers, path, 10000)
    assert notices_after(22, 2120) == []  # the lines don't reach a week past the show yet
    assert notices_after(28, -500) == ["TEST show: $21.20 never came"]  # two came, though nobody matched them yet
    assert notices_after() == ["TEST show: $21.20 never came"]  # said once


def test_a_table_fee_is_suggested_by_date_and_linked_by_a_person(client, headers, partner):
    [card] = bought(client, headers, "TEST A")
    path = f"{URL}/{opened(client, headers)['id']}"  # on December 20
    client.post(f"{path}/sales", json=sale(card), headers=headers)
    finished(client, headers, path, 12120)

    def expense(day, reference, category="booth_and_table_fees", post_now=True):
        paid = {"entry_date": day, "reference": reference, "category": category, "amount_cents": 7500}
        body = paid | {"payment": {"method": "bank"}, "post_now": post_now}
        return client.post(EXPENSE, json=body, headers=headers).json()["entry"]["id"]

    early, near = expense("2026-10-01", "TEST license"), expense("2026-12-18", "TEST table")
    draft = expense("2026-12-20", "TEST draft", post_now=False)
    supplies = expense("2026-12-20", "TEST supplies", category="shipping_supplies")
    before = balances(client)

    def fee():
        return client.get(f"{path}/results", headers=headers).json()["table_fee"]

    def link(entry_id, show=path):
        return client.put(f"{show}/table-fee", json={"entry_id": entry_id}, headers=partner)

    assert fee() is None  # never by itself
    suggested = client.get(f"{path}/table-fees", headers=partner).json()
    assert [each["entry_id"] for each in suggested] == [near, early]
    made = link(near).json()
    assert (made["table_fee"]["cents"], made["profit_cents"]) == (7500, 1000)
    assert balances(client) == before
    assert link(draft).status_code == link(supplies).status_code == 400

    second = f"{URL}/{opened(client, headers, key='test-show-2', name='TEST next')['id']}"
    assert [each["entry_id"] for each in client.get(f"{second}/table-fees", headers=headers).json()] == [early]
    refused = link(near, second)
    assert refused.status_code == 400 and "TEST show already" in refused.json()["detail"]

    assert link(None).json()["table_fee"] is None
    link(near)
    events = client.get("/api/audit-log", headers=headers).json()["events"]
    assert events[0]["text"] == "Linked the table fee of the card show TEST show, $75.00"
    reverse = {"reversal_date": "2026-12-21"}
    assert client.post(f"/api/bookkeeping/entries/{near}/reverse", json=reverse, headers=headers).status_code == 200
    assert fee() is None  # no longer in the books
