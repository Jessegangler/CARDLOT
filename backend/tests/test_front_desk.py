"""The front desk of a server with several businesses (#443): making one, and passing requests on to the right one."""

from __future__ import annotations

import json
import sqlite3
from contextlib import closing

import httpx
import pytest
from fastapi.testclient import TestClient

from cardlot import server_updater
from cardlot.api import create_app
from cardlot.db import session_scope
from cardlot.front_desk.app import create_desk
from cardlot.front_desk.businesses import MAKING, OPEN, Businesses, DeskProblem, Owner
from cardlot.front_desk.server import FROM_DESK
from cardlot.front_desk.throw_away import throw_away
from cardlot.models import BusinessProfile, Role, User
from cardlot.services.auth import create_user
from cardlot.services.update_steps import UpdateFailed

SAM = Owner("sam", "TEST Sam")
VISITOR = "203.0.113.9"


class PretendServer:
    """``fails`` names the step that goes wrong."""

    def __init__(self, fails=""):
        self.fails, self.folders, self.running = fails, set(), set()

    def open(self, number):
        self.folders.add(number)
        self.running.add(number)
        self._maybe_fail("open")

    def close(self, number):
        self.running.discard(number)

    def first_owner(self, number, business_name, owner):
        self._maybe_fail("first owner")
        return f"TEST link for {owner.username} at {number}"

    def throw_away(self, number):
        self._maybe_fail("throw away")
        self.folders.discard(number)

    def answers(self, number):
        return number in self.running

    def _maybe_fail(self, step):
        if step in self.fails:
            raise DeskProblem(f"TEST {step} failed")


@pytest.fixture
def businesses(tmp_path):
    return Businesses(tmp_path)


def test_a_new_business_is_one_step(businesses):
    server = PretendServer()
    made, link = businesses.make(server, " TEST  Alpha Cards ", SAM)
    assert (made.number, made.name, link) == (1, "TEST Alpha Cards", "TEST link for sam at 1")
    assert businesses.open_ones() == [made] and server.running == {1}


@pytest.mark.parametrize("fails", ["open", "first owner"])
def test_one_that_stops_halfway_leaves_nothing_and_its_number_is_not_used_again(businesses, fails):
    server = PretendServer(fails)
    with pytest.raises(DeskProblem):
        businesses.make(server, "TEST Alpha", SAM)
    assert (businesses.all(), server.folders, server.running) == ([], set(), set())
    server.fails = ""
    assert businesses.make(server, "TEST Alpha", SAM)[0].number == 2


def test_what_could_not_be_deleted_then_goes_at_the_next_start(businesses):
    server = PretendServer("open, throw away")
    with pytest.raises(DeskProblem):
        businesses.make(server, "TEST Alpha", SAM)
    [left] = businesses.all()
    assert left.state == MAKING and businesses.open_ones() == []

    server.fails = ""
    kept, _ = businesses.make(server, "TEST Beta", SAM)
    businesses.clean_up(server)
    assert businesses.all() == [kept] and kept.state == OPEN and server.folders == {kept.number}


def test_one_cleaned_up_while_it_was_made_is_not_called_ready(businesses):
    server = PretendServer()

    def restarted_meanwhile(*_details):
        businesses.clean_up(server)
        return "TEST link"

    server.first_owner = restarted_meanwhile
    with pytest.raises(DeskProblem, match="started again"):
        businesses.make(server, "TEST Alpha", SAM)
    assert businesses.all() == []


# The first owner, at the business itself


@pytest.fixture
def business(tmp_path):
    folder = tmp_path / "data" / "1"
    folder.mkdir(parents=True)
    address = "https://cards.example.com"
    app = create_app(f"sqlite:///{folder / 'cardlot.db'}", folder / "files", address=address, business_id="1")
    yield app
    app.state.session_factory.kw["bind"].dispose()


FIRST_OWNER = {"business_name": "TEST Alpha", "username": "Sam", "display_name": "TEST Sam"}


def test_the_first_owner_picks_a_password_with_the_link(business):
    client = TestClient(business)
    assert client.post("/front-desk/first-owner", json=FIRST_OWNER).status_code == 403  # not from the desk
    answer = client.post("/front-desk/first-owner", json=FIRST_OWNER, headers={FROM_DESK: "yes"})
    address, token = answer.json()["link"].split("/#/new-password/")
    assert address == "https://cards.example.com"
    new = {"token": token, "new_password": "TEST password 12345"}
    assert client.post("/api/auth/new-password", json=new).status_code == 200
    sign_in = client.post("/api/auth/sign-in", json={"username": "sam", "password": new["new_password"]})
    assert (sign_in.json()["user"]["role"], sign_in.json()["user"]["account"]) == ("approver", "1.1")
    with session_scope(business.state.session_factory) as session:
        assert session.query(BusinessProfile).one().display_name == "TEST Alpha"

    again = client.post("/front-desk/first-owner", json=FIRST_OWNER, headers={FROM_DESK: "yes"})
    assert again.status_code == 400 and "has an owner already" in again.json()["detail"]


def test_on_a_pc_there_is_no_such_door(client):
    answer = client.post("/front-desk/first-owner", json=FIRST_OWNER, headers={FROM_DESK: "yes"})
    assert answer.status_code == 404


