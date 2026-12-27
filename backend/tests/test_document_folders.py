"""The business's own folders for company papers (#494)."""

from conftest import sign_in

FOLDERS = "/api/business/folders"
PDF = ("lease.pdf", b"%PDF-1.4 TEST", "application/pdf")


def upload(client, owner, folder):
    return client.post("/api/documents", headers=owner, data={"folder": folder}, files={"file": PDF})


def shown(client, owner):
    return client.get("/api/documents", headers=owner).json()


def test_renaming_a_folder_takes_its_papers_along_the_deleted_ones_too(client):
    owner = sign_in(client, "test-approver")
    kept, deleted = [upload(client, owner, "Partners").json()["id"] for _ in range(2)]
    client.delete(f"/api/documents/{deleted}", headers=owner)

    assert client.patch(FOLDERS, headers=owner, json={"name": "Partners", "new_name": "Lease"}).status_code == 200

    assert [(each["id"], each["folder"]) for each in shown(client, owner)["documents"]] == [(kept, "Lease")]
    gone = client.get("/api/documents?deleted=true", headers=owner).json()["documents"]
    assert [each["folder"] for each in gone] == ["Lease"]
    assert "Partners" not in shown(client, owner)["folders"]
    assert upload(client, owner, "Partners").status_code >= 400


def test_a_hidden_folder_takes_nothing_new_and_shows_while_it_holds_a_paper(client):
    owner = sign_in(client, "test-approver")
    upload(client, owner, "Banking")
    for name in ("Banking", "Insurance"):
        client.patch(FOLDERS, headers=owner, json={"name": name, "hidden": True})

    papers = shown(client, owner)
    assert "Banking" in papers["folders"] and "Insurance" not in papers["folders"]
    assert papers["hidden_folders"] == ["Banking"]
    assert upload(client, owner, "Banking").status_code >= 400


def test_an_added_folder_takes_papers_and_the_accountant_s_stay_as_they_are(client):
    owner = sign_in(client, "test-approver")
    assert client.post(FOLDERS, headers=owner, json={"name": "Leases"}).status_code == 200
    assert upload(client, owner, "Leases").status_code == 201
    assert client.post(FOLDERS, headers=owner, json={"name": "leases"}).status_code >= 400
    for change in ({"new_name": "Taxes"}, {"hidden": True}):
        answer = client.patch(FOLDERS, headers=owner, json={"name": "Tax and licenses", **change})
        assert answer.status_code >= 400
    accountant = sign_in(client, "test-accountant")
    assert shown(client, accountant)["folders"] == ["Tax and licenses", "Year-end packages"]
