"""The made-up business of "Look around first" (#441): half a year of cards, sales and costs, up to today.

Everybody and everything in it is invented, players too. It is entered through the same services as real work, so every
page and every report adds up.
"""

from __future__ import annotations

import csv
import random
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date, timedelta
from io import StringIO

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import BusinessChoice, BusinessProfile, Card, CardShow, CardStatus, GoalMetric, GoalPeriod, Role, User
from . import (
    accounts,
    business,
    calendar_events,
    card_shows,
    chart_admin,
    ebay_payouts,
    expenses,
    features,
    first_start,
    goals,
    ledger,
    owners,
    purchases,
    sales,
    show_posting,
    starting_balances,
    todos,
)

OWNERS_KEY = "look-around-owner"  # User.desk_key
NAME = "Corner Card Co."
MONTHS = 6
NOT_USED = ("whatnot", "youtube", "mileage")  # so Home shows what there is, and not what is missing
PLAYERS = {
    "Baseball": ["Dale Marsh", "Rico Santoro", "Ty Whitlock", "Ben Okafor", "Luis Arroyo", "Cal Ferris"],
    "Basketball": ["Jalen Moss", "Andre Pruitt", "Nico Valente", "Marcus Dell", "Theo Lang", "Isaiah Crane"],
    "Football": ["Trey Maddox", "Cole Brandt", "Deion Park", "Sam Tolliver", "Mason Reyes", "Drew Kessler"],
}
SETS = [("Topps", "Chrome"), ("Panini", "Prizm"), ("Bowman", "First Edition"), ("Donruss", "Optic")]
EBAY_COLUMNS = (
    "Transaction creation date",
    "Type",
    "Order number",
    "Net amount",
    "Payout date",
    "Payout ID",
    "Reason for hold",
    "Item ID",
    "Item title",
    "Custom label",
    "Item subtotal",
    "Shipping and handling",
    "Final Value Fee - fixed",
    "Final Value Fee - variable",
    "Gross transaction amount",
    "Description",
)


@dataclass
class _Story:
    """One telling of it. The same dice every time, so only the dates move along."""

    session: Session
    owner: User
    today: date
    dice: random.Random

    def days_ago(self, days: int) -> date:
        return self.today - timedelta(days=days)


def fill(session: Session) -> None:
    """Into a new, empty CARDLOT."""
    owner = User(username="riley", display_name="Riley", role=Role.APPROVER, desk_key=OWNERS_KEY)
    partner = User(username="casey", display_name="Casey", role=Role.PARTNER)
    profile = BusinessProfile(
        id=business.ROW_ID,
        legal_name=NAME,
        display_name=NAME,
        state="OH",
        time_zone="eastern",
        legal_structure="llc",
        tax_treatment="partnership",
    )
    session.add_all([owner, partner, profile])
    session.delete(session.get_one(BusinessChoice, first_start.CHOICE))  # this one is set up already
    session.flush()
    story = _Story(session, owner, business.today(session), random.Random(441))
    _set_up(story, partner)
    cards = _buy(story)
    _sell(story, cards)
    _spend(story)
    _list(story)
    _plan(story)