def test_only_a_business_where_nobody_came_in_can_be_thrown_away(business, tmp_path):
    data, keys = tmp_path / "data", tmp_path / "keys"
    (keys / "1").mkdir(parents=True)
    with session_scope(business.state.session_factory) as session:
        session.add(User(username="sam", password_hash="TEST hash"))
    with pytest.raises(SystemExit, match="in use"):
        throw_away(1, data, keys)
    assert (data / "1" / "cardlot.db").exists() and (keys / "1").exists()

    (data / "2").mkdir()
    (data / "2" / "cardlot.db").write_bytes(b"TEST: this can't be read as a database" * 50)
    with pytest.raises(SystemExit, match="in use"):
        throw_away(2, data, keys)

    with session_scope(business.state.session_factory) as session:
        session.query(User).update({"password_hash": ""})
    throw_away(1, data, keys)
    assert not (data / "1").exists() and not (keys / "1").exists() and (data / "2").exists()


# Passing requests on


@pytest.fixture
def desk(businesses, business):
    """The front desk with one business behind it, reached without a socket."""
    server = PretendServer()
    made, _ = businesses.make(server, "TEST Alpha", SAM)
    app = create_desk(businesses, server)
    app.state.desk.line_to(made)._transport = httpx.ASGITransport(business)
    return TestClient(app, client=(VISITOR, 50000))


def test_a_request_and_its_answer_come_through_as_they_are(desk, business):
    seen = []

    @business.middleware("http")
    async def look(request, call_next):
        seen.append((request.scope["raw_path"], request.scope["query_string"], dict(request.headers)))
        answer = await call_next(request)
        answer.headers.append("set-cookie", "test_one=1")
        answer.headers.append("set-cookie", "test_two=2")
        return answer

    made_up = {"X-Forwarded-For": "198.51.100.1", FROM_DESK: "yes", "X-Cardlot-Account": "1.1"}
    answer = desk.get("/api/health?q=a%2Fb", headers=made_up)

    assert answer.json()["status"] == "ok" and {"test_one", "test_two"} <= set(answer.cookies)
    [(path, query, headers)] = seen
    assert (path, query) == (b"/api/health", b"q=a%2Fb")
    assert headers["x-forwarded-for"] == VISITOR and FROM_DESK not in headers
    assert headers["x-cardlot-account"] == "1.1"
    wrong = desk.post("/api/auth/sign-in", json={"username": "sam", "password": "TEST wrong"})
    assert (wrong.status_code, wrong.json()["detail"]) == (401, "Wrong username or password.")


@pytest.mark.parametrize(
    "path",
    [
        "/front-desk/first-owner",
        "/openapi.json",
        "/api/%2e%2e/front-desk/first-owner",
        "/api/..%5cfront-desk",
        "/api/x%23/../y",
    ],
)
def test_nothing_but_the_api_can_be_reached_from_outside(desk, path):
    assert desk.post(path, json=FIRST_OWNER, headers={FROM_DESK: "yes"}).status_code == 404


def test_one_visitor_never_gets_the_sign_in_of_another(desk, business):
    with session_scope(business.state.session_factory) as session:
        create_user(session, "sam", "TEST password 12345", Role.APPROVER, leaked=lambda _password: False)
    signed_in = desk.post("/api/auth/sign-in", json={"username": "sam", "password": "TEST password 12345"})
    assert signed_in.status_code == 200 and desk.get("/api/auth/me").json()["username"] == "sam"

    stranger = TestClient(desk.app, client=("198.51.100.7", 50000))
    assert stranger.get("/api/auth/me").status_code == 401
    assert list(desk.app.state.desk._lines[1].cookies.jar) == []


def test_with_two_businesses_it_refuses_rather_than_guesses(desk, businesses):
    businesses.make(PretendServer(), "TEST Beta", SAM)
    assert desk.get("/api/health").status_code == 503


def test_its_health_is_that_of_every_business(businesses):
    server = PretendServer()
    client = TestClient(create_desk(businesses, server))
    for name in ("TEST Alpha", "TEST Beta"):
        businesses.make(server, name, SAM)
    assert client.get("/health").status_code == 200
    server.close(2)
    assert (client.get("/health").status_code, client.get("/health").json()["closed"]) == (503, [2])


# An update backs up and puts back every business


def test_an_update_goes_back_for_every_business_it_can(tmp_path, monkeypatch):
    for number in ("1", "2", "10"):
        (tmp_path / number).mkdir()
        with closing(sqlite3.connect(tmp_path / number / "cardlot.db")):
            pass
        (tmp_path / number / "cardlot.db").touch()
    (tmp_path / "3").mkdir()  # nothing in it yet
    assert server_updater.businesses_here(tmp_path) == ["1", "2", "10"]

    ran = []

    def pretend_run(command, _cwd):
        ran.append(command[1:])
        if command[1] == "1":
            raise UpdateFailed("TEST damaged")

    monkeypatch.setattr(server_updater, "run", pretend_run)
    backups = tmp_path / "backups.json"
    backups.write_text(json.dumps({"1": "/a.db", "2": "/b.db"}))
    with pytest.raises(UpdateFailed, match="Business 1: TEST damaged"):
        server_updater.OnlineServer().restore(backups)
    assert ran == [["1", "restore", "/a.db"], ["2", "restore", "/b.db"]]
