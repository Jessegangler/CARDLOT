"""The bank with several businesses on one server (#463): real businesses and front desk, a stand-in for Plaid."""

from sqlalchemy import select
from test_bank_connections import CHECKING, FakePlaid, transaction
from test_front_desk import PAT, SAM, desk, two  # noqa: F401 (fixtures)

from cardlot.db import session_scope
from cardlot.models import Account, AccountKind, BankConnection, FeedLine

BANKS = "/api/bookkeeping/bank-connections"


def has_a_bank_account(app, plaid) -> dict:
    app.state.plaid = plaid
    with session_scope(app.state.session_factory) as session:
        bank = Account(name="TEST bank", kind=AccountKind.ASSET, xero_type="Bank")
        session.add(bank)
        session.flush()
        return {"account_id": bank.id, "start_date": "2026-12-01"}


def test_two_businesses_that_connect_at_once_each_get_their_own_bank(two):  # noqa: F811
    people = {1: two.sign_in(SAM), 2: two.sign_in(PAT)}
    asked = {}
    for number, app in two.server.apps.items():
        plaid = FakePlaid()
        plaid.shared = [{**CHECKING, "mask": f"000{number}"}]
        plaid.will_send([transaction(number, 5, text=f"TEST SHOP {number}")])
        asked[number] = has_a_bank_account(app, plaid)
    links = {n: who.post(f"{BANKS}/link", json=asked[n]).json()["link_token"] for n, who in people.items()}
    for n in (2, 1):  # the one who started last is done first
        done = people[n].post(f"{BANKS}/finish", json={**asked[n], "link_token": links[n]})
        assert done.status_code == 200, done.text
    for n, app in two.server.apps.items():
        assert [bank["bank_account_mask"] for bank in people[n].get(BANKS).json()["connections"]] == [f"000{n}"]
        with session_scope(app.state.session_factory) as session:
            assert len(session.scalars(select(BankConnection)).all()) == 1
            assert session.scalars(select(FeedLine.description)).all() == [f"TEST SHOP {n}"]
