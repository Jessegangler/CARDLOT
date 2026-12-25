"""Beta testing › Clear the data › Cards only: it empties the inventory, and the sheet fills it again (issue 92)."""

import csv
import io
import os
from datetime import date, datetime

import pytest
from conftest import TEST_PASSWORD, THIS_PC, THIS_PC_ADDRESS, sign_in
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from test_go_live import full_sheet, workbook_bytes

from cardlot.api import create_app
from cardlot.db import session_scope
from cardlot.models import Card, JournalLine, Role
from cardlot.practice_copy import open_practice_folder
from cardlot.services import backup_zip
from cardlot.services.auth import create_user
from cardlot.services.statements import trial_balance

CLEAR = "/api/beta-testing/clear"
CARDS = {"what": "cards"}
CONTENTS = "/api/inventory/contents"
FIGURES = (
    "/api/inventory/cards",
    "/api/inventory/cards/filter-choices",
    "/api/inventory/summary",
    "/api/performance/data-check",
    "/api/performance/lots",
    "/api/performance/sales?date_from=2026-01-01&date_to=2026-12-31",
)
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


@pytest.fixture
def client(practice_client):
    return practice_client


@pytest.fixture
def headers(client):
    return sign_in(client, "test-approver")


def upload_sheet(client, headers, sheet):
    files = {"files": ("TEST inventory.xlsx", workbook_bytes(sheet), XLSX)}
    response = client.post(
        "/api/bookkeeping/uploads", files=files, data={"expected_kind": "inventory_sheet"}, headers=headers
    )
    assert response.status_code == 200, response.text


def upload_csv(client, headers, sheet):
    text = io.StringIO()
    csv.writer(text).writerows(
        [f"{cell:%m/%d/%Y}" if isinstance(cell, datetime) else cell for cell in row] for row in sheet
    )
    files = {"files": ("TEST inventory.csv", text.getvalue().encode(), "text/csv")}
    response = client.post(
        "/api/bookkeeping/uploads", files=files, data={"expected_kind": "inventory_sheet"}, headers=headers
    )
    assert response.status_code == 200, response.text


def figures(client, headers):
    """What the inventory, Home and Performance screens are drawn from."""
    return {path: client.get(path, headers=headers).json() for path in FIGURES}


