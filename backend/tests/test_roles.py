"""#437, part 2: giving roles and permissions, and what the new roles can't do in the services either. Every login,
card and show is made up."""

import pytest
from conftest import TEST_PASSWORD, account_ids, sign_in
from sqlalchemy import select
from test_card_shows import EVENTS, URL, bought, opened, sale

from cardlot.db import session_scope
from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import AuditLog, Role, User
from cardlot.services import roles
from cardlot.services.auth import create_user, hash_password


def add(client, username, role):
    """Straight into the database, whatever its role."""
    with session_scope(client.app.state.session_factory) as session:
        person = User(username=username, role=role, password_hash=hash_password(TEST_PASSWORD))
        session.add(person)
        session.flush()
        return person.id


@pytest.fixture
def approver(client):
    return sign_in(client, "test-approver")


@pytest.fixture
def partner_id(client):
    return add(client, "test-partner", Role.PARTNER)


def give(client, headers, user_id, **access):
    return client.put(f"/api/users/{user_id}/permissions", json=access, headers=headers)


def history(client, headers):
    return [event["text"] for event in client.get("/api/audit-log", headers=headers).json()["events"]]


def expense(**more):
    body = {
        "entry_date": "2026-11-02",
        "reference": "TEST tape",
        "category": "shipping_supplies",
        "amount_cents": 500,
        "payment": {"method": "bank"},
    }
    return body | more


# Giving permissions


def test_a_tick_counts_from_the_next_click_and_is_in_history(client, approver, partner_id):
    partner = sign_in(client, "test-partner")
    contact = {"name": "TEST Contact"}
    assert client.post("/api/bookkeeping/contacts", json=contact, headers=partner).status_code == 201

    changed = give(client, approver, partner_id, role="partner", added=["post"], removed=["keep_books", "connect"])

    assert changed.status_code == 200, changed.text
    # "connect" wasn't theirs, so there is nothing to take away.
    assert (changed.json()["added"], changed.json()["removed"]) == (["post"], ["keep_books"])
    assert client.post("/api/bookkeeping/contacts", json=contact, headers=partner).status_code == 403
    assert client.post("/api/bookkeeping/feed-lines/approve-matched?account_id=999", headers=partner).status_code == 200
    said = "Changed a role: test-partner: partner -> partner, also: post, reverse or lock a month, but not: enter "
    assert history(client, approver)[0] == f"{said}bookkeeping that isn't posted yet"


@pytest.mark.parametrize("access", [{"role": "seller"}, {"role": "partner", "removed": ["see_books"]}])
def test_nobody_gets_a_role_that_hides_figures_before_the_server_hides_them(
    client, approver, partner_id, access, monkeypatch
):
    monkeypatch.setattr(roles, "FIGURES_ARE_LEFT_OUT", False)
    refused = give(client, approver, partner_id, **access)

    assert refused.status_code == 400 and refused.json()["detail"]
    if "removed" not in access:
        assert client.patch(f"/api/users/{partner_id}", json=access, headers=approver).status_code == 400
    with client.app.state.session_factory() as session, pytest.raises(BookkeepingError, match="can't be given yet"):
        create_user(session, "test-seller", TEST_PASSWORD, Role.SELLER)


def test_nobody_gives_what_they_dont_have_or_changes_someone_above_them(client, approver, partner_id):
    other = add(client, "test-other", Role.PARTNER)
    assert give(client, approver, partner_id, role="partner", added=["people"]).status_code == 200
    partner = sign_in(client, "test-partner")
    boss = client.get("/api/auth/me", headers=approver).json()["id"]

    assert give(client, partner, other, role="partner", added=["post"]).status_code == 403
    assert client.patch(f"/api/users/{other}", json={"role": "approver"}, headers=partner).status_code == 403
    add(client, "test-second-approver", Role.APPROVER)  # so it isn't about the last one
    assert client.patch(f"/api/users/{boss}", json={"role": "partner"}, headers=partner).status_code == 403
    packer = {"name": "TEST packer", "started_from": "partner", "permissions": ["see_cost", "see_books", "post"]}
    assert client.post("/api/roles", json=packer, headers=partner).status_code == 403
    assert give(client, partner, other, role="partner", removed=["buy"]).status_code == 200


def test_nobody_changes_their_own_and_an_approver_can_do_everything(client, approver, partner_id):
    me = client.get("/api/auth/me", headers=approver).json()["id"]
    assert "at least one approver" in give(client, approver, me, role="partner").json()["detail"]
    assert client.patch(f"/api/users/{partner_id}", json={"role": "approver"}, headers=approver).status_code == 200
    assert give(client, approver, me, role="partner").status_code == 403
    assert give(client, approver, partner_id, role="approver", removed=["post"]).status_code == 400
    assert give(client, approver, partner_id, role="partner", business_role_id=1).status_code == 400
    assert give(client, approver, partner_id, role="partner").status_code == 200


