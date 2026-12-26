"""The papers customers agree to: which version counts, and who agreed to which (#448)."""

from datetime import date, timedelta

import pytest
from conftest import sign_in

from cardlot.services import papers

TODAY = date.today()
AGREED_TO = [key for key, needs_agreement in papers.PAPERS.items() if needs_agreement]


@pytest.fixture
def folder(tmp_path, monkeypatch):
    """Papers a lawyer has finished, instead of the drafts."""
    folder = tmp_path / "TEST-papers"
    for key in papers.PAPERS:
        write(folder, key, TODAY - timedelta(days=30), "The first text.")
    for name in ("versions", "current", "announced", "to_agree", "agree"):
        monkeypatch.setitem(getattr(papers, name).__globals__, "FOLDER", folder)
        defaults = getattr(papers, name).__defaults__
        monkeypatch.setattr(getattr(papers, name), "__defaults__", (*defaults[:-1], folder))
    return folder


def write(folder, key, day, text):
    (folder / key).mkdir(parents=True, exist_ok=True)
    (folder / key / f"{day}.md").write_text(f"# TEST {key}\n\n{text}\n", encoding="utf-8")


def asked(client, headers):
    return {paper["key"]: paper["counts_from"] for paper in to_agree(client, headers)}


def to_agree(client, headers):
    return client.get("/api/papers/to-agree", headers=headers).json()["to_agree"]


def agree(client, headers, seen):
    return client.post("/api/papers/agree", json={"seen": seen}, headers=headers)


def test_every_paper_can_be_read_without_signing_in(client):
    listed = client.get("/api/papers").json()
    assert [paper["key"] for paper in listed] == list(papers.PAPERS)
    for paper in listed:
        found = client.get(f"/api/papers/{paper['key']}").json()
        assert found["title"] and found["text"] and "\r" not in found["text"]
    assert client.get("/api/papers/..%2Fmodels").status_code == 404
    assert client.get("/api/papers/no-such-paper").status_code == 404
    assert client.get("/api/papers/terms?version=2001-01-01").status_code == 404


def test_nobody_is_asked_to_agree_to_a_draft(client):
    assert all(paper["is_draft"] for paper in client.get("/api/papers").json())
    assert to_agree(client, sign_in(client, "test-approver")) == []


def test_the_owner_agrees_once_and_it_is_kept_who_when_and_to_what(client, folder):
    owner, accountant = sign_in(client, "test-approver"), sign_in(client, "test-accountant")
    seen = asked(client, owner)
    assert list(seen) == AGREED_TO
    assert to_agree(client, accountant) == [] and agree(client, accountant, seen).status_code == 403

    assert agree(client, owner, seen).status_code == 200
    assert to_agree(client, owner) == [] and agree(client, owner, seen).status_code == 400
    kept = client.get("/api/papers/agreements", headers=owner).json()
    assert {row["paper"]: row["version"] for row in kept} == seen
    assert {row["username"] for row in kept} == {"test-approver"} and all(row["agreed_at"] for row in kept)


def test_a_change_is_announced_before_it_counts(client, folder):
    owner = sign_in(client, "test-approver")
    agree(client, owner, asked(client, owner))
    soon = TODAY + timedelta(days=30)
    write(folder, "terms", soon, "What changed: The price.\n\nThe second text.")

    [paper] = to_agree(client, owner)
    assert (paper["counts_from"], paper["what_changed"]) == (str(soon), "The price.")
    read = client.get("/api/papers/terms").json()
    assert read["text"] == "The first text." and len(read["versions"]) == 2  # what counts today
    assert client.get(f"/api/papers/terms?version={soon}").json()["text"] == "The second text."

    assert agree(client, owner, {"terms": str(TODAY - timedelta(days=30))}).status_code == 400  # not the one asked for
    assert agree(client, owner, {"terms": str(soon)}).status_code == 200
    assert to_agree(client, owner) == []
