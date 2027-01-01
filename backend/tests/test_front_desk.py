"""The front desk of a server with several businesses (#443): making one, signing in, and passing each request on to the
right one. The businesses here are real, but in this program instead of behind a socket."""

from __future__ import annotations

import sqlite3
import time
from argparse import Namespace
from contextlib import closing
from datetime import UTC, date, datetime, timedelta
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from cardlot.api import create_app
from cardlot.config import DeskSettings
from cardlot.db import session_scope
from cardlot.errors import BookkeepingError, NotFound
from cardlot.front_desk import accounts, keep_backed_up
from cardlot.front_desk.__main__ import run
from cardlot.front_desk.app import create_desk
from cardlot.front_desk.businesses import MAKING, OPEN, Business, Businesses, DeskProblem
from cardlot.front_desk.closing import delete_what_is_closed
from cardlot.front_desk.headers import FROM_DESK, PERSON
from cardlot.front_desk.new_business import NewBusiness, make
from cardlot.front_desk.throw_away import throw_away
from cardlot.front_desk.versions import Versions
from cardlot.models import (
    Account,
    AccountClosing,
    AccountKind,
    AuditLog,
    BankConnection,
    BusinessProfile,
    EbayConnection,
    Role,
    User,
)
from cardlot.plaid import PlaidError
from cardlot.services import desk_people, second_step
from cardlot.services.backups import BackupPlan, back_up
from cardlot.services.restore import restore

ADDRESS = "https://cards.example.com"
VISITOR = "203.0.113.9"
SAM, PAT, ALEX = "sam@example.com", "pat@example.com", "alex@example.com"
PASSWORD = "TEST password 12345"


class PretendServer:
    """``fails`` names the step that goes wrong."""

    def __init__(self, fails=""):
        self.fails, self.folders, self.running, self.asked = fails, set(), set(), []

    def open(self, number):
        self.folders.add(number)
        self.running.add(number)
        self._maybe_fail("open")

    def close(self, number):
        self.running.discard(number)

    def ask(self, number, what, details):
        self._maybe_fail(what)
        self.asked.append((number, what))
        return {}

    def throw_away(self, number):
        self._maybe_fail("throw away")
        self.folders.discard(number)

    def answers(self, number):
        return number in self.running

    def _maybe_fail(self, step):
        if step in self.fails:
            raise DeskProblem(f"TEST {step} failed")


class RealBusinesses(PretendServer):
    def __init__(self, folder):
        super().__init__()
        self.folder, self.apps, self.seen = folder, {}, []

    def open(self, number):
        super().open(number)
        if number not in self.apps:
            data = self.folder / str(number)
            data.mkdir(parents=True)
            url, files = f"sqlite:///{data / 'cardlot.db'}", data / "files"
            app = self.apps[number] = create_app(url, files, address=ADDRESS, business_id=str(number), online=True)

            @app.middleware("http")
            async def look(request, call_next):
                """Notes what this business gets to hear, and tries to sign the browser in itself."""
                address = request.scope["raw_path"] + b"?" + request.scope["query_string"]
                self.seen.append((address, dict(request.headers)))
                answer = await call_next(request)
                answer.headers.append("set-cookie", "cardlot_session=TEST-planted; Path=/api")
                return answer

    def ask(self, number, what, details):
        self._maybe_fail(what)
        answer = TestClient(self.apps[number]).post(f"/front-desk/{what}", json=details, headers={FROM_DESK: "yes"})
        if answer.is_success:
            return answer.json()
        raise (NotFound if answer.status_code == 404 else BookkeepingError)(answer.json()["detail"])


@pytest.fixture
def businesses(tmp_path):
    return Businesses(tmp_path)


def nobody(_business):
    """No first owner: these tests are about the business itself."""


def test_a_new_business_is_one_step(businesses):
    server = PretendServer()
    made = businesses.make(server, " TEST  Alpha Cards ", nobody)
    assert (made.number, made.name) == (1, "TEST Alpha Cards")
    assert businesses.open_ones() == [made] and server.running == {1}


@pytest.mark.parametrize("fails", ["open", "first owner"])
def test_one_that_stops_halfway_leaves_nothing_and_its_number_is_not_used_again(businesses, fails):
    server = PretendServer(fails)
    with pytest.raises(DeskProblem):
        businesses.make(server, "TEST Alpha", lambda _made: server._maybe_fail("first owner"))
    assert (businesses.all(), server.folders, server.running) == ([], set(), set())
    server.fails = ""
    assert businesses.make(server, "TEST Alpha", nobody).number == 2


def test_what_could_not_be_deleted_then_goes_at_the_next_start(businesses):
    server = PretendServer("open, throw away")
    with pytest.raises(DeskProblem):
        businesses.make(server, "TEST Alpha", nobody)
    [left] = businesses.all()
    assert left.state == MAKING and businesses.open_ones() == []

    server.fails = ""
    kept = businesses.make(server, "TEST Beta", nobody)
    businesses.clean_up(server)
    assert businesses.all() == [kept] and kept.state == OPEN and server.folders == {kept.number}


