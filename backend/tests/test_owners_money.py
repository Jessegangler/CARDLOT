"""What each owner gets (#430): GET /api/performance/owners. All names and amounts are made up."""

from __future__ import annotations

from datetime import date

import pytest
from conftest import BANK, TEST_PASSWORD, account_id, get_user, sign_in
from sqlalchemy import select

from cardlot.db import session_scope
from cardlot.errors import BookkeepingError, NotFound, PermissionDenied
from cardlot.models import EntrySource, Owner, OwnerShare, Role
from cardlot.services import business, ledger, owners, owners_money, partners, periods, report_files, reports
from cardlot.services.auth import create_user
from cardlot.services.booking import book as book_entry
from cardlot.services.ledger import LineInput
from cardlot.services.owners import NewShare

JAN, NOV, DEC = date(2026, 1, 1), date(2026, 11, 1), date(2026, 12, 1)
YEAR_END = date(2026, 12, 31)
URL = "/api/performance/owners"


@pytest.fixture(autouse=True)
def today(monkeypatch):
    monkeypatch.setattr(business, "today", lambda *_: YEAR_END)


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def page(session, user, first=JAN, last=YEAR_END):
    return owners_money.owners_money(session, user, first, last)


def four_owners(session, approver, *percentages):
    session.query(OwnerShare).delete()
    names = ("Ann", "Bo", "Cy", "Di")
    shares = [NewShare(each * owners.WHOLE // 100, name=name) for each, name in zip(percentages, names, strict=True)]
    owners.save_change(session, approver, owners.SINCE_THE_START, shares)


@pytest.mark.parametrize("percentages", [None, (40, 30, 20, 10)])
@pytest.mark.parametrize(("first", "last"), [(DEC, YEAR_END), (date(2026, 10, 1), YEAR_END), (JAN, YEAR_END)])
def test_the_shares_add_up_to_the_profit_to_the_cent(session, books, book, approver, percentages, first, last):
    if percentages:
        four_owners(session, approver, *percentages)
    book(date(2026, 12, 7), "6110", BANK, 1001)  # so that nothing divides evenly
    book(date(2026, 12, 8), "5300", BANK, 700)
    book(date(2026, 12, 9), "6041", BANK, 333)
    book(date(2026, 12, 9), BANK, "7000", 5)
    shown = page(session, approver, first, last)
    profit = reports.net_profit_cents(session, first, last)
    assert sum(owner.share_cents for owner in shown.owners) == shown.lines.kept_cents == profit != 0
    lines = shown.lines
    costs = lines.card_cost_cents + lines.fees_cents + lines.shipping_cents + lines.other_costs_cents
    assert lines.sales_cents - costs + lines.other_income_cents == profit
    assert (lines.fees_cents, lines.shipping_cents, lines.other_income_cents) == (333, 700, 5)
    assert len(shown.owners) == (4 if percentages else 3)


def test_a_loss_and_a_month_without_sales(session, books, approver):
    december = page(session, approver, DEC, YEAR_END)  # $500 sold, $650 of costs
    assert december.lines.kept_cents == -15000
    assert [owner.share_cents for owner in december.owners] == [-5000, -5000, -5000]
    january = page(session, approver, JAN, date(2026, 1, 31))
    assert january.lines == owners_money.ProfitLines()
    assert [owner.share_cents for owner in january.owners] == [0, 0, 0]


def test_what_moved_and_what_is_still_theirs(session, books, book, approver):
    put_in = {"contribution_type": partners.ContributionType.CASH, "value_cents": 9000, "how_valued": "TEST"}
    partners.record_contribution(session, approver, entry_date=NOV, partner="lucas", post_now=True, **put_in)
    partners.record_draw(
        session, approver, entry_date=NOV, partner="lucas", amount_cents=2000, agreement_note="TEST agreed"
    )
    undone = partners.record_draw(
        session, approver, entry_date=NOV, partner="jesse", amount_cents=4000, agreement_note="TEST mistake"
    )
    ledger.reverse_entry(session, approver, undone, NOV)
    book(NOV, "6110", "2220", 500)  # an owner paid for the business
    partners.pay_back_partner(session, approver, entry_date=NOV, partner="jaren", amount_cents=300, post_now=True)
    book(NOV, "2220", BANK, 200)  # doesn't say to whom

    shown = page(session, approver)
    lucas = next(owner for owner in shown.owners if owner.name.lower() == "lucas")
    assert (lucas.put_in_cents, lucas.taken_out_cents) == (9000, 2000)
    assert [owner.taken_out_cents for owner in shown.owners if owner is not lucas] == [0, 0]
    assert [owner.paid_back_cents for owner in shown.owners if owner.name.lower() == "jaren"] == [300]
    assert shown.paid_back_to_unknown_cents == 200

    before = {owner.name: owner.still_theirs_cents for owner in shown.owners}
    # $100 of 2025, and $25 of 2026 after the $5 above: all of it is theirs, with the $70 that Lucas left in.
    assert sum(before.values()) == 10000 + 2500 + 7000
    # Splitting a year's profit only moves it between accounts.
    periods.split_year_profit(session, approver, 2026)
    after = page(session, approver)
    assert {owner.name: owner.still_theirs_cents for owner in after.owners} == before
    moved = next(owner for owner in after.owners if owner.name.lower() == "lucas")
    assert (moved.put_in_cents, moved.taken_out_cents) == (9000, 2000)


def test_profit_from_before_cardlot_is_theirs_too(session, approver, book):
    book(NOV, BANK, "3000", 900)
    assert [owner.still_theirs_cents for owner in page(session, approver).owners] == [300, 300, 300]


def test_what_could_be_paid_out_is_not_the_profit(session, approver, book):
    book(DEC, "1290", BANK, 40000)  # all in cards
    book(DEC, BANK, "3100", 100000)
    book(DEC, "1280", "4000", 5000)
    book(DEC, BANK, "2230", 600)
    book(DEC, "6110", "2220", 700)
    book(DEC, "6110", "2000", 800)
    now = owners_money.cash_now(session)
    assert now.money_cents == 60000 + 5000 + 600
    assert (now.sales_tax_cents, now.owed_to_owners_cents, now.bills_cents) == (600, 700, 800)
    assert now.could_pay_out_cents == 63500

    tried = owners_money.try_pay_out(session, approver, 10000)
    assert [cents for _, _, cents in tried.owners] == [3334, 3333, 3333]
    assert (tried.left_cents, tried.too_much) == (55600, False)
    assert owners_money.try_pay_out(session, approver, 63501).too_much
    assert owners_money.cash_now(session) == now


def test_nothing_can_be_paid_out_of_an_empty_bank(session, approver, book):
    book(DEC, "6110", BANK, 700)
    now = owners_money.cash_now(session)
    assert (now.money_cents, now.could_pay_out_cents) == (-700, 0)


def test_days_without_an_owner_are_said_and_not_guessed(session, books, approver):
    session.query(OwnerShare).delete()
    owners.save_change(session, approver, DEC, [NewShare(owners.WHOLE, name="Ann")])
    shown = page(session, approver)
    assert (shown.nobodys_cents, [owner.share_cents for owner in shown.owners]) == (18000, [-15000])


def test_starting_balances_are_no_new_money(session, approver):
    lines = [
        LineInput(account_id(session, BANK), debit_cents=5000, description="TEST"),
        LineInput(account_id(session, "3100"), credit_cents=5000, description="TEST"),
    ]
    details = {"entry_date": NOV, "reference": "TEST", "source": EntrySource.OPENING, "lines": lines, "post_now": True}
    book_entry(session, approver, **details)
    shown = page(session, approver)
    assert [owner.put_in_cents for owner in shown.owners] == [0, 0, 0]
    assert sum(owner.still_theirs_cents for owner in shown.owners) == 5000


def test_an_owner_limited_to_their_own_gets_nobody_elses(client):
    approver = sign_in(client, "test-approver")
    with session_scope(client.app.state.session_factory) as session:
        partner_id = create_user(session, "test-owner", TEST_PASSWORD, Role.PARTNER).id
    partner = sign_in(client, "test-owner")
    dates = {"date_from": "2026-01-01", "date_to": "2026-12-31"}
    assert len(client.get(URL, params=dates, headers=partner).json()["owners"]) == 3
    assert client.put(f"{URL}/who-sees", json={"only_own": True}, headers=partner).status_code == 403
    assert client.put(f"{URL}/who-sees", json={"only_own": True}, headers=approver).status_code == 200

    # A login that is no owner's gets nothing, and one that is gets their own.
    refused = client.get(URL, params=dates, headers=partner)
    assert (refused.status_code, "isn't an owner's" in refused.json()["detail"]) == (403, True)
    with session_scope(client.app.state.session_factory) as session:
        owner = session.scalar(select(Owner).order_by(Owner.id.desc()))
        owner.user_id, name = partner_id, owner.name
    answer = client.get(URL, params=dates, headers=partner).json()
    assert ([each["name"] for each in answer["owners"]], answer["sees_everyone"]) == ([name], False)
    tried = client.get(f"{URL}/pay-out", params={"amount_cents": 900}, headers=partner).json()
    assert [cents for _, _, cents in tried["owners"]] == [300]
    assert len(client.get(URL, params=dates, headers=approver).json()["owners"]) == 3


def test_more_than_a_year_and_a_worker_are_refused(session, approver):
    with pytest.raises(BookkeepingError, match="a month, a quarter or a year"):
        page(session, approver, date(2024, 1, 1))
    approver.permissions_removed = ["see_owners"]
    with pytest.raises(PermissionDenied):
        page(session, approver)


@pytest.fixture
def ann(session, approver):
    """An owner with a login of their own, and one without."""
    four_owners(session, approver, 40, 30, 20, 10)
    owner = session.scalar(select(Owner).where(Owner.name == "Ann"))
    owner.user_id = get_user(session, "test-partner").id
    session.flush()
    return owner


def test_a_tax_estimate_only_with_their_own_rate_and_only_for_them(session, books, approver, ann):
    partner = get_user(session, "test-partner")
    assert [owner.tax_cents for owner in page(session, partner).owners] == [None] * 4
    with pytest.raises(PermissionDenied, match="Only Ann"):
        owners_money.set_tax_rate(session, approver, ann.id, 2400)
    with pytest.raises(BookkeepingError, match="between 0% and 100%"):
        owners_money.set_tax_rate(session, partner, ann.id, 10000)
    owners_money.set_tax_rate(session, partner, ann.id, 2450)
    november = page(session, partner, NOV, date(2026, 11, 30)).owners[0]  # 40% of $180
    assert (november.share_cents, november.tax_cents) == (7200, 1764)
    assert page(session, partner, DEC, YEAR_END).owners[0].tax_cents == 0  # a loss
    assert (page(session, approver).owners[0].tax_rate, page(session, approver).owners[0].is_theirs) == (None, False)

    # Owners of an S corporation pay the tax on their share. A C corporation pays it itself.
    for treatment, tax in (("s_corporation", 1764), ("c_corporation", None)):
        business.profile(session).tax_treatment = treatment
        shown = page(session, partner, NOV, date(2026, 11, 30))
        assert (shown.owners[0].tax_cents, "corporation" in shown.note) == (tax, True)


def test_taking_a_login_off_an_owner_doesnt_show_their_rate(session, books, approver, ann):
    owners_money.set_tax_rate(session, get_user(session, "test-partner"), ann.id, 2450)
    owners.edit_owner(session, approver, ann.id, "Ann", ann.user_id)
    assert ann.tax_rate == 2450
    owners.edit_owner(session, approver, ann.id, "Ann", None)
    shown = page(session, approver).owners[0]
    assert (shown.is_theirs, shown.tax_rate) == (True, None)


def test_hours_are_off_to_start_and_only_your_own(session, books, approver, ann):
    partner = get_user(session, "test-partner")
    with pytest.raises(BookkeepingError, match="turned off"):
        owners_money.log_hours(session, partner, ann.id, DEC, 90)
    with pytest.raises(PermissionDenied):
        owners_money.set_logs_hours(session, partner, True)
    owners_money.set_logs_hours(session, approver, True)
    logged = owners_money.log_hours(session, partner, ann.id, DEC, 90)
    owners_money.log_hours(session, partner, ann.id, NOV, 30)
    assert page(session, partner, DEC, YEAR_END).owners[0].minutes == 90
    with pytest.raises(PermissionDenied, match="Only Ann"):
        owners_money.remove_hours(session, approver, logged.id)
    with pytest.raises(BookkeepingError, match="hasn't come"):
        owners_money.log_hours(session, partner, ann.id, date(2027, 1, 1), 90)
    owners_money.remove_hours(session, partner, logged.id)
    assert [each.minutes for each in owners_money.hours(session, partner, ann.id, JAN, YEAR_END)] == [30]

    owners_money.set_only_own_figures(session, approver, True)
    other = session.scalar(select(Owner).where(Owner.name == "Bo"))
    with pytest.raises(PermissionDenied):
        owners_money.hours(session, partner, other.id, JAN, YEAR_END)
    with pytest.raises(NotFound):
        owners_money.owner_page(session, partner, other.id, JAN, YEAR_END)


def test_the_page_to_print_has_the_same_figures(session, books, approver, ann):
    partner = get_user(session, "test-partner")
    owners_money.set_tax_rate(session, partner, ann.id, 2400)
    grid = owners_money.owner_page(session, partner, ann.id, NOV, date(2026, 11, 30))
    cells = dict(row.cells for row in grid.rows)
    assert (cells["What the business kept"], cells["Share of Ann: 40%"]) == (18000, 7200)
    assert cells["Income tax at 24% (estimate, ask your accountant)"] == -1728
    assert report_files.write(grid, report_files.FileFormat.PDF).count(b"/Type /Page\n") == 1