def test_the_business_makes_its_own_role(client, approver, partner_id):
    seen = ["see_cards", "see_cost", "see_books"]
    body = {"name": "TEST packer", "started_from": "partner", "permissions": [*seen, "sell"]}
    role = client.post("/api/roles", json=body, headers=approver).json()
    assert client.post("/api/roles", json=body | {"name": "test Packer"}, headers=approver).status_code == 400
    assert give(client, approver, partner_id, business_role_id=role["id"], added=["buy"]).status_code == 200
    partner, day = sign_in(client, "test-partner"), {"mileage": "/api/mileage/legs"}
    assert client.get("/api/inventory/cards", headers=partner).status_code == 200
    assert client.get(day["mileage"], headers=partner).status_code == 403

    # Changing the role changes who has it, at once.
    more = body | {"permissions": [*seen, "see_mileage"]}
    assert client.put(f"/api/roles/{role['id']}", json=more, headers=approver).status_code == 200
    assert client.get(day["mileage"], headers=partner).status_code == 200
    has = client.get(f"/api/users/{partner_id}/permissions", headers=approver).json()["permissions"]
    assert has == ["see_cards", "see_cost", "buy", "see_books", "see_mileage"]
    # A cost can't be hidden from whoever sees the books.
    books_only = body | {"permissions": ["see_cards", "see_books"]}
    refused = client.put(f"/api/roles/{role['id']}", json=books_only, headers=approver)
    assert refused.status_code == 400 and "is needed for" in refused.json()["detail"]
    assert client.get("/api/bookkeeping/accounts", headers=partner).status_code == 200
    fewer = body | {"permissions": ["see_cards"]}
    assert client.put(f"/api/roles/{role['id']}", json=fewer, headers=approver).status_code == 200
    assert client.get("/api/bookkeeping/accounts", headers=partner).status_code == 403

    assert client.delete(f"/api/roles/{role['id']}", headers=approver).status_code == 400
    assert give(client, approver, partner_id, role="partner").status_code == 200
    assert client.delete(f"/api/roles/{role['id']}", headers=approver).status_code == 200
    with client.app.state.session_factory() as session:
        actions = set(session.scalars(select(AuditLog.action)))
    assert {"role.save", "role.delete", "user.role"} <= actions


def test_the_screens_hear_what_a_person_may_do_and_which_roles_can_be_given(client, approver, partner_id):
    partner = sign_in(client, "test-partner")
    before = client.get("/api/auth/me", headers=partner).json()
    assert "keep_books" in before["permissions"] and "post" not in before["permissions"]
    offered = client.get("/api/roles", headers=approver).json()["ready_made"]
    assert len(offered) == len(Role) and all(each["available"] for each in offered)

    # The same session, without signing in again: the next click already counts the new role.
    contact = {"name": "TEST Contact"}
    assert client.post("/api/bookkeeping/contacts", json=contact, headers=partner).status_code == 201
    assert give(client, approver, partner_id, role="accountant").status_code == 200
    assert client.post("/api/bookkeeping/contacts", json=contact, headers=partner).status_code == 403
    after = client.get("/api/auth/me", headers=partner).json()
    assert after["role"] == "accountant" and "keep_books" not in after["permissions"]
    everyone = client.get("/api/users", headers=approver).json()
    assert all("permissions" not in person for person in everyone)


def test_each_new_role_can_be_given(client, approver, partner_id):
    for role in ("manager", "seller", "lister", "helper"):
        assert client.patch(f"/api/users/{partner_id}", json={"role": role}, headers=approver).status_code == 200


# What the new roles can't do in the services either


def test_a_seller_sells_at_a_show_but_doesnt_undo_or_lower_it(client, approver):
    first, second = bought(client, approver, "TEST A", "TEST B")
    add(client, "test-seller", Role.SELLER)
    seller = sign_in(client, "test-seller")
    show = f"{URL}/{opened(client, seller)['id']}"
    assert client.post(f"{show}/sales", json=sale(first), headers=seller).status_code == 200

    lower = client.put(f"{show}/sales/test-sale-1", json=sale(first, total=100, key="test-sale-2"), headers=seller)
    swapped = client.put(f"{show}/sales/test-sale-1", json=sale(second, key="test-sale-2"), headers=seller)
    assert (lower.status_code, swapped.status_code) == (403, 403)
    assert client.delete(f"{show}/sales/test-sale-1", headers=seller).status_code == 403
    higher = sale(first, second, total=5300, key="test-sale-2")
    assert client.put(f"{show}/sales/test-sale-1", json=higher, headers=seller).status_code == 200
    close = client.post(f"{show}/close", json={"counted_cash_cents": 15300}, headers=seller)
    assert close.status_code == 200, close.text
    assert client.post(f"{show}/book", json={"version": ""}, headers=seller).status_code == 403


def test_nothing_is_posted_by_a_job_that_only_makes_drafts(client, approver):
    [card] = bought(client, approver, "TEST A")
    add(client, "test-manager", Role.MANAGER)
    manager = sign_in(client, "test-manager")
    direct = {
        "entry_date": "2026-11-02",
        "reference": "TEST sale",
        "cards": [{"card_id": card, "price_cents": 2000}],
        "payment_method": "paypal",
        "buyer_state": "OH",
    }
    assert client.post(f"{EVENTS}/direct-sale", json=direct | {"post_now": True}, headers=manager).status_code == 403
    saved = client.post(f"{EVENTS}/direct-sale", json=direct, headers=manager)
    assert saved.status_code == 200, saved.text
    drafts = client.get("/api/bookkeeping/entries", params={"status": "draft"}, headers=approver).json()
    assert "TEST sale" in str(drafts)


