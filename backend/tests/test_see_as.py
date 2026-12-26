"""#583: seeing CARDLOT as someone else shows what they see, and can't do anything as them. Every login is made up."""

import re
from datetime import date

import pytest
from conftest import sign_in
from sqlalchemy import select
from test_front_desk import SAM, desk, two  # noqa: F401 (fixtures)
from test_roles import add, give, history
from test_support import come_in, helper  # noqa: F401 (fixture)

from cardlot import deps
from cardlot.db import session_scope, start_transaction
from cardlot.models import AuditLog, AuthToken, Owner, Role, User, utcnow
from cardlot.permissions import ROUTE_PERMISSIONS, Permission
from cardlot.services.auth import open_session

STOP = "/api/auth/see-as"
CONTACTS = "/api/bookkeeping/contacts"
CONTACT = {"name": "TEST Contact"}
HOME_LINKS = "/api/business/home-links"


@pytest.fixture
def approver(client):
    return sign_in(client, "test-approver")


def see_as(client, headers, user_id):
    return client.post(f"/api/users/{user_id}/see-as", headers=headers)


def test_an_owner_sees_what_someone_sees_and_goes_back(client, approver):
    helper_id = add(client, "test-helper", Role.HELPER)
    assert see_as(client, approver, helper_id).status_code == 200

    seen = client.get("/api/auth/me", headers=approver).json()
    themselves = client.get("/api/auth/me", headers=sign_in(client, "test-helper")).json()
    assert seen.pop("seen_by") and themselves.pop("seen_by") is None
    assert seen == themselves
    assert client.get("/api/inventory/cards", headers=approver).status_code == 200
    assert client.get("/api/bookkeeping/accounts", headers=approver).status_code == 403
    # Only this session: the same approver signed in elsewhere goes on as themselves.
    elsewhere = sign_in(client, "test-approver")
    assert client.post(CONTACTS, json=CONTACT, headers=elsewhere).status_code == 201

    assert client.delete(STOP, headers=approver).status_code == 200
    assert client.get("/api/auth/me", headers=approver).json()["username"] == "test-approver"
    assert client.post(CONTACTS, json=CONTACT, headers=approver).status_code == 201
    assert "Looked at CARDLOT as test-helper" in " ".join(history(client, approver))


def test_nothing_can_be_done_as_them(client, approver):
    """Every route that saves, as someone who may do everything. Their login stays theirs, and no backup leaves."""
    see_as(client, approver, add(client, "test-second-approver", Role.APPROVER))
    theirs = {"/api/auth/email", "/api/auth/sessions", "/api/auth/second-step", "/api/backups/{name}/download"}

    def entries():
        with session_scope(client.app.state.session_factory) as session:
            return len(session.scalars(select(AuditLog.id)).all())

    before = entries()
    for (method, path), permission in ROUTE_PERMISSIONS.items():
        if permission is Permission.OPEN or path == STOP or (method == "GET" and path not in theirs):
            continue
        answer = client.request(method, re.sub(r"\{\w+\}", "1", path), headers=approver)
        assert answer.status_code == 403 and "nothing is saved" in answer.json()["detail"], (method, path)
    assert entries() == before


def test_a_save_that_waits_while_see_as_starts_keeps_its_own_name(client, approver, monkeypatch):
    """The save passed the check as the approver. While it waits for its turn, another tab starts "See as"."""
    second_id = add(client, "test-second-approver", Role.APPROVER)
    token = approver["Authorization"].removeprefix("Bearer ")

    def wait_for_turn(session):
        with session_scope(client.app.state.session_factory) as other_tab:
            open_session(other_tab, token).seeing_as_id = second_id
        start_transaction(session)

    monkeypatch.setattr(deps, "start_transaction", wait_for_turn)
    assert client.put(HOME_LINKS, json=[], headers=approver).status_code == 200
    assert client.get("/api/auth/me", headers=approver).json()["username"] == "test-second-approver"
    with session_scope(client.app.state.session_factory) as session:
        saved = session.scalars(select(AuditLog).order_by(AuditLog.id.desc())).first()
        assert (saved.username, "shortcuts on Home" in saved.detail) == ("test-approver", True)


def test_a_login_that_is_switched_off_opens_nothing_more(client, approver):
    """Also when a session of theirs is still there, and also while it sees CARDLOT as someone else."""
    see_as(client, approver, add(client, "test-helper", Role.HELPER))
    with session_scope(client.app.state.session_factory) as session:
        user = session.scalars(select(User).where(User.username == "test-approver")).one()
        user.switched_off_at = utcnow()
    assert client.get("/api/auth/me", headers=approver).status_code == 401
    assert client.delete(STOP, headers=approver).status_code == 401


