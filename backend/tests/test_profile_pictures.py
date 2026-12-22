"""Profile pictures and the account menu's sign-in flag (issue 177). Pictures here are drawn in the test."""

import io

from conftest import TEST_PASSWORD, sign_in
from PIL import Image

from cardlot.db import session_scope
from cardlot.models import Role
from cardlot.services.auth import create_user


def drawn_photo(width=900, height=600) -> bytes:
    """A made-up photo with a GPS position in its hidden data, which must not be kept."""
    picture = Image.new("RGB", (width, height), (30, 90, 200))
    exif = Image.Exif()
    exif[0x8825] = {1: "N", 2: (40.0, 26.0, 46.0)}
    data = io.BytesIO()
    picture.save(data, "JPEG", exif=exif.tobytes())
    return data.getvalue()


def upload(client, headers, data, name="test.jpg"):
    return client.put("/api/users/me/picture", files={"file": (name, data, "image/jpeg")}, headers=headers)


def test_a_picture_is_kept_small_square_and_without_hidden_data_and_others_see_it(client):
    approver = sign_in(client, "test-approver")
    saved = upload(client, approver, drawn_photo())
    assert saved.status_code == 200, saved.text
    url = saved.json()["picture_url"]
    assert url.startswith(f"/api/users/{saved.json()['id']}/picture?v=")

    accountant = sign_in(client, "test-accountant")
    shown = client.get(url, headers=accountant)
    assert shown.status_code == 200 and shown.headers["content-type"] == "image/jpeg"
    kept = Image.open(io.BytesIO(shown.content))
    assert kept.size == (256, 256) and not kept.getexif()
    listed = {u["username"]: u["picture_url"] for u in client.get("/api/users", headers=accountant).json()}
    assert listed["test-approver"] == url and listed["test-accountant"] is None
    assert client.get(url).status_code == 401  # only for signed-in people


def test_each_person_changes_only_their_own_picture(client):
    with session_scope(client.app.state.session_factory) as session:
        create_user(session, "test-partner", TEST_PASSWORD, Role.PARTNER)
    approver, partner = sign_in(client, "test-approver"), sign_in(client, "test-partner")
    mine = upload(client, approver, drawn_photo()).json()["picture_url"]

    theirs = upload(client, partner, drawn_photo(300, 300)).json()
    assert theirs["username"] == "test-partner" and theirs["picture_url"] != mine
    approver_id = mine.split("/")[3]
    for method in ("put", "delete", "patch", "post"):
        call = getattr(client, method)(f"/api/users/{approver_id}/picture", headers=partner)
        assert call.status_code in (404, 405), method
    assert client.get("/api/auth/me", headers=approver).json()["picture_url"] == mine

    removed = client.delete("/api/users/me/picture", headers=partner).json()
    assert removed["picture_url"] is None
    assert client.get("/api/auth/me", headers=approver).json()["picture_url"] == mine


def test_only_pictures_are_taken(client):
    headers = sign_in(client, "test-approver")
    assert upload(client, headers, b"%PDF-1.4 TEST", "bill.pdf").status_code == 400
    assert upload(client, headers, b"\xff\xd8\xff" + b"TEST not really a jpeg").status_code == 400


def test_me_says_whether_sign_in_is_on(client):
    headers = sign_in(client, "test-approver")
    client.app.state.sign_in_required = True
    assert client.get("/api/auth/me", headers=headers).json()["sign_in_on"] is True
    client.app.state.sign_in_required = False
    assert client.get("/api/auth/me", headers=headers).json()["sign_in_on"] is False
