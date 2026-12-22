"""The low-value cards kept by count: adding, binders, giveaways, and what they do to the books. Synthetic data only."""

import csv
import io
import zipfile
from datetime import date

import pytest
from conftest import get_user, lines_by_account, sign_in

from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import CardPhoto, CardStatus, Channel, EntryStatus, JournalEntry, PhotoSide, ShowResult, ShowStatus
from cardlot.services import (
    ledger,
    low_value_cards,
    performance,
    periods,
    purchases,
    sales,
    whatnot,
    year_end,
)
from cardlot.services.accounts import PaymentMethod
from cardlot.services.inventory_summary import inventory_summary
from cardlot.services.low_value_cards import BINDER_LOT, Pool
from cardlot.services.whatnot import CardResult, PickedCard

BANK = "JLJCARDLOT LLC"
BOUGHT = date(2026, 12, 1)
TODAY = date(2026, 12, 21)
DECEMBER = (date(2026, 12, 1), date(2026, 12, 31))


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


def buy_pool(session, user, cards=1000, cost_cents=10_000, post_now=True):
    return low_value_cards.add_cards(
        session,
        user,
        move_date=BOUGHT,
        cards=cards,
        cost_cents=cost_cents,
        payment=purchases.Payment(PaymentMethod.BANK),
        post_now=post_now,
    )


def give_away(session, user, cards, post_now=True):
    return low_value_cards.give_away(session, user, move_date=TODAY, cards=cards, post_now=post_now)


def make_binder(session, user, cards=500):
    return low_value_cards.make_binder(session, user, move_date=TODAY, cards=cards, description="TEST binder")


def inventory_matches(session):
    return next(check for check in periods.close_checks(session, "2026-12") if check.key == "inventory_matches")


def test_a_new_purchase_is_booked_and_a_cost_already_in_the_books_is_not(session, approver):
    bought = buy_pool(session, approver)
    assert lines_by_account(bought.entry) == {"1290": 10_000, BANK: -10_000}
    already_in = low_value_cards.add_cards(session, approver, move_date=BOUGHT, cards=500, cost_cents=2_000)
    assert already_in.entry is None
    assert low_value_cards.pool(session) == Pool(1500, 12_000)
    books = low_value_cards.compare_with_books(session, TODAY)
    assert (books.inventory_account_cents, books.pool_cost_cents, books.difference_cents) == (10_000, 12_000, -2_000)


def test_a_giveaway_moves_its_share_of_the_cost_to_advertising(session, approver):
    buy_pool(session, approver)
    given = give_away(session, approver, 25)
    assert lines_by_account(given.entry) == {"6000": 250, "1290": -250}
    assert low_value_cards.pool(session) == Pool(975, 9_750)
    assert low_value_cards.given_away(session, *DECEMBER) == Pool(25, 250)
    assert inventory_matches(session).ok
    expenses = performance.expenses_by_month(session, *DECEMBER)
    assert [(row.code, row.amount_cents) for row in expenses] == [("6000", 250)]


def test_the_last_cards_take_the_rounding_so_the_pool_ends_at_zero(session, approver):
    buy_pool(session, approver, cards=3, cost_cents=100)
    costs = [give_away(session, approver, 1).cost_cents for _ in range(3)]
    assert costs == [-33, -33, -34]
    assert low_value_cards.pool(session) == Pool(0, 0)


def test_a_giveaway_worth_less_than_a_cent_books_nothing(session, approver):
    buy_pool(session, approver, cards=1000, cost_cents=100)
    assert give_away(session, approver, 1).entry is None
    assert low_value_cards.pool(session) == Pool(999, 100)


def test_a_binder_is_one_card_that_sells_like_any_other(session, approver):
    buy_pool(session, approver)
    move = make_binder(session, approver)
    binder = move.card
    assert (binder.cost_cents, binder.group_count, binder.lot, move.entry) == (5_000, 1, BINDER_LOT, None)
    assert inventory_matches(session).ok
    sale = sales.record_direct_sale(
        session,
        approver,
        entry_date=TODAY,
        reference="TEST binder sale",
        cards=[sales.SoldCard(binder.id, 8_000)],
        payment_method=PaymentMethod.VENMO,
        buyer_state="MI",
        post_now=True,
    )
    entry = session.get(JournalEntry, sale.entry_id)
    assert lines_by_account(entry) == {"4000": -8_000, "5000": 5_000, "1290": -5_000, "2230": -480, "Venmo": 8_480}
    assert inventory_matches(session).ok
    with pytest.raises(BookkeepingError, match="cannot be taken apart"):
        low_value_cards.undo(session, approver, move.id, TODAY)


