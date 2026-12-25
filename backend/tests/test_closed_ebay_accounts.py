"""eBay's account deletion notices (#462), with stand-ins for eBay and the receiver. Made-up people only."""

import base64
import json
import re
from datetime import timedelta

import pytest
from conftest import get_user
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker
from test_ebay_client import client, server  # noqa: F401 (fixtures)
from test_ebay_payouts import CASE_1, stock_card

from cardlot.ebay import EbayError, NoticeKey
from cardlot.ebay_notices import Notice, NoticeReceiver
from cardlot.errors import BookkeepingError
from cardlot.imports import ebay_payout
from cardlot.models import (
    Card,
    CardStatus,
    EbayConnection,
    EbayHealth,
    EbaySkippedListing,
    JournalEntry,
    Notification,
    Payout,
    StillLiveOnEbay,
    utcnow,
)
from cardlot.services import closed_ebay_accounts, ebay_health, ebay_payouts, uploads

US, SOMEONE = "TEST-our-user-id", "TEST-stranger"
PRIVATE_KEY = ec.generate_private_key(ec.SECP256R1())
PUBLIC_PEM = (
    PRIVATE_KEY.public_key()
    .public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
    .decode()
    .replace("\n", "")  # eBay sends it on one line
)

# The example in eBay's own SDK (event-notification-nodejs-sdk, test/test.json): a made-up person, a real signature.
EBAY_EXAMPLE_KEY = NoticeKey(
    "-----BEGIN PUBLIC KEY-----MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEZhhxXKtR+TOvtDbgTPCkSof02qgBB7IsYOyf76ilExJ/upAa/"
    "vKIKheOoCyOpcLmi4t0b4uepb7LLjmMr90FUg==-----END PUBLIC KEY-----",
    "SHA1",
)
EBAY_EXAMPLE_SIGNATURE = (
    "eyJhbGciOiJlY2RzYSIsImtpZCI6Ijk5MzYyNjFhLTdkN2ItNDYyMS1hMGYxLTk2Y2NiNDI4YWY0OSIsInNpZ25hdHVyZSI6Ik1FWUNJUUNmeGZ"
    "JV3V4bVdjSUJRSjljNS9YN2lHREpxczJSQ0dzQkVhQWppbnlycmZBSWhBSVY2d0djVGlCdVY1S0pVaWYyaG9reXJMK1E5c3NIa2FkK214Mm5FRT"
    "I1dyIsImRpZ2VzdCI6IlNIQTEifQ=="
)
EBAY_EXAMPLE = {
    "metadata": {"topic": "MARKETPLACE_ACCOUNT_DELETION", "schemaVersion": "1.0", "deprecated": False},
    "notification": {
        "notificationId": "49feeaeb-4982-42d9-a377-9645b8479411_33f7e043-fed8-442b-9d44-791923bd9a6d",
        "eventDate": "2021-03-19T20:43:59.462Z",
        "publishDate": "2021-03-19T20:43:59.679Z",
        "publishAttemptCount": 1,
        "data": {
            "username": "test_user",
            "userId": "ma8vp1jySJC",
            "eiasToken": "nY+sHZ2PrBmdj6wVnY+sEZ2PrA2dj6wJnY+gAZGEpwmdj6x9nY+seQ==",
        },
    },
}


class FakeEbay:
    environment = "production"

    def __init__(self):
        self.keys, self.asked, self.problem = {"TEST-key": NoticeKey(PUBLIC_PEM, "SHA1")}, [], None

    def notice_key(self, key_id):
        self.asked.append(key_id)
        if self.problem:
            raise self.problem
        return self.keys.get(key_id)


class FakeReceiver:
    def __init__(self):
        self.notices, self.problem = {}, None

    def add(self, body, signature):
        number = len(self.notices) + 1
        self.notices[number] = Notice(number, body, signature)

    def waiting(self, after):
        if self.problem:
            raise self.problem
        return [notice for number, notice in sorted(self.notices.items()) if number > after][:200]

    def picked_up(self, ids):
        for number in ids:
            self.notices.pop(number, None)


def signed(user_id, key_id="TEST-key", private_key=PRIVATE_KEY, topic="MARKETPLACE_ACCOUNT_DELETION"):
    body = json.dumps({"metadata": {"topic": topic}, "notification": {"data": {"userId": user_id}}})
    signature = base64.b64encode(private_key.sign(body.encode(), ec.ECDSA(hashes.SHA1()))).decode()
    header = {"alg": "ecdsa", "kid": key_id, "signature": signature, "digest": "SHA1"}
    return body, base64.b64encode(json.dumps(header).encode()).decode()


@pytest.fixture
def ebay():
    return FakeEbay()


