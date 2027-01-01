"""Look around first (#441): a made-up business that never mixes with the real one."""

import pytest
from conftest import sign_in

from cardlot.look_around import FOLDER, HEADER
from cardlot.models import BusinessChoice
from cardlot.practice_copy import MARKER_FILE_NAME

OPEN = "/api/first-start/look-around"
LOOKING = {HEADER: "yes"}


@pytest.fixture
def owner(client):
    return sign_in(client, "test-approver")


def test_it_is_a_business_of_its_own(client, owner, tmp_path):
    assert client.post(OPEN, headers=owner).json() == {"ready": True}
    there = owner | LOOKING
    assert client.get("/api/business", headers=there).json()["legal_name"] == "Corner Card Co."
    assert len(client.get("/api/performance/sales?date_from=2000-01-01&date_to=2100-01-01", headers=there).json()) > 50
    assert client.get("/api/business", headers=there).json()["first_start"] == ""
    assert (tmp_path / FOLDER / MARKER_FILE_NAME).exists()


def test_what_is_saved_there_never_gets_into_the_real_one(client, owner):
    client.post(OPEN, headers=owner)
    real = client.get("/api/business", headers=owner).json()
    changed = client.put("/api/business", headers=owner | LOOKING, json={"legal_name": "Changed there", "state": "OH"})
    assert changed.status_code == 200
    assert client.get("/api/business", headers=owner).json() == real
    # A tab that was opened in the one can't save in the other by mistake.
    account = client.get("/api/auth/me", headers=owner | LOOKING).json()["account"]
    wrong = client.put("/api/business", headers=owner | {"x-cardlot-account": account}, json={"legal_name": "Mixed up"})
    assert wrong.status_code == 412


def test_it_connects_to_nothing(client, owner):
    client.post(OPEN, headers=owner)
    there = owner | LOOKING
    assert client.post("/api/connections/whatnot/key", headers=there, json={"key": "x" * 30}).status_code == 400
    assert not [row for row in client.get("/api/connections", headers=there).json() if row["can_sign_in"]]


def test_only_who_sets_this_business_up_gets_in(client, owner):
    client.post(OPEN, headers=owner)
    assert client.get("/api/business", headers=LOOKING).status_code == 401
    other = sign_in(client, "test-accountant")
    assert client.get("/api/business", headers=other | LOOKING).status_code == 403
    # Nobody gets in by saying they are its owner already.
    assert (
        client.get("/api/business", headers=LOOKING | {"x-cardlot-desk-person": "look-around-owner"}).status_code == 401
    )


def test_a_request_for_it_never_reaches_the_real_one(client, owner):
    real = client.get("/api/business", headers=owner).json()
    over = client.put("/api/business", headers=owner | LOOKING, json={"legal_name": "Nowhere to go"})
    assert over.status_code == 410
    assert client.get("/api/business", headers=owner).json() == real


def test_a_cardlot_that_was_there_already_has_none(client, owner):
    with client.app.state.session_factory() as session:
        session.delete(session.get_one(BusinessChoice, "first_start"))
        session.commit()
    assert client.post(OPEN, headers=owner).status_code == 404


def test_a_folder_that_isnt_its_own_stays(client, owner, tmp_path):
    (tmp_path / FOLDER).mkdir()
    (tmp_path / FOLDER / "somebody's.txt").write_text("keep me")
    assert client.post(OPEN, headers=owner).status_code == 400
    assert (tmp_path / FOLDER / "somebody's.txt").exists()


def test_one_that_could_not_be_thrown_away_whole_is_made_anew_later(client, owner, tmp_path, monkeypatch):
    client.post(OPEN, headers=owner)
    made_up = client.app.state.look_around
    made_up._made_on = "yesterday"

    def still_open(path, *_args, **_more):
        raise PermissionError(f"{path} is open in another program")  # as on Windows

    with monkeypatch.context() as patch, pytest.raises(PermissionError):
        patch.setattr("pathlib.Path.unlink", still_open)
        made_up.open()
    assert (tmp_path / FOLDER / MARKER_FILE_NAME).exists()
    assert client.get("/api/business", headers=owner | LOOKING).status_code == 410
    assert client.post(OPEN, headers=owner).json() == {"ready": True}
    assert client.get("/api/business", headers=owner | LOOKING).json()["legal_name"] == "Corner Card Co."
