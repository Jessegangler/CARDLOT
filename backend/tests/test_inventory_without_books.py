"""The inventory sheet comes in without the books, and the two are compared once both are in, in either order."""

from datetime import datetime

import pytest
from conftest import TEST_PASSWORD, sign_in
from fastapi.testclient import TestClient
from test_go_live import full_sheet, workbook_bytes

from cardlot.db import session_scope
from cardlot.models import Role
from cardlot.services.auth import create_user

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
DATES = "date_from=2026-01-01&date_to=2026-12-31"
INVENTORY_AND_PERFORMANCE_PAGES = (
    "/api/inventory/cards",
    "/api/inventory/summary",
    "/api/inventory/low-value",
    "/api/performance/data-check",
    "/api/performance/lots",
    f"/api/performance/sales?{DATES}",
    f"/api/performance/purchases?{DATES}",
    f"/api/performance/expenses?{DATES}",
)
# The two unsold cards of full_sheet() cost $1 each; Xero has $5 in 1290.
COMPARED = "unsold cost $2.00 vs 1290 Card Inventory $5.00 (difference $3.00)"


@pytest.fixture
def new_install(tmp_path, monkeypatch):
    """Signed in to an app with no chart of accounts, as a new install or practice copy starts."""
    monkeypatch.setenv("CARDLOT_DATA_DIR", str(tmp_path))
    from cardlot.api import create_app

    app = create_app(f"sqlite:///{tmp_path / 'test.db'}", tmp_path / "files")
    with session_scope(app.state.session_factory) as db:
        create_user(db, "test-approver", TEST_PASSWORD, Role.APPROVER)
    client = TestClient(app)
    client.headers.update(sign_in(client, "test-approver"))
    return client


def upload(client, kind, rows):
    files = {"files": ("TEST.xlsx", workbook_bytes(rows), XLSX)}
    response = client.post("/api/bookkeeping/uploads", files=files, data={"expected_kind": kind})
    assert response.status_code == 200, response.text
    return response.json()[0]["summary"]


def journal_report_rows():
    day = datetime(2026, 3, 17)
    return [
        ["Journal Report"],
        ["Date", "Journal ID", "Account Code", "Account", "Debit", "Credit", "Posted Date", "Posted By"],
        ["ID 1 TEST cards"],
        [day, 1, "1290", "Card Inventory", 5.0, 0, day, "TEST"],
        [day, 1, None, "JLJCARDLOT LLC", 0, 5.0, day, "TEST"],
        ["Total", None, None, None, 5.0, 5.0],
    ]


def add_chart(client):
    assert client.post("/api/bookkeeping/accounts/recommended", json={}).status_code == 200


def test_the_sheet_comes_in_and_every_page_opens_without_a_chart(new_install):
    summary = upload(new_install, "inventory_sheet", full_sheet())
    assert summary == "5 cards; unsold cost $2.00, to compare once the books are in"
    for page in INVENTORY_AND_PERFORMANCE_PAGES:
        response = new_install.get(page)
        assert response.status_code == 200, f"{page}: {response.text}"
    assert new_install.get("/api/inventory/low-value").json()["books"]["inventory_account_cents"] == 0


def test_cards_first_then_the_books_are_compared(new_install):
    upload(new_install, "inventory_sheet", full_sheet())
    add_chart(new_install)
    assert upload(new_install, "xero_journal_report", journal_report_rows()).endswith(COMPARED)


def test_books_first_then_the_cards_are_compared(new_install):
    add_chart(new_install)
    assert "1290" not in upload(new_install, "xero_journal_report", journal_report_rows())
    assert upload(new_install, "inventory_sheet", full_sheet()).endswith(COMPARED)
