"""Shared test fixtures: a fresh in-memory database with the chart of accounts and three synthetic users."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from cardlot.db import init_db, make_engine, make_session_factory, session_scope
from cardlot.models import Account, Role, User
from cardlot.services.auth import create_user
from cardlot.services.chart import add_recommended_accounts


@pytest.fixture
def session() -> Iterator[Session]:
    engine = make_engine("sqlite://")
    init_db(engine)
    with make_session_factory(engine)() as db:
        add_recommended_accounts(db)
        db.add_all(
            [
                User(username="test-approver", role=Role.APPROVER),
                User(username="test-partner", role=Role.PARTNER),
                User(username="test-accountant", role=Role.ACCOUNTANT),
            ]
        )
        db.flush()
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


# HTTP tests: the whole app on a temporary SQLite file, with two synthetic logins.

TEST_PASSWORD = "test-password-123"


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("CARDLOT_DATA_DIR", str(tmp_path))
    from cardlot.api import create_app

    app = create_app(f"sqlite:///{tmp_path / 'test.db'}", tmp_path / "files", backups_dir=tmp_path / "backups")
    with session_scope(app.state.session_factory) as session:
        add_recommended_accounts(session)
        create_user(session, "test-approver", TEST_PASSWORD, Role.APPROVER)
        create_user(session, "test-accountant", TEST_PASSWORD, Role.ACCOUNTANT)
    return TestClient(app)


def sign_in(client, username):
    response = client.post("/api/auth/sign-in", json={"username": username, "password": TEST_PASSWORD})
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['token']}"}


def account_ids(client, headers):
    accounts = client.get("/api/bookkeeping/accounts", headers=headers).json()
    return {account["code"] or account["name"]: account["id"] for account in accounts}
