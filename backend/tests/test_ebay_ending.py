"""Ending an eBay listing from CARDLOT (#231, step 2), against a stand-in for eBay. Every card and listing is made up."""

import pytest
from conftest import TEST_PASSWORD, sign_in
from fastapi.testclient import TestClient
from sqlalchemy import select
from test_card_shows import URL, bought, opened, sale

from cardlot.api import create_app
from cardlot.db import session_scope
from cardlot.ebay import CONNECTION_FAILED, EbayError
from cardlot.models import AuditLog, Card, CardStatus, EbayConnection, Notification, RestoreNote, Role
from cardlot.services import token_cipher
from cardlot.services.auth import create_user
from cardlot.services.chart import add_recommended_accounts
from cardlot.services.ebay_account import TOKEN_KEY_PURPOSE
from cardlot.services.notifications import EBAY_LISTING_NOT_ENDED

LIST = "/api/sabo/still-live"
SWITCH = "/api/sabo/ebay-auto-end"
ITEM = "110000000001"
OFFER = "TEST-offer-1"


class EndingEbay:
    """Answers like EbayClient for ending listings. Each offer is live until withdrawn."""

    client_secret = "TEST-secret"
    environment = "production"

    def __init__(self):
        self.withdrawn, self.published = [], []
        self.withdraw_error = None  # an EbayError to raise instead of withdrawing
        self.sold_offers = set()  # offers whose listing already sold on eBay
        self.stays_live = False  # eBay takes the withdraw but the listing is still for sale

    def seller_token(self, refresh_token):
        assert refresh_token == "TEST-refresh"
        return "TEST-token"

    def withdraw_offer(self, token, offer_id):
        assert token == "TEST-token"
        if self.withdraw_error:
            raise self.withdraw_error
        self.withdrawn.append(offer_id)

    def publish_offer(self, _token, offer_id):
        self.withdrawn.remove(offer_id)
        self.published.append(offer_id)
        return ITEM

    def listing_url(self, listing_id):
        return f"https://ebay.test/itm/{listing_id}"

    def offer(self, _token, offer_id):
        return {**self._offer(offer_id), "pricingSummary": {"price": {"currency": "USD", "value": "24.99"}}}

    def _offer(self, offer_id):
        sold = 1 if offer_id in self.sold_offers else 0
        if offer_id in self.withdrawn and not self.stays_live:
            listing = {"listingId": ITEM, "listingStatus": "ENDED", "soldQuantity": sold}
            return {"offerId": offer_id, "status": "UNPUBLISHED", "listing": listing}
        listing = {"listingId": ITEM, "listingStatus": "ACTIVE", "soldQuantity": sold}
        return {"offerId": offer_id, "status": "PUBLISHED", "listing": listing}


@pytest.fixture
def ebay():
    return EndingEbay()


def make_client(tmp_path, ebay, connected=True):
    app = create_app(f"sqlite:///{tmp_path / 'test.db'}", tmp_path / "files", ebay=ebay)
    with session_scope(app.state.session_factory) as session:
        add_recommended_accounts(session)
        for name, role in (("approver", Role.APPROVER), ("partner", Role.PARTNER), ("accountant", Role.ACCOUNTANT)):
            create_user(session, f"test-{name}", TEST_PASSWORD, role)
        if connected:
            encrypted = token_cipher.encrypt(TOKEN_KEY_PURPOSE, ebay.client_secret, "TEST-refresh")
            session.add(EbayConnection(environment=ebay.environment, refresh_token_encrypted=encrypted))
    return TestClient(app)


@pytest.fixture
def client(tmp_path, ebay):
    return make_client(tmp_path, ebay)


@pytest.fixture
def headers(client):
    return sign_in(client, "test-approver")


def listed(client, card_id, item=ITEM, offer=OFFER):
    with client.app.state.session_factory() as session:
        card = session.get(Card, card_id)
        card.status, card.ebay_item_id, card.ebay_offer_id = CardStatus.LISTED, item, offer
        session.commit()


def switch_on(client, headers):
    assert client.put(SWITCH, json={"on": True}, headers=headers).json()["on"] is True


