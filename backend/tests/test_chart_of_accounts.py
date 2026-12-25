"""Chart of accounts upkeep (B9 B): add, edit, archive, delete, tax rates, YTD, import, export and PDF."""

from datetime import date

import pytest
from conftest import account_id, get_user
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text

from cardlot.db import init_db, session_scope
from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import Account, EntrySource, Role
from cardlot.services import chart_admin, chart_files, ledger
from cardlot.services.auth import create_user
from cardlot.services.chart import add_recommended_accounts

TEST_PASSWORD = "test-password-123"
CHART_HEADER = "*Code,*Name,*Type,*Tax Code,Description\n"


def new_expense(code="6999", name="Test Supplies"):
    return chart_admin.AccountInput(code=code, name=name, xero_type="Expense")


def post_entry(db, debit_code, credit_code, cents, day=date(2026, 3, 1)):
    approver = get_user(db, "test-approver")
    entry = ledger.create_draft(
        db,
        approver,
        entry_date=day,
        reference="test",
        source=EntrySource.MANUAL,
        lines=[
            ledger.LineInput(account_id=account_id(db, debit_code), debit_cents=cents),
            ledger.LineInput(account_id=account_id(db, credit_code), credit_cents=cents),
        ],
    )
    ledger.post_entry(db, approver, entry)


def test_add_account_and_bank_account(session):
    approver = get_user(session, "test-approver")
    added = chart_admin.create_account(session, approver, new_expense())
    assert (added.kind.value, added.tax_rate, added.active) == ("expense", "Tax Exempt (0%)", True)

    bank = chart_admin.AccountInput(name="Savings", xero_type="Bank", bank_account_number="1234")
    assert chart_admin.create_account(session, approver, bank).code is None


@pytest.mark.parametrize(
    ("data", "reason"),
    [
        (new_expense(code="1290"), "already used"),
        (new_expense(name="card inventory"), "already an account named"),
        (new_expense(code=""), "Give the account a code"),
        (chart_admin.AccountInput(code="6999", name="X", xero_type="Nonsense"), "Unknown account type"),
        (chart_admin.AccountInput(code="6999", name="X", xero_type="Expense", tax_rate="VAT"), "Unknown tax rate"),
    ],
)
def test_bad_new_accounts_are_refused(session, data, reason):
    with pytest.raises(BookkeepingError, match=reason):
        chart_admin.create_account(session, get_user(session, "test-approver"), data)


def test_every_posting_rule_account_is_in_the_recommended_chart(session):
    assert chart_admin.missing_posting_rule_accounts(session) == []


def test_only_the_approver_changes_the_chart(session):
    with pytest.raises(PermissionDenied):
        chart_admin.create_account(session, get_user(session, "test-partner"), new_expense())


def test_posting_rule_accounts_cannot_be_archived_deleted_or_renamed(session):
    approver = get_user(session, "test-approver")
    inventory = account_id(session, "1290")
    with pytest.raises(BookkeepingError, match="posting rules"):
        chart_admin.archive_accounts(session, approver, [inventory])
    with pytest.raises(BookkeepingError, match="posting rules"):
        chart_admin.delete_accounts(session, approver, [inventory])
    renamed = chart_admin.AccountInput(code="1290", name="Cards", xero_type="Current Asset")
    with pytest.raises(BookkeepingError, match="code and name"):
        chart_admin.update_account(session, approver, inventory, renamed)


def test_account_with_entries_is_archived_not_deleted(session):
    approver = get_user(session, "test-approver")
    added = chart_admin.create_account(session, approver, new_expense())
    post_entry(session, "6999", "JLJCARDLOT LLC", 500)

    with pytest.raises(BookkeepingError, match="archive them instead"):
        chart_admin.delete_accounts(session, approver, [added.id])
    chart_admin.archive_accounts(session, approver, [added.id])
    assert not added.active
    chart_admin.restore_accounts(session, approver, [added.id])
    assert added.active


def test_unused_account_is_deleted(session):
    approver = get_user(session, "test-approver")
    added = chart_admin.create_account(session, approver, new_expense())
    assert chart_admin.delete_accounts(session, approver, [added.id]) == 1
    assert session.get(Account, added.id) is None


def test_change_tax_rate_for_many(session):
    approver = get_user(session, "test-approver")
    ids = [account_id(session, "6110"), account_id(session, "6230")]
    chart_admin.set_tax_rate(session, approver, ids, "Tax on Purchases (0%)")
    assert {session.get(Account, i).tax_rate for i in ids} == {"Tax on Purchases (0%)"}


def test_ytd_is_positive_in_each_accounts_normal_direction(session):
    post_entry(session, "JLJCARDLOT LLC", "4000", 10_000)
    post_entry(session, "JLJCARDLOT LLC", "4000", 99_999, day=date(2025, 12, 31))  # last year: not in YTD
    ytd = chart_admin.ytd_by_account(session, date(2026, 6, 30))
    assert ytd[account_id(session, "4000")] == 10_000
    assert ytd[account_id(session, "JLJCARDLOT LLC")] == 10_000


