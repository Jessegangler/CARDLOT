"""Lots and "pick your card" on eBay (#477), with a stand-in for eBay. Made-up data only."""

import pytest
from conftest import sign_in
from sqlalchemy import select
from test_card_shows import URL, opened, sale
from test_ebay_sale_kinds import order
from test_sabo import FakeEbay, add_card, add_photo, app_client, connect

from cardlot.db import session_scope
from cardlot.ebay import EbayError
from cardlot.models import Card, EbayListing, Notification
from cardlot.services import ebay_auctions, ebay_orders
from cardlot.services.chart import add_recommended_accounts

STILL_LIVE = "/api/sabo/still-live"
GONE = EbayError("25713", "TEST not found", 404)


class SeveralEbay(FakeEbay):
    """Keeps each offer and each group by itself, as eBay does."""

    def __init__(self):
        super().__init__()
        self.groups, self.orders, self.ended = {}, [], []
        self.left_out = set()  # serials that eBay leaves out of a listing
        self.no_changes = self.loses_answer = False

    def _one(self, offer_id):
        for offer in self.offers:
            if offer["offerId"] == offer_id:
                return offer
        raise GONE

    def offer(self, _token, offer_id):
        return dict(self._one(offer_id))

    def create_offer(self, _token, offer):
        offer_id = f"TEST-{offer['sku']}"
        self.offers.append({**offer, "offerId": offer_id, "status": "UNPUBLISHED"})
        return offer_id

    def update_offer(self, _token, offer_id, offer):
        self._one(offer_id).update(offer)

    def _put_up(self, offers):
        item_id = f"11000000000{len(self.published)}"
        self.published.append(item_id)
        for offer in offers:
            offer.update(status="PUBLISHED", listing={"listingId": item_id, "listingStatus": "ACTIVE"})
        return item_id

    def publish_offer(self, _token, offer_id):
        offer = self._one(offer_id)
        assert not self.item_groups(_token, offer["sku"]), "eBay refuses an item of a group"
        item_id = self._put_up([offer])
        if self.loses_answer:
            raise EbayError("", "TEST no answer")
        return item_id

    def live(self):
        return [offer["sku"] for offer in self.offers if offer["status"] == "PUBLISHED"]

    def withdraw_offer(self, _token, offer_id):
        self.ended.append(offer_id)
        self._one(offer_id).update(status="UNPUBLISHED")

    def delete_offer(self, _token, offer_id):
        offer = self._one(offer_id)
        self.offers.remove(offer)
        for group in self.groups.values():
            group["variantSKUs"] = [sku for sku in group["variantSKUs"] if sku != offer["sku"]]

    def item_groups(self, _token, sku):
        return [key for key, group in self.groups.items() if sku in group["variantSKUs"]]

    def items_in_group(self, _token, key):
        return list(self.groups[key]["variantSKUs"])

    def save_item_group(self, _token, key, group):
        if self.no_changes and key in self.groups:
            raise EbayError("TEST", "TEST eBay refuses", 400)
        self.groups[key] = group

    def delete_item_group(self, _token, key):
        del self.groups[key]

    def _offers_in(self, key):
        return [offer for offer in self.offers if offer["sku"] in self.groups[key]["variantSKUs"]]

    def publish_item_group(self, _token, key):
        return self._put_up([offer for offer in self._offers_in(key) if offer["sku"] not in self.left_out])

    def withdraw_item_group(self, _token, key):
        self.ended.append(key)
        for offer in self._offers_in(key):
            offer.update(status="UNPUBLISHED")

    def changed_orders(self, _token, _since):
        return self.orders


@pytest.fixture
def ebay():
    return SeveralEbay()


@pytest.fixture
def client(tmp_path, ebay):
    client = app_client(tmp_path, ebay)
    with session_scope(client.app.state.session_factory) as session:
        add_recommended_accounts(session)
    client.headers = sign_in(client, "test-approver")
    connect(client)
    return client


@pytest.fixture
def cards(client):
    made = [
        add_card(client, title=f"2024 Panini Prizm - {name} #{number}", sport="Basketball", team=name)
        for number, name in enumerate(("Joe Testman", "Ann Testman", "Sam Testman"), 1)
    ]
    for card_id in made:
        add_photo(client, card_id)
    return made


def list_lot(client, cards, price_cents=3000, **more):
    body = {"card_ids": cards, "title": "3 TEST cards", "price_cents": price_cents, **more}
    return client.post("/api/sabo/lots", json=body)