def on_hold_after_a_restore(client):
    with client.app.state.session_factory() as session:
        session.add(RestoreNote(backup_name="CARDLOT-backup-TEST.zip", ebay_hold=True))
        session.commit()


def sold_at_a_show(client, headers, *card_ids):
    path = f"{URL}/{opened(client, headers)['id']}"
    answer = client.post(f"{path}/sales", json=sale(*card_ids), headers=headers)
    assert answer.status_code in (200, 201), answer.text


def taken_off(client, headers, card_id):
    body = {"card_ids": [card_id], "changes": {"status": "hold"}}
    assert client.patch("/api/inventory/cards/bulk", json=body, headers=headers).status_code == 200


def not_ended_notices(client):
    with client.app.state.session_factory() as session:
        return list(session.scalars(select(Notification).where(Notification.kind == EBAY_LISTING_NOT_ENDED)))


def audit_details(client, action):
    with client.app.state.session_factory() as session:
        return list(session.scalars(select(AuditLog.detail).where(AuditLog.action == action)))


def test_the_switch_starts_off_and_only_jesse_can_change_it(client, headers):
    assert client.get(SWITCH, headers=headers).json() == {
        "on": False,
        "changed_at": None,
        "changed_by": "",
        "can_change": True,
    }
    for name in ("test-partner", "test-accountant"):
        other = sign_in(client, name)
        assert client.get(SWITCH, headers=other).json()["can_change"] is False
        assert client.put(SWITCH, json={"on": True}, headers=other).status_code == 403
    assert client.get(SWITCH, headers=headers).json()["on"] is False
    switch_on(client, headers)
    assert client.get(SWITCH, headers=headers).json()["changed_by"] == "test-approver"
    assert audit_details(client, "ebay.auto_end") == ["on"]


def test_with_the_switch_off_nothing_ends_without_a_click(client, headers, ebay):
    [card_id] = bought(client, headers, "TEST A")
    listed(client, card_id)
    taken_off(client, headers, card_id)
    assert ebay.withdrawn == []
    [row] = client.get(LIST, headers=headers).json()
    assert (row["can_end"], row["end_problem"]) == (True, "")

    accountant = sign_in(client, "test-accountant")
    assert client.post(f"{LIST}/{row['id']}/end", headers=accountant).status_code == 403
    assert client.post(f"{LIST}/{row['id']}/end", headers=headers).json() == {"ended": True}
    assert ebay.withdrawn == [OFFER]
    assert client.get(LIST, headers=headers).json() == []
    assert len(audit_details(client, "ebay.listing_ended")) == 1


def test_with_the_switch_on_a_card_sold_at_a_show_ends_its_listing_at_once(client, headers, ebay):
    first, second = bought(client, headers, "TEST A", "TEST B")
    listed(client, first)
    listed(client, second, item="110000000002", offer="")  # listed on eBay by hand
    switch_on(client, headers)
    sold_at_a_show(client, headers, first, second)
    assert ebay.withdrawn == [OFFER]
    [row] = client.get(LIST, headers=headers).json()
    assert (row["card_id"], row["can_end"]) == (second, False)
    assert not_ended_notices(client) == []
    with client.app.state.session_factory() as session:
        who = session.scalars(select(AuditLog.username).where(AuditLog.action == "ebay.listing_ended")).all()
    assert who == ["system"]


def test_ebay_down_the_sale_saves_and_the_card_stays_on_the_list_with_a_notice(client, headers, ebay):
    first, second = bought(client, headers, "TEST A", "TEST B")
    listed(client, first)
    listed(client, second, item="110000000002", offer="TEST-offer-2")
    switch_on(client, headers)
    ebay.withdraw_error = EbayError(CONNECTION_FAILED, "Could not reach eBay. Check the internet and try again.")
    sold_at_a_show(client, headers, first, second)
    with client.app.state.session_factory() as session:
        assert {session.get(Card, first).status, session.get(Card, second).status} == {CardStatus.SOLD}
    rows = client.get(LIST, headers=headers).json()
    assert [row["card_id"] for row in rows] == [first, second]
    assert all("Could not reach eBay" in row["end_problem"] for row in rows)
    [notice] = not_ended_notices(client)  # one for the whole show
    assert notice.title == "2 cards may still be for sale on eBay"

    refused = client.post(f"{LIST}/{rows[0]['id']}/end", headers=headers)
    assert refused.status_code == 400 and "Could not reach eBay" in refused.json()["detail"]
    assert len(client.get(LIST, headers=headers).json()) == 2

    ebay.withdraw_error = None
    assert client.post(f"{LIST}/{rows[0]['id']}/end", headers=headers).status_code == 200
    assert [row["card_id"] for row in client.get(LIST, headers=headers).json()] == [second]


