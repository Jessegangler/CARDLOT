"""Matching the listings already on eBay to our cards (#474), with a stand-in for eBay. Made-up data only."""

import pytest
from conftest import get_user
from sqlalchemy import func, select

from cardlot.ebay import NOT_APPROVED, SCOPE_LISTINGS, EbayError, OwnListing
from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import AuditLog, Card, CardStatus, EbayConnection, EbaySkippedListing, JournalEntry, StillLiveOnEbay
from cardlot.services import ebay_account, ebay_listing, ebay_listing_match, ebay_orders

ONE, TWO, THREE = "110000000001", "110000000002", "110000000003"
TITLE = "2025 Topps Chrome Sam Testman #139 Refractor"


class FakeEbay:
    environment = "production"

    def __init__(self):
        self.listings, self.orders, self.scopes, self.refuses = [], [], None, None

    def seller_token(self, _refresh_token, scopes=()):
        if self.refuses:
            raise self.refuses
        self.scopes = scopes
        return "TEST-token"

    def live_listings(self, _token):
        return self.listings

    def changed_orders(self, _token, _since):
        return self.orders

    def listing_url(self, item_id):
        return f"https://ebay.test/itm/{item_id}"


def listing(item_id, title="TEST listing", *skus, has_choices=False):
    return OwnListing(item_id, title, skus, has_choices)


@pytest.fixture
def ebay(session, monkeypatch):
    session.add(EbayConnection(environment="production", refresh_token_encrypted="TEST"))
    monkeypatch.setattr(ebay_account, "refresh_token", lambda *_: "TEST-refresh")
    return FakeEbay()


@pytest.fixture
def add_card(session):
    def add(number, description="2024 TEST Someone Else", status=CardStatus.HOLD, **more):
        card = Card(serial=f"CL-{number:06d}", description=description, cost_cents=500, status=status, **more)
        session.add(card)
        session.commit()
        return card

    return add


@pytest.fixture
def match(session, ebay):
    def run(picks=None):
        return ebay_listing_match.confirm(session, ebay, get_user(session, "test-approver"), picks or {})

    return run


def numbers(rows):
    return [row.ebay_item_id for row in rows]


def serials(cards):
    return [card.serial for card in cards]


def test_a_serial_matches_by_itself_titles_wait_and_running_it_twice_changes_nothing(session, ebay, match, add_card):
    labelled, look_alike = add_card(1), add_card(2, TITLE)
    add_card(3, status=CardStatus.LISTED)
    ebay.listings = [
        listing(ONE, "TEST anything", "CL-000001"),
        listing(TWO, "2025 Topps Chrome Sam Testman Refractor RC"),
        listing(THREE, "Nice TEST card!!"),
    ]
    found = match()
    assert ebay.scopes == (SCOPE_LISTINGS,) and found.listings == 3
    assert (labelled.ebay_item_id, labelled.status, labelled.listed_price_cents) == (ONE, CardStatus.LISTED, None)
    assert numbers(found.matched) == [ONE] and found.matched[0].is_new
    assert numbers(found.not_sure) == [TWO] and serials(found.not_sure[0].suggestions) == ["CL-000002"]
    assert numbers(found.not_in_cardlot) == [THREE]
    assert serials(found.not_on_ebay) == ["CL-000003"]
    assert (look_alike.ebay_item_id, look_alike.status) == ("", CardStatus.HOLD)

    logged = session.scalar(select(func.count(AuditLog.id)))
    again = match()
    assert not again.matched[0].is_new and numbers(again.not_sure) == [TWO]
    assert session.scalar(select(func.count(AuditLog.id))) == logged
    assert session.scalar(select(func.count(JournalEntry.id))) == 0


def test_a_sale_of_a_listing_matched_by_a_person_locks_the_right_card(session, ebay, match, add_card):
    add_card(1, TITLE)
    right = add_card(2, TITLE)
    ebay.listings = [listing(ONE, TITLE)]
    assert serials(match().not_sure[0].suggestions) == ["CL-000001", "CL-000002"]
    assert numbers(match({ONE: right.id}).matched) == [ONE]
    line = {"legacyItemId": ONE}
    ebay.orders = [{"orderId": "TEST-ORDER-1", "lineItems": [line]}]
    ebay_orders.check_orders(session, ebay)
    locked = session.scalars(select(Card).where(Card.ebay_order_id == "TEST-ORDER-1")).all()
    assert serials(locked) == ["CL-000002"]