def _set_up(story: _Story, partner: User) -> None:
    session, owner = story.session, story.owner
    for key in NOT_USED:
        features.switch(session, owner, key, on=False)
    shares = [(owner.display_name, 60), (partner.display_name, 40)]
    new = [owners.NewShare(owner_id=None, name=name, share=owners.WHOLE * percent // 100) for name, percent in shares]
    owners.save_change(session, owner, owners.SINCE_THE_START, new)
    for each, user in zip(owners.changes(session)[0].shares, (owner, partner), strict=True):
        owners.edit_owner(session, owner, each, user.display_name, user.id)
    chart_admin.add_recommended(session, owner, posting_rule_accounts_only=False)
    had = {accounts.PaymentMethod.BANK: 9_400_00, accounts.PaymentMethod.SHOW_CASH: 600_00}
    lines = [
        starting_balances.StartLine(debit_cents=cents, account_id=accounts.payment_account_id(session, where))
        for where, cents in had.items()
    ]
    starting_balances.start(session, owner, story.days_ago(MONTHS * 30 + 1), lines, rest_to_owners=True)


def _buy(story: _Story) -> list[Card]:
    """A box of cards every other week."""
    bought = []
    for days in range(MONTHS * 30, 5, -14):
        day = story.days_ago(days)
        cards = [_new_card(story, day) for _ in range(story.dice.randint(12, 16))]
        result = purchases.record_purchase(
            story.session,
            story.owner,
            entry_date=day,
            reference=f"Collection bought {day:%b} {day.day}",
            cards=cards,
            cards_total_cents=sum(card.price_cents for card in cards),
            payment=purchases.Payment(accounts.PaymentMethod.BANK),
            lot=f"Collection {day:%b} {day.day}",
            post_now=True,
        )
        bought += result.cards
    return bought


def _new_card(story: _Story, day: date) -> purchases.NewCard:
    dice = story.dice
    sport = dice.choice(list(PLAYERS))
    player, (maker, set_name) = dice.choice(PLAYERS[sport]), dice.choice(SETS)
    number, year = dice.randint(1, 300), day.year - dice.randint(0, 6)
    is_rookie = dice.random() < 0.3
    words = f"{year} {maker} {set_name} {player} #{number}{' RC' if is_rookie else ''}"
    details = {"player": player, "year": str(year), "manufacturer": maker, "set_name": set_name}
    details |= {"card_number": str(number), "is_rookie": is_rookie, "location": f"Box {dice.randint(1, 4)}"}
    cents = dice.choice([300, 500, 800, 1200, 1500, 2200, 3500, 6000])
    return purchases.NewCard(description=words, price_cents=cents, sport=sport, details=details)


def _sell(story: _Story, cards: list[Card]) -> None:
    """Most on eBay, and the rest at a show each month or straight to a buyer. Newer cards are mostly still here."""
    for_ebay: dict[date, list[tuple[date, Card, int]]] = {}
    for_shows: dict[date, list[tuple[Card, int]]] = {}
    shows = [story.days_ago(days) for days in range(MONTHS * 30 - 20, 7, -30)]
    for card in cards:
        sold_on = card.purchase_date + timedelta(days=story.dice.randint(6, 95))
        if sold_on > story.days_ago(3):
            continue
        price = round(card.cost_cents * story.dice.uniform(0.9, 2.9) / 50) * 50
        where = story.dice.random()
        show = next((day for day in shows if day >= sold_on), None)
        if where < 0.6:
            friday = sold_on + timedelta(days=(4 - sold_on.weekday()) % 7 + 1)
            if friday < story.today:
                for_ebay.setdefault(friday, []).append((sold_on, card, price))
        elif where < 0.85 and show is not None:
            for_shows.setdefault(show, []).append((card, price))
        else:
            _sell_directly(story, sold_on, card, price)
    for day, sold in sorted(for_ebay.items()):
        file = _ebay_file(day, sold)
        ebay_payouts.import_ebay_file(
            story.session, story.owner, file, "made-up.csv"
        )  # books itself: every card is known
    for number, (day, table) in enumerate(sorted(for_shows.items()), start=1):
        show = _sell_at_a_show(story, number, day, table)
        if day != max(for_shows):  # the last one still waits for its final OK, to see what that looks like
            for entry in show_posting.waiting(story.session, show):
                ledger.post_entry(story.session, story.owner, entry)


def _sell_directly(story: _Story, day: date, card: Card, price: int) -> None:
    sales.record_direct_sale(
        story.session,
        story.owner,
        entry_date=day,
        reference="Direct sale",
        cards=[sales.SoldCard(card.id, price)],
        payment_method=accounts.PaymentMethod.ZELLE,
        buyer_state="OH",
        post_now=True,
    )


def _sell_at_a_show(story: _Story, number: int, day: date, table: list[tuple[Card, int]]) -> CardShow:
    session, owner = story.session, story.owner
    show = card_shows.open_show(
        session,
        owner,
        client_id=f"made-up-show-{number}",
        name=f"River City Card Show {number}",
        show_date=day,
        start_cash_cents=100_00,
    )
    for card, price in table:
        sale = card_shows.NewSale(
            client_id=f"made-up-sale-{card.id}",
            payment_method=accounts.PaymentMethod.SHOW_CASH,
            total_cents=price,
            cards=[card_shows.CardToSell(card.id)],
        )
        card_shows.sell(session, owner, show, sale)
    card_shows.close(session, owner, show, card_shows.expected_cash_cents(show))
    return show


def _ebay_file(paid_on: date, sold: list[tuple[date, Card, int]]) -> str:
    """As eBay writes the file of one payout."""
    rows = list(_ebay_rows(paid_on, sold))
    text = StringIO()
    writer = csv.writer(text, quoting=csv.QUOTE_ALL)
    writer.writerow(["Seller", "made-up-seller"])
    writer.writerow(["Amount", f"{sum(float(row['Net amount']) for row in rows):.2f} USD"])
    text.write("\n")
    writer.writerow(EBAY_COLUMNS)
    writer.writerows([row.get(column, "") for column in EBAY_COLUMNS] for row in rows)
    return text.getvalue()


def _ebay_rows(paid_on: date, sold: list[tuple[date, Card, int]]) -> Iterator[dict[str, str]]:
    for sold_on, card, price in sold:
        fee = round(price * 0.1325) + 40
        in_dollars = {
            "Net amount": price - fee,
            "Item subtotal": price,
            "Shipping and handling": 0,
            "Final Value Fee - variable": -fee,
            "Gross transaction amount": price,
        }
        yield {
            "Transaction creation date": f"{sold_on:%b %d, %Y}",
            "Type": "Order",
            "Order number": f"MADE-UP-{card.id}",
            "Payout date": f"{paid_on:%b %d, %Y}",
            "Payout ID": f"MADE-UP-{paid_on}",
            "Item title": card.description,
            "Custom label": card.serial,
            **{column: f"{cents / 100:.2f}" for column, cents in in_dollars.items()},
        }


def _spend(story: _Story) -> None:
    for days in range(MONTHS * 30 - 10, 2, -30):
        for reference, category, cents in (
            ("Sleeves, top loaders and mailers", "shipping_supplies", story.dice.randint(18, 42) * 100),
            ("Postage and labels", "postage_and_labels", story.dice.randint(45, 90) * 100),
            ("Table at the show", "booth_and_table_fees", 85_00),
        ):
            expenses.record_expense(
                story.session,
                story.owner,
                entry_date=story.days_ago(days),
                reference=reference,
                category=category,
                amount_cents=cents,
                payment_method=accounts.PaymentMethod.BANK,
                post_now=True,
            )


def _list(story: _Story) -> None:
    """Two in three of what is left is for sale on eBay."""
    left = story.session.scalars(select(Card).where(Card.status == CardStatus.HOLD).order_by(Card.id))
    for card in left:
        if story.dice.random() < 0.67:
            card.status = CardStatus.LISTED
            card.listed_price_cents = round(card.cost_cents * story.dice.uniform(1.4, 2.6) / 100) * 100 - 1
            card.listed_date = min(card.purchase_date + timedelta(days=story.dice.randint(1, 20)), story.today)


def _plan(story: _Story) -> None:
    session, owner, today = story.session, story.owner, story.today
    next_show = today + timedelta(days=(5 - today.weekday()) % 7 or 7)
    card_shows.plan_show(session, owner, client_id="made-up-next", name="River City Card Show", show_date=next_show)
    meeting = calendar_events.EventFields(title="Look at the numbers together", start_date=today + timedelta(days=3))
    calendar_events.add_event(session, owner, meeting)
    for who, text, days in (
        ("Riley", "Take pictures of the new football cards", 1),
        ("Riley", "Pack the boxes for the show", 4),
        ("Casey", "Order more top loaders", 2),
    ):
        todos.add_todo(session, owner, who, text, today + timedelta(days=days))
    todos.add_note(session, owner, "Riley", "Casey", "The Saturday table is by the door again!", 20, 20, -3)
    targets = {GoalMetric.SALES: 800_00, GoalMetric.PROFIT: 250_00, GoalMetric.CARDS: 25}
    goals.set_goals(session, owner, GoalPeriod.MONTH, targets)