@pytest.fixture
def receiver():
    return FakeReceiver()


@pytest.fixture
def look(session, ebay, receiver, tmp_path):
    factory = sessionmaker(bind=session.get_bind(), expire_on_commit=False)

    def one_round():
        session.commit()
        closed_ebay_accounts.look(factory, ebay, receiver, tmp_path)
        session.expire_all()

    return one_round


@pytest.fixture
def our_card(session, approver_user):
    """Connected to eBay, a payout in the books, and one card listed."""
    stock_card(session, approver_user)
    ebay_payouts.import_ebay_file(session, approver_user, CASE_1, "TEST.csv")
    card = stock_card(session, approver_user, description="2024 TEST Listed")
    card.status, card.ebay_item_id, card.ebay_offer_id = CardStatus.LISTED, "110000000001", "TEST-offer"
    session.add(EbayConnection(environment="production", refresh_token_encrypted="TEST", ebay_user_id=US))
    session.add(StillLiveOnEbay(card_id=card.id, how="direct", ebay_item_id="110000000001", ebay_offer_id="TEST-offer"))
    session.commit()
    return card


@pytest.fixture
def approver_user(session):
    return get_user(session, "test-approver")


def connections(session):
    return session.scalars(select(EbayConnection)).all()


def test_ebays_own_example_is_accepted_and_a_changed_one_is_not(session, ebay, receiver, look, monkeypatch):
    ebay.keys["9936261a-7d7b-4621-a0f1-96ccb428af49"] = EBAY_EXAMPLE_KEY
    closed = []
    monkeypatch.setattr(
        closed_ebay_accounts, "_forget_seller", lambda _session, user_id, _files: closed.append(user_id)
    )
    receiver.add(json.dumps(EBAY_EXAMPLE, separators=(",", ":")), EBAY_EXAMPLE_SIGNATURE)
    receiver.add(json.dumps(EBAY_EXAMPLE, indent=2), EBAY_EXAMPLE_SIGNATURE)
    look()
    assert closed == ["ma8vp1jySJC"]
    changed = {**EBAY_EXAMPLE, "notification": {"data": {"userId": US}}}
    receiver.add(json.dumps(changed, separators=(",", ":")), EBAY_EXAMPLE_SIGNATURE)
    look()
    assert closed == ["ma8vp1jySJC"] and receiver.notices == {}


def test_our_own_closed_account_goes_and_the_books_stay(session, receiver, look, our_card, tmp_path):
    session.add(EbaySkippedListing(ebay_item_id="110000000002"))
    entries = len(session.scalars(select(JournalEntry)).all())
    receiver.add(*signed(US))
    look()
    assert connections(session) == [] and receiver.notices == {}
    card = session.get(Card, our_card.id)
    assert (card.status, card.ebay_item_id, card.ebay_offer_id) == (CardStatus.HOLD, "", "")
    left = session.scalars(select(StillLiveOnEbay)).one()
    assert session.scalars(select(EbaySkippedListing)).all() == []
    assert left.ended_at is not None and left.ebay_item_id == left.ebay_offer_id == ""
    assert len(session.scalars(select(JournalEntry)).all()) == entries
    assert session.scalars(select(Payout)).one().lines[0].order_number == "TEST-ORDER-1"
    assert [notice.title for notice in session.scalars(select(Notification))] == ["Your eBay account was closed"]
    assert US not in "".join(path.name + path.read_text() for path in tmp_path.rglob("*") if path.is_file())

    receiver.add(*signed(US))  # sent twice
    look()
    assert len(session.scalars(select(Notification)).all()) == 1


def test_a_card_waiting_for_its_payout_keeps_its_numbers(session, receiver, look, our_card):
    our_card.ebay_order_id = "00-00000-00001"
    receiver.add(*signed(US))
    look()
    card = session.get(Card, our_card.id)
    assert (card.ebay_order_id, card.ebay_item_id) == ("00-00000-00001", "110000000001")


def test_a_stranger_or_another_kind_of_notice_changes_nothing(session, receiver, look, our_card):
    receiver.add(*signed(SOMEONE))
    receiver.add(*signed(US, topic="TEST_OTHER_TOPIC"))
    look()
    assert len(connections(session)) == 1 and receiver.notices == {}
    assert session.get(Card, our_card.id).status == CardStatus.LISTED


def test_a_false_notice_is_thrown_away_and_deletes_nothing(session, receiver, look, our_card):
    body, _ = signed(US)
    receiver.add(*signed(US, private_key=ec.generate_private_key(ec.SECP256R1())))
    receiver.add(*signed(US, key_id="TEST-made-up"))
    receiver.add(*signed(US, key_id="../../token"))
    for signature in ("", "not base64", base64.b64encode(b"[]").decode(), base64.b64encode(b"{}").decode()):
        receiver.add(body, signature)
    receiver.add("not json", signed(US)[1])
    look()
    assert receiver.notices == {}
    assert len(connections(session)) == 1 and session.get(Card, our_card.id).ebay_item_id


