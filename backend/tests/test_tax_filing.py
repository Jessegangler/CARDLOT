"""How a business files its taxes, apart from what it is (#514): the forms, the split and the package follow the answer.
All names and amounts are made up."""

from __future__ import annotations

import io
import zipfile
from datetime import date

import pytest
from conftest import get_user, sign_in
from sqlalchemy import select
from test_owners import JUNE, earn, new_business, own  # noqa: F401 (new_business is a fixture)

from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import AuditLog, PeriodLock, Role, User
from cardlot.services import business, periods, tax_filing, year_end

START = date(2026, 1, 1)
FORMS = ("Schedule C", "Form 1065", "Form 1120-S", "Form 1120.")


def files_as(db, structure, treatment):
    answers = {"legal_name": "TEST", "legal_structure": structure, "tax_treatment": treatment}
    business.save(db, get_user(db, "test-approver"), answers)


def cover_and_files(db, folder, year=2026):
    package = zipfile.ZipFile(io.BytesIO(year_end.year_end_package(db, year, folder)))
    return package.read(year_end.COVER_SHEET).decode(), {name: package.read(name) for name in package.namelist()}


@pytest.mark.parametrize(
    ("structure", "treatment", "percentages", "form", "shares"),
    [
        ("individual", "owners_return", {"Ann": 100}, "Schedule C", {}),
        ("llc", "owners_return", {"Ann": 100}, "Schedule C", {}),
        ("llc", "s_corporation", {"Ann": 100}, "Form 1120-S", {}),
        ("llc", "c_corporation", {"Ann": 100}, "Form 1120.", {}),
        ("corporation", "c_corporation", {"Ann": 60, "Bo": 40}, "Form 1120.", {}),
        ("partnership", "partnership", {"Ann": 60, "Bo": 40}, "Form 1065", {"Ann": 6_001, "Bo": 4_000}),
    ],
)
def test_each_business_gets_what_fits_how_it_files(
    new_business,  # noqa: F811
    tmp_path,
    structure,
    treatment,
    percentages,
    form,
    shares,
):
    db = new_business
    own(db, START, **percentages)
    files_as(db, structure, treatment)
    db.add(User(username="test-worker", role=Role.PARTNER))  # a login makes nobody an owner
    earn(db, JUNE, 10_001)

    summary = year_end.tax_summary(db, 2026)
    cover, files = cover_and_files(db, tmp_path)

    assert (summary.net_profit_cents, summary.partner_shares) == (10_001, shares)
    assert [each for each in FORMS if each in summary.filing.forms + summary.filing.title] == [form]
    assert (year_end.PARTNER_SHARES in files) == bool(shares)
    if not shares:
        assert [each for each in FORMS if each in cover] == [form]
    assert ("S corporation choice" in cover) == (treatment == "s_corporation")


@pytest.mark.parametrize(
    ("structure", "treatment", "percentages", "why"),
    [
        ("llc", "not_sure", {"Ann": 60, "Bo": 40}, "Not sure"),
        ("llc", "other", {"Ann": 100}, "Not sure"),
        ("corporation", "partnership", {"Ann": 60, "Bo": 40}, "don't go together"),
        ("llc", "partnership", {"Ann": 100}, "at least two owners"),
        ("llc", "owners_return", {"Ann": 60, "Bo": 40}, "More than one owner"),
    ],
)
def test_an_unclear_case_gets_the_books_and_no_form(
    new_business,  # noqa: F811
    tmp_path,
    structure,
    treatment,
    percentages,
    why,
):
    db = new_business
    own(db, START, **percentages)
    files_as(db, structure, treatment)
    earn(db, JUNE, 10_000)

    cover, files = cover_and_files(db, tmp_path)

    assert why in cover and tax_filing.NEEDS_REVIEW in cover
    assert not any(form in cover for form in FORMS)
    assert "general-ledger.csv" in files and year_end.PARTNER_SHARES not in files
    with pytest.raises(BookkeepingError):
        periods.split_year_profit(db, get_user(db, "test-approver"), 2026)


def test_a_later_change_leaves_the_closed_year_as_it_was(new_business, tmp_path):  # noqa: F811
    db = new_business
    approver = get_user(db, "test-approver")
    own(db, START, Ann=60, Bo=40)
    files_as(db, "llc", "partnership")
    earn(db, JUNE, 10_000)
    before = cover_and_files(db, tmp_path)
    db.add(PeriodLock(month="2026-12", locked_by_id=approver.id))
    db.flush()

    with pytest.raises(BookkeepingError, match="closed"):
        business.save_tax_change(db, approver, date(2026, 12, 31), "s_corporation")
    business.save_tax_change(db, approver, date(2027, 1, 1), "s_corporation")

    assert cover_and_files(db, tmp_path) == before
    assert "1120-S" in tax_filing.filing(db, 2027).forms
    said = db.scalars(select(AuditLog.detail).where(AuditLog.action == "business.tax_change")).one()
    assert said == "2027-01-01: s corporation (was partnership)"


def test_a_change_during_the_year_waits_for_the_accountant(new_business, tmp_path):  # noqa: F811
    db = new_business
    approver = get_user(db, "test-approver")
    own(db, START, Ann=60, Bo=40)
    files_as(db, "llc", "partnership")
    business.save_tax_change(db, approver, date(2026, 7, 1), "c_corporation")
    earn(db, JUNE, 10_000)

    cover, _ = cover_and_files(db, tmp_path)

    assert "changed during 2026" in cover and not any(form in cover for form in FORMS)
    with pytest.raises(BookkeepingError, match="changed during 2026"):
        periods.split_year_profit(db, approver, 2026)
    business.remove_tax_change(db, approver, date(2026, 7, 1))
    assert year_end.tax_summary(db, 2026).partner_shares == {"Ann": 6_000, "Bo": 4_000}


def test_the_change_over_the_api(client):
    headers = sign_in(client, "test-approver")
    url = "/api/business/tax-changes/2020-01-01"

    saved = client.put(url, json={"treatment": "s_corporation"}, headers=headers).json()

    assert saved["tax_changes"] == [{"treatment": "s_corporation", "from_day": "2020-01-01"}]
    assert (saved["tax_treatment"], saved["files_as_corporation"]) == ("partnership", True)
    assert client.put(url, json={"treatment": "magic"}, headers=headers).status_code == 400
    assert client.delete(url, headers=headers).json()["tax_changes"] == []
    assert client.delete(url, headers=headers).status_code == 404


def test_only_who_may_change_the_business_changes_it(session):
    with pytest.raises(PermissionDenied):
        business.save_tax_change(session, get_user(session, "test-partner"), date(2030, 1, 1), "s_corporation")