def list_choices(client, cards, **more):
    priced = [{"card_id": card_id, "price_cents": 500 + card_id} for card_id in cards]
    return client.post("/api/sabo/choices", json={"cards": priced, "title": "TEST pick your card", **more})


def up(answer):
    assert answer.status_code == 201, answer.text
    return answer.json()


def states(client, cards):
    rows = {row["id"]: row for row in client.get("/api/inventory/cards").json()}
    return [(rows[card_id]["status"], rows[card_id]["ebay_how"]) for card_id in cards]


def sold_at_a_show(client, *card_ids):
    path = f"{URL}/{opened(client, client.headers)['id']}/sales"
    answer = client.post(path, json=sale(*card_ids), headers=client.headers)
    assert answer.status_code in (200, 201), answer.text


def switch_on(client):
    assert client.put("/api/sabo/ebay-auto-end", json={"on": True}).status_code == 200


def order_comes(client, ebay, sku, item_id):
    ebay.orders = [order({"sku": sku, "legacyItemId": item_id, "quantity": 1})]
    with session_scope(client.app.state.session_factory) as session:
        ebay_orders.check_orders(session, ebay)
        cards = session.scalars(select(Card).where(Card.ebay_order_id != "").order_by(Card.id))
        return [card.id for card in cards], [note.title for note in session.scalars(select(Notification))]


# A lot


def test_a_lot_is_one_listing_and_its_sale_takes_every_card(client, ebay, cards):
    done = up(list_lot(client, cards))
    [offer] = ebay.offers
    assert (offer["lotSize"], offer["categoryId"], offer["availableQuantity"]) == (3, "261329", 1)
    item = ebay.items[offer["sku"]]
    assert len(offer["sku"]) <= 50 and item["product"]["title"] == "3 TEST cards"
    assert all(f"{name} Testman" in item["product"]["description"] for name in ("Joe", "Ann", "Sam"))
    assert item["product"]["aspects"]["Sport"] == ["Basketball"] and "Card Number" not in item["product"]["aspects"]
    assert states(client, cards) == [("listed", "In a lot")] * 3
    sold, notices = order_comes(client, ebay, offer["sku"], done["listing_id"])
    assert sold == cards and notices == ["3 cards sold on eBay"]


@pytest.mark.parametrize("by_switch", [True, False])
def test_a_card_of_a_lot_sold_elsewhere_ends_the_lot_and_frees_the_others(client, ebay, cards, by_switch):
    up(list_lot(client, cards))
    if by_switch:
        switch_on(client)
    sold_at_a_show(client, cards[0])
    if not by_switch:
        [row] = client.get(STILL_LIVE).json()
        assert "in a lot with 2 more" in row["say"] and not row["take_out"]
        assert client.post(f"{STILL_LIVE}/{row['id']}/end").status_code == 200
    assert ebay.ended == [ebay.offers[0]["offerId"]]
    assert states(client, cards[1:]) == [("hold", "")] * 2
    assert client.get(STILL_LIVE).json() == []
    up(list_lot(client, cards[1:]))  # the rest can go up again


def test_a_lot_that_ebay_sold_already_says_sold_twice(client, ebay, cards):
    done = up(list_lot(client, cards))
    sold_at_a_show(client, cards[0])
    sold, notices = order_comes(client, ebay, ebay.offers[0]["sku"], done["listing_id"])
    assert sold == cards[1:] and "Sold twice: CL-000001" in notices


def test_a_new_asking_price_never_changes_a_lot(client, ebay, cards):
    up(list_lot(client, cards))
    answer = client.put(f"/api/inventory/cards/{cards[0]}", json={"listed_price_cents": 900}).json()
    assert answer["ebay_price_problems"] == ["CL-000001 is in a lot on eBay. The new price is only in CARDLOT."]
    assert ebay.offers[0]["pricingSummary"]["price"]["value"] == "30.00"


def test_a_lot_in_an_auction_that_nobody_won_frees_every_card_and_says_so_once(client, ebay, cards):
    up(list_lot(client, cards, 999, sell_as="auction", days=3))
    with session_scope(client.app.state.session_factory) as session:
        row = session.scalars(select(EbayListing)).one()
        row.ends_at = row.ends_at.replace(year=2025)
    ebay.offers[0].update(status="UNPUBLISHED")
    with session_scope(client.app.state.session_factory) as session:
        ebay_auctions.look_at_ended(session, ebay)
        session.flush()
        notices = [note.title for note in session.scalars(select(Notification))]
    assert notices == ["Nobody won the auction of CL-000001, CL-000002, CL-000003"]
    assert states(client, cards) == [("hold", "")] * 3


