"""DEVELOPMENT TOOLS (#258): emptying the inventory for testing takes the low-value binders apart."""

import pytest
from conftest import get_user
from test_low_value_cards import buy_pool, make_binder

from cardlot.development.clear_inventory import clear_inventory
from cardlot.services import low_value_cards
from cardlot.services.low_value_cards import Pool


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def test_emptying_the_inventory_for_testing_takes_binders_apart(session, approver):
    buy_pool(session, approver)
    make_binder(session, approver)
    clear_inventory(session, approver)
    assert low_value_cards.pool(session) == Pool(1000, 10_000)
