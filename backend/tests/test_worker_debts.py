"""Drives and expenses of workers, and their commission (#434). All names and amounts are made up."""

from datetime import date, timedelta
from decimal import Decimal

import pytest
from conftest import BANK, get_user, lines_by_account, sign_in

from cardlot.errors import BookkeepingError, NotFound
from cardlot.models import Card, JournalEntry, User, WorkerKind
from cardlot.services import (
    chart_admin,
    commission,
    expenses,
    features,
    mileage_file,
    mileage_legs,
    worker_debts,
    workers,
)
from cardlot.services.accounts import PaymentMethod, PersonalPaymentChoice
from cardlot.services.expenses import Trip
from cardlot.services.ledger import post_entry, reverse_entry
from cardlot.services.sales import SoldCard, record_direct_sale
from cardlot.services.workers import Details

DAY = date(2026, 5, 4)
MAY = (date(2026, 5, 1), date(2026, 5, 31))


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


@pytest.fixture
def pine(session, approver):
    return workers.add(session, approver, Details("TEST Pine", WorkerKind.EMPLOYEE))


def spend(session, user, who, cents, choice=PersonalPaymentChoice.PAY_BACK, post_now=True):
    return expenses.record_expense(
        session,
        user,
        entry_date=DAY,
        reference="TEST sleeves",
        category="shipping_supplies",
        amount_cents=cents,
        payment_method=PaymentMethod.PARTNER_PERSONAL,
        partner=who,
        personal_choice=choice,
        post_now=post_now,
    )


def pay_back(session, user, worker, cents, method=PaymentMethod.BANK, post_now=True):
    return worker_debts.pay_back(
        session, user, worker.id, paid_on=DAY, amount_cents=cents, payment_method=method, post_now=post_now
    )


def test_an_expense_and_a_months_drives_are_owed_and_paid_back(session, approver, pine):
    key = worker_debts.key_of(pine)
    assert lines_by_account(spend(session, approver, key, 2_000))["2000"] == -2_000
    trip = Trip(DAY, Decimal("10"), Decimal("72.5"), purpose="TEST")
    drive = expenses.post_monthly_mileage(session, approver, entry_date=DAY, partner=key, trips=[trip], post_now=True)
    assert lines_by_account(drive) == {"6440": 725, "2000": -725}
    assert drive.reference == "Mileage 2026-05 TEST Pine"
    spend(session, approver, key, 9_999, post_now=False)
    assert worker_debts.owed(session) == {pine.id: 2_725}
    with pytest.raises(BookkeepingError, match="is owed \\$27.25"):
        pay_back(session, approver, pine, 2_726)
    with pytest.raises(BookkeepingError, match="account of the business"):
        pay_back(session, approver, pine, 100, PaymentMethod.PARTNER_PERSONAL)
    paid = pay_back(session, approver, pine, 2_725)
    assert lines_by_account(paid) == {"2000": 2_725, BANK: -2_725}
    assert worker_debts.owed(session) == {pine.id: 0}
    reverse_entry(session, approver, paid, DAY)
    assert worker_debts.owed(session) == {pine.id: 2_725}


def test_two_drafts_dont_pay_the_same_amount_twice(session, approver, pine):
    spend(session, approver, worker_debts.key_of(pine), 2_000)
    draft = pay_back(session, approver, pine, 1_500, post_now=False)
    assert worker_debts.owed(session) == {pine.id: 2_000}
    with pytest.raises(BookkeepingError, match=r"is owed \$5.00, besides \$15.00 in drafts"):
        pay_back(session, approver, pine, 1_500, post_now=False)
    pay_back(session, approver, pine, 500)
    post_entry(session, approver, draft)
    assert worker_debts.owed(session) == {pine.id: 0}


def test_an_owner_is_owed_as_before(session, approver):
    assert lines_by_account(spend(session, approver, "jesse", 2_000))["2220"] == -2_000
    assert worker_debts.owed(session) == {}


def test_a_worker_has_no_capital_and_has_to_be_on_the_list(session, approver, pine):
    with pytest.raises(BookkeepingError, match="Only an owner"):
        spend(session, approver, worker_debts.key_of(pine), 100, PersonalPaymentChoice.ADD_TO_CAPITAL)
    for key in ("worker:99", "worker:x"):
        with pytest.raises(NotFound):
            spend(session, approver, key, 100)