def test_a_listing_that_still_shows_for_sale_is_not_ticked_off(client, headers, ebay):
    [card_id] = bought(client, headers, "TEST A")
    listed(client, card_id)
    taken_off(client, headers, card_id)
    ebay.stays_live = True
    [row] = client.get(LIST, headers=headers).json()
    refused = client.post(f"{LIST}/{row['id']}/end", headers=headers)
    assert refused.status_code == 400 and "still shows the listing" in refused.json()["detail"]
    assert len(client.get(LIST, headers=headers).json()) == 1


def test_a_listing_that_already_ended_on_ebay_comes_off_the_list(client, headers, ebay):
    [card_id] = bought(client, headers, "TEST A")
    listed(client, card_id)
    taken_off(client, headers, card_id)
    ebay.withdrawn.append(OFFER)  # someone ended it on eBay already, so eBay refuses to withdraw it again
    ebay.withdraw_error = EbayError("25713", "eBay refused: This offer is not published. (25713)", 400)
    [row] = client.get(LIST, headers=headers).json()
    assert client.post(f"{LIST}/{row['id']}/end", headers=headers).status_code == 200
    assert client.get(LIST, headers=headers).json() == []


def test_a_listing_that_already_sold_on_ebay_says_so_and_stays(client, headers, ebay):
    [card_id] = bought(client, headers, "TEST A")
    listed(client, card_id)
    switch_on(client, headers)
    ebay.sold_offers.add(OFFER)
    sold_at_a_show(client, headers, card_id)
    [row] = client.get(LIST, headers=headers).json()
    assert "sold twice" in row["end_problem"]
    [notice] = not_ended_notices(client)
    assert "sold twice" in notice.body


def test_a_listing_made_by_hand_keeps_only_the_tick_box(client, headers, ebay):
    [card_id] = bought(client, headers, "TEST A")
    listed(client, card_id, offer="")
    taken_off(client, headers, card_id)
    [row] = client.get(LIST, headers=headers).json()
    assert row["can_end"] is False
    refused = client.post(f"{LIST}/{row['id']}/end", headers=headers)
    assert refused.status_code == 400 and "made on eBay by hand" in refused.json()["detail"]
    assert ebay.withdrawn == []


def test_without_ebay_connected_nothing_is_tried_and_nothing_is_said(tmp_path, ebay):
    client = make_client(tmp_path, ebay, connected=False)
    headers = sign_in(client, "test-approver")
    [card_id] = bought(client, headers, "TEST A")
    listed(client, card_id)
    switch_on(client, headers)
    sold_at_a_show(client, headers, card_id)
    assert ebay.withdrawn == []
    [row] = client.get(LIST, headers=headers).json()
    assert (row["can_end"], row["end_problem"]) == (False, "")
    assert not_ended_notices(client) == []
    refused = client.post(f"{LIST}/{row['id']}/end", headers=headers)
    assert refused.status_code == 400 and "not connected" in refused.json()["detail"]


def test_after_a_restore_nothing_ends_on_ebay_by_a_click_or_by_itself(client, headers, ebay):
    first, second = bought(client, headers, "TEST A", "TEST B")
    listed(client, first)
    listed(client, second, item="110000000002", offer="TEST-offer-2")
    on_hold_after_a_restore(client)
    switch_on(client, headers)
    sold_at_a_show(client, headers, first)  # the sale still saves
    assert ebay.withdrawn == []
    [row] = client.get(LIST, headers=headers).json()
    assert row["card_id"] == first and "after a restore" in row["end_problem"]
    assert len(not_ended_notices(client)) == 1
    taken_off(client, headers, second)
    rows = client.get(LIST, headers=headers).json()
    clicked = client.post(f"{LIST}/{rows[-1]['id']}/end", headers=headers)
    assert clicked.status_code == 400 and "after a restore" in clicked.json()["detail"]
    assert ebay.withdrawn == []


