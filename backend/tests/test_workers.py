"""Workers, and what contractors were paid (#434). All names and amounts are made up."""

import csv
import io
import zipfile
from datetime import date

import pytest
from conftest import BANK, account_id, get_user, lines_by_account, sign_in
from sqlalchemy import select

from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import Account, JournalEntry, WorkerKind, WorkerPayment
from cardlot.services import business, workers, year_end
from cardlot.services.accounts import PaymentMethod
from cardlot.services.ledger import reverse_entry
from cardlot.services.workers import Details

DAY = date(2026, 5, 4)


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


@pytest.fixture
def contractor(session, approver):
    return workers.add(session, approver, Details("TEST Moss", WorkerKind.CONTRACTOR))


def pay(session, user, worker, cents, method=PaymentMethod.BANK, day=DAY, **more):
    more = {"what_for": "TEST photos", "post_now": True} | more
    return workers.pay(session, user, worker.id, paid_on=day, amount_cents=cents, payment_method=method, **more)


def in_year(session, worker, year=2026):
    return next(each for each in workers.paid_in(session, year) if each.worker is worker)


def rows_of(session, year=2026):
    return {row[0]: row[1:] for row in workers.contractor_list(session, year)[1:]}


def test_a_payment_is_booked_as_paid_help(session, approver, contractor):
    payment = pay(session, approver, contractor, 45_000)
    assert lines_by_account(payment.entry) == {"6090": 45_000, BANK: -45_000}
    assert payment.entry.reference == "Contractor: TEST Moss"


def test_1900_is_not_on_the_list_and_2100_is_and_paypal_is_left_out(session, approver, contractor):
    other = workers.add(session, approver, Details("TEST Fern", WorkerKind.CONTRACTOR, w9_on=date(2026, 1, 9)))
    pay(session, approver, contractor, 190_000)
    pay(session, approver, contractor, 80_000, PaymentMethod.PAYPAL)
    pay(session, approver, other, 210_000, PaymentMethod.ZELLE)
    found = rows_of(session)
    assert found["TEST Moss"] == ["2,700.00", "800.00", "1,900.00", "No", "Missing"]
    assert found["TEST Fern"] == ["2,100.00", "0.00", "2,100.00", "Yes", "2026-01-09"]
    assert found["Total"] == ["4,800.00", "800.00", "4,000.00", "", ""]


def test_the_limit_goes_by_the_year_and_later_ones_say_to_check(session, approver, contractor):
    assert [workers.limit_cents(year) for year in (2019, 2025, 2026, 2030)] == [60_000, 60_000, 200_000, 200_000]
    pay(session, approver, contractor, 200_000, day=date(2027, 1, 2))
    assert rows_of(session, 2027)["TEST Moss"][3] == "Yes"  # exactly the limit is on it
    assert any("Check irs.gov" in row[0] for row in workers.contractor_list(session, 2027))
    assert workers.contractor_list(session, 2026) is None


def test_a_credit_card_counts_as_reported_by_others_unless_somebody_says_otherwise(session, approver, contractor):
    card = Account(name="TEST Card", kind="LIABILITY", xero_type="Credit Card")
    session.add(card)
    session.flush()
    method = PaymentMethod(f"account:{card.id}")
    assert pay(session, approver, contractor, 100, method).reported_by_others
    assert not pay(session, approver, contractor, 100, PaymentMethod.VENMO, reported_by_others=False).reported_by_others


def test_only_what_stands_in_the_books_counts(session, approver, contractor):
    pay(session, approver, contractor, 1_000, post_now=False)
    reversed_one = pay(session, approver, contractor, 2_000)
    pay(session, approver, contractor, 4_000)
    undone = pay(session, approver, contractor, 8_000)
    reverse_entry(session, approver, reversed_one.entry, DAY)
    workers.undo_payment(session, approver, undone.id)
    theirs = in_year(session, contractor)
    assert (theirs.total_cents, len(theirs.payments)) == (4_000, 2)
    booked = session.scalar(select(Account).where(Account.id == account_id(session, "6090")))
    lines = [line for entry in session.scalars(select(JournalEntry)) for line in entry.lines]
    left = sum(line.debit_cents - line.credit_cents for line in lines if line.account_id == booked.id)
    assert left == 5_000  # the draft and the one that stands


def test_what_was_paid_before_counts_in_its_own_year_only(session, approver, contractor):
    before = Details("TEST Moss", WorkerKind.CONTRACTOR, earlier_year=2026, earlier_cents=180_000)
    workers.change(session, approver, contractor.id, before)
    pay(session, approver, contractor, 45_000)
    assert rows_of(session)["TEST Moss"][2:4] == ["2,250.00", "Yes"]
    assert in_year(session, contractor, 2025).total_cents == 0
    with pytest.raises(BookkeepingError, match="both the year and the amount"):
        workers.change(session, approver, contractor.id, Details("X", WorkerKind.CONTRACTOR, earlier_cents=5))