@pytest.mark.parametrize("deep_part", ["body", "signature"])
def test_a_message_too_deep_to_read_is_false_and_holds_nothing_up(
    session, receiver, look, our_card, monkeypatch, deep_part
):
    """Which depth is too much differs per Python version, so the stand-in says it."""
    deep, real_loads = "[[[[TEST", json.loads

    def loads(text, *args, **kwargs):
        if text in (deep, deep.encode()):
            raise RecursionError
        return real_loads(text, *args, **kwargs)

    monkeypatch.setattr(closed_ebay_accounts.json, "loads", loads)
    if deep_part == "body":
        receiver.add(deep, signed(US)[1])
    else:
        receiver.add(signed(US)[0], base64.b64encode(deep.encode()).decode())
    look()
    assert receiver.notices == {} and len(connections(session)) == 1
    receiver.add(deep, signed(US)[1])
    receiver.add(*signed(US))
    look()
    assert receiver.notices == {} and connections(session) == []


def test_1500_in_a_day_all_come_in_with_one_question_to_ebay(session, ebay, receiver, look, our_card):
    for number in range(1499):
        receiver.add(*signed(f"TEST-{number}"))
    receiver.add(*signed(US))
    look()
    assert receiver.notices == {} and connections(session) == [] and ebay.asked == ["TEST-key"]


def test_made_up_keys_cant_use_up_our_calls(session, ebay, receiver, look, our_card):
    for number in range(30):
        receiver.add(*signed(US, key_id=f"TEST-made-up-{number}"))
    look()
    assert len(ebay.asked) == closed_ebay_accounts.MOST_KEYS_PER_ROUND and len(receiver.notices) == 10
    look()
    assert receiver.notices == {} and len(connections(session)) == 1


@pytest.mark.parametrize(
    "key_or_problem", [EbayError("TEST", "eBay is down", 500), NoticeKey(PUBLIC_PEM, "TEST-new-digest")]
)
def test_a_notice_that_cant_be_checked_yet_waits(session, ebay, receiver, look, our_card, key_or_problem):
    if isinstance(key_or_problem, EbayError):
        ebay.problem = key_or_problem
    else:
        ebay.keys["TEST-key"] = key_or_problem
    receiver.add(*signed(US))
    look()
    assert len(receiver.notices) == 1 and len(connections(session)) == 1
    ebay.problem, ebay.keys["TEST-key"] = None, NoticeKey(PUBLIC_PEM, "SHA1")
    look()
    assert receiver.notices == {} and connections(session) == []


def test_the_bell_rings_after_a_day_without_picking_up(session, receiver, look, our_card):
    session.delete(session.scalars(select(StillLiveOnEbay)).one())
    receiver.problem = BookkeepingError("TEST can't reach it.")
    look()
    assert session.scalars(select(Notification)).all() == []
    session.scalars(select(EbayHealth)).one().notices_failing_since = utcnow() - timedelta(hours=25)
    look()
    (rung,) = session.scalars(select(Notification))
    assert "notices can't be picked up" in rung.title and "TEST can't reach it." in rung.body
    receiver.problem = None
    look()
    assert session.scalars(select(Notification)).all() == [] and ebay_health.problem_now(session) is None


def test_a_sign_in_without_ebays_id_stops_the_pick_up(session, ebay, receiver, look, our_card, monkeypatch):
    """Otherwise a notice about our own account would be taken for a stranger's, and thrown away."""
    connections(session)[0].ebay_user_id = ""
    monkeypatch.setattr(closed_ebay_accounts.ebay_account, "refresh_token", lambda *_: "TEST-refresh")

    def refuse(*_):
        raise EbayError("invalid_scope", "TEST refused", 400)

    ebay.seller_token = refuse
    receiver.add(*signed(US))
    look()
    assert len(receiver.notices) == 1
    assert "Connect eBay again" in session.scalars(select(EbayHealth)).one().notices_reason
    ebay.seller_token, ebay.signed_in_user = lambda *_: "TEST-token", lambda _token: US
    look()
    assert receiver.notices == {} and connections(session) == []


