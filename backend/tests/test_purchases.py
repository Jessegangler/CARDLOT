"""Buying cards (flowchart B1), checked against the B10 F test cases."""

from datetime import date

import pytest
from conftest import get_user, lines_by_account, sign_in

from cardlot.db import session_scope
from cardlot.errors import BookkeepingError
from cardlot.models import Card, CardStatus, Channel, Contact, EntryStatus
from cardlot.services import purchases
from cardlot.services.accounts import PaymentMethod, PersonalPaymentChoice

DAY = date(2026, 5, 6)
BANK_PAYMENT = purchases.Payment(PaymentMethod.BANK)


def without_search_links(card):
    """A card's page also carries eBay search links (#265), which test_sabo.py covers."""
    return {key: value for key, value in card.items() if not key.endswith("_search_url")}


def buy(session, cards, total, **kwargs):
    kwargs.setdefault("payment", BANK_PAYMENT)
    return purchases.record_purchase(
        session,
        get_user(session, "test-partner"),
        entry_date=DAY,
        reference="TEST purchase",
        cards=cards,
        cards_total_cents=total,
        **kwargs,
    )


def test_case_2_ebay_purchase(session):
    result = buy(session, [purchases.NewCard("TEST card", 4699)], 4699, shipping_cents=600, sales_tax_cents=282)
    assert lines_by_account(result.entry) == {"1290": 4699, "5300": 600, "6391": 282, "JLJCARDLOT LLC": -5581}
    assert result.entry.status == EntryStatus.DRAFT
    card = result.cards[0]
    assert card.serial == "CL-000001" and card.status == CardStatus.HOLD and card.cost_cents == 4699


def test_bulk_lot_groups_and_serials(session):
    result = buy(session, [purchases.NewCard("TEST star", 3000), purchases.NewCard("TEST commons", 2000, 40)], 5000)
    assert [c.serial for c in result.cards] == ["CL-000001", "CL-000002"]
    assert result.cards[1].group_count == 40
    assert lines_by_account(result.entry) == {"1290": 5000, "JLJCARDLOT LLC": -5000}


def test_card_prices_must_match_receipt(session):
    with pytest.raises(BookkeepingError, match="receipt"):
        buy(session, [purchases.NewCard("TEST card", 1000)], 1200)


def test_partner_paid_personally_needs_a_choice_and_is_flagged(session):
    with pytest.raises(BookkeepingError, match="paid personally"):
        buy(
            session,
            [purchases.NewCard("TEST card", 1000)],
            1000,
            payment=purchases.Payment(PaymentMethod.PARTNER_PERSONAL),
        )
    payment = purchases.Payment(PaymentMethod.PARTNER_PERSONAL, "lucas", PersonalPaymentChoice.ADD_TO_CAPITAL)
    result = buy(session, [purchases.NewCard("TEST card", 1000)], 1000, payment=payment)
    assert lines_by_account(result.entry) == {"1290": 1000, "3110": -1000}
    assert any("personally" in warning for warning in result.warnings)


def test_resale_certificate_vendor_warns_on_tax(session):
    vendor = Contact(name="TEST shop", accepts_resale_certificate=True)
    session.add(vendor)
    session.flush()
    result = buy(session, [purchases.NewCard("TEST card", 1000)], 1000, sales_tax_cents=60, vendor_id=vendor.id)
    assert any("resale certificate" in warning for warning in result.warnings)


def test_partner_cannot_post_now(session):
    with pytest.raises(BookkeepingError):
        buy(session, [purchases.NewCard("TEST card", 1000)], 1000, post_now=True)


def test_case_4_trade_in(session):
    """B10 F case 4: $160 credit on cards costing $75.50, cash paid $127.20."""
    old = buy(session, [purchases.NewCard("TEST out A", 5050), purchases.NewCard("TEST out B", 2500)], 7550).cards
    result = purchases.record_trade(
        session,
        get_user(session, "test-approver"),
        entry_date=date(2026, 5, 21),
        reference="TEST trade",
        cards_out=[purchases.TradedCard(old[0].id, 10000), purchases.TradedCard(old[1].id, 6000)],
        cards_in=[purchases.NewCard("TEST in", 28720)],
        cash_paid_cents=12720,
        to_reseller=True,
        post_now=True,
    )
    assert lines_by_account(result.entry) == {
        "4000": -16000,
        "5000": 7550,
        "1290": 28720 - 7550,
        "JLJCARDLOT LLC": -12720,
    }
    assert result.entry.status == EntryStatus.POSTED
    assert old[0].status == CardStatus.SOLD and old[0].sold_channel == Channel.TRADE


def test_trading_one_card_of_a_group_leaves_the_others_in_stock(session):
    group = buy(session, [purchases.NewCard("TEST group", 1000, 10)], 1000).cards[0]
    result = purchases.record_trade(
        session,
        get_user(session, "test-partner"),
        entry_date=DAY,
        reference="TEST trade",
        cards_out=[purchases.TradedCard(group.id, 500)],
        cards_in=[purchases.NewCard("TEST in", 500)],
    )
    assert (group.group_count, group.cost_cents, group.status) == (9, 900, CardStatus.HOLD)
    assert lines_by_account(result.entry)["5000"] == 100