def test_the_figures_per_card_leave_the_pool_out(session, approver):
    buy_pool(session, approver)
    summary = inventory_summary(session, TODAY)
    assert summary.cards_in_stock == 0 and summary.sell_through_percent is None
    assert all(age.cards == 0 for age in summary.stock_by_age)
    assert summary.low_value == Pool(1000, 10_000) and summary.cost_in_stock_cents == 10_000
    (spent,) = performance.purchases_summary(session, *DECEMBER, performance.PeriodLength.MONTH)
    assert (spent.cards, spent.cards_cents) == (1000, 10_000)


def test_undo_puts_the_cards_and_the_books_back(session, approver):
    added = buy_pool(session, approver)
    draft, posted, binder = (
        give_away(session, approver, 10, post_now=False),
        give_away(session, approver, 20),
        make_binder(session, approver),
    )
    with pytest.raises(BookkeepingError, match="Undo those first"):
        low_value_cards.undo(session, approver, added.id, TODAY)
    front = CardPhoto(card_id=binder.card_id, side=PhotoSide.FRONT, stored_name="TEST.jpg", content_type="image/jpeg")
    session.add(front)
    for move_id in (draft.id, posted.id, binder.id):
        low_value_cards.undo(session, approver, move_id, TODAY)
    assert low_value_cards.pool(session) == Pool(1000, 10_000)
    assert [move.id for move in low_value_cards.moves(session)] == [added.id]
    assert inventory_matches(session).ok
    low_value_cards.undo(session, approver, added.id, TODAY)
    assert low_value_cards.pool(session) == Pool(0, 0)


def test_deleting_or_reversing_the_entry_in_journals_also_puts_the_cards_back(session, approver):
    buy_pool(session, approver)
    ledger.delete_draft(session, approver, give_away(session, approver, 10, post_now=False).entry)
    ledger.reverse_entry(session, approver, give_away(session, approver, 20).entry, TODAY)
    assert low_value_cards.pool(session) == Pool(1000, 10_000)


@pytest.mark.parametrize("cards", [0, -5, 1001])
def test_only_cards_that_are_there_can_leave(session, approver, cards):
    buy_pool(session, approver)
    with pytest.raises(BookkeepingError):
        give_away(session, approver, cards)
    with pytest.raises(BookkeepingError):
        make_binder(session, approver, cards)


def test_bad_input_and_read_only_logins_are_refused(session, approver):
    with pytest.raises(BookkeepingError, match="how many"):
        low_value_cards.add_cards(session, approver, move_date=BOUGHT, cards=0, cost_cents=100)
    with pytest.raises(BookkeepingError, match="negative"):
        low_value_cards.add_cards(session, approver, move_date=BOUGHT, cards=1, cost_cents=-1)
    with pytest.raises(PermissionDenied):
        buy_pool(session, get_user(session, "test-accountant"))


def test_a_shows_results_must_say_how_many_giveaways_went_out(session, approver):
    buy_pool(session, approver)
    binder = make_binder(session, approver, 100).card
    show = whatnot.create_show(session, approver, "TEST show", TODAY, [PickedCard(binder.id, 1000)], giveaway_cards=50)
    results = [CardResult(binder.id, ShowResult.SOLD, 1500)]
    with pytest.raises(BookkeepingError, match="giveaway cards went out"):
        whatnot.record_results(session, approver, show, results)
    with pytest.raises(BookkeepingError, match="Only 900"):
        whatnot.record_results(session, approver, show, results, giveaway_cards=901)


def test_a_show_books_the_giveaways_that_really_went_out(session, approver):
    buy_pool(session, approver)
    binder = make_binder(session, approver, 100).card
    show = whatnot.create_show(session, approver, "TEST show", TODAY, [PickedCard(binder.id, 1000)], giveaway_cards=50)
    whatnot.record_results(session, approver, show, [CardResult(binder.id, ShowResult.SOLD, 1500)], giveaway_cards=40)
    given = low_value_cards.moves(session)[0]
    assert show.status == ShowStatus.DONE and binder.status == CardStatus.SOLD
    assert (given.cards, given.cost_cents, given.show_id, given.note) == (-40, -400, show.id, "TEST show")
    assert (given.entry.status, given.entry.channel) == (EntryStatus.DRAFT, Channel.WHATNOT)