def test_nobody_sees_more_than_with_their_own_role(client, approver):
    partner_id = add(client, "test-partner", Role.PARTNER)
    other_id = add(client, "test-other", Role.PARTNER)
    partner = sign_in(client, "test-partner")
    assert see_as(client, partner, other_id).status_code == 403
    assert give(client, approver, partner_id, role="partner", added=["people"]).status_code == 200
    boss = client.get("/api/auth/me", headers=approver).json()["id"]
    assert see_as(client, partner, boss).status_code == 403
    assert see_as(client, partner, partner_id).status_code == 400
    assert see_as(client, partner, other_id).status_code == 200

    # The other one may do more from now on, so looking stops at once. Going back still works.
    assert give(client, approver, other_id, role="partner", added=["post"]).status_code == 200
    assert client.get("/api/inventory/cards", headers=partner).status_code == 403
    assert client.delete(STOP, headers=partner).status_code == 200
    assert client.get("/api/inventory/cards", headers=partner).status_code == 200


def change(app, username, **values):
    with session_scope(app.state.session_factory) as session:
        user = session.scalars(select(User).where(User.username == username)).one()
        for name, value in values.items():
            setattr(user, name, value)


@pytest.mark.parametrize("shut", [{"switched_off_at": utcnow()}, {"last_day": date(2020, 4, 30)}])
def test_a_login_that_is_shut_is_not_seen_either(client, approver, shut):
    """Nobody looks as someone who is shut out, and it stops once they are. Who looks isn't signed out by that."""
    partner_id = add(client, "test-partner", Role.PARTNER)
    assert see_as(client, approver, partner_id).status_code == 200
    change(client.app, "test-partner", **shut)
    assert client.get("/api/auth/me", headers=approver).status_code == 403
    assert client.get("/api/inventory/cards", headers=approver).status_code == 403
    assert client.delete(STOP, headers=approver).json() == {"stopped": True}
    assert client.delete(STOP, headers=approver).json() == {"stopped": False}
    assert see_as(client, approver, partner_id).status_code == 403
    assert client.get("/api/auth/me", headers=approver).json()["seen_by"] is None


def test_who_looks_is_out_after_their_own_last_day(client, approver):
    looker = add(client, "test-partner", Role.PARTNER)
    give(client, approver, looker, role="partner", added=["people"])
    partner = sign_in(client, "test-partner")
    helper_id = add(client, "test-helper", Role.HELPER)
    assert see_as(client, partner, helper_id).status_code == 200
    change(client.app, "test-partner", last_day=date(2020, 4, 30))
    assert client.get("/api/inventory/cards", headers=partner).status_code == 401
    assert client.delete(STOP, headers=partner).status_code == 401


@pytest.mark.parametrize("shut", [{"switched_off_at": utcnow()}, {"last_day": date(2020, 4, 30)}])
def test_a_save_that_waits_is_refused_when_its_login_is_shut_meanwhile(client, approver, monkeypatch, shut):
    def wait_for_turn(session):
        change(client.app, "test-approver", **shut)
        start_transaction(session)

    monkeypatch.setattr(deps, "start_transaction", wait_for_turn)
    assert client.put(HOME_LINKS, json=[], headers=approver).status_code == 401


def test_each_tab_only_goes_on_as_who_it_was_opened_by(client, approver):
    """The account check of #443: a tab from before "See as" does nothing until it is loaded again, and neither does one
    from while it lasted. Both can go back; a tab of somebody else can't."""

    def tab(account):
        return approver | {deps.ACCOUNT_HEADER: account}

    own = client.get("/api/auth/me", headers=approver).json()["account"]
    helper_id = add(client, "test-helper", Role.HELPER)
    stranger = f".{add(client, 'test-other', Role.HELPER)}"
    assert see_as(client, tab(own), helper_id).status_code == 200
    theirs = client.get("/api/auth/me", headers=approver).json()["account"]
    assert theirs == f".{helper_id}" != own
    assert client.get("/api/inventory/cards", headers=tab(own)).status_code == 412
    assert client.get("/api/inventory/cards", headers=tab(theirs)).status_code == 200
    assert client.delete(STOP, headers=tab(stranger)).status_code == 412
    assert client.get("/api/auth/me", headers=approver).json()["account"] == theirs

    assert client.delete(STOP, headers=tab(theirs)).status_code == 200
    assert client.put(HOME_LINKS, json=[], headers=tab(theirs)).status_code == 412
    assert client.put(HOME_LINKS, json=[], headers=tab(own)).status_code == 200
    assert see_as(client, tab(own), helper_id).status_code == 200
    assert client.delete(STOP, headers=tab(own)).status_code == 200


# What goes by whose login it is

OWNERS = "/api/performance/owners"
YEAR = {"date_from": "2026-01-01", "date_to": "2026-12-31"}


def an_owner(client, username, place):
    """A partner whose login is that of an owner, with a tax rate only they may see. Answers the user and the owner."""
    user_id = add(client, username, Role.PARTNER)
    with session_scope(client.app.state.session_factory) as session:
        owner = session.scalars(select(Owner).order_by(Owner.id)).all()[place]
        owner.user_id = user_id
        owner_id = owner.id
    rate = client.put(f"{OWNERS}/{owner_id}/tax-rate", json={"rate": 2400}, headers=sign_in(client, username))
    assert rate.status_code == 200, rate.text
    return user_id, owner_id


