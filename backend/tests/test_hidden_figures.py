"""#582: someone who may not see cost, profit or the bank never gets them from the server. Everything here is made up."""

from __future__ import annotations

import re
import typing

import pytest
from conftest import app_client, sign_in
from figures_business import LOT_ON_EBAY, Amounts, Business, Call, build, calls, every_card, found_in, show_sale
from test_permissions import _app, _routes

from cardlot import visibility
from cardlot.models import BusinessRole, Role, User
from cardlot.permissions import (
    _NEED_BOOKS,
    READY_MADE,
    ROUTE_PERMISSIONS,
    Permission,
    _in_reach,
    permissions_of,
    shows_figures,
)

# Asked by nobody who is kept from a figure: these need the bookkeeping, or are open to all.
NOT_THEIRS = _NEED_BOOKS | {Permission.SEE_BOOKS, Permission.OPEN}
# Each ready-made role that is kept from a figure, and one of a business's own with all that can be had without the costs.
# Not the button that updates CARDLOT, which would start it on this computer; its answer is in the list all the same.
OFFICE = "test-office"
WITHOUT_FIGURES = {role: may for role, may in READY_MADE.items() if not shows_figures(may)} | {
    OFFICE: _in_reach(frozenset(Permission) - {Permission.OPEN, Permission.SEE_COST, Permission.UPDATE})
}
# When it happened, and keys made anew each time. The number of Sabo's finding only says how many others there are.
CHANGES_BY_ITSELF = re.compile(
    r'\d{4}-\d\d-\d\dT[\d:.]+(?:Z|\+00:00)?|"picture": ?"[^"]*"|"key": ?"[A-Z2-7]{16,}"|"link":"http[^"]*invit[^"]*"|last-modified: [^"]*etag: "\w+"'
    r'|(?<="suggestions":\[)\{"id":\d+|(?<=\},)\{"id":\d+(?=,"watch")'
)


# Every field of every answer is in the list


def models_in(shape: object) -> typing.Iterator[type]:
    if visibility.is_model(shape):
        yield shape
    for inside in typing.get_args(shape):
        yield from models_in(inside)


def their_answers(app) -> dict[tuple[str, str], object]:
    """The type of each answer that someone who is kept from a figure can get."""
    found = {}
    for route in _routes(app.routes):
        for method in route.methods:
            key = method, route.path
            if ROUTE_PERMISSIONS[key] not in NOT_THEIRS:
                found[key] = visibility.SENT_AS.get(key, route.response_model)
    return found


def test_every_figure_the_server_can_send_is_named_in_the_list(tmp_path):
    """A new field that holds a number, or anything without a type, is left out until somebody says who may see it."""
    answers = their_answers(_app(tmp_path))
    left, seen, unnamed = [model for shape in answers.values() for model in models_in(shape)], set(), []
    while left:
        model = left.pop()
        if model in seen:
            continue
        seen.add(model)
        for name, (shape, needs) in visibility.plan(model).items():
            left += models_in(shape)
            if needs is visibility.Unnamed.LEFT_OUT:
                unnamed.append(f"{visibility.name_of(model)}: {name}")
    assert not unnamed, "Say in visibility.py who may see these"

    fields = {(visibility.name_of(each), name) for model in seen for each in model.__mro__ for name in _names(model)}
    assert set(visibility.FIELD_PERMISSIONS) <= fields, "These are in visibility.py, but nobody sends them"
    assert set(ROUTE_PERMISSIONS) >= visibility.WHOLE | visibility.OPEN_FILES | set(visibility.SENT_AS)


def _names(model: type) -> set[str]:
    return set(visibility.plan(model))


def test_an_answer_without_a_type_is_named_or_holds_no_number(tmp_path):
    untyped = {
        key: shape
        for key, shape in their_answers(_app(tmp_path)).items()
        if key not in visibility.WHOLE | visibility.OPEN_FILES and shape is not None and not list(models_in(shape))
    }
    # The only numbers in these two are the ids of an entry and of cards.
    only_ids = {("POST", "/api/bookkeeping/events/sales/{sale_id}/fee"), ("GET", "/api/sales/waiting/cards")}
    assert {key for key, shape in untyped.items() if visibility.has_figures(shape)} == only_ids