def test_a_drive_is_in_the_log_by_name_and_keeps_the_worker(session, approver, pine):
    leg = mileage_legs.NewLeg(DAY, worker_debts.key_of(pine), "Supplies", "", "TEST A", "TEST B", 100, "", 0, 0, "TEST")
    saved = mileage_legs.add_leg(session, approver, leg)
    table = mileage_file.log_table(session, 2026)
    assert [row[1] for row in table if row and row[0] == DAY.isoformat()] == ["TEST Pine"]
    with pytest.raises(BookkeepingError, match="was driven by TEST Pine, not Jesse"):
        mileage_legs.legs_to_post(session, [saved.id], "jesse")
    with pytest.raises(BookkeepingError, match="drives or expenses"):
        workers.remove(session, approver, pine.id)


def test_a_chart_is_asked_for_the_account_only_with_workers(session, approver):
    assert "2000" not in chart_admin.posting_rule_accounts(session)
    features.switch(session, approver, "workers", True)
    assert "2000" in chart_admin.posting_rule_accounts(session)


def sell(session, user, cents, day=DAY, post_now=True):
    card = Card(serial=f"TEST-{cents}", description="TEST card", cost_cents=100, purchase_date=DAY)
    session.add(card)
    session.flush()
    sale = record_direct_sale(
        session,
        user,
        entry_date=day,
        reference="TEST sale",
        cards=[SoldCard(card.id, cents)],
        payment_method=PaymentMethod.BANK,
        buyer_state="OH",
        shipping_cents=500,
    )
    if post_now:
        post_entry(session, get_user(session, "test-approver"), session.get(JournalEntry, sale.entry_id))
    return sale


def test_a_commission_is_a_part_of_what_they_sold(session, approver, pine):
    seller = User(username="test-seller", display_name="", password_hash="", role=approver.role)
    session.add(seller)
    session.flush()
    with pytest.raises(BookkeepingError, match="pick their login"):
        workers.change(
            session, approver, pine.id, Details("TEST Pine", WorkerKind.EMPLOYEE, commission_basis_points=750)
        )
    details = Details("TEST Pine", WorkerKind.EMPLOYEE, user_id=seller.id, commission_basis_points=750)
    workers.change(session, approver, pine.id, details)
    sell(session, seller, 10_000)
    sell(session, seller, 3_333)
    sell(session, seller, 77_777, day=DAY + timedelta(days=40))
    sell(session, approver, 50_000)
    sell(session, seller, 40_000, post_now=False)
    refunded = sell(session, seller, 2_000)
    refunded.items[0].refunded_cents = 1_000
    [theirs] = commission.commissions(session, *MAY)
    assert (theirs.sales, theirs.sold_cents, theirs.earned_cents) == (3, 14_333, 1_075)


def test_over_the_api(client):
    owner = sign_in(client, "test-approver")
    path = "/api/workers"
    added = client.post(path, headers=owner, json={"name": "TEST Pine", "kind": "employee"}).json()
    assert client.get(f"{path}/names", headers=owner).json() == []
    client.put("/api/business/features/workers", headers=owner, json={"on": True})
    [name] = client.get(f"{path}/names", headers=sign_in(client, "test-accountant")).json()
    assert name == {"key": f"worker:{added['id']}", "name": "TEST Pine", "user_id": None, "now": True}
    spent = {"entry_date": "2026-05-04", "reference": "TEST", "category": "shipping_supplies", "amount_cents": 900}
    payment = {"method": "partner_personal", "partner": name["key"], "personal_choice": "pay_back"}
    body = spent | {"payment": payment, "post_now": True}
    assert client.post("/api/bookkeeping/events/expense", headers=owner, json=body).status_code == 200
    assert client.get(f"{path}?year=2026", headers=owner).json()["owed"] == {str(added["id"]): 900}
    back = {"paid_on": "2026-05-05", "amount_cents": 900, "payment_method": "zelle", "post_now": True}
    assert client.post(f"{path}/{added['id']}/pay-back", headers=owner, json=back).status_code == 200
    assert client.get(f"{path}?year=2026", headers=owner).json()["owed"] == {str(added["id"]): 0}
    seen = client.get(f"{path}/commission?first=2026-05-01&last=2026-05-31", headers=owner)
    assert seen.json() == []