def test_a_show_cannot_plan_more_giveaways_than_there_are(session, approver):
    buy_pool(session, approver, cards=10, cost_cents=100)
    binder = make_binder(session, approver, 5).card
    with pytest.raises(BookkeepingError, match="Only 5"):
        whatnot.create_show(session, approver, "TEST show", TODAY, [PickedCard(binder.id, 100)], giveaway_cards=6)


def test_the_year_end_package_lists_the_pool_and_asks_about_use_tax(session, approver):
    buy_pool(session, approver)
    give_away(session, approver, 100)
    package = zipfile.ZipFile(io.BytesIO(year_end.year_end_package(session, 2026, None)))
    unsold = list(csv.reader(io.StringIO(package.read("unsold-inventory.csv").decode())))
    assert unsold[-2] == ["", "Low-value cards, 900 kept by count", "", "", "90.00"]
    assert unsold[-1][-1] == "90.00"
    cover = package.read("READ-ME-FIRST.txt").decode()
    assert "100 cards were given away" in cover and "10.00" in cover and "use tax" in cover


def test_the_screens_calls(client):
    headers = sign_in(client, "test-approver")
    base = "/api/inventory/low-value"
    bought = {"move_date": "2026-12-01", "cards": 1000, "cost_cents": 10_000, "payment": {"method": "bank"}}
    assert client.post(f"{base}/add", json=bought | {"post_now": True}, headers=headers).status_code == 201
    unsaid = {key: value for key, value in bought.items() if key != "payment"}
    assert client.post(f"{base}/add", json=unsaid, headers=headers).status_code == 422
    binder = {"move_date": "2026-12-02", "cards": 100, "description": "TEST binder"}
    assert client.post(f"{base}/binders", json=binder, headers=headers).json()["binder_serial"] == "CL-000001"
    given = client.post(f"{base}/giveaways", json={"move_date": "2026-12-03", "cards": 5}, headers=headers).json()
    assert (given["cost_cents"], given["entry_status"]) == (-50, "draft")
    pool = client.get(base, headers=headers).json()
    assert (pool["cards"], pool["cost_cents"], len(pool["moves"])) == (895, 8_950, 3)
    # The draft giveaway has left the pool but not the books yet.
    assert pool["books"] == {"inventory_account_cents": 10_000, "cards_cost_cents": 1_000, "difference_cents": 50}
    assert client.delete(f"{base}/moves/{given['id']}", headers=headers).json() == {"undone": True}
    assert client.delete(f"{base}/moves/{given['id']}", headers=headers).status_code == 404
    assert client.get(base, headers=headers).json()["cards"] == 900


def change(session, user, move, cards, cost_cents, **more):
    return low_value_cards.change_added(
        session, user, move.id, move_date=BOUGHT, cards=cards, cost_cents=cost_cents, **more
    )


def test_added_cards_can_be_corrected_later_also_when_some_have_left(session, approver):
    bought = buy_pool(session, approver)
    give_away(session, approver, 100)  # $10.00 of the $100.00
    change(session, approver, bought, 900, 12_000, lot="TEST lot")
    assert low_value_cards.pool(session) == Pool(800, 11_000)
    assert (bought.lot, lines_by_account(bought.entry)) == ("TEST lot", {"1290": 12_000, BANK: -12_000})
    assert low_value_cards.compare_with_books(session, TODAY).difference_cents == 0
    with pytest.raises(BookkeepingError, match="already went into"), session.begin_nested():
        change(session, approver, bought, 99, 12_000)
    # Paid with show cash after all, and then: it was in the books all along.
    show_cash = purchases.Payment(PaymentMethod.SHOW_CASH)
    change(session, approver, bought, 900, 12_000, keep_payment=False, payment=show_cash)
    assert lines_by_account(bought.entry) == {"1290": 12_000, "1280": -12_000}
    change(session, approver, bought, 900, 12_000, keep_payment=False)
    assert bought.entry is None
    assert low_value_cards.compare_with_books(session, TODAY).inventory_account_cents == -1_000  # the giveaway


def test_a_draft_that_is_corrected_stays_one_draft(session):
    partner = get_user(session, "test-partner")
    bought = buy_pool(session, partner, post_now=False)
    entry = bought.entry
    change(session, partner, bought, 500, 7_000)
    assert (bought.entry, entry.status) == (entry, EntryStatus.DRAFT)
    assert lines_by_account(entry) == {"1290": 7_000, BANK: -7_000}
    change(session, partner, bought, 500, 7_000, keep_payment=False)
    assert low_value_cards.pool(session) == Pool(500, 7_000)
    assert session.query(JournalEntry).count() == 0