# Every route, really asked


def everything_asked(shop: Business) -> typing.Iterator[Call]:
    """Every card is opened before anything changes, and again afterwards, with the ones that came in meanwhile."""
    yield from every_card(shop)
    yield from calls(shop)
    yield from every_card(shop)


def walked(shop: Business, role: Role | str) -> list[tuple[str, str]]:
    """Everything this role can ask, in order: what was asked, and all that came back."""
    may = WITHOUT_FIGURES[role]
    headers = shop.person_with(OFFICE, may) if role == OFFICE else shop.person(role)
    shop.things_of_their_own(OFFICE if role == OFFICE else f"test-{role.value}", headers)
    said, asked, wrong = [], set(), []
    for call in everything_asked(shop):
        if ROUTE_PERMISSIONS[call.key] not in may:
            continue
        asked.add(call.key)
        answer = shop.client.request(
            call.key[0], call.address(), headers=headers, json=call.body, files=call.files, follow_redirects=False
        )
        if answer.status_code >= 400 and answer.status_code not in call.fails:
            wrong.append((*call.key, answer.status_code, answer.text[:200]))
        body = answer.content.decode("utf-8", "replace")
        named = " ".join(f"{name}: {value}" for name, value in answer.headers.items() if name != "content-length")
        said.append(
            (f"{call.key[0]} {call.address()}", CHANGES_BY_ITSELF.sub("", f"{answer.status_code} {named} {body}"))
        )
    assert not wrong, "\n".join(map(str, wrong)) + "\nMend these examples in figures_business.py"
    theirs = {key for key, needed in ROUTE_PERMISSIONS.items() if needed in may}
    assert not theirs - asked, "Give these routes an example in figures_business.py"
    return said


@pytest.fixture
def business_with(tmp_path, monkeypatch):
    def make(amounts: Amounts, name: str) -> Business:
        (tmp_path / name).mkdir()
        return build(app_client(tmp_path / name, monkeypatch, practice_copy=False), amounts)

    return make


@pytest.mark.parametrize("role", WITHOUT_FIGURES)
def test_a_person_gets_no_figure_they_may_not_see_from_any_route(business_with, role):
    """No planted amount comes out. And a business with other amounts gives the very same answers, so none can be worked
    out either: not from an order, a split, a count, a percentage or an error."""
    amounts, sees_cost = Amounts(), Permission.SEE_COST in WITHOUT_FIGURES[role]
    hidden = amounts.bank if sees_cost else (*amounts.bank, *amounts.costs, *amounts.other_costs)
    others = amounts.with_other_bank_figures() if sees_cost else amounts.with_other_bank_figures().with_other_costs()

    first = walked(business_with(amounts, "first"), role)
    given_away = [(asked, found) for asked, answer in first if (found := found_in(answer, hidden))]
    assert not given_away

    second = walked(business_with(others, "second"), role)
    assert [asked for (asked, one), (_, other) in zip(first, second, strict=True) if one != other] == []


def test_the_planted_amounts_are_there_for_who_may_see_them(business_with):
    """Otherwise the test above would prove nothing."""
    amounts = Amounts()
    shop = business_with(amounts, "shop")
    headers = sign_in(shop.client, "test-approver")
    paths = [call.address() for call in calls(shop) if call.key[0] == "GET"]
    paths += ["/api/bookkeeping/payouts", "/api/bookkeeping/entries", "/api/bookkeeping/feed-lines", "/api/audit-log"]
    text = " ".join(shop.client.get(path, headers=headers).text for path in dict.fromkeys(paths))
    planted = (*amounts.costs, *amounts.other_costs, *amounts.bank)
    assert found_in(text, planted) == list(planted)


# What would give a cost away without saying it


def ask(shop: Business, headers, path: str):
    return shop.client.get(f"/api{path}", headers=headers)


