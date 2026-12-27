"""One price split over several cards at a show (#233). Every card is made up."""

from decimal import Decimal

import pytest

from cardlot.errors import BookkeepingError
from cardlot.models import Card
from cardlot.services.low_value_cards import Pool
from cardlot.services.sales_tax import TaxRule
from cardlot.services.show_prices import Part, card_weight, pile_weight
from cardlot.services.show_prices import split_total as split_total_by_rule

SIX_INSIDE = TaxRule("MI", Decimal(6), shows_include_tax=True)


def split_total(total, parts):
    return split_total_by_rule(total, parts, SIX_INSIDE)


def card(asking=None, seen=None, cost=0, count=1):
    return Card(listed_price_cents=asking, seen_sold_price_cents=seen, cost_cents=cost, group_count=count)


def test_the_tax_comes_out_of_the_price_and_the_two_add_up():
    assert SIX_INSIDE.inside(1000) == (943, 57)
    assert all(sum(SIX_INSIDE.inside(total)) == total for total in range(1, 5000))


def test_the_example_jesse_gave():
    cards = [card(asking=6000), card(asking=1200), card(asking=800)]
    pile = Part(pile_weight(Pool(1000, 10000), 20, by_cost=True))  # 20 low-value cards that cost $0.10 each on average
    parts = [Part(card_weight(each, by_cost=True)) for each in cards]
    assert split_total(6000, [*parts, pile]) == ([4142, 690, 690, 138], 340)


@pytest.mark.parametrize(
    ("one", "weight"),
    [
        (card(asking=500), 300),
        (card(asking=501), 1000),
        (card(asking=1500, seen=9000, cost=9000), 1000),
        (card(seen=5000, cost=9000), 3000),
        (card(seen=5001), 5001),
        (card(cost=2000, count=10), 300),  # one of the ten
    ],
)
def test_a_card_counts_by_its_price_range(one, weight):
    assert card_weight(one, by_cost=True) == weight


def test_the_others_share_what_is_left_of_a_price_that_was_set():
    assert split_total(3000, [Part(300, 1000), Part(300), Part(300)]) == ([943, 944, 943], 170)
    assert split_total(3000, [Part(300, 1000), Part(300, 2000)]) == ([943, 1887], 170)


@pytest.mark.parametrize(
    ("total", "fixed"),
    [
        (3000, [3000]),
        (3000, [1000, 2000]),
        (18, [9, 9]),  # rounding the tax leaves a cent
        (9, [8]),  # a cent is left of what the buyer pays, but none once the tax is out
        (9, [3, 3, 3]),  # the parts without tax round to a cent more than the whole
    ],
)
def test_a_card_is_never_sold_for_nothing_because_the_others_took_the_whole_price(total, fixed):
    with pytest.raises(BookkeepingError, match="Nothing is left"):
        split_total(total, [*(Part(300, paid) for paid in fixed), Part(300)])


def test_prices_that_dont_add_up_are_refused():
    for parts in ([Part(300, 1000), Part(300, 1000)], [Part(300, 3001), Part(300)], [Part(300, -1), Part(300)]):
        with pytest.raises(BookkeepingError):
            split_total(3000, parts)


def test_a_tax_on_top_leaves_the_prices_as_typed():
    on_top = TaxRule("TX", Decimal("7.25"), shows_include_tax=False)
    assert split_total_by_rule(3000, [Part(300, 1000), Part(300)], on_top) == ([1000, 2000], 218)