def test_a_wrong_pick_can_be_changed_and_two_cards_never_share_a_listing(session, ebay, match, add_card):
    wrong, right = add_card(1, TITLE), add_card(2, TITLE)
    ebay.listings = [listing(ONE, TITLE), listing(TWO, TITLE)]
    assert match({ONE: wrong.id}).matched[0].can_change
    match({ONE: right.id})
    assert (wrong.ebay_item_id, right.ebay_item_id) == ("", ONE)
    with pytest.raises(BookkeepingError, match="already has another live listing"):
        match({TWO: right.id})
    with pytest.raises(BookkeepingError, match="one card for two listings"):
        match({ONE: wrong.id, TWO: wrong.id})
    with pytest.raises(BookkeepingError, match="already on CL-000002"):
        ebay_listing.listed_by_hand(session, get_user(session, "test-approver"), wrong, ONE, 1000)
    assert (wrong.ebay_item_id, right.ebay_item_id) == ("", ONE)


def test_two_cards_that_shared_a_number_before_are_sorted_out_by_a_person(ebay, match, add_card):
    first = add_card(1, status=CardStatus.LISTED, ebay_item_id=ONE)
    second = add_card(2, status=CardStatus.LISTED, ebay_item_id=ONE)
    ebay.listings = [listing(ONE)]
    (open_one,) = match().not_sure
    assert "same item number" in open_one.note and serials(open_one.suggestions) == ["CL-000001", "CL-000002"]
    match({ONE: second.id})
    assert (first.ebay_item_id, second.ebay_item_id) == ("", ONE)


def test_the_custom_label_wins_because_a_sale_goes_by_it(ebay, match, add_card):
    has_number = add_card(1, status=CardStatus.LISTED, ebay_item_id=ONE)
    labelled = add_card(2)
    ebay.listings = [listing(ONE, "TEST", "CL-000002")]
    assert "Its Custom Label is CL-000002, but CL-000001" in match().not_sure[0].note
    with pytest.raises(BookkeepingError, match="change the label on eBay"):
        match({ONE: has_number.id})
    match({ONE: labelled.id})
    assert (has_number.ebay_item_id, labelled.ebay_item_id) == ("", ONE)


def test_one_label_on_two_listings_waits_for_a_person(ebay, match, add_card):
    card = add_card(1)
    ebay.listings = [listing(ONE, "TEST", "CL-000001"), listing(TWO, "TEST", "CL-000001")]
    assert numbers(match().not_sure) == [ONE, TWO] and card.ebay_item_id == ""
    found = match({TWO: card.id})
    assert numbers(found.matched) == [TWO] and not found.not_sure[0].can_pick


@pytest.mark.parametrize(
    ("more", "says"),
    [
        ({"status": CardStatus.SOLD}, "is sold in CARDLOT"),
        ({"status": CardStatus.AT_GRADER}, "is at grader in CARDLOT"),
        ({"ebay_order_id": "TEST-ORDER-1"}, "already sold on eBay"),
    ],
)
def test_a_card_that_left_is_not_listed_again(ebay, match, add_card, more, says):
    card = add_card(1, **more)
    status = card.status
    ebay.listings = [listing(ONE, "TEST", "CL-000001")]
    (open_one,) = match().not_sure
    assert says in open_one.note and not open_one.can_pick
    with pytest.raises(BookkeepingError, match=says):
        match({ONE: card.id})
    assert (card.status, card.ebay_item_id) == (status, "")


def test_a_listing_with_choices_or_one_that_ended_is_not_matched(ebay, match, add_card):
    card = add_card(1)
    ebay.listings = [listing(ONE, "TEST", "CL-000001", "CL-000009", has_choices=True)]
    assert not match().not_sure[0].can_pick and card.ebay_item_id == ""
    with pytest.raises(BookkeepingError, match="isn't for sale on eBay any more"):
        match({TWO: card.id})


