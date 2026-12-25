"""A New Purchase that is half typed (#518). Made-up cards and names only."""

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from conftest import TEST_PASSWORD, sign_in
from sqlalchemy import func, select

from cardlot.db import init_db, make_engine, make_session_factory, session_scope
from cardlot.models import Card, JournalEntry, PurchaseDraft, Role, User
from cardlot.services import purchase_drafts
from cardlot.services.auth import create_user

URL = "/api/purchase-draft"
FORM = "test-form-0001"
CARDS = [{"description": f"TEST card {n}", "price_cents": 1000} for n in range(50)]
PURCHASE = {
    "client_id": FORM,
    "entry_date": "2026-12-01",
    "reference": "Purchase from TEST vendor",
    "cards": CARDS,
    "cards_total_cents": 50_000,
    "payment": {"method": "bank"},
}


@pytest.fixture
def mine(client):
    with client.app.state.session_factory() as session:
        create_user(session, "test-partner", TEST_PASSWORD, Role.PARTNER)
        session.commit()
    return sign_in(client, "test-partner")


def count(client, table):
    with client.app.state.session_factory() as session:
        return session.scalar(select(func.count()).select_from(table))


def test_a_draft_comes_back_only_to_the_person_who_typed_it_and_books_nothing(client, mine):
    entries_before = count(client, JournalEntry)
    assert client.get(URL, headers=mine).json() is None
    kept = client.put(URL, json={"client_id": FORM, "content": {"cards": CARDS[:49]}}, headers=mine)
    assert kept.status_code == 200, kept.text

    found = client.get(URL, headers=mine).json()
    assert (found["client_id"], len(found["content"]["cards"]), found["entry_id"]) == (FORM, 49, None)
    assert (count(client, Card), count(client, JournalEntry)) == (0, entries_before)

    other = sign_in(client, "test-approver")
    assert client.get(URL, headers=other).json() is None
    client.delete(f"{URL}/{FORM}", headers=other)
    assert client.get(URL, headers=mine).json() is not None
    assert client.get(URL).status_code == 401


def test_a_second_form_does_not_overwrite_the_first(client, mine):
    client.put(URL, json={"client_id": FORM, "content": {"vendor": "TEST"}}, headers=mine)
    refused = client.put(URL, json={"client_id": "test-form-0002", "content": {}}, headers=mine)
    assert refused.status_code == 400 and "another unfinished purchase" in refused.json()["detail"]
    client.delete(f"{URL}/{FORM}", headers=mine)
    assert client.get(URL, headers=mine).json() is None


def test_a_resumed_purchase_is_booked_once_and_says_so_until_its_receipt_is_in(client, mine):
    client.put(URL, json={"client_id": FORM, "content": {"cards": CARDS}}, headers=mine)
    entries = [
        client.post("/api/bookkeeping/events/purchase", json=PURCHASE, headers=mine).json()["entry"]["id"]
        for _ in range(2)
    ]
    assert entries[0] == entries[1] and count(client, Card) == 50
    assert client.get(URL, headers=mine).json()["entry_id"] == entries[0]

    client.delete(f"{URL}/{FORM}", headers=mine)
    late = client.put(URL, json={"client_id": FORM, "content": {}}, headers=mine)
    assert late.status_code == 400
    assert client.get(URL, headers=mine).json() is None


def test_an_autosave_that_arrives_after_discard_does_not_bring_it_back(client, mine):
    body = {"client_id": FORM, "content": {"vendor": "TEST"}}
    client.put(URL, json=body, headers=mine)
    client.delete(f"{URL}/{FORM}", headers=mine)

    assert client.put(URL, json=body, headers=mine).status_code == 400
    assert client.get(URL, headers=mine).json() is None
    assert client.put(URL, json={**body, "client_id": "test-form-0002"}, headers=mine).status_code == 200


def test_a_saved_draft_still_says_so_after_its_entry_was_deleted(client, mine):
    client.put(URL, json={"client_id": FORM, "content": {"cards": CARDS}}, headers=mine)
    entry = client.post("/api/bookkeeping/events/purchase", json=PURCHASE, headers=mine).json()["entry"]
    deleted = client.delete(f"/api/bookkeeping/entries/{entry['id']}", headers=mine)
    assert deleted.status_code == 200, deleted.text

    found = client.get(URL, headers=mine).json()
    assert (found["was_saved"], found["entry_id"]) == (True, None)

    again = {"client_id": FORM, "content": {"cards": CARDS}}
    assert client.put(URL, json=again, headers=mine).status_code == 400  # an autosave from a form still open somewhere
    assert client.get(URL, headers=mine).json()["was_saved"] is True
    assert client.put(URL, json={**again, "enter_again": True}, headers=mine).status_code == 200
    assert client.get(URL, headers=mine).json()["was_saved"] is False


@pytest.mark.parametrize("had_an_earlier_form", [False, True])
def test_a_first_autosave_that_arrives_after_the_save_is_refused(client, mine, had_an_earlier_form):
    if had_an_earlier_form:  # its row is still there, empty
        client.put(URL, json={"client_id": "test-form-0000", "content": {"vendor": "TEST"}}, headers=mine)
        client.delete(f"{URL}/test-form-0000", headers=mine)
    client.post("/api/bookkeeping/events/purchase", json=PURCHASE, headers=mine)

    for enter_again in (False, True):
        body = {"client_id": FORM, "content": {"cards": CARDS}, "enter_again": enter_again}
        assert client.put(URL, json=body, headers=mine).status_code == 400
    assert client.get(URL, headers=mine).json() is None


def test_first_saves_at_the_same_moment_all_work(tmp_path):
    engine = make_engine(f"sqlite:///{tmp_path / 'books.db'}")
    init_db(engine)
    factory = make_session_factory(engine)
    with session_scope(factory) as session:
        session.add(User(username="test-partner", role=Role.PARTNER))
    together = Barrier(8)

    def save(number):
        with session_scope(factory) as session:
            user = session.scalars(select(User)).one()
            session.commit()
            together.wait()
            purchase_drafts.keep(session, user, FORM, {"number": number})

    with ThreadPoolExecutor(8) as pool:
        list(pool.map(save, range(8)))
    with session_scope(factory) as session:
        assert session.scalar(select(func.count()).select_from(PurchaseDraft)) == 1
    engine.dispose()
