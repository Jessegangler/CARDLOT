"""The owners as a list, with dated shares (#429). All names and amounts are made up."""

from __future__ import annotations

import io
import zipfile
from datetime import date

import pytest
from conftest import BANK, account_id, get_user, lines_by_account, sign_in
from sqlalchemy import select
from sqlalchemy.orm import Session

from cardlot.db import init_db, make_engine
from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import Account, Base, Owner, OwnerShare, PeriodLock, Role, User
from cardlot.services import business, expenses, owner_accounts, owners, partners, periods, year_end
from cardlot.services.accounts import PaymentMethod
from cardlot.services.chart import add_recommended_accounts
from cardlot.services.owners import NewShare

PERCENT = owners.WHOLE // 100
JUNE, JULY = date(2026, 6, 1), date(2026, 7, 1)


@pytest.fixture
def new_business():
    """A business that just started: a chart and an approver, and nobody in it yet."""
    engine = make_engine("sqlite://")
    init_db(engine)
    with Session(engine) as db:
        add_recommended_accounts(db)
        db.add(User(username="test-approver", role=Role.APPROVER))
        db.flush()
        yield db


def own(db, from_day, **percentages):
    shares = [NewShare(percent * PERCENT, name=name) for name, percent in percentages.items()]
    owners.save_change(db, get_user(db, "test-approver"), from_day, shares)


def names_and_shares(db, day):
    shares = owners.shares_on(db, day)
    return {
        owner.name: owners.share_words(shares[owner.id]) for owner in db.scalars(select(Owner)) if owner.id in shares
    }


def test_the_update_fills_in_our_owners_with_the_accounts_they_had(tmp_path):
    engine = make_engine(f"sqlite:///{tmp_path / 'books.db'}")
    init_db(engine)
    with Session(engine) as db:
        assert db.scalars(select(Owner)).all() == []  # a new CARDLOT has nobody of ours
        db.add(User(username="lucas", role=Role.PARTNER))
        db.commit()
    Base.metadata.drop_all(engine, tables=[OwnerShare.__table__, Owner.__table__])  # as an older CARDLOT left it

    init_db(engine)
    init_db(engine)

    with Session(engine) as db:
        found = [(owner.key, owner.capital_code, owner.draws_code) for owner in owner_accounts.all_owners(db)]
        assert found == [("jesse", "3100", "3200"), ("lucas", "3110", "3210"), ("jaren", "3120", "3220")]
        assert set(names_and_shares(db, date(2020, 1, 1)).values()) == {"1/3"}
        assert [owner.user is not None for owner in owner_accounts.all_owners(db)] == [False, True, False]
        assert business.profile(db).tax_treatment == "partnership"
    engine.dispose()


def test_each_owner_gets_their_own_accounts_and_the_books_use_them(new_business):
    db = new_business
    own(db, JUNE, Ann=60, Bo=40)
    approver = get_user(db, "test-approver")

    put_in = {"contribution_type": partners.ContributionType.CASH, "value_cents": 5000, "how_valued": "TEST"}
    entry = partners.record_contribution(db, approver, entry_date=JUNE, partner="bo", **put_in)
    drawn = partners.record_draw(
        db, approver, entry_date=JUNE, partner="ann", amount_cents=700, agreement_note="TEST agreed"
    )

    assert lines_by_account(entry) == {BANK: 5000, "3110": -5000}
    assert lines_by_account(drawn) == {"3200": 700, BANK: -700}
    assert [each.partner for each in partners.contributions(db)] == ["bo"]
    assert db.get(Account, account_id(db, "3110")).name == "Capital Account - Bo"
    with pytest.raises(BookkeepingError, match="no owner 'jesse'"):
        partners.record_contribution(db, approver, entry_date=JUNE, partner="jesse", **put_in)


def test_codes_another_chart_uses_already_are_left_alone(new_business):
    db = new_business
    taken = db.get(Account, account_id(db, "3000"))
    db.add(Account(code="3100", name="TEST Common Stock", kind=taken.kind, xero_type="Equity"))
    own(db, JUNE, Ann=100)

    assert db.scalars(select(Owner)).one().capital_code == "3110"


def test_a_change_keeps_the_shares_from_before_and_who_left(new_business):
    db = new_business
    own(db, JUNE, Ann=60, Bo=40)
    own(db, JULY, Ann=50, Cy=50)

    assert names_and_shares(db, date(2026, 5, 31)) == {}
    assert names_and_shares(db, date(2026, 6, 30)) == {"Ann": "60%", "Bo": "40%"}
    assert names_and_shares(db, JULY) == {"Ann": "50%", "Cy": "50%"}
    assert db.scalar(select(Owner).where(Owner.name == "Bo")) is not None