def test_the_lowest_price_holds_for_who_may_not_go_below_it(client, approver):
    taken = {
        "name": "TEST Owner",
        "start_date": "2026-11-01",
        "fee_basis_points": 2000,
        "cards": [{"description": "TEST theirs", "lowest_price_cents": 5000}],
    }
    deal = client.post("/api/consignments/in", json=taken, headers=approver)
    assert deal.status_code in (200, 201), deal.text
    card = client.get("/api/inventory/cards", headers=approver).json()[0]["id"]
    add(client, "test-seller", Role.SELLER)
    add(client, "test-manager", Role.MANAGER)
    seller, manager = sign_in(client, "test-seller"), sign_in(client, "test-manager")

    def waiting(price):
        cards = [{"card_id": card, "price_cents": price}]
        return {"buyer_name": "TEST Buyer", "buyer_state": "OH", "payment_method": "paypal", "cards": cards}

    refused = client.post("/api/sales/waiting", json=waiting(4999), headers=seller)
    assert refused.status_code == 403 and "below its lowest price" in refused.json()["detail"]
    assert refused.json()["ask"] == {"card_id": card, "price_cents": 4999}
    show = f"{URL}/{opened(client, seller)['id']}"
    assert client.post(f"{show}/sales", json=sale(card, total=2120), headers=seller).status_code == 403
    assert client.post("/api/sales/waiting", json=waiting(5000), headers=seller).status_code == 201
    assert client.post("/api/sales/waiting", json=waiting(4999), headers=manager).status_code == 201


def test_a_lister_changes_one_card_not_all_of_a_player(client, approver):
    [card] = bought(client, approver, "TEST Player A")
    add(client, "test-lister", Role.LISTER)
    lister = sign_in(client, "test-lister")
    url = f"/api/inventory/cards/{card}"
    assert client.put(url, json={"sport": "TEST"}, headers=lister).status_code == 200
    everywhere = {"sport": "TEST", "sport_for_player": "TEST Player"}
    assert client.put(url, json=everywhere, headers=lister).status_code == 403


def test_their_own_receipts_and_drives_only(client, approver):
    add(client, "test-seller", Role.SELLER)
    seller = sign_in(client, "test-seller")
    photo = {"file": ("test.png", b"\x89PNG\r\n\x1a\n" + b"0" * 20)}
    for headers, wanted in ((approver, 403), (seller, 201)):
        entry = client.post(f"{EVENTS}/expense", json=expense(), headers=headers)
        assert entry.status_code == 200, entry.text
        url = f"/api/bookkeeping/entries/{entry.json()['entry']['id']}/receipt"
        assert client.post(url, files=photo, headers=seller).status_code == wanted

    driver = client.get("/api/business/owners", headers=approver).json()[0]["key"]
    leg = {"trip_date": "2026-11-02", "driver": driver, "from_place": "TEST a", "to_place": "TEST b", "miles": "10"}
    for headers, wanted in ((approver, 403), (seller, 200)):
        made = client.post("/api/mileage/legs", json=leg, headers=headers).json()["id"]
        assert client.delete(f"/api/mileage/legs/{made}", headers=seller).status_code == wanted


def test_a_partner_still_deletes_a_ticked_draft_but_doesnt_post_or_void_it(client, approver, partner_id):
    """One route for three buttons: the service asks for the right permission."""
    accounts = list(account_ids(client, approver).values())
    lines = [{"account_id": accounts[0], "debit_cents": 100}, {"account_id": accounts[1], "credit_cents": 100}]
    draft = {"entry_date": "2026-11-02", "reference": "TEST", "lines": lines}
    entry = client.post("/api/bookkeeping/entries", json=draft, headers=approver).json()["id"]
    partner = sign_in(client, "test-partner")

    def press(action):
        body = {"action": action, "entry_ids": [entry]}
        return client.post("/api/bookkeeping/journals/bulk", json=body, headers=partner).status_code

    assert [press("post"), press("void"), press("delete")] == [403, 403, 200]


def test_the_services_refuse_without_the_route(session):
    from cardlot.services import goals, ledger, problems, purchase_drafts, sales

    for role in (Role.SELLER, Role.LISTER, Role.HELPER, Role.ACCOUNTANT):
        person = User(username=f"test-{role}", role=role)
        with pytest.raises(PermissionDenied):
            ledger.post_entry(session, person, None)
        with pytest.raises(PermissionDenied):
            problems.cancel_sale(session, person, sale_id=1, entry_date=None)
        with pytest.raises(PermissionDenied):
            purchase_drafts.keep(session, person, "test", {})
        with pytest.raises(PermissionDenied):
            goals.set_goals(session, person, None, {})
        if role != Role.SELLER:
            with pytest.raises(PermissionDenied):
                sales.add_fee(session, person, None, 1, None)
