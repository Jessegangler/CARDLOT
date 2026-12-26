"""What a renewal cost, on its way into the books (issue 234, part 3). Every paper and payment here is made up."""

from datetime import date, timedelta

import pytest
from conftest import TEST_PASSWORD, sign_in
from sqlalchemy import select

from cardlot.db import session_scope
from cardlot.models import Account, JournalEntry, JournalLine, Notification, Receipt, Role, User
from cardlot.services import business, feeds, ledger, renewal_costs
from cardlot.services.auth import create_user

PDF = b"%PDF-1.4\n% TEST paper\n"
TODAY = date(2026, 12, 20)
HEADER = '"Date","Description","Comments","Check Number","Amount","Balance"'
LINES = "/api/bookkeeping/feed-lines"


@pytest.fixture(autouse=True)
def today(monkeypatch):
    monkeypatch.setattr(business, "today", lambda *_: TODAY)


@pytest.fixture
def approver(client):
    with session_scope(client.app.state.session_factory) as session:
        create_user(session, "test-jesse", TEST_PASSWORD, Role.APPROVER)
        create_user(session, "test-partner", TEST_PASSWORD, Role.PARTNER)
    return sign_in(client, "test-jesse")


@pytest.fixture
def partner(client, approver):
    return sign_in(client, "test-partner")


def license_account(client, headers):
    return client.get("/api/documents/cost-accounts", headers=headers).json()[0]["id"]


def renewed(client, headers, cost_cents=5000, account_id=None, name="TEST license.pdf", data=PDF, folder=None):
    form = {"folder": folder or "Tax and licenses", "expires_on": "2026-12-31", "renews_every_months": 12}
    old = client.post("/api/documents", files={"file": (name, data)}, data=form, headers=headers).json()
    form = {"expires_on": "2027-12-31", "cost_cents": cost_cents}
    if account_id:
        form["cost_account_id"] = account_id
    answer = client.post(f"/api/documents/{old['id']}/renew", files={"file": (name, data)}, data=form, headers=headers)
    assert answer.status_code == 201, answer.text
    return answer.json()


def bank(client, *rows):
    text = "\n".join([HEADER, *(f'"{day}","{words}","","","{amount}",""' for day, words, amount in rows)]) + "\n"
    with session_scope(client.app.state.session_factory) as session:
        user = session.scalar(select(User).where(User.username == "test-jesse"))
        return [line.id for line in feeds.import_bank_file(session, user, text).added]


def suggestions(client, headers):
    lines = client.get(LINES, headers=headers).json()
    return {line["description"]: line["suggestion"] for line in lines}


def paper(client, headers, document_id):
    listed = client.get("/api/documents", headers=headers).json()["documents"]
    return next(each for each in listed if each["id"] == document_id)


def booked(client):
    with session_scope(client.app.state.session_factory) as session:
        return len(session.scalars(select(JournalEntry)).all())


def test_a_renewal_is_suggested_booked_on_the_click_and_has_its_paper(client, approver):
    account = license_account(client, approver)
    document = renewed(client, approver, account_id=account)
    assert document["cost_state"] == "waiting"
    [line_id] = bank(client, ("12/22/2026", "STATE OF TEST", "-$50.00"))

    suggestion = suggestions(client, approver)["STATE OF TEST"]
    assert suggestion["kind"] == "renewal"
    assert (suggestion["label"], suggestion["account_id"]) == ("TEST license 2027", account)
    assert suggestion["document_id"] == document["id"]
    assert booked(client) == 0  # looking books nothing

    coded = {"account_id": account, "description": suggestion["label"], "document_id": document["id"]}
    entry = client.post(f"{LINES}/{line_id}/create", json=coded, headers=approver)
    assert entry.status_code == 200, entry.text
    with session_scope(client.app.state.session_factory) as session:
        cost = session.scalar(select(JournalLine).where(JournalLine.account_id == account))
        assert (cost.debit_cents, cost.entry_id) == (5000, entry.json()["id"])
        [receipt] = session.scalars(select(Receipt)).all()
        assert (receipt.entry_id, receipt.file_name) == (cost.entry_id, "TEST license.pdf")
    assert paper(client, approver, document["id"])["cost_state"] == "booked"

    # The next line of $50 is something else, and the same paper can't be booked twice.
    [second] = bank(client, ("12/23/2026", "TEST LUNCH", "-$50.00"))
    assert suggestions(client, approver)["TEST LUNCH"] is None
    again = client.post(f"{LINES}/{second}/create", json=coded, headers=approver)
    assert again.status_code == 400
    assert booked(client) == 1