def test_costs_cant_be_searched_sorted_or_filtered(business_with):
    shop = business_with(Amounts(), "shop")
    seller, approver = shop.person(Role.SELLER), sign_in(shop.client, "test-approver")
    cost = f"{Amounts().costs[20] / 100:.2f}"
    for query in (
        "cost_min_cents=1",
        "cost_max_cents=99999",
        "sort=cost_cents",
        "extra_field=What I paid",
        "extra_contains=2",
    ):
        assert ask(shop, seller, f"/inventory/cards?{query}").status_code == 403, query
        assert ask(shop, approver, f"/inventory/cards?{query}").status_code == 200, query
    for watch in ("hold_worth_selling", "sat_too_long", "sat_too_long_cheap", "listed_too_low", "listed_too_high"):
        assert ask(shop, seller, f"/inventory/cards?watch={watch}").status_code == 404, watch
        assert ask(shop, approver, f"/inventory/cards?watch={watch}").status_code == 200, watch
    assert ask(shop, seller, f"/inventory/cards?search={cost}").json() == []
    assert [card["id"] for card in ask(shop, approver, f"/inventory/cards?search={cost}").json()] == [shop.cards[20]]
    assert ask(shop, seller, f"/search?q={cost}").json()["groups"] == []
    # What a sale brought in is no secret, unless the price was split by what the cards cost.
    for split in (shop.cards[7], *(shop.cards[place] for place in LOT_ON_EBAY)):  # at a show, and a lot on eBay
        price = ask(shop, approver, f"/inventory/cards/{split}").json()["sale"]["price_cents"]
        assert ask(shop, seller, f"/inventory/cards/{split}").json()["sale"]["price_cents"] is None
        assert ask(shop, seller, f"/search?q={price / 100:.2f}").json()["groups"] == []
    assert ask(shop, seller, f"/inventory/cards/{shop.cards[17]}").json()["sale"]["price_cents"] == 160000


def test_a_card_page_has_no_price_that_gives_a_cost_or_our_fee_away(business_with):
    """The price of a traded card is what the new one cost, and that of someone else's card is what we kept."""
    shop = business_with(Amounts(), "shop")
    seller, approver = shop.person(Role.SELLER), sign_in(shop.client, "test-approver")
    for card_id in (shop.cards[11], shop.ids["theirs_0"]):
        sale = ask(shop, seller, f"/inventory/cards/{card_id}").json()["sale"]
        assert sale["sold_date"] and sale["price_cents"] is None
        assert ask(shop, approver, f"/inventory/cards/{card_id}").json()["sale"]["price_cents"]


def test_a_lister_cant_change_a_watch_a_fee_or_a_cost_they_may_not_see(business_with):
    shop = business_with(Amounts(), "shop")
    lister, approver = shop.person(Role.LISTER), sign_in(shop.client, "test-approver")
    watch = "/api/sabo/watches/hold_worth_selling"
    assert shop.client.patch(watch, json={"number": 5}, headers=lister).status_code == 404

    deal = f"/api/consignments/{shop.ids['deal_in']}"
    assert shop.client.put(deal, json={"fee_per_card_cents": 1}, headers=lister).status_code == 403
    changed = shop.client.put(deal, json={"notes": "TEST later"}, headers=lister)
    assert changed.status_code == 200 and "fee_per_card_cents" not in changed.json()["consignment"]
    [now] = [
        each
        for each in ask(shop, approver, "/consignments").json()["consignments"]
        if each["id"] == shop.ids["deal_in"]
    ]
    assert (now["fee_per_card_cents"], now["notes"]) == (Amounts().other_costs[4], "TEST later")

    card = {"move_date": shop.day(0), "card": {"description": "TEST p", "price_cents": 999}, "lot": "TEST lot"}
    refused = shop.client.post("/api/inventory/low-value/cards", json=card, headers=lister)
    assert refused.status_code == 403 and "cost" in refused.json()["detail"]

    # A note that came without its amount can't be saved over the real one.
    path = f"/inventory/cards/{shop.cards[20]}"
    notes = ask(shop, lister, path).json()["notes"]
    assert notes == f"Paid {visibility.HIDDEN}"
    assert shop.client.put(f"/api{path}", json={"notes": notes}, headers=lister).status_code == 400
    assert ask(shop, approver, path).json()["notes"] == f"Paid ${Amounts().costs[20] / 100:,.2f}"


