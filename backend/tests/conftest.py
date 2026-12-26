"""Shared test fixtures: a fresh in-memory database with the chart of accounts and three synthetic users."""

import os
import time
from collections.abc import Iterator
from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from cardlot.db import add_our_owners, init_db, make_engine, make_session_factory, session_scope
from cardlot.models import Account, AccountKind, BusinessChoice, Role, User
from cardlot.practice_copy import open_practice_folder
from cardlot.services import manual_journals
from cardlot.services.auth import create_user
from cardlot.services.chart import TAX_EXEMPT, add_recommended_accounts
from cardlot.services.ledger import LineInput

BANK = "JLJCARDLOT LLC"
# The owners' accounts as they are in our own books, from before each owner's were made with them (#429).
OUR_OWNERS_ACCOUNTS = {
    "3100": "Capital Account - Jesse Gangler",
    "3110": "Capital Account - Lucas Shook",
    "3120": "Capital Account - Jaren Sposato",
    "3200": "Member Draws - Member 1",
    "3210": "Member Draws - Member 2",
    "3220": "Member Draws - Member 3",
}
# A browser on the PC that runs CARDLOT: some things are only done there.
THIS_PC = "http://localhost:5173"
THIS_PC_ADDRESS = ("127.0.0.1", 50000)
# Tests give the same result on a PC that has practice mode on (#425). Done here, before any test file is loaded:
# loading the app reads the settings. Tests about practice mode switch it on themselves.
os.environ.pop("CARDLOT_PRACTICE_COPY", None)
# Tests say date.today() and CARDLOT asks the business, which is on Eastern time until it picks another. On a computer
# with another clock, such as GitHub's, the two are different days for a few hours. Windows can't do this.
if hasattr(time, "tzset"):
    os.environ["TZ"] = "America/New_York"
    time.tzset()


@pytest.fixture(autouse=True)
def no_leaked_passwords(monkeypatch):
    """Tests never ask the real list of leaked passwords. This stand-in knows of none."""
    monkeypatch.setattr("cardlot.leaked_passwords.have_i_been_pwned", lambda _prefix: "")


# The answers of the business most tests are about. A new CARDLOT collects no sales tax until someone types them.
MICHIGAN_TAX = {
    "state": "MI",
    "files": "quarter",
    "rates": [{"percent": "6", "from_date": "", "place": ""}],
    "shipping_taxed": False,
    "shows_include_tax": True,
    "trade_in_off": False,
}


def collect_tax(db: Session, *states: dict) -> None:
    db.merge(BusinessChoice(key="sales_tax", value=list(states)))
    db.flush()


def add_our_books(db: Session) -> None:
    """The chart, and three owners with a third each: our own books after the update."""
    add_recommended_accounts(db)
    db.add_all(
        Account(code=code, name=name, kind=AccountKind.CAPITAL, xero_type="Equity", tax_rate=TAX_EXEMPT)
        for code, name in OUR_OWNERS_ACCOUNTS.items()
    )
    add_our_owners(db)
    db.flush()


@pytest.fixture
def session() -> Iterator[Session]:
    engine = make_engine("sqlite://")
    init_db(engine)
    with make_session_factory(engine)() as db:
        add_our_books(db)
        db.add_all(
            [
                User(username="test-approver", role=Role.APPROVER),
                User(username="test-partner", role=Role.PARTNER),
                User(username="test-accountant", role=Role.ACCOUNTANT),
            ]
        )
        collect_tax(db, MICHIGAN_TAX)
        yield db


def get_user(db: Session, username: str) -> User:
    return db.scalars(select(User).where(User.username == username)).one()


def account_id(db: Session, code_or_name: str) -> int:
    """Look up an account by its Xero code, or by name for the uncoded bank accounts."""
    found = db.scalars(select(Account).where((Account.code == code_or_name) | (Account.name == code_or_name))).one()
    return found.id


def lines_by_account(entry) -> dict[str, int]:
    """Net amount per account code (or bank name): debits positive, credits negative. Zero accounts left out."""
    totals: dict[str, int] = {}
    for line in entry.lines:
        key = line.account.code or line.account.name
        totals[key] = totals.get(key, 0) + line.debit_cents - line.credit_cents
    return {key: amount for key, amount in totals.items() if amount}


@pytest.fixture
def book(session):
    """Posts a two-line journal: ``book(day, debit account, credit account, cents)``."""

    def post(day, debit, credit, cents, title="TEST"):
        lines = [
            LineInput(account_id(session, debit), debit_cents=cents, description=title),
            LineInput(account_id(session, credit), credit_cents=cents, description=title),
        ]
        user = get_user(session, "test-approver")
        manual_journals.create_journal(session, user, entry_date=day, reference=title, lines=lines, post_now=True)

    return post


@pytest.fixture
def books(book):
    """Two years: $100 profit in 2025; in 2026 a $300 sale in November and a $500 one in December, with costs."""
    book(date(2025, 6, 1), BANK, "4000", 10000)
    book(date(2026, 11, 10), BANK, "4000", 30000)
    book(date(2026, 11, 10), "5000", "1290", 12000)
    book(date(2026, 12, 5), BANK, "4000", 50000)
    book(date(2026, 12, 5), "5000", "1290", 20000)
    book(date(2026, 12, 6), "6000", BANK, 45000)
    book(date(2026, 12, 7), "1500", BANK, 9000)


# HTTP tests: the whole app on a temporary SQLite file, with two synthetic logins.

TEST_PASSWORD = "test-password-123"


@pytest.fixture
def client(tmp_path, monkeypatch):
    return app_client(tmp_path, monkeypatch, practice_copy=False)


@pytest.fixture
def practice_client(tmp_path, monkeypatch):
    """The practice copy, in the folder it made itself."""
    open_practice_folder(tmp_path)
    return app_client(tmp_path, monkeypatch, practice_copy=True)


def app_client(tmp_path, monkeypatch, *, practice_copy):
    monkeypatch.setenv("CARDLOT_DATA_DIR", str(tmp_path))
    from cardlot.api import create_app

    app = create_app(
        f"sqlite:///{tmp_path / 'test.db'}",
        tmp_path / "files",
        backups_dir=tmp_path / "backups",
        practice_copy=practice_copy,
    )
    with session_scope(app.state.session_factory) as session:
        add_our_books(session)
        create_user(session, "test-approver", TEST_PASSWORD, Role.APPROVER)
        create_user(session, "test-accountant", TEST_PASSWORD, Role.ACCOUNTANT)
        collect_tax(session, MICHIGAN_TAX)
    return TestClient(app, base_url=THIS_PC, client=THIS_PC_ADDRESS)


def sign_in(client, username):
    response = client.post("/api/auth/sign-in", json={"username": username, "password": TEST_PASSWORD})
    assert response.status_code == 200
    return session_of(client, response)


def session_of(client, response):
    """The session a sign-in started, as a header: so one test can be several people, each with their own."""
    [token] = [value for name, value in response.cookies.items() if name in ("cardlot_session", "cardlot_practice")]
    client.cookies.clear()
    return {"Authorization": f"Bearer {token}"}


def account_ids(client, headers):
    accounts = client.get("/api/bookkeeping/accounts", headers=headers).json()
    return {account["code"] or account["name"]: account["id"] for account in accounts}