def test_a_skipped_listing_stays_skipped_until_it_ends(session, ebay, match):
    user = get_user(session, "test-approver")
    ebay.listings = [listing(ONE), listing(TWO)]
    ebay_listing_match.skip(session, user, ONE, True)
    ebay_listing_match.skip(session, user, ONE, True)
    found = match()
    assert (numbers(found.skipped), numbers(found.not_in_cardlot)) == ([ONE], [TWO])
    ebay_listing_match.skip(session, user, ONE, False)
    assert numbers(match().not_in_cardlot) == [ONE, TWO]
    ebay_listing_match.skip(session, user, ONE, True)
    ebay.listings = []
    match()
    assert session.scalars(select(EbaySkippedListing)).all() == []


def test_an_old_sign_in_says_to_connect_again_and_only_a_lister_may_match(session, ebay, match):
    ebay.refuses = EbayError(NOT_APPROVED, "TEST invalid scope", 400)
    with pytest.raises(BookkeepingError, match="Connect eBay again"):
        match()
    with pytest.raises(PermissionDenied):
        ebay_listing_match.match_listings(session, ebay, get_user(session, "test-accountant"))


def test_two_cards_picked_the_wrong_way_round_can_be_swapped(ebay, match, add_card):
    first, second = add_card(1, TITLE), add_card(2, TITLE)
    ebay.listings = [listing(ONE, TITLE), listing(TWO, TITLE)]
    match({ONE: first.id, TWO: second.id})
    with pytest.raises(BookkeepingError, match="already has another live listing"):
        match({ONE: second.id})  # on its own it would leave the other listing without a card
    assert (first.ebay_item_id, second.ebay_item_id) == (ONE, TWO)
    assert numbers(match({ONE: second.id, TWO: first.id}).matched) == [ONE, TWO]
    assert (first.ebay_item_id, second.ebay_item_id) == (TWO, ONE)


@pytest.mark.parametrize("order", [(ONE, TWO), (TWO, ONE)])
def test_a_card_moves_on_and_another_takes_its_place_in_any_order(ebay, match, add_card, order):
    moves, comes = add_card(1, TITLE), add_card(2, TITLE)
    ebay.listings = [listing(ONE, TITLE), listing(TWO, TITLE)]
    match({ONE: moves.id})
    picks = {ONE: comes.id, TWO: moves.id}
    match({item_id: picks[item_id] for item_id in order})
    assert (moves.ebay_item_id, comes.ebay_item_id) == (TWO, ONE)


@pytest.mark.parametrize("both", [True, False])
def test_the_right_labels_settle_a_swap(ebay, match, add_card, both):
    first, second = add_card(1, TITLE), add_card(2, TITLE)
    ebay.listings = [listing(ONE, TITLE), listing(TWO, TITLE)]
    match({ONE: first.id, TWO: second.id})
    ebay.listings = [listing(ONE, TITLE, "CL-000002"), listing(TWO, TITLE, "CL-000001")]
    open_ones = match().not_sure
    assert numbers(open_ones) == [ONE, TWO] and all(each.can_pick for each in open_ones)
    match({ONE: second.id, **({TWO: first.id} if both else {})})  # after one, the other label is certain
    assert (first.ebay_item_id, second.ebay_item_id) == (TWO, ONE)


def test_a_refused_pick_saves_none_of_the_others(session, ebay, match, add_card):
    good, sold = add_card(1), add_card(2, status=CardStatus.SOLD)
    ebay.listings = [listing(ONE), listing(TWO)]
    with pytest.raises(BookkeepingError, match="Nothing was saved"):
        match({ONE: good.id, TWO: sold.id})
    session.rollback()
    assert (good.ebay_item_id, good.status) == ("", CardStatus.HOLD)


@pytest.mark.parametrize(("sku", "item_id"), [("CL-000001", ""), ("", ONE)])
def test_a_card_taken_off_ebay_is_listed_again_only_by_a_person(session, ebay, match, add_card, sku, item_id):
    card = add_card(1, ebay_item_id=item_id)
    session.add(StillLiveOnEbay(card_id=card.id, how="none", ebay_item_id=ONE))
    session.commit()
    ebay.listings = [listing(ONE, "TEST", *([sku] if sku else []))]
    (open_one,) = match().not_sure
    assert "waits to be ended" in open_one.note and serials(open_one.suggestions) == ["CL-000001"]
    assert card.status == CardStatus.HOLD
    assert numbers(match({ONE: card.id}).matched) == [ONE] and card.status == CardStatus.LISTED
    assert session.scalars(select(StillLiveOnEbay)).all() == []  # it needn't be ended any more
