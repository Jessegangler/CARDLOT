"""Cards lost in the mail: the claim for each, and putting a card back."""

from datetime import date, timedelta

import pytest
from conftest import get_user, sign_in
from sqlalchemy import func, select
from test_consignments import LATER, take_in
from test_sale_lookup import ebay_sale

from cardlot.db import session_scope
from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import AuditLog, Card, CardStatus, Channel, JournalEntry, LostCardClaim
from cardlot.services import consignments, problems, purchases
from cardlot.services.avoidable_costs import avoidable_costs
from cardlot.services.completed_sales import completed_sales
from cardlot.services.lost_cards import came_back, lost_cards, mark_lost, update_claim

SHIPPED = date(2026, 1, 10)


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def sheet_card(serial="CL-000001", status=CardStatus.SOLD, **details) -> Card:
    return Card(serial=serial, description=f"TEST {serial}", status=status, cost_cents=500, **details)


def sold_card() -> Card:
    return sheet_card(
        sold_channel=Channel.EBAY,
        listed_date=date(2026, 1, 1),
        sheet_sold_date=date(2026, 1, 8),
        sheet_sold_price_cents=1200,
        sheet_sold_net_cents=900,
    )


def test_a_card_lost_in_the_mail_gets_a_claim_to_file(session, approver):
    session.add_all([sold_card(), sheet_card("CL-000002", CardStatus.LOST)])
    session.flush()
    mark_lost(session, approver, " cl-000001 ", SHIPPED, "TEST partner")
    tracked, older = lost_cards(session)
    assert (tracked.serial, tracked.claim, tracked.owner) == ("CL-000001", LostCardClaim.TO_FILE, "TEST partner")
    assert (tracked.claim_from, tracked.claim_by) == (date(2026, 2, 9), date(2026, 4, 10))
    # Lost before claims were tracked: listed, so that it can come back, but with nothing to file.
    assert (older.serial, older.claim, older.claim_by) == ("CL-000002", None, None)

    update_claim(session, approver, tracked.card_id, claim=LostCardClaim.FILED, shipped_on=date(2026, 1, 12))
    assert lost_cards(session)[0].claim_from == date(2026, 2, 11)
    update_claim(session, approver, tracked.card_id, owner="")
    assert lost_cards(session)[0].owner == ""


def test_only_a_sold_card_can_get_lost_on_its_way(session, approver):
    session.add_all([sheet_card(status=CardStatus.LISTED), sheet_card("CL-000002")])
    session.flush()
    with pytest.raises(BookkeepingError, match="not marked Sold"):
        mark_lost(session, approver, "CL-000001", SHIPPED)
    with pytest.raises(BookkeepingError, match="future"):
        mark_lost(session, approver, "CL-000002", date.today() + timedelta(days=1))
    with pytest.raises(BookkeepingError, match="no card"):
        mark_lost(session, approver, "CL-000009", SHIPPED)


def test_a_card_that_comes_back_can_be_sold_again(session, approver):
    card = sold_card()
    session.add(card)
    session.flush()
    mark_lost(session, approver, card.serial, SHIPPED)
    came_back(session, approver, card.id)
    assert (card.status, card.cost_cents, card.sold_channel) == (CardStatus.LISTED, 500, None)
    assert lost_cards(session) == []
    said = session.scalars(select(AuditLog.detail).where(AuditLog.action == "card.came_back")).one()
    assert "2026-01-08" in said and "price $12.00, after fees $9.00, channel ebay" in said
    # Its next sale must not bring the one that fell through back to life.
    card.status = CardStatus.SOLD
    assert completed_sales(session, date.min, date.max) == []
    with pytest.raises(BookkeepingError, match="not marked Lost"):
        came_back(session, approver, card.id)


def test_a_card_that_was_never_listed_comes_back_on_hold(session, approver):
    card = sheet_card(status=CardStatus.LOST)
    session.add(card)
    session.flush()
    assert came_back(session, approver, card.id).status == CardStatus.HOLD