@pytest.mark.parametrize(
    ("paid", "received", "new_card", "cash"), [(0, 0, 10000, 0), (2000, 0, 12000, -2000), (0, 2000, 8000, 2000)]
)
@pytest.mark.parametrize(("to_reseller", "price", "tax"), [(False, 9434, 566), (True, 10000, 0)])
def test_a_trade_with_cash_either_way_has_the_tax_inside_our_cards_value(
    session, paid, received, new_card, cash, to_reseller, price, tax
):
    """The cases of #271: our card cost $40 and counts for $100."""
    ours = buy(session, [purchases.NewCard("TEST ours", 4000)], 4000).cards[0]
    entry = purchases.record_trade(
        session,
        get_user(session, "test-approver"),
        entry_date=DAY,
        reference="TEST trade",
        cards_out=[purchases.TradedCard(ours.id, 10000)],
        cards_in=[purchases.NewCard("TEST theirs", new_card)],
        cash_paid_cents=paid,
        cash_received_cents=received,
        cash_method=purchases.acct.PaymentMethod.SHOW_CASH,
        to_reseller=to_reseller,
    ).entry
    booked = {"4000": -price, "5000": 4000, "1290": new_card - 4000, "1280": cash, "2230": -tax}
    assert lines_by_account(entry) == {code: cents for code, cents in booked.items() if cents}


@pytest.mark.parametrize(
    ("paid", "received", "new_card", "problem"),
    [
        (100, 100, 1000, "one way"),
        (0, -100, 1100, "can't be negative"),
        (0, 1000, 0, "a sale, not a trade"),
        (0, 100, 1000, "come to \\$9.00"),
    ],
)
def test_a_trade_whose_cash_makes_no_sense_is_refused(session, paid, received, new_card, problem):
    ours = buy(session, [purchases.NewCard("TEST ours", 1000)], 1000).cards[0]
    with pytest.raises(BookkeepingError, match=problem):
        purchases.record_trade(
            session,
            get_user(session, "test-approver"),
            entry_date=DAY,
            reference="TEST trade",
            cards_out=[purchases.TradedCard(ours.id, 1000)],
            cards_in=[purchases.NewCard("TEST theirs", new_card)],
            cash_paid_cents=paid,
            cash_received_cents=received,
        )
    assert ours.status == CardStatus.HOLD


def test_trade_refuses_card_already_sold(session):
    card = buy(session, [purchases.NewCard("TEST card", 1000)], 1000).cards[0]
    card.status = CardStatus.SOLD
    with pytest.raises(BookkeepingError, match="cannot be sold"):
        purchases.record_trade(
            session,
            get_user(session, "test-approver"),
            entry_date=DAY,
            reference="TEST trade",
            cards_out=[purchases.TradedCard(card.id, 1000)],
            cards_in=[purchases.NewCard("TEST in", 1000)],
        )


def test_grading_adds_fee_and_even_shipping_share(session):
    cards = buy(session, [purchases.NewCard(f"TEST {n}", 1000) for n in range(3)], 3000).cards
    entry = purchases.send_to_grader(
        session,
        get_user(session, "test-partner"),
        entry_date=DAY,
        reference="TEST PSA",
        card_ids=[card.id for card in cards],
        fee_per_card_cents=2500,
        shipping_and_insurance_cents=1000,
        payment=BANK_PAYMENT,
    )
    assert [card.cost_cents for card in cards] == [1000 + 2500 + 334, 1000 + 2500 + 333, 1000 + 2500 + 333]
    assert lines_by_account(entry) == {"1290": 8500, "JLJCARDLOT LLC": -8500}
    assert cards[0].status == CardStatus.AT_GRADER


def test_a_purchase_puts_its_cards_in_a_lot(session):
    cards = [
        purchases.NewCard("TEST star", 3000, sport="Hockey", assigned_to="eBay"),
        purchases.NewCard("TEST two", 500),
    ]
    star, other = buy(session, cards, 3500, lot="TEST show, May 6").cards
    assert (star.lot, star.sport, star.assigned_to) == ("TEST show, May 6", "Hockey", "eBay")
    assert (other.lot, other.sport, other.assigned_to) == ("TEST show, May 6", "", "")


