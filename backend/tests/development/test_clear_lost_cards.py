"""Emptying the inventory takes the claims for lost cards along."""

from datetime import date

from conftest import get_user
from sqlalchemy import select

from cardlot.development.clear_inventory import clear_inventory
from cardlot.models import Card, CardStatus, LostCard
from cardlot.services.lost_cards import mark_lost


def test_emptying_the_inventory_takes_the_claims_along(session):
    approver = get_user(session, "test-approver")
    session.add(Card(serial="CL-000001", description="TEST lost card", status=CardStatus.SOLD))
    session.flush()
    mark_lost(session, approver, "CL-000001", date(2026, 1, 10))
    clear_inventory(session, approver)
    assert session.scalars(select(LostCard)).all() == []