def test_one_cleaned_up_while_it_was_made_is_not_called_ready(businesses):
    server = PretendServer()
    with pytest.raises(DeskProblem, match="started again"):
        businesses.make(server, "TEST Alpha", lambda _made: businesses.clean_up(server))
    assert businesses.all() == []


# Signing in at the desk


class Desk:
    """A desk with real businesses behind it."""

    def __init__(self, folder):
        self.folder = folder / "desk"
        self.folder.mkdir()
        self.server = RealBusinesses(folder / "data")
        self.versions = Versions(folder / "versions")
        self.app = create_desk(
            self.folder, self.server, DeskSettings(ADDRESS, None), lambda _password: False, self.versions
        )
        self.session_factory = self.app.state.session_factory

    def make(self, name, email, username="sam"):
        """A business whose owner has a password and a second step."""
        state = self.app.state
        new = NewBusiness(name, email, username, f"TEST {username}")
        made = make(self.session_factory, state.businesses, self.server, new, ADDRESS, None)
        number = made.business.number
        state.desk.line_to(made.business)._transport = httpx.ASGITransport(self.server.apps[number])
        self.join(made.link, new=not self.knows(email))
        with session_scope(self.session_factory) as session:
            person = accounts.load(session, email)
            if not second_step.is_on(session, person):
                self._set_up_second_step(session, person)
        return number

    def knows(self, email):
        with session_scope(self.session_factory) as session:
            return accounts.find(session, email) is not None

    def join(self, link, new=True, password=PASSWORD, code=""):
        body = {"token": link.split("/#/invitation/")[1], "username": "", "password": password, "code": code}
        if not new and not code:
            body["code"] = self.codes[self.page(link)["email"]].pop()
        return self.browser().post("/api/auth/accept-invitation", json=body)

    def page(self, link):
        body = {"token": link.split("/#/invitation/")[1]}
        return self.browser().post("/api/auth/invitation", json=body).json()

    def _set_up_second_step(self, session, person):
        key = self.app.state.second_step_key
        secret = second_step.start(session, key, person).key
        code = second_step.code_at(secret, int(time.time()) // second_step.SECONDS - 1)
        self.codes = getattr(self, "codes", {}) | {person.email: second_step.confirm(session, key, person, code)}

    def browser(self, address=VISITOR):
        return TestClient(self.app, base_url=ADDRESS, client=(address, 50000))

    def sign_in(self, email, **more):
        browser = self.browser()
        code = self.codes[email].pop() if email in self.codes else ""
        body = {"username": email, "password": PASSWORD, "code": code} | more
        answer = browser.post("/api/auth/sign-in", json=body)
        assert answer.status_code == 200, answer.text
        browser.said = answer.json()
        return browser

    def invite(self, browser, email, role="partner"):
        body = {"name": f"TEST {email.split('@')[0]}", "email": email, "role": role}
        answer = browser.post("/api/people/invitations", json=body)
        assert answer.status_code == 201, answer.text
        return answer.json()["link"].split("/#/invitation/")[1]

    def users(self, number):
        with session_scope(self.server.apps[number].state.session_factory) as session:
            return {
                user.username: (user.email, user.role, bool(user.password_hash))
                for user in session.scalars(select(User))
            }

    def close(self):
        for app in (self.app, *self.server.apps.values()):
            app.state.session_factory.kw["bind"].dispose()


@pytest.fixture
def desk(tmp_path, monkeypatch):
    monkeypatch.setattr("cardlot.services.auth.PASSWORD_ITERATIONS", 1000)  # nobody guesses these, and it is faster
    made = Desk(tmp_path)
    yield made
    made.close()


@pytest.fixture
def two(desk):
    """Sam owns business 1, and Pat owns business 2."""
    assert (desk.make("TEST Alpha", SAM), desk.make("TEST Beta", PAT, "pat")) == (1, 2)
    return desk


def test_everyone_goes_straight_into_their_own_business(two):
    sam, pat = two.sign_in(SAM), two.sign_in(PAT)
    assert (sam.said["user"]["account"], pat.said["user"]["account"]) == ("1.1", "2.1")
    for browser, username, name in ((sam, "sam", "TEST Alpha"), (pat, "pat", "TEST Beta")):
        me = browser.get("/api/auth/me").json()
        assert (me["username"], me["role"], me["more_businesses"]) == (username, "approver", False)
        assert browser.get("/api/business").json()["display_name"] == name
        assert [each["name"] for each in browser.get("/api/businesses").json()["businesses"]] == [name]


def test_each_business_gets_the_screens_of_its_own_version(two):
    old, new = "a" * 40, "b" * 40
    for version in (old, new):
        page = two.versions.folder(version) / "frontend/dist/index.html"
        page.parent.mkdir(parents=True)
        page.write_text(f"<html><head></head>{version}</html>")
    two.versions.use_at_desk(old)
    two.versions.use(1, new)
    for browser, version in ((two.sign_in(SAM), new), (two.sign_in(PAT), old)):
        assert browser.get("/api/auth/me").headers["x-cardlot-version"] == version
        page = browser.get("/page")
        assert f'content="{version}"' in page.text and page.headers["cache-control"] == "no-cache"
    for made_up in ("", "../desk", "c" * 40):
        page = two.browser().get("/page", headers={"Cookie": f"cardlot_version={made_up}"})
        assert f'content="{old}"' in page.text


def test_nothing_a_browser_says_gets_it_into_another_business(two):
    sam = two.sign_in(SAM)
    assert sam.post("/api/businesses/enter", json={"number": 2}).status_code == 404
    with session_scope(two.server.apps[2].state.session_factory) as session:
        pats_key = session.scalar(select(User.desk_key))
    made_up = {PERSON: pats_key, FROM_DESK: "yes", "X-Forwarded-For": "198.51.100.1", "X-Cardlot-Business": "2"}
    assert sam.get("/api/auth/me", headers=made_up).json()["username"] == "sam"
    assert (
        sam.get("/api/business", headers=made_up | {"Host": "beta.example.com"}).json()["display_name"] == "TEST Alpha"
    )
    stranger = two.browser()
    assert stranger.get("/api/auth/me", headers=made_up).status_code == 401
    assert stranger.get("/api/business", headers=made_up).status_code == 401


def test_a_business_never_gets_what_signs_someone_in_and_cannot_sign_them_in(two):
    sam, seen = two.sign_in(SAM), two.server.seen
    seen.clear()
    answer = sam.get("/api/business", headers={"X-Cardlot-Account": "1.1"})
    [(_, headers)] = seen
    assert "cookie" not in headers and "authorization" not in headers and "set-cookie" not in answer.headers
    assert (headers["x-forwarded-for"], headers["x-cardlot-account"]) == (VISITOR, "1.1")
    program = two.browser()
    token = sam.cookies["cardlot_session"]
    assert program.get("/api/business", headers={"Authorization": f"Bearer {token}"}).status_code == 200
    assert "authorization" not in seen[-1][1]
    assert list(two.app.state.desk._lines[1].cookies.jar) == []


def test_someone_at_two_businesses_picks_one_and_can_switch(two):
    token = two.invite(two.sign_in(SAM), ALEX, "accountant")
    page = two.browser().post("/api/auth/invitation", json={"token": token}).json()
    assert (page["email"], page["role"], page["has_login"]) == (ALEX, "accountant", False)
    assert page["business"] == "TEST Alpha"
    accept = {"token": token, "username": "alex", "password": PASSWORD}
    assert two.browser().post("/api/auth/accept-invitation", json=accept).json()["username"] == ALEX
    assert two.browser().post("/api/auth/accept-invitation", json=accept).status_code == 400  # it works once

    token = two.invite(two.sign_in(PAT), ALEX, "partner")
    assert two.browser().post("/api/auth/invitation", json={"token": token}).json()["has_login"]
    accept = {"token": token, "username": "books", "password": "TEST not the password"}
    assert two.browser().post("/api/auth/accept-invitation", json=accept).status_code == 401
    accept["password"] = PASSWORD
    assert two.browser().post("/api/auth/accept-invitation", json=accept).status_code == 200
    assert two.users(1)["alex"] == (ALEX, Role.ACCOUNTANT, False) and two.users(2)["books"] == (
        ALEX,
        Role.PARTNER,
        False,
    )

    alex = two.sign_in(ALEX)
    assert (alex.said["user"], alex.said["pick_business"]) == (None, True)
    refused = alex.get("/api/auth/me")
    assert (refused.status_code, refused.json()["pick_business"]) == (403, True)
    assert [each["number"] for each in alex.get("/api/businesses").json()["businesses"]] == [1, 2]

    in_two = alex.post("/api/businesses/enter", json={"number": 2}).json()
    assert (in_two["user"]["role"], in_two["second_step_missing"]) == ("partner", True)
    in_one = alex.post("/api/businesses/enter", json={"number": 1}).json()
    assert (in_one["user"]["role"], in_one["second_step_missing"]) == ("accountant", True)
    me = alex.get("/api/auth/me").json()
    assert (me["username"], me["more_businesses"], me["second_step_missing"]) == ("alex", True, True)
    assert alex.get("/api/auth/second-step").json()["required"]

    # The tab that was still open at business 2 changes nothing at business 1, nor of the login they share.
    old_tab = {"X-Cardlot-Account": in_two["user"]["account"]}
    assert alex.patch("/api/users/me", json={"display_name": "TEST"}, headers=old_tab).status_code == 412
    assert alex.post("/api/auth/sign-out-others", headers=old_tab).status_code == 412


def test_someone_switched_off_is_out_at_that_business_only(two):
    sam, pat = two.sign_in(SAM), two.sign_in(PAT)
    for browser in (sam, pat):
        accept = {"token": two.invite(browser, ALEX, "partner"), "username": "alex", "password": PASSWORD}
        assert two.browser().post("/api/auth/accept-invitation", json=accept).status_code == 200
    alex = two.sign_in(ALEX)
    alex.post("/api/businesses/enter", json={"number": 1})
    assert alex.get("/api/auth/me").status_code == 200
    assert sam.post("/api/people/2/switch-off", json={}).status_code == 200
    assert alex.get("/api/auth/me").status_code == 401
    refused = alex.post("/api/businesses/enter", json={"number": 1})
    assert refused.status_code == 404 and "switched off" in refused.json()["detail"]
    assert alex.post("/api/businesses/enter", json={"number": 2}).status_code == 200
    assert alex.get("/api/auth/me").json()["username"] == "alex"


def test_an_invitation_that_is_refused_leaves_nothing_behind(two):
    token = two.invite(two.sign_in(SAM), ALEX)
    body = {"token": token, "username": "sam", "password": PASSWORD}
    refused = two.browser().post("/api/auth/accept-invitation", json=body)
    assert refused.status_code == 400 and "is taken" in refused.json()["detail"]
    with session_scope(two.session_factory) as session:
        assert accounts.find(session, ALEX) is None
    assert two.browser().post("/api/auth/accept-invitation", json=body | {"username": "alex"}).status_code == 200
    for made_up in ("2-" + token.split("-")[1], "9-aa", token.split("-")[1], "²-aa"):
        assert two.browser().post("/api/auth/invitation", json={"token": made_up}).status_code == 400


def test_an_owner_cannot_get_into_someones_login_by_inviting_them(two):
    """Sam sees the link while no email is set up, and Pat has a login already."""
    token = two.invite(two.sign_in(SAM), PAT)
    body = {"token": token, "username": "pat", "password": "TEST picked by Sam 1"}
    assert two.browser().post("/api/auth/accept-invitation", json=body).status_code == 401
    assert two.browser().post("/api/auth/accept-invitation", json=body | {"password": PASSWORD}).json()["code_needed"]
    assert "pat" not in two.users(1) and two.sign_in(PAT).said["user"]["account"] == "2.1"


def test_the_password_and_the_email_address_are_changed_at_the_desk(two):
    sam = two.sign_in(SAM)
    new = {"current_password": PASSWORD, "new_password": "TEST another password"}
    assert sam.post("/api/auth/change-password", json=new).status_code == 200
    wrong = two.browser().post("/api/auth/sign-in", json={"username": SAM, "password": PASSWORD})
    assert (wrong.status_code, wrong.json()["detail"]) == (401, "Wrong username or password.")
    saved = sam.put("/api/auth/email", json={"email": "", "current_password": new["new_password"]})
    assert saved.status_code == 400
    body = {"email": "Sam2@example.com", "current_password": new["new_password"]}
    assert sam.put("/api/auth/email", json=body).status_code == 200
    two.codes["sam2@example.com"] = two.codes[SAM]
    assert two.sign_in("sam2@example.com", password=new["new_password"]).said["user"]["username"] == "sam"
    assert two.users(1)["sam"][0] == "sam2@example.com"


def test_who_may_make_businesses_does_it_from_the_browser(two):
    body = {"name": "TEST Gamma", "owner_email": ALEX, "owner_username": "alex"}
    sam = two.sign_in(SAM)
    assert sam.post("/api/businesses", json=body).status_code == 403
    allowed = run(Namespace(command="may-make-businesses", email=SAM), two.session_factory, None, None, ADDRESS)
    assert allowed.startswith(SAM) and sam.get("/api/businesses").json()["may_make"]
    started = time.monotonic()
    made = sam.post("/api/businesses", json=body).json()
    assert made["business"] == {"number": 3, "name": "TEST Gamma"} and time.monotonic() - started < 30
    page = two.page(made["link"])
    assert (page["username"], page["business"], page["has_login"]) == ("alex", "TEST Gamma", False)
    assert two.join(made["link"]).json()["username"] == ALEX and two.join(made["link"]).status_code == 400
    assert two.sign_in(ALEX).said["user"]["account"] == "3.1"
    assert [each["number"] for each in sam.get("/api/businesses").json()["businesses"]] == [1]  # not Sam's

    # Pat has a login, and gets this one beside it with the same password.
    made = sam.post("/api/businesses", json=body | {"name": "TEST Delta", "owner_email": PAT}).json()
    assert two.sign_in(PAT).said["user"]["account"] == "2.1"  # not before the link is used
    assert two.join(made["link"], new=False).status_code == 200 and two.sign_in(PAT).said["pick_business"]


def test_having_the_new_owners_address_is_not_enough_to_get_their_business(two):
    """Nobody proves an address before they get a login, so someone else may have taken the owner's."""
    taken = {"email": ALEX, "current_password": PASSWORD}
    assert two.sign_in(SAM).put("/api/auth/email", json=taken).status_code == 200
    two.codes[ALEX] = two.codes[SAM]
    new = NewBusiness("TEST Gamma", ALEX, "alex")
    made = make(two.session_factory, two.app.state.businesses, two.server, new, ADDRESS, None)
    sam = two.sign_in(ALEX)
    assert sam.said["user"]["account"] == "1.1"
    assert sam.post("/api/businesses/enter", json={"number": 3}).status_code == 404
    assert two.join(made.link, new=False, password="TEST not Sam's").status_code == 401


def test_a_link_that_was_refused_can_be_used_again(two):
    args = Namespace(command="let-in", number=1, username="lou", email=ALEX)
    link = run(args, two.session_factory, two.app.state.businesses, two.server, ADDRESS).split()[-1]
    refused = two.join(link)
    assert refused.status_code == 404 and "no login lou" in refused.json()["detail"] and not two.knows(ALEX)
    with session_scope(two.server.apps[1].state.session_factory) as session:
        session.add(User(username="lou", role=Role.PARTNER, password_hash="TEST from the PC"))
    assert two.join(link).status_code == 200 and two.join(link).status_code == 400
    assert two.sign_in(ALEX).said["user"]["username"] == "lou"


def test_a_new_address_counts_once_the_link_sent_there_is_opened(two):
    sent = []
    two.app.state.mailer = SimpleNamespace(send_or_log=lambda to, _subject, text: sent.append((to, text)) or True)
    sam = two.sign_in(SAM)
    sent.clear()
    changed = {"email": "Sam2@example.com", "current_password": PASSWORD}
    assert sam.put("/api/auth/email", json=changed | {"current_password": "TEST wrong"}).status_code == 400
    assert sam.put("/api/auth/email", json=changed).json() == {"email": SAM, "sent_to": "sam2@example.com"}
    [(to, text)] = sent
    assert to == "sam2@example.com" and two.knows(SAM) and not two.knows(to)
    token = {"token": text.split("/#/new-email/")[1].split()[0]}
    assert two.browser().post("/api/auth/confirm-email", json=token).json() == {"email": to}
    assert two.knows(to) and not two.knows(SAM) and sent[1][0] == SAM  # the old address hears of it
    assert two.browser().post("/api/auth/confirm-email", json=token).status_code == 400


def test_a_restore_lets_nobody_back_in_who_was_switched_off_since(two, tmp_path):
    sam = two.sign_in(SAM)
    accept = {"token": two.invite(sam, ALEX), "username": "alex", "password": PASSWORD}
    assert two.browser().post("/api/auth/accept-invitation", json=accept).status_code == 200
    books = tmp_path / "data" / "1" / "cardlot.db"
    plan = BackupPlan(f"sqlite:///{books}", None, tmp_path / "backups")
    backup = back_up(plan).path
    assert sam.post("/api/people/2/switch-off", json={}).status_code == 200
    two.server.apps[1].state.session_factory.kw["bind"].dispose()
    restore(plan, backup)
    assert sam.get("/api/auth/me").json()["username"] == "sam"
    alex = two.sign_in(ALEX)
    assert alex.said["pick_business"] and alex.post("/api/businesses/enter", json={"number": 1}).status_code == 404


def test_a_last_day_counts_at_the_desk_and_after_a_restore(two, tmp_path):
    sam = two.sign_in(SAM)
    accept = {"token": two.invite(sam, ALEX, "accountant"), "username": "alex", "password": PASSWORD}
    assert two.browser().post("/api/auth/accept-invitation", json=accept).status_code == 200
    plan = BackupPlan(f"sqlite:///{tmp_path / 'data' / '1' / 'cardlot.db'}", None, tmp_path / "backups")
    backup = back_up(plan).path
    alex = two.sign_in(ALEX)
    assert alex.get("/api/auth/me").status_code == 200
    with session_scope(two.server.apps[1].state.session_factory) as session:
        session.scalars(select(User).where(User.username == "alex")).one().last_day = date(2020, 4, 30)

    def is_out():
        entered = alex.post("/api/businesses/enter", json={"number": 1})
        assert entered.status_code == 404 and "2020-04-30" in entered.json()["detail"]
        assert alex.get("/api/auth/me").status_code == 401

    is_out()
    two.server.apps[1].state.session_factory.kw["bind"].dispose()
    restore(plan, backup)
    is_out()


def test_after_a_restore_who_gets_in_never_comes_from_the_backup(session):
    """The backup is the books of a PC, or even of another business on this server."""
    names = ("test-approver", "test-partner", "test-accountant")
    people = {name: session.scalar(select(User).where(User.username == name)) for name in names}
    people["test-accountant"].desk_key = "TEST key of someone at another business"
    now = [
        desk_people.DeskKey("sam", "TEST owner", True),
        desk_people.DeskKey("test-partner", "TEST partner", False),
        desk_people.DeskKey("gone", "TEST gone", False),
    ]
    desk_people.keep_keys(session, now)
    session.flush()
    session.expire_all()
    keys = {name: person.desk_key for name, person in people.items()}
    assert keys == {"test-approver": "TEST owner", "test-partner": "TEST partner", "test-accountant": None}


def test_the_desk_backs_itself_up_without_the_key(two):
    copy = keep_backed_up.back_up(two.folder)
    with closing(sqlite3.connect(copy)) as books:
        assert books.execute("SELECT count(*) FROM memberships").fetchone() == (2,)
        assert books.execute("SELECT count(*) FROM businesses").fetchone() == (2,)
    assert keep_backed_up.back_up(two.folder) == copy and len(list(copy.parent.iterdir())) == 1


# The first owner, at the business itself


@pytest.fixture
def business(tmp_path):
    folder = tmp_path / "data" / "1"
    folder.mkdir(parents=True)
    app = create_app(f"sqlite:///{folder / 'cardlot.db'}", folder / "files", address=ADDRESS, business_id="1")
    yield app
    app.state.session_factory.kw["bind"].dispose()


FIRST_OWNER = {"business_name": "TEST Alpha", "username": "Sam", "display_name": "TEST Sam"}
LET_IN = {"username": "sam", "desk_key": "TEST key", "email": SAM}


def test_a_business_has_one_first_owner_and_believes_only_the_desk(business):
    client = TestClient(business)
    assert client.post("/front-desk/first-owner", json=FIRST_OWNER).status_code == 403  # not from the desk
    assert client.post("/front-desk/first-owner", json=FIRST_OWNER, headers={FROM_DESK: "yes"}).status_code == 200
    with session_scope(business.state.session_factory) as session:
        assert session.query(BusinessProfile).one().display_name == "TEST Alpha"
        assert session.query(User).one().username == "sam"
    assert client.get("/api/auth/me").status_code == 401
    assert client.post("/front-desk/let-in", json=LET_IN).status_code == 403
    assert client.post("/front-desk/let-in", json=LET_IN, headers={FROM_DESK: "yes"}).status_code == 200
    assert client.get("/api/auth/me", headers={PERSON: "TEST key"}).json()["role"] == "approver"
    assert client.get("/api/auth/me", headers={PERSON: "TEST other"}).status_code == 401

    again = client.post("/front-desk/first-owner", json=FIRST_OWNER, headers={FROM_DESK: "yes"})
    assert again.status_code == 400 and "has an owner already" in again.json()["detail"]


def test_a_malformed_request_is_answered_without_the_password(two):
    sent = {"username": SAM, "password": [PASSWORD]}
    at_desk = two.browser().post("/api/auth/sign-in", json=sent)
    from_desk = TestClient(two.server.apps[1]).post("/front-desk/let-in", json=[PASSWORD], headers={FROM_DESK: "yes"})
    assert [at_desk.status_code, from_desk.status_code] == [422, 422]
    assert PASSWORD not in at_desk.text + from_desk.text


def test_on_a_pc_there_is_no_such_door(client):
    answer = client.post("/front-desk/first-owner", json=FIRST_OWNER, headers={FROM_DESK: "yes"})
    assert answer.status_code == 404
    with session_scope(client.app.state.session_factory) as session:
        session.scalars(select(User)).first().desk_key = "TEST key"
    assert client.get("/api/auth/me", headers={PERSON: "TEST key"}).status_code == 401


def test_only_a_business_where_nobody_came_in_can_be_thrown_away(business, tmp_path):
    data, keys = tmp_path / "data", tmp_path / "keys"
    (keys / "1").mkdir(parents=True)
    desk = {FROM_DESK: "yes"}
    TestClient(business).post("/front-desk/first-owner", json=FIRST_OWNER, headers=desk)
    TestClient(business).post("/front-desk/let-in", json=LET_IN, headers=desk)
    entered = {"desk_key": "TEST key", "email": SAM}
    assert TestClient(business).post("/front-desk/enter", json=entered, headers=desk).status_code == 200
    with pytest.raises(SystemExit, match="in use"):
        throw_away(1, data, keys)
    assert (data / "1" / "cardlot.db").exists() and (keys / "1").exists()

    (data / "2").mkdir()
    (data / "2" / "cardlot.db").write_bytes(b"TEST: this can't be read as a database" * 50)
    with pytest.raises(SystemExit, match="in use"):
        throw_away(2, data, keys)

    with closing(sqlite3.connect(data / "1" / "cardlot.db")) as books, books:
        books.execute("DELETE FROM audit_log WHERE action = 'user.sign_in'")
    throw_away(1, data, keys)
    assert not (data / "1").exists() and not (keys / "1").exists() and (data / "2").exists()


# Closing an account

CLOSING = "/api/businesses/closing"


def in_30_days():
    return datetime.now(UTC).date() + timedelta(days=30)


def closed(desk, browser):
    answer = browser.post(CLOSING, json={"current_password": PASSWORD})
    assert answer.status_code == 200, answer.text
    return answer.json()


def everywhere(desk, *words):
    """Which of these words are still in a file of the desk, apart from its own backups."""
    desk.close()
    files = [path for path in desk.folder.rglob("*") if path.is_file() and "backups" not in path.parts]
    return [word for word in words if any(word.encode() in path.read_bytes() for path in files)]


def test_looking_around_never_touches_the_real_login_or_account(two):
    sam = two.sign_in(SAM)
    assert sam.post("/api/first-start/look-around").json() == {"ready": True}
    sam.headers["x-cardlot-look-around"] = "yes"
    assert sam.get("/api/business").json()["legal_name"] == "Corner Card Co."
    password = {"current_password": PASSWORD}
    for answer in (
        sam.post(CLOSING, json=password),
        sam.put("/api/auth/email", json=password | {"email": "other@example.com"}),
        sam.post("/api/auth/change-password", json=password | {"new_password": "TEST another password"}),
    ):
        assert (answer.status_code, "made up" in answer.json()["detail"]) == (400, True)
    del sam.headers["x-cardlot-look-around"]
    assert sam.get(CLOSING).json()["delete_on"] is None
    assert sam.get("/api/auth/email").json()["email"] == SAM


def test_an_owner_closes_the_account_and_can_still_read_for_30_days(two):
    sent = []
    two.app.state.mailer = SimpleNamespace(send_or_log=lambda *mail: sent.append(mail))
    with session_scope(two.server.apps[1].state.session_factory) as session:
        session.add(EbayConnection(environment="TEST", refresh_token_encrypted="TEST secret"))
    sam = two.sign_in(SAM)
    assert sam.get(CLOSING).json() == {"delete_on": None, "backups_gone_on": None}
    wrong = sam.post(CLOSING, json={"current_password": "TEST wrong"})
    assert wrong.status_code == 400 and sam.get(CLOSING).json()["delete_on"] is None

    day = in_30_days()
    assert closed(two, sam) == {
        "delete_on": day.isoformat(),
        "backups_gone_on": (day + timedelta(days=14)).isoformat(),
    }
    [(to, subject, text)] = [mail for mail in sent if "closes on" in mail[1]]
    assert to == SAM and str(day.year) in subject and "TEST sam closed the account of TEST Alpha" in text
    with session_scope(two.server.apps[1].state.session_factory) as session:
        assert session.scalars(select(EbayConnection)).all() == []

    assert sam.get("/api/people").status_code == 200
    refused = sam.put("/api/business", json={})
    assert refused.status_code == 403 and "This account closes on" in refused.json()["detail"]
    assert "This account closes" not in sam.post("/api/download-everything", json={}).text
    again = two.sign_in(SAM)  # they can come back in to look, or to keep it
    assert again.delete(CLOSING).json()["delete_on"] is None
    assert "This account closes" not in sam.put("/api/business", json={}).text
    assert (sent[-1][0], sent[-1][1]) == (SAM, "Your CARDLOT account stays")
    assert two.sign_in(PAT).get(CLOSING).json()["delete_on"] is None


def test_a_day_that_came_back_with_a_backup_never_shortens_the_30_days(two):
    """They closed it and kept it, and later restored a backup from in between."""
    sam = two.sign_in(SAM)
    with session_scope(two.server.apps[1].state.session_factory) as session:
        session.add(AccountClosing(delete_on=date(2026, 1, 1)))
    assert closed(two, sam)["delete_on"] == in_30_days().isoformat()
    assert closed(two, sam)["delete_on"] == in_30_days().isoformat()  # twice changes nothing
    with session_scope(two.server.apps[1].state.session_factory) as session:
        assert session.scalars(select(AccountClosing.delete_on)).all() == [in_30_days()]


def test_a_deletion_that_goes_wrong_keeps_no_other_business_closed(two, monkeypatch):
    opened = []

    def fail(*_):
        raise RuntimeError("TEST: the disk is full")

    monkeypatch.setattr("cardlot.front_desk.app.open_all", lambda _server, businesses: opened.extend(businesses) or [])
    monkeypatch.setattr("cardlot.front_desk.closing.delete_what_is_closed", fail)
    with pytest.raises(RuntimeError):
        two.app.state.desk.open_everything()
    assert [each.number for each in opened] == [1, 2]


def test_only_an_owner_closes_the_account(two):
    alex = two.browser()
    token = two.invite(two.sign_in(SAM), ALEX)
    alex.post("/api/auth/accept-invitation", json={"token": token, "username": "alex", "password": PASSWORD})
    alex = two.sign_in(ALEX)
    refused = alex.post(CLOSING, json={"current_password": PASSWORD})
    assert "Only an owner" in refused.json()["detail"] and two.app.state.businesses.all()[0].delete_on is None
    closed(two, two.sign_in(SAM))
    assert "Only an owner" in alex.delete(CLOSING).json()["detail"]
    assert two.app.state.businesses.all()[0].delete_on == in_30_days()


def test_a_bank_that_cannot_be_cut_off_now_stops_it(two, monkeypatch):
    app = two.server.apps[1]
    app.state.plaid = plaid = SimpleNamespace(environment="sandbox")
    with session_scope(app.state.session_factory) as session:
        bank = Account(name="TEST bank", kind=AccountKind.ASSET, xero_type="Bank")
        session.add(bank)
        session.flush()
        named = {"institution_name": "TEST bank", "access_token_encrypted": "TEST", "start_date": date(2026, 12, 1)}
        session.add(BankConnection(account_id=bank.id, environment="sandbox", **named))
    monkeypatch.setattr("cardlot.services.bank_connections._access_token", lambda *_: "TEST token")

    def fail(_token):
        raise PlaidError("TEST_DOWN", "TEST: Plaid is down")

    plaid.remove_item = fail
    sam = two.sign_in(SAM)
    refused = sam.post(CLOSING, json={"current_password": PASSWORD})
    assert "so the account stays open: TEST: Plaid is down" in refused.json()["detail"]
    assert sam.get(CLOSING).json()["delete_on"] is None
    ended = []
    plaid.remove_item = ended.append
    closed(two, sam)
    assert ended == ["TEST token"]
    with session_scope(app.state.session_factory) as session:
        assert session.scalars(select(BankConnection)).all() == []


def test_after_the_30_days_nothing_of_it_is_left_but_that_it_was_closed(two, monkeypatch):
    state, server = two.app.state, two.server
    token = two.invite(two.sign_in(PAT), SAM)  # Sam works at the other one too
    two.browser().post(
        "/api/auth/accept-invitation",
        json={"token": token, "username": "sam", "password": PASSWORD, "code": two.codes[SAM].pop()},
    )
    left = (state.businesses, server, state.session_factory)
    pat = two.sign_in(PAT)
    closed(two, pat)
    delete_what_is_closed(*left)
    assert len(state.businesses.all()) == 2  # not a day too soon

    class Later(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime.now(tz) + timedelta(days=30)

    monkeypatch.setattr("cardlot.front_desk.closing.datetime", Later)
    server.fails = "throw away"
    delete_what_is_closed(*left)
    assert len(state.businesses.all()) == 2  # the next look tries again
    server.fails = ""
    delete_what_is_closed(*left)

    assert [each.number for each in state.businesses.all()] == [1] and server.folders == {1}
    assert two.sign_in(SAM).get(CLOSING).status_code == 200
    with session_scope(state.session_factory) as session:
        kept = select(AuditLog).where(AuditLog.object_type == "business", AuditLog.object_id == "2")
        logged = [(row.action, row.username) for row in session.scalars(kept.order_by(AuditLog.id))]
    assert logged == [("business.close", "an owner"), ("business.delete", "system")]
    assert everywhere(two, PAT, "TEST pat", "TEST Beta", SAM) == [SAM]


def test_the_server_deletes_a_closed_business_only_from_that_day(business, tmp_path):
    data, keys = tmp_path / "data", tmp_path / "keys"
    desk = {FROM_DESK: "yes"}
    for step, body in (
        ("first-owner", FIRST_OWNER),
        ("let-in", LET_IN),
        ("enter", {"desk_key": "TEST key", "email": SAM}),
        ("close-account", {"desk_key": "TEST key"}),
    ):
        assert TestClient(business).post(f"/front-desk/{step}", json=body, headers=desk).status_code == 200
    with pytest.raises(SystemExit, match="in use"):
        throw_away(1, data, keys)
    with closing(sqlite3.connect(data / "1" / "cardlot.db")) as books, books:
        books.execute("UPDATE account_closing SET delete_on = ?", (datetime.now(UTC).date().isoformat(),))
    throw_away(1, data, keys)
    assert not (data / "1").exists()


def test_a_list_from_before_accounts_could_be_closed_still_works(tmp_path):
    with closing(sqlite3.connect(tmp_path / "front-desk.db")) as old, old:
        old.execute("CREATE TABLE businesses (number INTEGER PRIMARY KEY, name TEXT, state TEXT, made_at TEXT)")
        old.execute("INSERT INTO businesses VALUES (1, 'TEST Alpha', 'open', '')")
    businesses = Businesses(tmp_path)
    assert businesses.open_ones() == [Business(1, "TEST Alpha", OPEN)]
    businesses.close_account(1, date(2026, 12, 31))
    assert businesses.all()[0].delete_on == date(2026, 12, 31)


# Passing requests on


def test_a_request_and_its_answer_come_through_as_they_are(two):
    sam, seen = two.sign_in(SAM), two.server.seen
    seen.clear()
    assert sam.get("/api/search?q=a%2Fb").status_code == 200
    assert [address for address, _ in seen] == [b"/api/search?q=a%2Fb"]
    missing = sam.get("/api/inventory/cards/999")
    assert missing.status_code == 404 and missing.json()["detail"]


@pytest.mark.parametrize(
    "path",
    [
        "/front-desk/first-owner",
        "/openapi.json",
        "/api/%2e%2e/front-desk/first-owner",
        "/api/..%5cfront-desk",
        "/api/x%23/../y",
        "/api/auth/unknown",
    ],
)
def test_nothing_but_the_api_can_be_reached_from_outside(two, path):
    assert two.sign_in(SAM).post(path, json=FIRST_OWNER, headers={FROM_DESK: "yes"}).status_code == 404


def test_without_signing_in_only_these_can_be_read(two):
    stranger = two.browser()
    assert stranger.get("/api/health").json()["sign_in_by_email"] and stranger.get("/api/papers").status_code == 200
    for path in ("/api/business", "/api/papers/to-agree", "/api/businesses", "/api/version"):
        assert stranger.get(path).status_code == 401, path


def test_its_health_is_that_of_every_business(two):
    client = two.browser()
    assert client.get("/health").status_code == 200
    two.server.close(2)
    assert (client.get("/health").status_code, client.get("/health").json()["closed"]) == (503, [2])
