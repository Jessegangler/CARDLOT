"""Receipt photos and PDFs attached to an entry (issue 37). Files here are tiny synthetic stand-ins."""

from conftest import account_ids, sign_in

JPEG = b"\xff\xd8\xff\xe0" + b"TEST-RECEIPT" * 10
PDF = b"%PDF-1.4\n% TEST receipt\n"


def make_entry(client, headers):
    ids = account_ids(client, headers)
    body = {
        "entry_date": "2026-12-15",
        "reference": "TEST supplies",
        "lines": [
            {"account_id": ids["6030"], "debit_cents": 500, "description": "TEST"},
            {"account_id": ids["JLJCARDLOT LLC"], "credit_cents": 500},
        ],
    }
    return client.post("/api/bookkeeping/entries", json=body, headers=headers).json()["id"]


def test_attach_list_and_view_receipts(client):
    headers = sign_in(client, "test-approver")
    entry_id = make_entry(client, headers)

    photo = client.post(
        f"/api/bookkeeping/entries/{entry_id}/receipt",
        files={"file": ("../../receipt.jpg", JPEG, "image/jpeg")},
        headers=headers,
    )
    assert photo.status_code == 201
    assert photo.json()["file_name"] == "receipt.jpg" and photo.json()["content_type"] == "image/jpeg"
    client.post(f"/api/bookkeeping/entries/{entry_id}/receipt", files={"file": ("bill.pdf", PDF)}, headers=headers)

    listed = client.get(f"/api/bookkeeping/entries/{entry_id}/receipts", headers=headers).json()
    assert [r["content_type"] for r in listed] == ["image/jpeg", "application/pdf"]
    shown = client.get(listed[0]["url"], headers=headers)
    assert shown.status_code == 200 and shown.content == JPEG
    assert shown.headers["content-type"] == "image/jpeg"
    assert client.get(listed[0]["url"]).status_code == 401


def test_receipt_is_checked_by_its_content(client):
    headers = sign_in(client, "test-approver")
    entry_id = make_entry(client, headers)
    url = f"/api/bookkeeping/entries/{entry_id}/receipt"

    fake = client.post(url, files={"file": ("receipt.jpg", b"<html>not a photo</html>", "image/jpeg")}, headers=headers)
    assert fake.status_code == 400 and "photo" in fake.json()["detail"]
    assert client.post(url, files={"file": ("empty.jpg", b"")}, headers=headers).status_code == 400
    missing = client.post("/api/bookkeeping/entries/999/receipt", files={"file": ("r.jpg", JPEG)}, headers=headers)
    assert missing.status_code == 404


def test_accountant_cannot_attach(client):
    entry_id = make_entry(client, sign_in(client, "test-approver"))
    accountant = sign_in(client, "test-accountant")
    response = client.post(
        f"/api/bookkeeping/entries/{entry_id}/receipt", files={"file": ("r.jpg", JPEG)}, headers=accountant
    )
    assert response.status_code == 403
    assert client.get(f"/api/bookkeeping/entries/{entry_id}/receipts", headers=accountant).json() == []