def test_a_seller_splits_a_price_without_looking_at_costs_and_the_others_as_before(business_with):
    shop = business_with(Amounts(), "shop")
    seller, approver = shop.person(Role.SELLER), sign_in(shop.client, "test-approver")
    path = f"/api/card-shows/{shop.ids['show']}/sales"
    for headers, key, cards in ((seller, "TEST-sale-8", (20, 21)), (approver, "TEST-sale-9", (22, 23))):
        body = show_sale(key, *(shop.cards[place] for place in cards))
        assert shop.client.post(path, json=body, headers=headers).status_code == 200
    sales = {sale["client_id"]: sale["lines"] for sale in ask(shop, approver, "/card-shows/open").json()["sales"]}
    even, by_cost = ([line["price_cents"] for line in sales[key]] for key in ("TEST-sale-8", "TEST-sale-9"))
    assert even == [50000, 50000]
    first, second = Amounts().costs[22], Amounts().costs[23]
    assert by_cost[0] == round(100000 * first / (first + second)) and sum(by_cost) == 100000


def test_history_with_its_profit_goals_needs_both_permissions():
    """Nobody can be given the bookkeeping without the costs. Had they got it all the same, it counts for nothing."""
    odd = User(username="test", role=Role.PARTNER, permissions_removed=["see_cost"], permissions_added=[])
    business_role = BusinessRole(name="TEST", started_from=Role.HELPER, permissions=["see_cards", "see_books"])
    for person in (odd, User(username="test", role=Role.HELPER, business_role=business_role)):
        assert not permissions_of(person) & (NOT_THEIRS | {Permission.SEE_COST})
        assert ROUTE_PERMISSIONS["GET", "/api/audit-log"] not in permissions_of(person)


def test_who_loses_a_permission_loses_the_figure_at_the_next_click(business_with):
    shop = business_with(Amounts(), "shop")
    person, path = shop.person(Role.MANAGER), f"/inventory/cards/{shop.cards[20]}"
    assert ask(shop, person, path).json()["cost_cents"] == Amounts().costs[20]
    with shop.database() as session:
        session.query(User).filter(User.username == "test-manager").one().role = Role.SELLER
    assert "cost_cents" not in ask(shop, person, path).json()


def test_seeing_it_as_a_seller_hides_what_the_seller_cant_see(business_with):
    shop = business_with(Amounts(), "shop")
    approver, path = sign_in(shop.client, "test-approver"), f"/inventory/cards/{shop.cards[20]}"
    shop.person(Role.SELLER)
    with shop.database() as session:
        seller_id = session.query(User).filter(User.username == "test-seller").one().id
    assert shop.client.post(f"/api/users/{seller_id}/see-as", headers=approver).status_code == 200
    assert "cost_cents" not in ask(shop, approver, path).json()
    assert shop.client.delete("/api/auth/see-as", headers=approver).json() == {"stopped": True}
    assert ask(shop, approver, path).json()["cost_cents"] == Amounts().costs[20]


@pytest.mark.parametrize("role", [Role.APPROVER, Role.PARTNER, Role.ACCOUNTANT])
def test_the_roles_that_see_everything_get_every_answer_untouched(client, monkeypatch, role):
    def touched(*_):
        raise AssertionError("An answer was changed on the way")

    monkeypatch.setattr(visibility._Answer, "_send_what_they_see", touched)
    assert shows_figures(READY_MADE[role])
    if role is Role.PARTNER:
        with client.app.state.session_factory() as session:
            session.query(User).filter(User.username == "test-accountant").one().role = role
            session.commit()
    headers = sign_in(client, "test-approver" if role is Role.APPROVER else "test-accountant")
    assert client.get("/api/inventory/cards", headers=headers).headers["X-Total-Cost-Cents"] == "0"
    assert "cost_in_stock_cents" in client.get("/api/inventory/summary", headers=headers).json()