def test_shares_add_up_to_exactly_100_and_only_the_approver_changes_them(new_business):
    db = new_business
    db.add(User(username="test-partner", role=Role.PARTNER))
    db.flush()
    with pytest.raises(BookkeepingError, match="99.99%"):
        third = [NewShare(33 * PERCENT + PERCENT * 33 // 100, name=name) for name in ("Ann", "Bo", "Cy")]
        owners.save_change(db, get_user(db, "test-approver"), JUNE, third)
    with pytest.raises(PermissionDenied):
        owners.save_change(db, get_user(db, "test-partner"), JUNE, [NewShare(owners.WHOLE, name="Ann")])
    assert owners.changes(db) == []


def test_a_closed_year_keeps_its_owners_and_what_the_business_was(session):
    approver = get_user(session, "test-approver")
    session.add(PeriodLock(month="2026-12", locked_by_id=approver.id))
    session.flush()
    everything = [NewShare(owners.WHOLE, name="Ann")]
    with pytest.raises(BookkeepingError, match="closed"):
        owners.save_change(session, approver, date(2026, 12, 31), everything)
    owners.save_change(session, approver, date(2027, 1, 1), everything)
    with pytest.raises(BookkeepingError, match="closed"):
        business.save(session, approver, {"legal_name": "TEST", "tax_treatment": "s_corporation"})


def test_not_sure_can_be_answered_after_a_closed_year(new_business):
    db = new_business
    approver = get_user(db, "test-approver")
    assert business.save(db, approver, {"legal_name": "TEST", "tax_treatment": "not_sure"}).legal_structure == ""
    db.add(PeriodLock(month="2026-12", locked_by_id=approver.id))
    db.flush()

    saved = business.save(db, approver, {"legal_name": "TEST", "tax_treatment": "c_corporation"})

    assert saved.tax_treatment == "c_corporation"


def test_the_owners_over_the_api(client):
    headers = sign_in(client, "test-approver")
    url = "/api/business/owners"
    [jesse, lucas, jaren] = client.get(url, headers=headers).json()
    whole = client.get(f"{url}/shares", headers=headers).json()["whole"]
    change = {"from_day": "2026-07-01", "shares": [{"owner_id": lucas["id"], "share": whole}]}

    saved = client.put(f"{url}/shares", json=change, headers=headers).json()

    assert [(each["from_day"], len(each["shares"])) for each in saved["changes"]] == [(None, 3), ("2026-07-01", 1)]
    assert [each["now"] for each in client.get(url, headers=headers).json()] == [False, True, False]
    renamed = client.put(f"{url}/{jaren['id']}", json={"name": "Ann"}, headers=headers).json()
    assert (renamed[2]["key"], renamed[2]["name"]) == ("jaren", "Ann")
    assert client.delete(f"{url}/shares?from_day=2026-07-01", headers=headers).status_code == 200
    assert client.delete(f"{url}/shares", headers=headers).status_code == 400  # the only one left
    assert jesse["now"] and jesse["capital_account"] == "3100 Capital Account - Jesse Gangler"


def earn(db, day, cents):
    """Income, or a cost when it is below zero."""
    approver = get_user(db, "test-approver")
    rest = {"entry_date": day, "reference": "TEST", "amount_cents": abs(cents), "post_now": True}
    if cents > 0:
        expenses.record_other_income(db, approver, kind=expenses.OtherIncomeKind.YOUTUBE_SPONSOR, **rest)
    else:
        by_bank = {"category": expenses.ExpenseCategory.SHIPPING_SUPPLIES, "payment_method": PaymentMethod.BANK}
        expenses.record_expense(db, approver, **by_bank, **rest)


def files_as(db, treatment):
    business.save(db, get_user(db, "test-approver"), {"legal_name": "TEST LLC", "tax_treatment": treatment})


def split(db):
    return lines_by_account(periods.split_year_profit(db, get_user(db, "test-approver"), 2026))


def test_four_owners_split_to_the_cent(new_business):
    db = new_business
    own(db, date(2026, 1, 1), Di=10, Ann=40, Bo=30, Cy=20)
    files_as(db, "partnership")
    earn(db, JUNE, 100_001)
    summary = year_end.tax_summary(db, 2026)
    assert summary.partner_shares == {"Di": 10_000, "Ann": 40_001, "Bo": 30_000, "Cy": 20_000}

    assert split(db) == {"3000": 100_001, "3100": -10_000, "3110": -40_001, "3120": -30_000, "3130": -20_000}


def test_a_change_during_the_year_splits_each_part_by_its_own_shares(new_business):
    db = new_business
    own(db, date(2026, 1, 1), Ann=60, Bo=40)
    own(db, JULY, Ann=50, Cy=50)
    files_as(db, "partnership")
    earn(db, date(2026, 6, 30), 10_000)  # 60.00 and 40.00
    earn(db, JULY, -3_001)  # 15.01 and 15.00 of a loss
    summary = year_end.tax_summary(db, 2026)
    assert summary.share_words == {"Ann": "60%, then 50%", "Bo": "40%, then 0%", "Cy": "0%, then 50%"}

    assert split(db) == {"3000": 6_999, "3100": -4_499, "3110": -4_000, "3120": 1_500}


@pytest.mark.parametrize(
    ("treatment", "percentages", "why"),
    [
        ("owners_return", {"Ann": 100}, "one owner"),
        ("s_corporation", {"Ann": 100}, "corporation"),
        ("c_corporation", {"Ann": 60, "Bo": 40}, "corporation"),
        ("not_sure", {"Ann": 60, "Bo": 40}, "how the business files"),
        ("owners_return", {"Ann": 60, "Bo": 40}, "accountant"),
    ],
)
def test_a_split_is_never_guessed(new_business, tmp_path, treatment, percentages, why):
    db = new_business
    own(db, date(2026, 1, 1), **percentages)
    files_as(db, treatment)
    earn(db, JUNE, 10_000)

    with pytest.raises(BookkeepingError, match=why):
        split(db)
    package = zipfile.ZipFile(io.BytesIO(year_end.year_end_package(db, 2026, tmp_path)))
    cover = package.read(year_end.COVER_SHEET).decode()
    assert "partner-shares.csv" not in package.namelist() and "partner-shares.csv" not in cover
    shown = {check.key for check in periods.close_checks(db, "2026-12")}
    if len(percentages) == 1:
        assert "partner" not in cover.lower() and "profit_split" not in shown


def test_profit_from_before_there_was_an_owner_is_not_split(new_business):
    db = new_business
    own(db, JULY, Ann=60, Bo=40)
    files_as(db, "partnership")
    earn(db, JUNE, 10_000)

    with pytest.raises(BookkeepingError, match="nobody was down as an owner"):
        split(db)
