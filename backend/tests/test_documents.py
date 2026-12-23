"""Company documents (issue 151). Files here are tiny synthetic stand-ins."""

import io
import zipfile

import pytest
from conftest import TEST_PASSWORD, sign_in

from cardlot.db import session_scope
from cardlot.models import Role
from cardlot.services import documents
from cardlot.services.auth import create_user

PDF = b"%PDF-1.4\n% TEST paper\n"
NEWER_PDF = b"%PDF-1.4\n% TEST paper, next year\n"
TAX, INSURANCE = "Tax and licenses", "Insurance"


def zip_with(*names):
    packed = io.BytesIO()
    with zipfile.ZipFile(packed, "w") as archive:
        for name in names:
            archive.writestr(name, "TEST")
    return packed.getvalue()


@pytest.fixture
def partner(client):
    with session_scope(client.app.state.session_factory) as session:
        create_user(session, "test-partner", TEST_PASSWORD, Role.PARTNER)
    return sign_in(client, "test-partner")


@pytest.fixture
def accountant(client):
    return sign_in(client, "test-accountant")


def upload(client, headers, name="TEST license.pdf", folder=TAX, data=PDF):
    return client.post("/api/documents", files={"file": (name, data)}, data={"folder": folder}, headers=headers)


def replace(client, headers, document_id, name="TEST license 2027.pdf", data=NEWER_PDF):
    return client.post(f"/api/documents/{document_id}/versions", files={"file": (name, data)}, headers=headers)


def listed(client, headers, **query):
    return client.get("/api/documents", params=query, headers=headers).json()["documents"]


def history_texts(client, headers):
    page = client.get("/api/audit-log", params={"area": "Documents"}, headers=headers).json()
    return [event["text"] for event in reversed(page["events"])]


@pytest.mark.parametrize("username", ["test-approver", "test-partner"])
def test_every_partner_can_do_every_step_and_history_shows_it(client, partner, username):
    me = sign_in(client, username)
    first = upload(client, me).json()
    url = f"/api/documents/{first['id']}"
    assert [each["id"] for each in listed(client, me, search="LICENSE", folder=TAX)] == [first["id"]]
    assert listed(client, me, search="nothing like it") == [] == listed(client, me, folder=INSURANCE)

    renamed = client.patch(url, json={"name": "TEST sales tax"}, headers=me).json()
    assert renamed["name"] == "TEST sales tax.pdf"
    assert client.patch(url, json={"folder": INSURANCE}, headers=me).json()["folder"] == INSURANCE
    second = replace(client, me, first["id"]).json()
    assert client.delete(f"/api/documents/{second['id']}", headers=me).status_code == 200
    assert listed(client, me) == []
    assert [each["id"] for each in listed(client, me, deleted=True)] == [second["id"]]
    assert client.post(f"/api/documents/{second['id']}/restore", headers=me).status_code == 200
    assert [each["id"] for each in listed(client, me)] == [second["id"]] and listed(client, me, deleted=True) == []

    assert history_texts(client, me) == [
        "Added the document TEST license.pdf in Tax and licenses",
        "Renamed a document: TEST license.pdf is now TEST sales tax.pdf, in Tax and licenses",
        "Moved the document TEST sales tax.pdf from Tax and licenses to Insurance",
        "Uploaded a new version: TEST license 2027.pdf in Insurance, in place of TEST sales tax.pdf",
        "Deleted the document TEST license 2027.pdf from Insurance",
        "Restored the document TEST license 2027.pdf in Insurance",
    ]


def test_earlier_versions_survive_a_replace(client, partner):
    first = upload(client, partner).json()
    second = replace(client, partner, first["id"]).json()
    third = replace(client, partner, second["id"], "TEST license 2028.pdf").json()

    [shown] = listed(client, partner)
    assert shown["id"] == third["id"]
    assert [each["id"] for each in shown["earlier_versions"]] == [second["id"], first["id"]]
    assert client.get(first["url"], headers=partner).content == PDF
    assert client.get(second["url"], headers=partner).content == NEWER_PDF

    # An earlier version can't be changed any more, and a deleted one has to be restored first.
    old = f"/api/documents/{first['id']}"
    for refused in (
        replace(client, partner, first["id"]),
        client.delete(old, headers=partner),
        client.patch(old, json={"name": "TEST other"}, headers=partner),
    ):
        assert refused.status_code == 400 and "newer version" in refused.json()["detail"]
    client.delete(f"/api/documents/{third['id']}", headers=partner)
    refused = replace(client, partner, third["id"])
    assert refused.status_code == 400 and "Restore it first" in refused.json()["detail"]
    assert client.get(first["url"], headers=partner).content == PDF