def post(client, headers, path, **body):
    body = {"entry_date": date.today().isoformat(), "reference": "TEST", "post_now": True} | body
    response = client.post(f"/api/bookkeeping/events/{path}", json=body, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def buy(client, headers, name):
    cards = [{"description": name, "price_cents": 500}]
    return post(client, headers, "purchase", cards=cards, cards_total_cents=500, payment={"method": "bank"})["cards"][0]


def serials(client):
    with client.app.state.session_factory() as session:
        return dict(session.execute(select(Card.serial, Card.description).order_by(Card.serial)).all())


def test_it_backs_up_then_empties_the_inventory_and_leaves_the_books(client, headers, tmp_path):
    upload_sheet(client, headers, full_sheet())
    buy(client, headers, "TEST bought")
    with client.app.state.session_factory() as session:
        books_before = trial_balance(session, date.today())
        lines_before = session.scalar(select(func.count(JournalLine.id)))

    done = client.post(CLEAR, json=CARDS, headers=headers).json()

    assert client.get(CONTENTS, headers=headers).json() == {"cards": 0, "sold_in_app": 0}
    with client.app.state.session_factory() as session:
        assert trial_balance(session, date.today()) == books_before
        assert session.scalar(select(func.count(JournalLine.id))) == lines_before
    assert backup_zip.check_zip(tmp_path / "backups" / done["backup"])["cards"] == 6

    upload_sheet(client, headers, full_sheet())
    assert list(serials(client)) == [f"CL-00000{number}" for number in range(1, 6)]


def test_every_page_goes_empty_and_the_csv_brings_it_all_back(client, headers):
    never_filled = figures(client, headers)
    upload_csv(client, headers, full_sheet())
    filled = figures(client, headers)
    assert all(filled[path] != never_filled[path] for path in FIGURES)

    client.post(CLEAR, json=CARDS, headers=headers)
    assert figures(client, headers) == never_filled

    upload_csv(client, headers, full_sheet())
    assert figures(client, headers) == filled


def test_cards_sold_in_the_app_stay_and_the_sheet_does_not_add_them_twice(client, headers):
    sheet = full_sheet()
    upload_sheet(client, headers, sheet)
    listed = next(serial for serial, name in serials(client).items() if name == "TEST Listed")
    with client.app.state.session_factory() as session:
        listed_id = session.scalar(select(Card.id).where(Card.serial == listed))
    extra = buy(client, headers, "TEST bought")
    for card_id in (listed_id, extra["id"]):
        cards = [{"card_id": card_id, "price_cents": 900}]
        post(client, headers, "direct-sale", cards=cards, payment_method="venmo", buyer_state="OH")

    assert client.get(CONTENTS, headers=headers).json() == {"cards": 6, "sold_in_app": 2}
    client.post(CLEAR, json=CARDS, headers=headers)
    assert client.get(CONTENTS, headers=headers).json() == {"cards": 2, "sold_in_app": 2}

    # The sheet has grown, so its last row would get the serial of the card that was bought and sold in the app.
    sheet.append(["TEST New", "TEST lot", datetime(2026, 6, 1), 1.0, 1.0] + [None] * 7)
    upload_sheet(client, headers, sheet)
    names = serials(client)
    assert sorted(names.values()) == sorted([row[0] for row in sheet[1:]] + ["TEST bought"])
    assert (names["CL-000004"], names["CL-000006"], names["CL-000007"]) == ("TEST Listed", "TEST bought", "TEST New")


def test_only_the_approver(client, tmp_path):
    assert client.post(CLEAR, json=CARDS, headers=sign_in(client, "test-accountant")).status_code == 403
    assert not (tmp_path / "backups").exists()


def test_without_a_backup_nothing_is_removed(client, headers):
    upload_sheet(client, headers, full_sheet())
    client.app.state.backup_plan = None
    assert client.post(CLEAR, json=CARDS, headers=headers).status_code == 403
    assert client.get(CONTENTS, headers=headers).json()["cards"] == 5


def test_it_works_from_a_windows_folder(tmp_path):
    """A colon and backslashes, as in C:\\Users: SQLAlchemy changes them when it writes the address out."""
    # On Windows the folder has both already, and a second drive letter is not a path there.
    name = "TEST.db" if os.name == "nt" else r"C:\Users\TEST.db"
    open_practice_folder(tmp_path)
    app = create_app(
        f"sqlite:///{tmp_path / name}", tmp_path / "files", backups_dir=tmp_path / "backups", practice_copy=True
    )
    with session_scope(app.state.session_factory) as session:
        create_user(session, "test-approver", TEST_PASSWORD, Role.APPROVER)
        session.add(Card(serial="CL-000001", description="TEST"))
    client = TestClient(app, base_url=THIS_PC, client=THIS_PC_ADDRESS)

    done = client.post(CLEAR, json=CARDS, headers=sign_in(client, "test-approver"))

    assert done.status_code == 200, done.text
    with session_scope(app.state.session_factory) as session:
        assert session.scalar(select(func.count(Card.id))) == 0
    assert (tmp_path / "backups" / done.json()["backup"]).exists()


def test_a_backup_that_cannot_be_made_says_why_and_nothing_is_removed(client, headers, tmp_path):
    upload_sheet(client, headers, full_sheet())
    (tmp_path / "backups").write_text("TEST: a file where the folder should be")
    refused = client.post(CLEAR, json=CARDS, headers=headers)
    assert refused.status_code == 400
    assert refused.json()["detail"].startswith("The backup file was not made: ")
    assert refused.json()["detail"].endswith("Nothing was cleared.")
    assert client.get(CONTENTS, headers=headers).json()["cards"] == 5