def test_import_previews_then_applies(session):
    approver = get_user(session, "test-approver")
    csv_file = (CHART_HEADER + "6999,Test Supplies,Expense,,New one\n6060,Cleaning,Expense,Tax Exempt (0%),\n").encode()

    preview = chart_files.import_chart(session, approver, csv_file, apply=False)
    assert (preview.added, preview.updated, preview.applied) == (
        ["6999 Test Supplies"],
        ["6060 Cleaning"],
        False,
    )
    assert session.query(Account).filter_by(code="6999").count() == 0

    applied = chart_files.import_chart(session, approver, csv_file, apply=True)
    assert applied.applied
    assert session.query(Account).filter_by(code="6999").one().description == "New one"


def test_import_with_a_bad_row_imports_nothing(session):
    approver = get_user(session, "test-approver")
    csv_file = (CHART_HEADER + "6999,Test Supplies,Expense,,\n6998,Bad,Nonsense,,\n").encode()
    result = chart_files.import_chart(session, approver, csv_file, apply=True)
    assert result.problems == ["Row 3: Unknown account type 'Nonsense'."]
    assert not result.applied
    assert session.query(Account).filter_by(code="6999").count() == 0


def test_import_keeps_another_states_tax_rate(session):
    approver = get_user(session, "test-approver")
    csv_file = (CHART_HEADER + "6999,Test Sales,Revenue,Tax on Sales (7.5%),\n").encode()
    assert chart_files.import_chart(session, approver, csv_file, apply=True).applied
    assert session.query(Account).filter_by(code="6999").one().tax_rate == "Tax on Sales (7.5%)"
    assert "Tax on Sales (7.5%)" in chart_admin.tax_rates(session)


def test_import_refuses_a_file_that_is_not_a_chart(session):
    with pytest.raises(BookkeepingError, match="missing the columns"):
        chart_files.import_chart(session, get_user(session, "test-approver"), b"Date,Amount\n", apply=False)


def test_export_imports_back_unchanged(session):
    approver = get_user(session, "test-approver")
    exported = chart_files.export_csv(session, date(2026, 6, 30)).encode()
    result = chart_files.import_chart(session, approver, exported, apply=False)
    assert (result.added, result.updated, result.problems) == ([], [], [])
    assert result.unchanged == session.query(Account).count()


def test_new_columns_are_added_to_an_older_database(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'old.db'}")
    init_db(engine)
    with engine.begin() as connection:  # as a database made before these columns existed
        connection.execute(text("ALTER TABLE accounts DROP COLUMN tax_rate"))
        connection.execute(text("ALTER TABLE accounts DROP COLUMN bank_account_number"))
        connection.execute(text("ALTER TABLE cards DROP COLUMN purchase_date"))  # nullable: added empty
    init_db(engine)
    assert {"tax_rate", "bank_account_number"} <= {column["name"] for column in inspect(engine).get_columns("accounts")}
    assert "purchase_date" in {column["name"] for column in inspect(engine).get_columns("cards")}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("CARDLOT_DATA_DIR", str(tmp_path))
    from cardlot.api import create_app

    app = create_app(f"sqlite:///{tmp_path / 'test.db'}", tmp_path / "files")
    with session_scope(app.state.session_factory) as db:
        add_recommended_accounts(db)
        create_user(db, "test-approver", TEST_PASSWORD, Role.APPROVER)
    test_client = TestClient(app)
    token = test_client.post("/api/auth/sign-in", json={"username": "test-approver", "password": TEST_PASSWORD})
    test_client.headers["Authorization"] = f"Bearer {token.json()['token']}"
    return test_client


def test_accounts_endpoints_end_to_end(client):
    base = "/api/bookkeeping/accounts"
    added = client.post(base, json={"code": "6999", "name": "Test Supplies", "xero_type": "Expense"}).json()
    assert (added["ytd_cents"], added["can_delete"], added["used_by_posting_rules"]) == (0, True, False)
    inventory = next(a for a in client.get(base).json() if a["code"] == "1290")
    assert (inventory["can_delete"], inventory["used_by_posting_rules"]) == (False, True)

    assert client.post(f"{base}/tax-rate", json={"account_ids": [added["id"]], "tax_rate": "VAT"}).status_code == 400
    assert client.post(f"{base}/archive", json={"account_ids": [added["id"]]}).json() == {"archived": 1}
    assert client.post(f"{base}/delete", json={"account_ids": [added["id"]]}).json() == {"deleted": 1}

    assert client.get(f"{base}/export").text.startswith("*Code,*Name,*Type,*Tax Code,Description,YTD")
    assert client.get(f"{base}/pdf").content.startswith(b"%PDF")
    preview = client.post(f"{base}/import", files={"file": ("chart.csv", CHART_HEADER + "6999,New,Expense,,\n")})
    assert preview.json()["added"] == ["6999 New"]