def test_an_employee_is_not_paid_here_and_only_who_keeps_the_books_pays(session, approver, contractor):
    pine = workers.add(session, approver, Details("TEST Pine", WorkerKind.EMPLOYEE, w9_on=DAY))
    assert pine.w9_on is None
    with pytest.raises(BookkeepingError, match="payroll"):
        pay(session, approver, pine, 100)
    with pytest.raises(PermissionDenied):
        pay(session, get_user(session, "test-partner"), contractor, 100)


def test_the_list_itself(session, approver, contractor):
    with pytest.raises(BookkeepingError, match="on the list already"):
        workers.add(session, approver, Details(" test  moss ", WorkerKind.EMPLOYEE))
    with pytest.raises(BookkeepingError, match="last day"):
        dates = {"started_on": DAY, "ended_on": date(2026, 1, 1)}
        workers.add(session, approver, Details("TEST Ash", WorkerKind.EMPLOYEE, **dates))
    login = Details("TEST Moss", WorkerKind.CONTRACTOR, user_id=approver.id)
    workers.change(session, approver, contractor.id, login)
    with pytest.raises(BookkeepingError, match="another worker's"):
        workers.add(session, approver, Details("TEST Ash", WorkerKind.EMPLOYEE, user_id=approver.id))
    pay(session, approver, contractor, 100)
    with pytest.raises(BookkeepingError, match="last day instead"):
        workers.remove(session, approver, contractor.id)
    with pytest.raises(BookkeepingError, match="has payments as a contractor"):
        workers.change(session, approver, contractor.id, Details("TEST Moss", WorkerKind.EMPLOYEE))
    ash = workers.add(session, approver, Details("TEST Ash", WorkerKind.EMPLOYEE))
    workers.remove(session, approver, ash.id)
    assert workers.all_workers(session) == [contractor]


def test_the_package_has_the_list_by_calendar_year(session, approver, contractor, monkeypatch):
    def package():
        return zipfile.ZipFile(io.BytesIO(year_end.year_end_package(session, 2026, None)))

    assert "contractors.csv" not in package().namelist()
    pay(session, approver, contractor, 210_000)
    pay(session, approver, contractor, 1_000, day=date(2027, 2, 1))
    made = package()
    [_, first, *_] = csv.reader(io.StringIO(made.read("contractors.csv").decode("utf-8-sig")))
    assert first[:2] == ["TEST Moss", "2,100.00"]
    assert "contractors.csv" in made.read("READ-ME-FIRST.txt").decode("utf-8-sig")
    # A business year from July 2026 to June 2027 has December 2026 in it.
    monkeypatch.setattr(business, "year_bounds", lambda *_: (date(2026, 7, 1), date(2027, 6, 30)))
    assert b"2,100.00" in package().read("contractors.csv")


def test_over_the_api(client):
    owner = sign_in(client, "test-approver")
    added = client.post("/api/workers", headers=owner, json={"name": "TEST Moss", "kind": "contractor"}).json()
    body = {"paid_on": "2026-05-04", "amount_cents": 210_000, "payment": {"method": "zelle"}, "what_for": "TEST"}
    paid = client.post(f"/api/workers/{added['id']}/payments", headers=owner, json=body | {"post_now": True}).json()
    assert (paid["cents"], paid["paid_with"], paid["waits"]) == (210_000, "Zelle", False)
    client.post(f"/api/workers/{added['id']}/payments", headers=owner, json=body)
    seen = client.get("/api/workers?year=2026", headers=sign_in(client, "test-accountant")).json()
    [theirs] = seen["contractors"]
    assert (seen["limit_cents"], seen["limit_checked"]) == (200_000, True)
    assert (theirs["counts_cents"], theirs["needs_1099"]) == (210_000, True)
    assert sorted(each["waits"] for each in theirs["payments"]) == [False, True]
    assert client.delete(f"/api/workers/payments/{paid['id']}", headers=owner).status_code == 200
    assert client.get("/api/workers?year=2026", headers=owner).json()["contractors"][0]["total_cents"] == 0


def test_a_deleted_draft_takes_its_payment_along(session, approver, contractor):
    payment = pay(session, approver, contractor, 100, post_now=False)
    session.delete(payment.entry)
    session.flush()
    session.expire_all()
    assert session.scalars(select(WorkerPayment)).all() == []