def test_an_ebay_sale_gets_a_claim_and_its_return_leaves_the_books_alone(session, approver):
    card, sale = ebay_sale(session, approver)
    with pytest.raises(BookkeepingError, match="Find its sale"):
        mark_lost(session, approver, card.serial, SHIPPED)
    problems.return_received(
        session, approver, sale_item_id=sale.items[0].id, condition_ok=False, entry_date=sale.sale_date
    )
    (tracked,) = lost_cards(session)
    assert (tracked.claim, tracked.shipped_on) == (LostCardClaim.TO_FILE, sale.sale_date)

    entries = session.scalar(select(func.count(JournalEntry.id)))
    assert came_back(session, approver, card.id).status == CardStatus.LOST
    assert lost_cards(session)[0].came_back_on == date.today()
    assert session.scalar(select(func.count(JournalEntry.id))) == entries


def test_a_write_off_has_no_claim_and_stays_in_the_books(session, approver):
    card = sheet_card(status=CardStatus.HOLD)
    session.add(card)
    session.flush()
    problems.write_off_card(session, approver, card_id=card.id, reason="TEST", entry_date=SHIPPED)
    assert lost_cards(session)[0].claim is None
    assert came_back(session, approver, card.id).status == CardStatus.LOST
    assert lost_cards(session)[0].claim == LostCardClaim.NOT_PAID


def test_a_card_that_belongs_to_someone_else_never_goes_in_our_stock(session, approver):
    deal = take_in(session, approver)
    back, gone = (row.card for row in deal.cards)
    consignments.give_back(session, approver, deal, [back.id], LATER)
    consignments.lost(session, approver, deal, card_id=gone.id, owed_cents=4000, entry_date=LATER)
    assert lost_cards(session) == avoidable_costs(session) == []
    for card in (back, gone):
        with pytest.raises(BookkeepingError, match="belongs to TEST Owner"):
            came_back(session, approver, card.id)
        assert card.status == CardStatus.LOST


def test_a_card_we_traded_away_is_not_lost_in_the_mail(session, approver):
    def bought(name):
        return purchases.NewCard(name, 3000)

    card = purchases.record_purchase(
        session,
        approver,
        entry_date=SHIPPED,
        reference="TEST stock",
        cards=[bought("TEST ours")],
        cards_total_cents=3000,
        payment=purchases.Payment(purchases.acct.PaymentMethod.BANK),
        lot="",
    ).cards[0]
    purchases.record_trade(
        session,
        approver,
        entry_date=SHIPPED,
        reference="TEST trade",
        cards_out=[purchases.TradedCard(card.id, 3000)],
        cards_in=[bought("TEST theirs")],
    )
    with pytest.raises(BookkeepingError, match="traded away"):
        mark_lost(session, approver, card.serial, SHIPPED)
    # However it got marked Lost, it stays Lost: its cost is on 5000.
    card.status = CardStatus.LOST
    assert came_back(session, approver, card.id).status == CardStatus.LOST


def test_the_accountant_only_reads(session):
    accountant = get_user(session, "test-accountant")
    with pytest.raises(PermissionDenied):
        mark_lost(session, accountant, "CL-000001", SHIPPED)
    with pytest.raises(PermissionDenied):
        update_claim(session, accountant, 1, claim=LostCardClaim.PAID)
    with pytest.raises(PermissionDenied):
        came_back(session, accountant, 1)


def test_lost_cards_over_http(client):
    headers = sign_in(client, "test-approver")
    with session_scope(client.app.state.session_factory) as db:
        db.add(sold_card())
    path = "/api/inventory/lost-cards"
    assert client.post(path, json={"serial": "CL-000001", "shipped_on": "2026-01-10"}, headers=headers).json() == {
        "serial": "CL-000001"
    }
    (row,) = client.get(path, headers=headers).json()
    assert (row["claim"], row["claim_from"], row["claim_by"]) == ("to_file", "2026-02-09", "2026-04-10")
    card = f"{path}/{row['card_id']}"
    assert client.patch(card, json={"claim": "filed"}, headers=headers).status_code == 200
    assert client.get(path, headers=headers).json()[0]["claim"] == "filed"
    assert client.post(f"{card}/came-back", headers=headers).json() == {"status": "listed"}