def test_a_restored_backup_does_not_bring_the_account_back(session, receiver, look, our_card, tmp_path):
    receiver.add(*signed(US))
    look()
    card = session.get(Card, our_card.id)
    card.status, card.ebay_item_id = CardStatus.LISTED, "110000000001"  # as it was in the backup
    before = utcnow() - timedelta(days=3)
    session.add(
        EbayConnection(environment="production", refresh_token_encrypted="TEST", ebay_user_id=US, connected_at=before)
    )
    session.commit()
    closed_ebay_accounts.forget_again(session, tmp_path)
    assert connections(session) == [] and card.ebay_item_id == ""

    # eBay opened the account again, and someone signed in after that.
    later = utcnow() + timedelta(minutes=1)
    session.add(
        EbayConnection(environment="production", refresh_token_encrypted="TEST", ebay_user_id=US, connected_at=later)
    )
    session.commit()
    closed_ebay_accounts.forget_again(session, tmp_path)
    assert len(connections(session)) == 1


BUYER_FILE = "\n".join(
    [
        '"Seller","test-seller"',
        '"Amount","41.03 USD"',
        "",
        '"Transaction creation date","Type","Order number","Buyer username","Buyer name","Ship to city",'
        '"Ship to province/region/state","Ship to zip","Ship to country","Net amount","Payout ID","Item subtotal",'
        '"Shipping and handling","Gross transaction amount","Item title"',
        '"Dec 10, 2026","Order","TEST-1","TEST-username","TÉST Name","TEST City","OH","00000","US","41.03","TEST-P",'
        '"40.00","1.03","41.03","2023 TEST, ""Rookie"""',
        '"Dec 11, 2026","Hold","--","--","--","--","--","--","--","0.00","TEST-P","0.00","0.00","0.00","--"',
    ]
).encode()


def test_saved_payout_files_say_nothing_about_buyers(tmp_path):
    uploads.keep_copy(BUYER_FILE, "new.csv", tmp_path)
    folder = tmp_path / uploads.UPLOADS_FOLDER
    for name in ("old.csv", "old.CSV.txt", "OLD2.CSV", "no-ending"):  # kept before #462
        (folder / name).write_bytes(BUYER_FILE)
    # Not readable as a CSV: the csv module refuses a cell this long.
    damaged = b'"Transaction creation date","Buyer name"\n"' + b"x" * 200_000
    (folder / "damaged.csv").write_bytes(damaged)
    (folder / "bank.csv").write_bytes(b"Date,Buyer name\n1/1/2026,TEST\n")
    uploads.forget_buyers(tmp_path)
    assert (folder / "damaged.csv").read_bytes() == damaged
    for name in ("new.csv", "old.csv", "old.CSV.txt", "OLD2.CSV", "no-ending"):
        kept = (folder / name).read_bytes()
        assert not re.search("TEST-username|TÉST Name|TEST City|00000", kept.decode("utf-8-sig"))
        assert ebay_payout.parse(kept) == ebay_payout.parse(BUYER_FILE)  # nothing the books use is lost
        assert ebay_payout.without_buyers(kept) == kept
    assert (folder / "bank.csv").read_bytes() == b"Date,Buyer name\n1/1/2026,TEST\n"


def test_the_key_is_asked_for_once_and_an_unknown_one_is_none(client, server):  # noqa: F811
    path = "/commerce/notification/v1/public_key/"
    server.answers[f"{path}TEST-key"] = (200, {"key": PUBLIC_PEM, "algorithm": "ECDSA", "digest": "SHA1"})
    server.answers[f"{path}TEST-made-up"] = (404, {"errors": [{"errorId": 1, "message": "TEST"}]})
    assert client.notice_key("TEST-key") == client.notice_key("TEST-key") == NoticeKey(PUBLIC_PEM, "SHA1")
    assert [asked[1] for asked in server.asked].count(f"{path}TEST-key") == 1
    assert client.notice_key("TEST-made-up") is None


def test_a_refusal_of_our_own_keys_is_not_a_false_notice(client, server):  # noqa: F811
    server.answers["/identity/v1/oauth2/token"] = (400, {"error": "invalid_scope"})
    with pytest.raises(EbayError):
        client.notice_key("TEST-key")


def test_the_receiver_makes_the_same_token():
    """The same password and address as in receiver/test/receiver.test.js."""
    receiver = NoticeReceiver("https://notices.test/", "TEST-password-of-at-least-32-characters")
    assert receiver.address_for_ebay == "https://notices.test/ebay-closed-accounts"
    assert receiver.verification_token == "2af6e10706e5704a0ef0a3af4a0057a0a42b089541f8d50742fdc5ffa427fb07"


@pytest.mark.parametrize("address, password", [("http://notices.test", "x" * 32), ("https://notices.test", "short")])
def test_an_unsafe_receiver_is_never_asked(address, password):
    with pytest.raises(BookkeepingError, match="must"):
        NoticeReceiver(address, password).waiting(0)