def test_a_file_is_a_download_under_a_made_up_name(client, partner, tmp_path):
    saved = upload(client, partner, "../../résumé\u202e of TEST.pdf").json()
    assert saved["name"] == "résumé of TEST.pdf"
    sent = client.get(saved["url"], headers=partner)
    assert sent.headers["content-disposition"].startswith("attachment; filename*=utf-8''r%C3%A9sum%C3%A9")
    assert sent.headers["x-content-type-options"] == "nosniff"
    [stored] = (tmp_path / "files" / "documents").iterdir()
    assert "TEST" not in stored.name and stored.read_bytes() == PDF


@pytest.mark.parametrize(
    ("name", "data"),
    [
        ("TEST photo.jpg", b"\xff\xd8\xff\xe0TEST"),
        ("TEST letter.docx", zip_with("[Content_Types].xml", "word/document.xml")),
        ("TEST sheet.XLSX", zip_with("[Content_Types].xml", "xl/workbook.xml")),
        ("TEST old sheet.xls", b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1TEST"),
        ("TEST list.csv", "name,städte\n".encode()),
        ("TEST package.zip", zip_with("report.csv")),
    ],
)
def test_the_other_kinds_are_kept(client, partner, name, data):
    assert upload(client, partner, name, data=data).status_code == 201


@pytest.mark.parametrize(
    ("name", "data"),
    [
        ("TEST page.html", b"<script>alert(1)</script>"),
        ("TEST tool.exe", b"MZ\0\0"),
        ("no ending", PDF),
        ("TEST page.pdf", b"<script>alert(1)</script>"),
        ("TEST tool.csv", b"MZ\0\0"),
        ("TEST letter.docx", zip_with("tool.exe")),
        ("TEST broken.zip", b"PK\x03\x04 TEST"),
        ("TEST empty.pdf", b""),
    ],
)
def test_other_files_are_refused(client, partner, tmp_path, name, data):
    assert upload(client, partner, name, data=data).status_code == 400
    assert listed(client, partner) == [] and not (tmp_path / "files" / "documents").exists()


def test_a_file_that_is_too_big_is_refused(client, partner, monkeypatch):
    monkeypatch.setattr(documents, "MAX_DOCUMENT_BYTES", len(PDF))
    kept = upload(client, partner)
    assert kept.status_code == 201
    assert upload(client, partner, data=PDF + b"x").status_code == 400
    assert replace(client, partner, kept.json()["id"], data=PDF + b"x").status_code == 400


def test_nothing_works_without_signing_in(client, partner):
    saved = upload(client, partner).json()
    url = f"/api/documents/{saved['id']}"
    answers = [
        client.get("/api/documents"),
        client.get(saved["url"]),
        client.patch(url, json={"name": "TEST"}),
        client.delete(url),
        client.post(f"{url}/restore"),
        upload(client, {}),
        replace(client, {}, saved["id"]),
    ]
    assert {answer.status_code for answer in answers} == {401}


def test_the_accountant_reads_two_folders_and_changes_nothing(client, partner, accountant):
    tax = upload(client, partner).json()
    old_private = upload(client, partner, "TEST policy.pdf", INSURANCE).json()
    private = replace(client, partner, old_private["id"], "TEST policy 2027.pdf").json()

    page = client.get("/api/documents", headers=accountant).json()
    assert page["folders"] == ["Tax and licenses", "Year-end packages"]
    assert [each["id"] for each in page["documents"]] == [tax["id"]]
    assert client.get(tax["url"], headers=accountant).content == PDF
    assert client.get("/api/documents", params={"folder": INSURANCE}, headers=accountant).status_code == 403
    assert client.get(private["url"], headers=accountant).status_code == 403
    assert client.get(old_private["url"], headers=accountant).status_code == 403
    assert history_texts(client, accountant) == []

    url = f"/api/documents/{tax['id']}"
    refused = [
        upload(client, accountant),
        replace(client, accountant, tax["id"]),
        client.patch(url, json={"name": "TEST"}, headers=accountant),
        client.patch(url, json={"folder": "Year-end packages"}, headers=accountant),
        client.delete(url, headers=accountant),
        client.post(f"{url}/restore", headers=accountant),
    ]
    assert {answer.status_code for answer in refused} == {403}

    # Moving a paper out of the accountant's folders takes its earlier versions along, and deleting opens nothing.
    replace(client, partner, tax["id"])
    [current] = listed(client, partner, folder=TAX)
    client.patch(f"/api/documents/{current['id']}", json={"folder": INSURANCE}, headers=partner)
    client.delete(f"/api/documents/{current['id']}", headers=partner)
    assert client.get(tax["url"], headers=accountant).status_code == 403
    assert listed(client, accountant, deleted=True) == []
