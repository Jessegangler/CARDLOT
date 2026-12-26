"""The business's own kinds of expense (#586): the accounts they go to, and what a change must leave alone."""

from datetime import date

import pytest
from conftest import BANK, account_id, get_user, lines_by_account, sign_in

from cardlot.db import init_db
from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import CardShow, ExpenseKind
from cardlot.services import chart_admin, expense_kinds, expenses, show_table_fee
from cardlot.services.accounts import PaymentMethod

DAY = date(2026, 12, 20)

# Written out by hand: the accounts from before the owner could pick them. They must never change by an update.
ACCOUNTS_FROM_BEFORE = {
    "shipping_supplies": "6351",
    "postage_and_labels": "5300",
    "equipment_and_storage": "6140",
    "computers": "1510",
    "software_and_subscriptions": "6110",
    "meals": "6230",
    "tax_preparer": "6290",
    "startup": "6005",
    "merchant_fees": "6040",
    "paypal_fees": "8201",
    "booth_and_table_fees": "6160",
    "mileage_parking_tolls": "6440",
    "bank_fees": "6030",
    "charity": "8000",
    "unknown": "9000",
}
NEW_KINDS = {"rent": "6300", "insurance": "6210", "travel": "6410", "advertising": "6000", "paid_help": "6090"}


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def spend(session, user, category):
    return expenses.record_expense(
        session,
        user,
        entry_date=DAY,
        reference=f"TEST {category}",
        category=category,
        amount_cents=7500,
        payment_method=PaymentMethod.BANK,
        post_now=True,
    )


@pytest.mark.parametrize(("key", "code"), (ACCOUNTS_FROM_BEFORE | NEW_KINDS).items())
def test_every_kind_goes_to_its_account(session, approver, key, code):
    assert lines_by_account(spend(session, approver, key)) == {code: 7500, BANK: -7500}


def test_a_start_leaves_the_owners_changes_alone(session, approver):
    expense_kinds.change(session, approver, "meals", name="Food", hidden=True)
    session.commit()
    init_db(session.get_bind())
    session.expire_all()
    assert [(kind.name, kind.hidden_at is None) for kind in expense_kinds.kinds(session) if kind.key == "meals"] == [
        ("Food", False)
    ]
    assert session.query(ExpenseKind).count() == len(expense_kinds.FIRST_KINDS)


def test_the_owner_adds_renames_moves_and_hides_through_the_api(client):
    client.app.state.sign_in_required = False
    headers = sign_in(client, "test-approver")
    path = "/api/bookkeeping/expense-kinds"
    made = client.post(path, json={"name": " TEST  card cases ", "account_code": "6350"}, headers=headers).json()
    assert (made["name"], made["account"]) == ("TEST card cases", "6350 Supplies")
    listed = client.get(path, headers=headers).json()
    assert [kind["key"] for kind in listed[-2:]] == [made["key"], "unknown"]

    body = {"entry_date": "2026-12-20", "reference": "TEST", "category": made["key"], "amount_cents": 500}
    body |= {"payment": {"method": "bank"}, "post_now": True}
    entry = client.post("/api/bookkeeping/events/expense", json=body, headers=headers).json()["entry"]
    changes = {"name": "TEST boxes", "account_code": "6250", "hidden": True}
    changed = client.patch(f"{path}/{made['key']}", json=changes, headers=headers).json()
    assert changed == made | {"name": "TEST boxes", "account_code": "6250", "account": "6250 Office Expense"} | {
        "hidden": True
    }

    after = client.get(f"/api/bookkeeping/entries/{entry['id']}", headers=headers).json()
    assert after["lines"] == entry["lines"]  # a past expense stays where it was booked
    refused = client.post("/api/bookkeeping/events/expense", json=body, headers=headers)
    assert refused.status_code == 400 and "hidden" in refused.json()["detail"]


def test_a_shows_table_fee_is_found_after_a_rename_and_another_account(session, approver):
    show = CardShow(client_id="test-show", name="TEST show", show_date=DAY, start_cash_cents=0)
    session.add(show)
    session.flush()
    before = spend(session, approver, "booth_and_table_fees")
    show_table_fee.link(session, approver, show, before.id)

    expense_kinds.change(session, approver, "booth_and_table_fees", name="TEST tables", account_code="6400")

    assert show_table_fee.table_fee(session, show).cents == 7500
    after = spend(session, approver, "booth_and_table_fees")
    assert lines_by_account(after) == {"6400": 7500, BANK: -7500}
    assert [fee.entry_id for fee in show_table_fee.suggestions(session, show)] == [after.id]
    with pytest.raises(BookkeepingError, match="posting rules"):  # or the past fee could no longer be found
        chart_admin.archive_accounts(session, approver, [account_id(session, "6160")])


@pytest.mark.parametrize("code", ["1290", "1280", "4000", "5000", "6391", "9000", "9999", BANK])
def test_an_expense_never_goes_where_other_money_is_kept(session, approver, code):
    with pytest.raises(BookkeepingError, match="can't go to account"):
        expense_kinds.add(session, approver, "TEST kind", code)


def test_the_account_of_a_shown_kind_is_kept(session, approver):
    rent = account_id(session, "6300")
    with pytest.raises(BookkeepingError, match="posting rules"):
        chart_admin.archive_accounts(session, approver, [rent])
    expense_kinds.change(session, approver, "rent", hidden=True)
    chart_admin.archive_accounts(session, approver, [rent])
    with pytest.raises(BookkeepingError, match="can't go to account 6300"):
        expense_kinds.change(session, approver, "rent", hidden=False)


def test_refused_changes(session, approver):
    with pytest.raises(PermissionDenied):
        expense_kinds.add(session, get_user(session, "test-partner"), "TEST kind", "6350")
    with pytest.raises(BookkeepingError, match="already a kind"):
        expense_kinds.add(session, approver, "rent", "6350")
    for change in ({"hidden": True}, {"account_code": "6240"}):
        with pytest.raises(BookkeepingError, match="only be renamed"):
            expense_kinds.change(session, approver, "unknown", **change)