def test_a_free_renewal_books_nothing(client, approver):
    document = renewed(client, approver, cost_cents=0)
    bank(client, ("12/22/2026", "TEST NOTHING", "-$1.00"))
    assert document["cost_state"] == ""
    assert suggestions(client, approver)["TEST NOTHING"] is None
    with session_scope(client.app.state.session_factory) as session:
        assert renewal_costs.ask_about_unpaid(session, TODAY + timedelta(days=90)) == 0


@pytest.mark.parametrize(
    ("day", "amount", "fits"),
    [
        ("12/22/2026", "-$54.90", True),  # with a card fee on top
        ("12/22/2026", "-$55.10", False),
        ("12/22/2026", "$50.00", False),  # money in
        ("11/25/2026", "-$50.00", True),  # paid before the new paper came
        ("11/01/2026", "-$50.00", False),
        ("03/15/2027", "-$50.00", False),
    ],
)
def test_about_the_right_amount_near_the_day_it_was_renewed(client, approver, day, amount, fits):
    renewed(client, approver)
    bank(client, (day, "TEST LINE", amount))
    assert (suggestions(client, approver)["TEST LINE"] is not None) == fits


def test_the_account_is_never_guessed_and_then_remembered(client, approver):
    document = renewed(client, approver)
    [line_id] = bank(client, ("12/22/2026", "STATE OF TEST", "-$50.00"))
    assert suggestions(client, approver)["STATE OF TEST"]["account_id"] is None
    account = license_account(client, approver)
    coded = {"account_id": account, "description": "TEST license 2027", "document_id": document["id"]}
    client.post(f"{LINES}/{line_id}/create", json=coded, headers=approver)
    assert paper(client, approver, document["id"])["cost_account_id"] == account

    form = {"expires_on": "2028-12-31", "cost_cents": 5000}
    files = {"file": ("TEST license.pdf", PDF)}
    following = client.post(f"/api/documents/{document['id']}/renew", files=files, data=form, headers=approver).json()
    assert (following["cost_account_id"], following["cost_state"]) == (account, "waiting")


def test_only_an_account_from_the_list(client, approver):
    with session_scope(client.app.state.session_factory) as session:
        bank_account = session.scalar(select(Account.id).where(Account.name == "JLJCARDLOT LLC"))
    body = {"expires_on": "2027-12-31", "cost_account_id": bank_account}
    document = renewed(client, approver)
    answer = client.put(f"/api/documents/{document['id']}/expiry", json=body, headers=approver)
    assert answer.status_code == 400
    assert "Pick one of the accounts" in answer.json()["detail"]


def test_the_nearest_amount_gets_the_line(client, approver):
    renewed(client, approver, cost_cents=5200, name="TEST permit.pdf")
    renewed(client, approver, cost_cents=5000, name="TEST license.pdf")
    bank(client, ("12/22/2026", "STATE OF TEST", "-$50.00"))
    assert suggestions(client, approver)["STATE OF TEST"]["label"] == "TEST license 2027"


def test_paid_from_an_owners_pocket_counts_once(client, approver, partner):
    document = renewed(client, partner)
    expense = {
        "entry_date": "2026-12-20",
        "reference": "Expense: TEST state",
        "category": "unknown",
        "amount_cents": 5000,
        "payment": {"method": "partner_personal", "partner": "jesse", "personal_choice": "pay_back"},
    }
    entry_id = client.post("/api/bookkeeping/events/expense", json=expense, headers=partner).json()["entry"]["id"]
    cost = f"/api/documents/{document['id']}/cost"
    paid = client.put(cost, json={"entry_id": entry_id}, headers=partner)
    assert paid.json()["cost_state"] == "booked", paid.text
    bank(client, ("12/22/2026", "STATE OF TEST", "-$50.00"))
    assert suggestions(client, approver)["STATE OF TEST"] is None
    with session_scope(client.app.state.session_factory) as session:
        assert session.scalar(select(Receipt.entry_id)) == entry_id

    # One expense pays for one paper.
    other = renewed(client, partner, name="TEST permit.pdf")
    assert (
        client.put(f"/api/documents/{other['id']}/cost", json={"entry_id": entry_id}, headers=partner).status_code
        == 400
    )


