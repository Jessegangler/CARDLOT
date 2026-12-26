"""The owners as a list, with dated shares (#429). All names and amounts are made up."""

from __future__ import annotations

from datetime import date

import pytest
from conftest import BANK, account_id, get_user, lines_by_account, sign_in
from sqlalchemy import select
from sqlalchemy.orm import Session

from cardlot.db import init_db, make_engine
from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import Account, Base, Owner, OwnerShare, PeriodLock, Role, User
from cardlot.services import business, owner_accounts, owners, partners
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
    Base.metadata.drop_all(engine, tables=[OwnerShare.__table__, Owner.__table__])  # as an older CARDLOT left it

    init_db(engine)
    init_db(engine)

    with Session(engine) as db:
        found = [(owner.key, owner.capital_code, owner.draws_code) for owner in owner_accounts.all_owners(db)]
        assert found == [("jesse", "3100", "3200"), ("lucas", "3110", "3210"), ("jaren", "3120", "3220")]
        assert set(names_and_shares(db, date(2020, 1, 1)).values()) == {"1/3"}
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
    assert jesse["now"]