def owner_figures(client, headers, owner_id):
    """Every read of "What each owner gets": also one that is added later."""
    reads = [path for method, path in ROUTE_PERMISSIONS if method == "GET" and path.startswith(OWNERS)]
    assert len(reads) >= 4
    params = YEAR | {"amount_cents": 900}
    return {
        path: client.get(path.replace("{owner_id}", str(owner_id)), params=params, headers=headers) for path in reads
    }


def refused(answers):
    return all(each.status_code == 403 and "own login gets this" in each.json()["detail"] for each in answers.values())


def test_another_owners_tax_rate_stays_hidden(client, approver):
    user_id, owner_id = an_owner(client, "test-ann", 0)
    theirs = owner_figures(client, sign_in(client, "test-ann"), owner_id)
    assert {each.status_code for each in theirs.values()} == {200}
    assert 2400 in [each["tax_rate"] for each in theirs[OWNERS].json()["owners"]]

    see_as(client, approver, user_id)
    assert refused(owner_figures(client, approver, owner_id))
    client.delete(STOP, headers=approver)
    own = owner_figures(client, approver, owner_id)[OWNERS].json()["owners"]
    assert len(own) == 3 and 2400 not in [each["tax_rate"] for each in own]


def test_who_sees_only_their_own_figures_gets_no_other_owners(client, approver):
    looker_id, own_id = an_owner(client, "test-ann", 0)
    other_id, others_owner_id = an_owner(client, "test-bo", 1)
    give(client, approver, looker_id, role="partner", added=["people"])
    assert client.put(f"{OWNERS}/who-sees", json={"only_own": True}, headers=approver).status_code == 200
    looker = sign_in(client, "test-ann")
    assert [each["owner_id"] for each in client.get(OWNERS, params=YEAR, headers=looker).json()["owners"]] == [own_id]

    assert see_as(client, looker, other_id).status_code == 200
    assert refused(owner_figures(client, looker, others_owner_id))
    assert refused(owner_figures(client, looker, own_id))
    client.delete(STOP, headers=looker)
    assert [each["owner_id"] for each in client.get(OWNERS, params=YEAR, headers=looker).json()["owners"]] == [own_id]


def test_a_half_typed_purchase_stays_with_who_types_it(client, approver):
    partner_id = add(client, "test-partner", Role.PARTNER)
    see_as(client, approver, partner_id)
    assert refused({"": client.get("/api/purchase-draft", headers=approver)})


# Behind a front desk


def looking(app):
    with session_scope(app.state.session_factory) as session:
        return [each for each in session.scalars(select(AuthToken.seeing_as_id)) if each is not None]


def looked(app):
    with session_scope(app.state.session_factory) as session:
        return session.scalars(select(AuditLog.id).where(AuditLog.action == "user.see_as")).all()


def test_behind_a_front_desk_it_is_refused(two):  # noqa: F811
    """For an owner, also with another business's number for the person. They stay signed in as themselves."""
    sam, app = two.sign_in(SAM), two.server.apps[1]
    alex = add_at(app, "test-alex")
    before = sam.get("/api/auth/me").json()
    assert sam.get("/api/people").json()["can_see_as"] is False
    for person_id in (alex, 1, 99):
        answer = sam.post(f"/api/users/{person_id}/see-as")
        assert (answer.status_code, "on this server yet" in answer.json()["detail"]) == (400, True)
    assert sam.delete(STOP).status_code == 404  # the desk itself has no such thing
    assert sam.get("/api/auth/me").json() == before and before["seen_by"] is None
    assert not (looking(app) or looking(two.app) or looked(app))
    assert sam.put(HOME_LINKS, json=[]).status_code == 200


def test_a_session_from_before_the_front_desk_counts_for_nothing(two):  # noqa: F811
    """The books of a PC can come along with a session that was looking. The desk says who asks, not that."""
    app = two.server.apps[1]
    alex = add_at(app, "test-alex")
    with session_scope(app.state.session_factory) as session:
        session.add(AuthToken(token_hash="0" * 64, user_id=1, expires_at=utcnow(), seeing_as_id=alex))
    me = two.sign_in(SAM).get("/api/auth/me").json()
    assert (me["username"], me["seen_by"]) == ("sam", None)


def test_support_cannot_see_as_anyone(two, helper):  # noqa: F811
    sam, app = two.sign_in(SAM), two.server.apps[1]
    sam.post("/api/support")
    assert come_in(two, helper).status_code == 200
    before = helper.get("/api/auth/me").json()
    for person_id in (1, add_at(app, "test-alex"), -1):
        assert helper.post(f"/api/users/{person_id}/see-as").status_code == 403
    assert helper.delete(STOP).status_code == 404
    assert helper.get("/api/auth/me").json() == before and before["seen_by"] is None
    assert helper.put(HOME_LINKS, json=[]).status_code == 403
    assert not (looking(app) or looking(two.app) or looked(app))


def add_at(app, username):
    with session_scope(app.state.session_factory) as session:
        user = User(username=username, role=Role.HELPER)
        session.add(user)
        session.flush()
        return user.id