# Pick your card


def test_each_choice_has_its_own_price_and_only_the_picked_card_sells(client, ebay, cards):
    done = up(list_choices(client, cards, condition="excellent"))
    [(key, group)] = ebay.groups.items()
    assert len(key) <= 50 and group["variantSKUs"] == ["CL-000001", "CL-000002", "CL-000003"]
    names = group["variesBy"]["specifications"][0]["values"]
    assert len(set(names)) == 3 and all(len(name) <= 50 for name in names)
    assert [ebay.items[sku]["product"]["aspects"]["Card"] for sku in group["variantSKUs"]] == [[name] for name in names]
    assert [offer["pricingSummary"]["price"]["value"] for offer in ebay.offers] == ["5.01", "5.02", "5.03"]
    assert states(client, cards) == [("listed", "Pick your card")] * 3
    sold, _ = order_comes(client, ebay, "CL-000002", done["listing_id"])
    assert sold == [cards[1]]


def test_a_choice_sold_elsewhere_is_taken_out_and_the_last_one_ends_the_listing(client, ebay, cards):
    up(list_choices(client, cards))
    sold_at_a_show(client, cards[0])
    [row] = client.get(STILL_LIVE).json()
    assert row["take_out"] and "with 2 more" in row["say"]
    assert client.post(f"{STILL_LIVE}/{row['id']}/end").status_code == 200
    [(key, group)] = ebay.groups.items()
    assert group["variantSKUs"] == ["CL-000002", "CL-000003"] and ebay.ended == []
    switch_on(client)
    for card_id in cards[1:]:
        body = {"card_ids": [card_id], "changes": {"status": "hold"}}
        assert client.patch("/api/inventory/cards/bulk", json=body).status_code == 200
    assert ebay.ended == [key] and client.get(STILL_LIVE).json() == []
    # One of them by itself afterwards: eBay wants it out of the old group first.
    up(client.post("/api/sabo/listings", json={"card_id": cards[2], "price_cents": 700}))
    assert ebay.groups == {}


def test_a_choice_that_ebay_just_sold_is_not_called_ended(client, ebay, cards):
    up(list_choices(client, cards))
    switch_on(client)
    ebay.offers[0]["listing"]["soldQuantity"] = 1
    sold_at_a_show(client, cards[0])
    [row] = client.get(STILL_LIVE).json()
    assert "may have sold twice" in row["end_problem"] and len(ebay.offers) == 3


def test_a_new_price_changes_only_that_choice(client, ebay, cards):
    up(list_choices(client, cards))
    answer = client.put(f"/api/inventory/cards/{cards[1]}", json={"listed_price_cents": 900}).json()
    assert answer["ebay_price_problems"] == []
    assert [offer["pricingSummary"]["price"]["value"] for offer in ebay.offers] == ["5.01", "9.00", "5.03"]


def test_a_card_that_ebay_leaves_out_stays_on_hold_and_is_named(client, ebay, cards):
    ebay.left_out = {"CL-000002"}
    answer = list_choices(client, cards)
    assert answer.status_code == 400 and "left out CL-000002" in answer.json()["detail"]
    assert [state for state, _ in states(client, cards)] == ["listed", "hold", "listed"]


def test_what_cannot_go_together_is_refused_before_anything_is_sent(client, ebay, cards):
    graded = add_card(client, title="2024 Panini Prizm - Joe Testman #4 PSA 10")
    group = add_card(client, group_count=4)
    add_photo(client, graded)
    for answer, why in (
        (list_choices(client, [cards[0], graded]), "A graded card can't be one of the choices"),
        (list_choices(client, cards[:1]), "Pick 2 to 30"),
        (list_lot(client, [cards[0], cards[0]]), "different cards"),
        (list_lot(client, [cards[0], group]), "is a group of 4"),
        (list_lot(client, cards, title="Call 555-555-0100"), "doesn't allow"),
    ):
        assert answer.status_code == 400 and why in answer.json()["detail"]
    assert (ebay.offers, ebay.items) == ([], {})
    up(list_lot(client, cards))
    assert "Only cards on Hold" in list_choices(client, cards).json()["detail"]


def take_off(client, card_id):
    return client.post(f"/api/sabo/cards/{card_id}/end-listing")


def test_a_lot_taken_off_ebay_frees_every_card(client, ebay, cards):
    up(list_lot(client, cards))
    assert take_off(client, cards[0]).json() == {"ended": True}
    assert len(ebay.ended) == 1
    assert {status for status, _ in states(client, cards)} == {"hold"}
    assert client.get(STILL_LIVE).json() == client.get("/api/sabo/list-again").json() == []