def test_a_new_card_keeps_everything_the_form_asked(client):
    headers = sign_in(client, "test-approver")
    asked = {
        "description": "2025-26 TEST Chrome - Sam Testman #88",
        "sport": "Hockey",
        "assigned_to": "eBay",
        "location": "Binder 2",
        "listed_price_cents": 1999,
        "listed_date": "2026-05-07",
        "player": "Sam Testman",
        "year": "2025-26",
        "manufacturer": "TEST",
        "set_name": "Chrome",
        "card_number": "88",
        "insert_name": "TEST insert",
        "variation": "Refractor",
        "team": "TEST team",
        "print_run": "20/25",
        "is_rookie": True,
        "is_autographed": False,
        "is_relic": True,
        "grader": "PSA",
        "grade": "10",
        "cert_number": "TEST-1",
        "condition": "",
        "notes": "TEST note",
    }
    purchase = {
        "entry_date": "2026-05-06",
        "reference": "TEST purchase",
        "cards": [asked | {"price_cents": 500}, {"description": "TEST plain", "price_cents": 100}],
        "cards_total_cents": 600,
        "payment": {"method": "bank"},
    }
    full, plain = client.post("/api/bookkeeping/events/purchase", json=purchase, headers=headers).json()["cards"]
    assert asked.items() <= full.items()
    assert (full["status"], plain["status"]) == ("listed", "hold")
    assert (plain["player"], plain["is_rookie"], plain["listed_date"]) == ("", False, None)

    fixed = {"grade": "9", "is_relic": False}
    saved = client.put(f"/api/inventory/cards/{full['id']}", json=fixed, headers=headers)
    only_here = {"sale": None, "photos": [], "ebay_price_problems": [], "not_received_on": None}
    assert without_search_links(saved.json()) == full | fixed | only_here

    purchase["cards"][0]["year"] = "much too long for a year"
    assert client.post("/api/bookkeeping/events/purchase", json=purchase, headers=headers).status_code == 422


def test_saving_again_after_a_lost_answer_books_the_purchase_once(client):
    """#524: the purchase was saved but the answer got lost, so the screen sends the same one again."""
    headers = sign_in(client, "test-approver")
    purchase = {
        "client_id": "TEST-form-1",
        "entry_date": str(DAY),
        "reference": "Purchase from TEST vendor",
        "cards": [
            {"description": "TEST card A", "price_cents": 300},
            {"description": "TEST card B", "price_cents": 200},
        ],
        "cards_total_cents": 500,
        "payment": {"method": "bank"},
        "lot": "TEST vendor #1",
    }

    def cards_saved():
        with session_scope(client.app.state.session_factory) as session:
            return session.query(Card).count()

    def send(**changes):
        return client.post("/api/bookkeeping/events/purchase", json={**purchase, **changes}, headers=headers)

    first = send().json()
    # The second time, the screen has already numbered the next lot.
    again = send(lot="TEST vendor #2").json()
    assert again == first
    assert cards_saved() == 2

    changed = send(cards_total_cents=300, cards=purchase["cards"][:1])
    assert changed.status_code == 400
    assert "already saved" in changed.json()["detail"]

    # A second form with the same things on it is a second purchase.
    assert send(client_id="TEST-form-2", lot="").json()["entry"]["id"] != first["entry"]["id"]
    assert cards_saved() == 4


def test_saving_again_after_the_purchase_was_reversed_says_so(client):
    """#524: it was booked, the answer got lost and somebody reversed it. "Saved" would be untrue."""
    headers = sign_in(client, "test-approver")
    purchase = {
        "client_id": "TEST-form-1",
        "entry_date": str(DAY),
        "reference": "Purchase from TEST vendor",
        "cards": [{"description": "TEST card A", "price_cents": 300}],
        "cards_total_cents": 300,
        "payment": {"method": "bank"},
    }
    saved = client.post("/api/bookkeeping/events/purchase", json=purchase, headers=headers).json()
    entry = f"/api/bookkeeping/entries/{saved['entry']['id']}"
    assert client.post(f"{entry}/post", headers=headers).status_code == 200
    reversal = client.post(f"{entry}/reverse", json={"reversal_date": str(DAY)}, headers=headers)
    assert reversal.status_code == 200, reversal.text

    again = client.post("/api/bookkeeping/events/purchase", json=purchase, headers=headers)
    assert again.status_code == 400
    assert "reversed" in again.json()["detail"]


def test_saving_a_trade_again_after_a_lost_answer_books_it_once(client):
    """#524 again, for trades. One card out of a stack, so nothing else would stop a second booking."""
    headers = sign_in(client, "test-approver")
    stack = {
        "entry_date": str(DAY),
        "reference": "Purchase from TEST vendor",
        "cards": [{"description": "TEST stack", "price_cents": 900, "group_count": 3}],
        "cards_total_cents": 900,
        "payment": {"method": "bank"},
    }
    bought = client.post("/api/bookkeeping/events/purchase", json=stack, headers=headers).json()
    trade = {
        "client_id": "TEST-form-9",
        "entry_date": str(DAY),
        "reference": "Trade at TEST store",
        "cards_out": [{"card_id": bought["cards"][0]["id"], "credit_cents": 500}],
        "cards_in": [{"description": "TEST card in", "price_cents": 500}],
        "to_reseller": True,
    }

    first = client.post("/api/bookkeeping/events/trade", json=trade, headers=headers)
    assert first.status_code == 200, first.text
    again = client.post("/api/bookkeeping/events/trade", json=trade, headers=headers)
    assert again.json() == first.json()
    assert [card["description"] for card in again.json()["cards"]] == ["TEST card in"]