def test_a_group_with_copies_left_keeps_its_listing(client, headers, ebay):
    [group] = bought(client, headers, "TEST lot of 3", group_count=3)
    listed(client, group)
    switch_on(client, headers)
    sold_at_a_show(client, headers, group)  # one of three leaves; two are still for sale on eBay
    assert ebay.withdrawn == []
    [row] = client.get(LIST, headers=headers).json()
    assert (row["card_id"], row["end_problem"]) == (group, "")
    assert not_ended_notices(client) == []


def whatnot_show(client, headers, card_id, result):
    """A card on a Whatnot show's list, and then its result."""
    show = {"name": "TEST stream", "show_date": "2026-12-20", "cards": [{"card_id": card_id, "listed_cents": 1000}]}
    made = client.post("/api/whatnot/shows", json=show, headers=headers)
    assert made.status_code in (200, 201), made.text

    def finish():
        body = {"results": [{"card_id": card_id, "result": result}]}
        done = client.post(f"/api/whatnot/shows/{made.json()['id']}/results", json=body, headers=headers)
        assert done.status_code in (200, 201), done.text

    return finish


def status_of(client, card_id):
    with client.app.state.session_factory() as session:
        return session.get(Card, card_id).status


def test_a_card_put_in_a_whatnot_show_ends_and_can_be_listed_again_if_it_does_not_sell(client, headers, ebay):
    [card_id] = bought(client, headers, "TEST A")
    listed(client, card_id)
    switch_on(client, headers)
    finish = whatnot_show(client, headers, card_id, "no_bids")
    assert ebay.withdrawn == [OFFER]  # it stays Listed on the show's list, but eBay can't sell it during the stream
    assert client.get("/api/sabo/list-again", headers=headers).json() == []
    finish()
    assert status_of(client, card_id) == CardStatus.HOLD
    [offered] = client.get("/api/sabo/list-again", headers=headers).json()
    assert ebay.published == []  # only a click lists it
    assert client.post(f"/api/sabo/list-again/{offered['id']}", headers=headers).status_code == 200
    assert ebay.published == [OFFER] and status_of(client, card_id) == CardStatus.LISTED
    assert client.get("/api/sabo/list-again", headers=headers).json() == []


def test_a_card_back_from_a_whatnot_show_whose_listing_still_stands_stays_listed(client, headers, ebay):
    [card_id] = bought(client, headers, "TEST A")
    listed(client, card_id)
    whatnot_show(client, headers, card_id, "no_bids")()
    assert status_of(client, card_id) == CardStatus.LISTED
    assert client.get(LIST, headers=headers).json() == [] and ebay.withdrawn == []


def test_an_undone_sale_does_not_say_listed_when_its_listing_was_ended(client, headers, ebay):
    [card_id] = bought(client, headers, "TEST A")
    listed(client, card_id)
    switch_on(client, headers)
    path = f"{URL}/{opened(client, headers)['id']}"
    client.post(f"{path}/sales", json=sale(card_id), headers=headers)
    assert ebay.withdrawn == [OFFER]
    client.delete(f"{path}/sales/test-sale-1", headers=headers)
    assert status_of(client, card_id) == CardStatus.HOLD
    assert len(client.get("/api/sabo/list-again", headers=headers).json()) == 1


def test_the_last_copy_of_a_group_ends_its_listing(client, headers, ebay):
    [group] = bought(client, headers, "TEST lot of 2", group_count=2)
    listed(client, group)
    switch_on(client, headers)
    path = f"{URL}/{opened(client, headers)['id']}"
    client.post(f"{path}/sales", json=sale(group), headers=headers)
    assert ebay.withdrawn == []
    client.post(f"{path}/sales", json=sale(group, key="test-sale-2"), headers=headers)
    assert ebay.withdrawn == [OFFER]