def test_one_choice_taken_off_ebay_leaves_the_others(client, ebay, cards):
    up(list_choices(client, cards))
    assert take_off(client, cards[0]).status_code == 200
    assert [status for status, _ in states(client, cards)] == ["hold", "listed", "listed"]
    assert client.get(STILL_LIVE).json() == []


# Never in two live listings


def list_alone(client, card_id):
    return client.post("/api/sabo/listings", json={"card_id": card_id, "price_cents": 700})


def to_hold(client, *cards):
    body = {"card_ids": cards, "changes": {"status": "hold"}}
    assert client.patch("/api/inventory/cards/bulk", json=body).status_code == 200


def end_what_is_left(client):
    for row in client.get(STILL_LIVE).json():
        assert client.post(f"{STILL_LIVE}/{row['id']}/end").status_code == 200


@pytest.mark.parametrize(
    ("first", "then"),
    [
        (list_lot, lambda client, cards: list_alone(client, cards[0])),
        (list_lot, lambda client, cards: list_choices(client, cards[:2])),
        (list_lot, lambda client, cards: list_lot(client, cards[:2])),
        (list_choices, lambda client, cards: list_lot(client, cards[:2])),
        (list_choices, lambda client, cards: list_alone(client, cards[0])),
        (lambda client, cards: list_alone(client, cards[0]), list_lot),
        (lambda client, cards: list_alone(client, cards[0]), list_choices),
    ],
)
def test_a_card_whose_old_listing_is_still_live_cannot_go_up_again(client, ebay, cards, first, then):
    up(first(client, cards))
    before = ebay.live()
    to_hold(client, *cards[:2])
    refused = then(client, cards)
    assert refused.status_code == 400 and "may still be for sale in another eBay listing" in refused.json()["detail"]
    assert ebay.live() == before
    end_what_is_left(client)
    to_hold(client, *cards)
    end_what_is_left(client)
    up(then(client, cards))


def test_a_listing_made_by_hand_has_to_end_before_its_card_goes_up_again(client, ebay, cards):
    by_hand = {"link": "https://www.ebay.com/itm/123456789012", "price_cents": 700}
    assert client.post(f"/api/sabo/cards/{cards[0]}/listed-by-hand", json=by_hand).status_code == 200
    to_hold(client, cards[0])
    assert "may still be for sale" in list_alone(client, cards[0]).json()["detail"]
    [row] = client.get(STILL_LIVE).json()
    assert client.post(f"{STILL_LIVE}/{row['id']}/ended").status_code == 200
    up(list_alone(client, cards[0]))


def test_a_left_out_card_goes_up_alone_and_the_first_listing_can_still_end(client, ebay, cards):
    ebay.left_out = {"CL-000002"}
    list_choices(client, cards)
    up(list_alone(client, cards[1]))
    [group] = ebay.groups.values()
    assert group["variantSKUs"] == ["CL-000001", "CL-000003"]
    assert len(group["variesBy"]["specifications"][0]["values"]) == 2
    for card_id in (cards[0], cards[2]):
        assert take_off(client, card_id).status_code == 200
    assert ebay.live() == ["CL-000002"]


def test_the_group_of_a_live_listing_is_never_deleted(client, ebay, cards):
    ebay.left_out, ebay.no_changes = {"CL-000002"}, True
    list_choices(client, cards)
    refused = list_alone(client, cards[1])
    assert refused.status_code == 400 and "still a part of" in refused.json()["detail"]
    assert len(ebay.groups) == 1
    for card_id in (cards[0], cards[2]):
        assert take_off(client, card_id).status_code == 200
    up(list_alone(client, cards[1]))
    assert (ebay.live(), ebay.groups) == (["CL-000002"], {})


def test_a_lot_that_went_up_without_an_answer_is_noted(client, ebay, cards):
    ebay.loses_answer = True
    up(list_lot(client, cards))
    assert {status for status, _ in states(client, cards)} == {"listed"}


def test_a_listing_that_is_taken_over_again_is_not_one_to_end(client, ebay, cards):
    first = up(list_alone(client, cards[0]))
    to_hold(client, cards[0])
    assert len(client.get(STILL_LIVE).json()) == 1
    assert up(list_alone(client, cards[0]))["listing_id"] == first["listing_id"]
    assert client.get(STILL_LIVE).json() == []
    assert ebay.live() == ["CL-000001"]