def test_a_deleted_draft_never_counts_as_the_payment(client, approver):
    """In books from before this column SQLite doesn't clear it by itself, as with its foreign keys off."""
    document = renewed(client, approver)
    line = {"entry_date": "2026-12-20", "reference": "TEST", "category": "unknown", "amount_cents": 5000}
    expense = line | {"payment": {"method": "bank"}}
    log = "/api/bookkeeping/events/expense"
    entry_id = client.post(log, json=expense, headers=approver).json()["entry"]["id"]
    client.put(f"/api/documents/{document['id']}/cost", json={"entry_id": entry_id}, headers=approver)
    assert paper(client, approver, document["id"])["cost_state"] == "booked"
    with client.app.state.session_factory() as session:
        connection = session.connection().connection.driver_connection
        connection.rollback()
        connection.execute("PRAGMA foreign_keys=OFF")
        user = session.scalar(select(User).where(User.username == "test-jesse"))
        ledger.delete_draft(session, user, session.get(JournalEntry, entry_id))
        session.commit()
        connection.execute("PRAGMA foreign_keys=ON")
    assert client.post(log, json=expense, headers=approver).json()["entry"]["id"] == entry_id  # the number again
    assert paper(client, approver, document["id"])["cost_state"] == "waiting"


def test_paid_another_way_can_be_taken_back(client, approver):
    cost = f"/api/documents/{renewed(client, approver)['id']}/cost"
    bank(client, ("12/22/2026", "STATE OF TEST", "-$50.00"))
    assert client.put(cost, json={}, headers=approver).json()["cost_state"] == "paid_another_way"
    assert suggestions(client, approver)["STATE OF TEST"] is None
    assert client.put(cost, json={"paid_another_way": False}, headers=approver).json()["cost_state"] == "waiting"
    assert suggestions(client, approver)["STATE OF TEST"] is not None


def test_one_notice_after_30_days_without_a_payment(client, approver):
    renewed(client, approver)
    renewed(client, approver, cost_cents=9000, name="TEST permit.pdf")
    bank(client, ("12/22/2026", "TEST PERMIT", "-$90.00"))  # found: it only waits for its OK
    with session_scope(client.app.state.session_factory) as session:
        asked = [renewal_costs.ask_about_unpaid(session, TODAY + timedelta(days=each)) for each in range(28, 60)]
        assert (sum(asked), asked[2]) == (1, 1)
        [title] = session.scalars(select(Notification.title).where(Notification.kind == "paper_expires"))
        assert title == "Was TEST license.pdf paid another way?"


def test_a_reversed_booking_waits_again(client, approver):
    document = renewed(client, approver)
    account = license_account(client, approver)
    [line_id] = bank(client, ("12/22/2026", "STATE OF TEST", "-$50.00"))
    coded = {"account_id": account, "description": "TEST license 2027", "document_id": document["id"]}
    entry_id = client.post(f"{LINES}/{line_id}/create", json=coded, headers=approver).json()["id"]
    with session_scope(client.app.state.session_factory) as session:
        user = session.scalar(select(User).where(User.username == "test-jesse"))
        ledger.reverse_entry(session, user, session.get(JournalEntry, entry_id), date(2026, 12, 23))
    assert paper(client, approver, document["id"])["cost_state"] == "waiting"


def test_a_word_file_is_booked_without_a_receipt(client, approver):
    old_word_file = bytes.fromhex("d0cf11e0a1b11ae1") + b"TEST"
    document = renewed(client, approver, name="TEST license.doc", data=old_word_file)
    [line_id] = bank(client, ("12/22/2026", "STATE OF TEST", "-$50.00"))
    account = license_account(client, approver)
    coded = {"account_id": account, "description": "TEST license 2027", "document_id": document["id"]}
    assert client.post(f"{LINES}/{line_id}/create", json=coded, headers=approver).status_code == 200
    with session_scope(client.app.state.session_factory) as session:
        assert session.scalars(select(Receipt)).all() == []


def test_the_accountant_sees_no_paper_from_another_folder(client, approver):
    renewed(client, approver, folder="Insurance")
    bank(client, ("12/22/2026", "TEST INSURER", "-$50.00"))
    assert suggestions(client, approver)["TEST INSURER"]["label"] == "TEST license 2027"
    assert suggestions(client, sign_in(client, "test-accountant"))["TEST INSURER"] is None
