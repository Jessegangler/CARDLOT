""" "Download everything" (#446): what is in the file, what is not, and who may have it. All of it is made up."""

import io
import threading
import time
import zipfile
from datetime import date, timedelta

import pytest
from conftest import BANK, TEST_PASSWORD, account_id, sign_in
from sqlalchemy import select
from test_export_sheets import add_awkward_cards, journal, rows_of

from cardlot.db import session_scope
from cardlot.models import (
    AuthToken,
    BankConnection,
    CardPhoto,
    Contact,
    Document,
    EbayConnection,
    MileageLeg,
    PhotoSide,
    Receipt,
    Role,
    Sale,
    SaleItem,
    User,
)
from cardlot.models import Channel as Ch
from cardlot.services import download_everything
from cardlot.services.auth import create_user

EVERYTHING = "/api/download-everything"
SECRETS = ("TEST-SECRET-EBAY", "TEST-SECRET-BANK", "TEST-SECRET-OUTSIDE")


@pytest.fixture
def headers(client):
    return sign_in(client, "test-approver")


def make(client, headers) -> dict:
    assert client.post(EVERYTHING, headers=headers).status_code == 200
    for _ in range(200):
        status = client.get(EVERYTHING, headers=headers).json()
        if not status["making"]:
            return status
        time.sleep(0.05)
    raise AssertionError("It was never ready.")


def test_the_file_has_everything_and_no_secrets(client, headers, tmp_path):
    outside = tmp_path / "outside.jpg"
    outside.write_bytes(b"TEST-SECRET-OUTSIDE")
    for folder in ("card-photos", "receipts", "documents"):
        (tmp_path / "files" / folder).mkdir(parents=True)
        (tmp_path / "files" / folder / "a.jpg").write_bytes(f"TEST {folder}".encode())
    (tmp_path / "files" / "card-photos" / "link.jpg").symlink_to(outside)
    with session_scope(client.app.state.session_factory) as session:
        card = add_awkward_cards(session)[7]
        entry = journal(session, date(2026, 5, 1), BANK, "4000", 3000)
        buyer = Contact(name="TEST Buyer", reach="@test")
        sale = Sale(channel=Ch.DIRECT, sale_date=date(2026, 5, 1), entry_id=entry.id, shipping_cents=150)
        session.add_all([buyer, sale])
        session.flush()
        sale.buyer_contact_id = buyer.id
        session.add_all(
            [
                SaleItem(sale_id=sale.id, card_id=card.id, price_cents=3000, cost_cents=500),
                CardPhoto(card_id=card.id, side=PhotoSide.FRONT, stored_name="a.jpg", content_type="image/jpeg"),
                CardPhoto(card_id=card.id, side=PhotoSide.BACK, stored_name="link.jpg", content_type="image/jpeg"),
                Receipt(
                    entry_id=entry.id, file_name="../TEST?.jpg", stored_name="a.jpg", content_type="", size_bytes=1
                ),
                Document(name="TEST lease.jpg", folder="Banking", file_key="a.jpg", size=1, content_type=""),
                MileageLeg(trip_date=date(2026, 5, 1), driver="TEST", from_place="A", to_place="B", miles_tenths=324),
                EbayConnection(environment="sandbox", refresh_token_encrypted=SECRETS[0]),
                BankConnection(
                    account_id=account_id(session, BANK),
                    environment="sandbox",
                    institution_name="TEST",
                    access_token_encrypted=SECRETS[1],
                    start_date=date(2026, 1, 1),
                ),
            ]
        )
        hidden = [
            *session.scalars(select(User.password_hash)),
            *session.scalars(select(AuthToken.token_hash)),
            *SECRETS,
        ]

    status = make(client, headers)
    assert status["problem"] == ""
    answer = client.get(f"{EVERYTHING}/{status['download']['name']}", headers=headers)
    archive = zipfile.ZipFile(io.BytesIO(answer.content))
    names = archive.namelist()
    receipt = f"receipts/2026-05-01 entry {entry.id} (1) .._TEST_.jpg"
    assert archive.read("photos/CL-000008-front.jpg") == b"TEST card-photos"
    assert archive.read(receipt) == b"TEST receipts"
    assert archive.read("documents/Banking/1 TEST lease.jpg") == b"TEST documents"
    assert "photos/CL-000008-back.jpg" not in names
    assert "1 files weren't on the disk" in archive.read("START HERE.html").decode()
    (sold,) = rows_of(archive, "sales.xlsx", "Cards sold")
    assert (sold["Inventory number"], sold["Price"], sold["Cost"]) == ("CL-000008", 30, 5)
    assert rows_of(archive, "sales.xlsx", "Sales")[0]["Buyer"] == "TEST Buyer"
    assert "TEST Buyer" in {row["Name"] for row in rows_of(archive, "contacts.xlsx", "Contacts")}
    assert rows_of(archive, "mileage.xlsx", "Mileage")[0]["Miles"] == 32.4
    assert rows_of(archive, "cards-of-others.xlsx", "Cards of others")[0]["Owner"] == "TEST Owner"
    everything = b"".join(_unpacked(archive))
    assert b"TEST theirs" in everything
    assert [secret for secret in hidden if secret and secret.encode() in everything] == []


def _unpacked(archive):
    for name in archive.namelist():
        data = archive.read(name)
        yield data
        if name.endswith(".xlsx"):
            yield from _unpacked(zipfile.ZipFile(io.BytesIO(data)))


def test_only_the_owner_makes_and_downloads_it(client, headers):
    name = make(client, headers)["download"]["name"]
    with session_scope(client.app.state.session_factory) as session:
        create_user(session, "test-partner", TEST_PASSWORD, Role.PARTNER)
    for username in ("test-partner", "test-accountant"):
        theirs = sign_in(client, username)
        assert client.post(EVERYTHING, headers=theirs).status_code == 403
        assert client.get(EVERYTHING, headers=theirs).status_code == 403
        assert client.get(f"{EVERYTHING}/{name}", headers=theirs).status_code == 403
    assert client.get(f"{EVERYTHING}/..%2Ftest.db", headers=headers).status_code == 404


def test_a_full_disk_stops_it_and_old_files_go(client, headers, tmp_path, monkeypatch):
    folder = tmp_path / "downloads"
    first = make(client, headers)["download"]["name"]
    time.sleep(1.1)  # the name has the second in it
    second = make(client, headers)["download"]["name"]
    assert [path.name for path in folder.iterdir()] == [second] != [first]

    with monkeypatch.context() as patched:
        patched.setattr(download_everything, "SPARE_BYTES", 10**18)
        failed = make(client, headers)
    assert "nearly full" in failed["problem"] and failed["download"]["name"] == second

    (folder / f"{second}.cardlot-part").write_bytes(b"TEST left behind")
    (folder / "making-TEST").mkdir()
    (folder / "TEST mine.zip").write_bytes(b"TEST")
    monkeypatch.setattr(download_everything, "KEPT_FOR", timedelta(0))
    stop = threading.Event()
    monkeypatch.setattr(stop, "wait", lambda _seconds: stop.set())
    client.app.state.download_maker.keep_tidy(stop)
    assert [path.name for path in folder.iterdir()] == ["TEST mine.zip"]
