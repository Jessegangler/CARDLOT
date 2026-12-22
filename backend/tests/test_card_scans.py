"""The pictures on the add-inventory forms: reading them with a stand-in reader, and iPhone photos."""

import io

import pillow_heif
from conftest import sign_in
from PIL import Image
from test_inventory import bought_card

from cardlot.card_reader import CardReaderError, CardReading, load_card_reader

URL = "/api/inventory/card-scans"
JPEG = b"\xff\xd8\xffTEST"
PNG = b"\x89PNG\r\n\x1a\nTEST"


class FakeReader:
    def __init__(self):
        self.pictures = []

    def read(self, front, back):
        self.pictures = [front, back]
        if front.data.endswith(b"blurry"):
            raise CardReaderError("Too blurry. Take the photo again.")
        return CardReading(player="Sam Testman", sport="Hockey", year="2025-26", is_rookie=True, unsure=["year"])


def iphone_photo():
    photo = io.BytesIO()
    pillow_heif.from_pillow(Image.new("RGB", (64, 90), "red")).save(photo)
    return photo.getvalue()


def test_without_a_reader_there_is_nothing_to_fill_in(client):
    assert load_card_reader() is None
    answer = client.post(URL, files={"front": ("front.jpg", JPEG)}, headers=sign_in(client, "test-approver"))
    assert answer.status_code == 200 and answer.json() is None


def test_a_connected_reader_gets_both_sides_and_its_answer_comes_back(client):
    headers = sign_in(client, "test-approver")
    client.app.state.card_reader = reader = FakeReader()
    files = {"front": ("front.heic", iphone_photo()), "back": ("back.png", PNG)}
    answer = client.post(URL, files=files, headers=headers).json()
    assert (answer["player"], answer["is_rookie"], answer["team"], answer["unsure"]) == (
        "Sam Testman",
        True,
        "",
        ["year"],
    )
    assert [picture.content_type for picture in reader.pictures] == ["image/jpeg", "image/png"]
    assert client.get("/api/inventory/contents", headers=headers).json()["cards"] == 0

    client.post(URL, files={"front": ("front.jpg", JPEG)}, headers=headers)
    assert reader.pictures[1] is None


def test_pictures_that_cannot_be_read_are_refused(client):
    headers = sign_in(client, "test-approver")
    client.app.state.card_reader = FakeReader()
    blurry = client.post(URL, files={"front": ("front.jpg", JPEG + b"blurry")}, headers=headers)
    assert blurry.status_code == 400 and "Too blurry" in blurry.json()["detail"]
    assert client.post(URL, files={"front": ("scan.pdf", b"%PDF")}, headers=headers).status_code == 400
    accountant = sign_in(client, "test-accountant")
    assert client.post(URL, files={"front": ("front.jpg", JPEG)}, headers=accountant).status_code == 403


def test_an_iphone_photo_is_kept_as_a_jpeg(client):
    headers = sign_in(client, "test-approver")
    url = f"/api/sabo/cards/{bought_card(client, headers)['id']}/photos/front"
    assert client.put(url, files={"file": ("IMG_1.HEIC", iphone_photo())}, headers=headers).status_code == 200
    kept = client.get(url, headers=headers)
    assert kept.headers["content-type"] == "image/jpeg"
    assert Image.open(io.BytesIO(kept.content)).size == (64, 90)

    broken = client.put(url, files={"file": ("IMG_2.HEIC", iphone_photo()[:60])}, headers=headers)
    assert broken.status_code == 400 and "can't be opened" in broken.json()["detail"]
