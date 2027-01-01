"""A made-up business with an odd amount in every place that hides from someone (#582), and one example of every request a
person without the bookkeeping can send. For test_hidden_figures.py.

``Amounts`` can be built twice with other costs or other bank figures. Whoever may not see those must then get the same
answers from both businesses: that also finds a figure that can be worked out, such as from an order or a split."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, timedelta

from conftest import MICHIGAN_TAX, TEST_PASSWORD, account_id, get_user, sign_in
from sqlalchemy import select

from cardlot.db import session_scope
from cardlot.models import (
    BusinessRole,
    Card,
    CardStatus,
    Channel,
    DoubleSale,
    FeedLine,
    InventoryImport,
    LostCard,
    MatchMethod,
    Notification,
    Payout,
    PayoutLine,
    Role,
    SaboFinding,
    StillLiveOnEbay,
    User,
    utcnow,
)
from cardlot.permissions import Permission
from cardlot.services import business, first_start, notifications
from cardlot.services.auth import hash_password
from cardlot.services.ebay_payouts import ORDER, attach_cards

EVENTS = "/api/bookkeeping/events"
PILE = "/api/inventory/low-value"
BANK = {"method": "bank"}
JPEG = b"\xff\xd8\xff\xe0" + b"TEST" * 10
SHEET = b"Card,Cost,Status\n2024 TEST Sheet Card,12.00,Hold\n"
DRIVER = "lucas"
LOT_ON_EBAY = (41, 42)
CARDS = 43


@dataclass(frozen=True)
class Amounts:
    """In cents. ``costs`` is one for each card, ``other_costs`` everything else that says what cards cost, what we keep
    of someone else's card and the profit we aim for. ``bank`` is what only the bookkeeping shows."""

    costs: tuple[int, ...] = tuple(20011 + 1987 * place for place in range(CARDS))
    other_costs: tuple[int, ...] = (11353, 7717, 4447, 2719, 3331, 6163, 5227, 8839, 9419, 513133)
    bank: tuple[int, ...] = (613191, 713171, 813137, 913117)

    def with_other_costs(self) -> Amounts:
        """In another order too, so a list that is sorted by cost comes out differently."""
        costs = tuple(98017 - 1471 * place for place in range(CARDS))
        return Amounts(costs, (22613, 3919, 5653, 1801, 4817, 7351, 6011, 9157, 8087, 623107), self.bank)

    def with_other_bank_figures(self) -> Amounts:
        return Amounts(self.costs, self.other_costs, (413153, 333103, 223127, 123113))


def ways_to_write(cents: int) -> set[str]:
    return {str(cents), f"{cents / 100:.2f}", f"{cents / 100:,.2f}"}


def found_in(text: str, amounts: tuple[int, ...]) -> list[int]:
    """The amounts that ``text`` names. Not one that is only a part of a longer number."""
    numbers = {
        number for way in (r"\d+(?:\.\d+)?", r"\d{1,3}(?:,\d{3})+(?:\.\d+)?") for number in re.findall(way, text)
    }
    return [cents for cents in amounts if numbers & ways_to_write(cents)]


@dataclass
class Business:
    client: object
    amounts: Amounts
    today: date = field(default_factory=date.today)
    ids: dict[str, int] = field(default_factory=dict)
    cards: list[int] = field(default_factory=list)

    def day(self, days_ago: int) -> str:
        return (self.today - timedelta(days=days_ago)).isoformat()

    def database(self):
        return session_scope(self.client.app.state.session_factory)

    def person(self, role: Role) -> dict[str, str]:
        """Straight into the database, so it doesn't matter whether the role can be given yet."""
        with self.database() as session:
            session.add(User(username=f"test-{role.value}", role=role, password_hash=hash_password(TEST_PASSWORD)))
        return sign_in(self.client, f"test-{role.value}")

    def person_with(self, name: str, permissions: frozenset[Permission]) -> dict[str, str]:
        """With a role of the business's own."""
        with self.database() as session:
            own_role = BusinessRole(name=name, started_from=Role.HELPER, permissions=sorted(permissions))
            password = hash_password(TEST_PASSWORD)
            session.add(User(username=name, role=Role.HELPER, business_role=own_role, password_hash=password))
        return sign_in(self.client, name)

    def things_of_their_own(self, name: str, headers: dict[str, str]) -> None:
        """A note, a drive and an expense: nobody may touch those of someone else."""
        note = {"to_name": name, "text": "TEST"}
        spent = {
            "entry_date": self.day(0),
            "reference": "TEST",
            "category": "meals",
            "amount_cents": 700,
            "payment": BANK,
        }
        for name, path, body in (("note", "/api/notes", note), ("leg", "/api/mileage/legs", leg(self))):
            answer = self.client.post(path, json=body, headers=headers)
            if answer.status_code < 300:
                self.ids[name] = answer.json()["id"]
        answer = self.client.post(f"{EVENTS}/expense", json=spent, headers=headers)
        if answer.status_code < 300:
            self.ids["entry"] = answer.json()["entry"]["id"]


def build(client, amounts: Amounts) -> Business:
    shop = Business(client, amounts)
    headers = sign_in(client, "test-approver")

    def send(method: str, path: str, **body):
        answer = client.request(method, path, headers=headers, json=body)
        assert answer.status_code < 300, (method, path, answer.text)
        return answer.json()

    _buy_cards(shop, send)
    _change_cards(shop)
    _low_value_cards(shop, send)
    _grading_and_consignment(shop, send)
    _shows(shop, send)
    _sales(shop, send)
    _bookkeeping(shop, send)
    _everything_else(shop, send)
    send("POST", "/api/sabo/suggestions/check")
    with shop.database() as session:
        shop.ids["finding"] = session.scalars(
            select(SaboFinding.id).where(SaboFinding.watch == "hold_unassigned")
        ).one()
    return shop


def _buy_cards(shop: Business, send) -> None:
    costs = shop.amounts.costs
    cards = [
        {"description": f"2024 TEST Set Player{place} #{place}", "price_cents": c} for place, c in enumerate(costs)
    ]
    bought = send(
        "POST",
        f"{EVENTS}/purchase",
        entry_date=shop.day(60),
        reference="Purchase from TEST Vendor",
        cards=cards,
        cards_total_cents=sum(costs),
        payment=BANK,
        lot="TEST lot",
        post_now=True,
    )
    shop.cards = [card["id"] for card in bought["cards"]]


def _change_cards(shop: Business) -> None:
    """What the screens can't do: old cards, a spreadsheet's own columns, two of the same card, and eBay's part."""
    with shop.database() as session:
        cards = [session.get(Card, card_id) for card_id in shop.cards]
        for card in cards:
            card.extra_fields = {"What I paid": f"${card.cost_cents / 100:,.2f}"}
            card.notes = f"Paid ${card.cost_cents / 100:,.2f}"
        for card in cards[30:34]:  # sat too long, without an asking price
            card.purchase_date, card.lot = shop.today - timedelta(days=900), "TEST old lot"
        cards[33].purchase_date = shop.today - timedelta(days=901)
        cards[34].description = cards[8].description  # sold below: what the same card is worth
        cards[35].description, cards[35].listed_price_cents = cards[8].description, 100
        cards[35].status, cards[35].listed_date = CardStatus.LISTED, shop.today - timedelta(days=90)
        for place in (36, 37):
            cards[place].status, cards[place].sheet_sold_date = CardStatus.SOLD, shop.today - timedelta(days=9)
            cards[place].sheet_sold_price_cents = 150000
        cards[37].status = CardStatus.LOST
        session.add(LostCard(card_id=cards[37].id, shipped_on=shop.today - timedelta(days=9)))
        live = [StillLiveOnEbay(card_id=cards[place].id, how="direct") for place in (30, 31)]
        again = StillLiveOnEbay(card_id=cards[32].id, how="whatnot", ebay_offer_id="TEST-1", ended_at=utcnow())
        double = DoubleSale(card_id=cards[33].id, ebay_order_id="TEST-ORDER-1", order_cents=100, where_sold="at a show")
        ordered = cards[38]
        ordered.ebay_order_id, ordered.ebay_order_by_hand = "TEST-ORDER-2", True
        sheet = InventoryImport(
            file_name="TEST.xlsx",
            file_hash="TEST",
            cards=1,
            rows=1,
            cost_cents=shop.amounts.other_costs[8],
            sold_cards=0,
            rows_left_out=0,
        )
        session.add_all([*live, again, double, sheet])
        session.flush()
        shop.ids |= {"live": live[0].id, "live_too": live[1].id, "again": again.id, "double": double.id}


def _low_value_cards(shop: Business, send) -> None:
    pile, dollar_box, *_ = shop.amounts.other_costs
    added = {"move_date": shop.day(50), "payment": BANK, "post_now": True}
    shop.ids["move"] = send("POST", f"{PILE}/add", **added, cards=300, cost_cents=pile, lot="TEST lot")["id"]
    shop.ids["pile"] = send("POST", f"{PILE}/piles", name="TEST box", asking_price_cents=100)["id"]
    send("POST", f"{PILE}/add", **added, cards=90, cost_cents=dollar_box, pile_id=shop.ids["pile"])
    send("POST", f"{PILE}/binders", move_date=shop.day(40), cards=7, description="TEST binder")


def _grading_and_consignment(shop: Business, send) -> None:
    fee, our_part, owed = shop.amounts.other_costs[3:6]
    for name, places, more in (("graded", (0, 1), {"grader": "TEST"}), ("undescribed", (2, 3), {})):
        cards = [shop.cards[place] for place in places]
        body = {"entry_date": shop.day(30), "reference": f"TEST {name}", "card_ids": cards, "fee_per_card_cents": fee}
        send("POST", f"{EVENTS}/grading", **body, payment=BANK, post_now=True, **more)
    shop.ids["submission"] = send("GET", "/api/inventory/grading")["submissions"][0]["id"]
    theirs = {"name": "TEST Owner", "start_date": shop.day(20), "fee_per_card_cents": our_part}
    boxes = [{"name": "TEST their box", "cards": 40, "asking_price_cents": 200}]
    cards = [{"description": f"TEST theirs {letter}"} for letter in "abcd"]
    cards += [{"description": f"TEST theirs {letter}", "lowest_price_cents": 90000} for letter in "efg"]
    deal = send("POST", "/api/consignments/in", **theirs, cards=cards, piles=boxes)["consignment"]
    shop.ids |= {"deal_in": deal["id"], "their_pile": deal["piles"][0]["id"], "owner": deal["contact_id"]}
    shop.ids |= {f"theirs_{place}": card["card_id"] for place, card in enumerate(deal["cards"])}
    for place in (5, 6):
        asked = {"card_id": shop.ids[f"theirs_{place}"], "price_cents": 80000}
        shop.ids[f"asked_{place}"] = send("POST", "/api/sales/below-lowest", **asked)["id"]
    ours = {"name": "TEST Seller", "start_date": shop.day(20), "fee_per_card_cents": our_part}
    cards = [{"card_id": shop.cards[place]} for place in (4, 5, 6)]
    shop.ids["deal_out"] = send("POST", "/api/consignments/out", **ours, cards=cards)["consignment"]["id"]
    sold = {"card_id": shop.cards[4], "sale_date": shop.day(8), "price_cents": 150000, "post_now": True}
    send("POST", f"/api/consignments/{shop.ids['deal_out']}/sold", **sold)
    direct_sale(shop, send, shop.ids["theirs_0"], price_cents=150000)
    paid = {"contact_id": shop.ids["owner"], "direction": "in", "amount_cents": owed, "payment_method": "bank"}
    send("POST", "/api/consignments/payments", **paid, paid_date=shop.day(2), post_now=True)


def direct_sale(
    shop: Business, send, card_id: int, price_cents: int = 160000, paid: str = "bank", days_ago: int = 5, **more
) -> dict:
    body = {"entry_date": shop.day(days_ago), "reference": "TEST sale", "payment_method": paid, "buyer_state": "OH"}
    cards = [{"card_id": card_id, "price_cents": price_cents}]
    return send("POST", f"{EVENTS}/direct-sale", **body, cards=cards, post_now=True, **more)


def show_sale(key: str, *cards: int | None, total: int = 106000) -> dict:
    """None is a handful of low-value cards."""
    lines = [{"count": 5} if card_id is None else {"card_id": card_id} for card_id in cards]
    return {"client_id": key, "payment_method": "show_cash", "total_cents": total, "cards": lines}


def show_buy(key: str, cents: int) -> dict:
    cards = [{"description": f"TEST bought {key}"}]
    return {
        "client_id": key,
        "vendor": "TEST V",
        "total_cents": cents,
        "cards": cards,
        "payment": {"method": "show_cash"},
    }


def show_trade(key: str, card_id: int, cents: int) -> dict:
    theirs = [{"description": f"TEST traded {key}", "price_cents": cents}]
    ours = [{"card_id": card_id, "credit_cents": cents}]
    return {"client_id": key, "vendor": "TEST V", "cards_out": ours, "cards_in": theirs}


def draft(kind: str, content: dict) -> dict:
    return {"kind": kind, "content": content, "device_id": "TEST-device", "device": "TEST phone"}


def _shows(shop: Business, send) -> None:
    bought, traded = shop.amounts.other_costs[2], shop.amounts.other_costs[6]
    shows = "/api/card-shows"
    first = {"client_id": "TEST-show-1", "name": "TEST first show", "show_date": shop.day(6), "start_cash_cents": 20000}
    shop.ids["old_show"] = send("POST", shows, **first)["id"]
    path = f"{shows}/{shop.ids['old_show']}"
    # Split by what the cards cost, because nobody gave them a price.
    send("POST", f"{path}/sales", **show_sale("TEST-sale-1", shop.cards[7], shop.cards[8], None, total=212000))
    send("POST", f"{path}/buys", **show_buy("TEST-buy-1", bought))
    # Counted without looking at the buy, as a seller does who can't see it.
    send("POST", f"{path}/close", counted_cash_cents=232000)
    now = {"client_id": "TEST-show-2", "name": "TEST show", "show_date": shop.day(0), "start_cash_cents": 30000}
    shop.ids["show"] = send("POST", shows, **now)["id"]
    path = f"{shows}/{shop.ids['show']}"
    send("POST", f"{path}/sales", **show_sale("TEST-sale-2", shop.cards[9], shop.cards[10]))
    send("POST", f"{path}/buys", **show_buy("TEST-buy-2", bought + 1000))
    send("PUT", f"{path}/buys/TEST-buy-2", **show_buy("TEST-buy-3", bought))
    send("POST", f"{path}/trades", **show_trade("TEST-trade-1", shop.cards[11], traded))
    send("PUT", f"{path}/drafts/TEST-draft-1", **draft("buy", {"total": f"{bought / 100:.2f}"}))
    send("PUT", f"{path}/drafts/TEST-draft-2", **draft("sale", {"total": "15.00"}))
    for number in (1, 2):
        plan = {"client_id": f"TEST-plan-{number}", "name": f"TEST planned {number}", "show_date": shop.day(-30)}
        shop.ids[f"planned_{number}"] = send("POST", f"{shows}/plan", **plan)["id"]


def _sales(shop: Business, send) -> None:
    picked = [{"card_id": shop.cards[place], "listed_cents": 1000} for place in (12, 13)]
    stream = {"name": "TEST stream", "show_date": shop.day(0), "cards": picked, "giveaway_cards": 2}
    shop.ids["stream"] = send("POST", "/api/whatnot/shows", **stream)["id"]
    sold = send("POST", f"/api/whatnot/shows/{shop.ids['stream']}/pile-sales", cards=5, sold_cents=900)["cards"]
    shop.ids["stream_binder"] = next(row["card"]["id"] for row in sold if row["pile_cards"])
    for place in (14, 15):
        shop.ids[f"waiting_{place}"] = send("POST", "/api/sales/waiting", **waiting(shop, place))["id"]
    shop.ids["no_fee"] = direct_sale(shop, send, shop.cards[16], paid="paypal")["sale_id"]
    for name, place in (("sold", 17), ("sold_too", 18), ("returned", 19)):
        sale = direct_sale(shop, send, shop.cards[place], days_ago=0)
        shop.ids |= {f"{name}_sale": sale["sale_id"], f"{name}_item": sale["sale_item_ids"][0]}
    refund = {
        "entry_date": shop.day(1),
        "refunds": [{"sale_item_id": shop.ids["returned_item"], "amount_cents": 160000}],
    }
    send("POST", f"{EVENTS}/sales/{shop.ids['returned_sale']}/refund", **refund)


def waiting(shop: Business, place: int, version: int = 1) -> dict:
    cards = [{"card_id": shop.cards[place], "price_cents": 1500}]
    return {
        "buyer_name": "TEST Buyer",
        "buyer_state": "OH",
        "payment_method": "venmo",
        "cards": cards,
        "version": version,
    }


def _bookkeeping(shop: Business, send) -> None:
    (expense, put_in, payout, line), goal = shop.amounts.bank, shop.amounts.other_costs[9]
    paid = {"entry_date": shop.day(12), "category": "bank_fees", "amount_cents": expense, "payment": BANK}
    entry = send("POST", f"{EVENTS}/expense", **paid, reference="TEST expense", post_now=True)["entry"]
    shop.ids["entry"] = entry["id"]
    money = {"partner": DRIVER, "contribution_type": "cash", "value_cents": put_in, "how_valued": "TEST"}
    send("POST", f"{EVENTS}/contribution", entry_date=shop.day(70), **money, post_now=True)
    with shop.database() as session:
        bank_line = FeedLine(
            account_id=account_id(session, "JLJCARDLOT LLC"),
            line_date=shop.today - timedelta(days=30),
            description="TEST bank line",
            amount_cents=line,
            balance_cents=line,
            dedup_key="TEST",
        )
        came_in = Payout(channel=Channel.EBAY, payout_ref="TEST-PAYOUT", deposit_date=shop.today, net_cents=payout)
        session.add_all([bank_line, came_in])
        _lot_on_ebay(session, shop, came_in)
        amount = f"${line / 100:,.2f}"
        cost = f"${shop.amounts.costs[0] / 100:,.2f}"
        for kind in notifications.KINDS:  # each with an amount, whatever it says today
            named = cost if kind in ("sabo_sales", "sabo_acquisitions") else amount
            session.add(Notification(title=f"TEST {kind} {named}", body=named, screen="inventory", kind=kind))
        session.add(Notification(title=f"TEST unknown {amount} {cost}", screen="inventory", kind="made_up_kind"))
        notifications.ebay_payout_came_in(session, "TEST-PAYOUT", payout, needs_a_look=False)
    send("PUT", "/api/performance/goals?period=month", profit=goal, sales=goal)


def _lot_on_ebay(session, shop: Business, payout: Payout) -> None:
    """Two cards without a price in one listing: what the buyer paid is split by what they cost."""
    line = PayoutLine(payout=payout, row_number=1, kind=ORDER, order_number="TEST-LOT", item_cents=100000, net_cents=1)
    session.add(line)
    payout.payout_date = shop.today
    session.flush()
    lot = [(session.get(Card, shop.cards[place]), 1) for place in LOT_ON_EBAY]
    attach_cards(session, payout, line, lot, MatchMethod.MANUAL)


def _everything_else(shop: Business, send) -> None:
    cost = shop.amounts.other_costs[7]
    send("PUT", "/api/purchase-draft", client_id="TEST-draft-9", content={"total": f"{cost / 100:.2f}"})
    split = {"lot": "TEST old lot", "new_lot": "TEST half", "card_ids": [shop.cards[30]]}
    shop.ids["lot_change"] = send("POST", "/api/inventory/lots/split", **split)["id"]
    shop.ids["event"] = send("POST", "/api/calendar/events", title="TEST meeting", start_date=shop.day(-3))["id"]
    shop.ids["show_day"] = send(
        "POST", "/api/calendar/events", title="TEST show day", type="show", start_date=shop.day(-9)
    )["id"]
    with shop.database() as session:
        name = get_user(session, "test-approver").username
    shop.ids["todo"] = send("POST", "/api/tasks", owner=name, text="TEST to-do")["id"]
    shop.ids["note"] = send("POST", "/api/notes", to_name=name, text="TEST note")["id"]
    reached = {"name": "TEST goal", "step": "card.edit", "target": 5, "per": "day"}
    shop.ids["achievement"] = send("POST", "/api/achievements", **reached)["id"]
    shop.ids["leg"] = send("POST", "/api/mileage/legs", **leg(shop))["id"]
    with shop.database() as session:
        business.today(session)
        shop.ids["user"] = get_user(session, "test-approver").id
        other = User(username="test-other", role=Role.HELPER, password_hash=hash_password(TEST_PASSWORD))
        session.add(other)
        session.flush()
        shop.ids["other"] = other.id


def leg(shop: Business) -> dict:
    return {"trip_date": shop.day(1), "driver": DRIVER, "from_place": "TEST A", "to_place": "TEST B", "miles": "12"}


@dataclass(frozen=True)
class Call:
    """One example. ``fails`` are the statuses it may have when it can't work here, such as without eBay."""

    route: str  # as in permissions.py, with its method
    path: dict[str, object] = field(default_factory=dict)
    query: str = ""
    body: object = None
    files: dict | None = None
    fails: tuple[int, ...] = ()

    @property
    def key(self) -> tuple[str, str]:
        method, _, path = self.route.partition(" ")
        return method, f"/api{path}"

    def address(self) -> str:
        return self.key[1].format(**self.path) + self.query


NO_EBAY = 400


def calls(shop: Business) -> list[Call]:
    """At least one for every route that someone without the bookkeeping can use. First all that only read, then the ones
    that change something, then the reading again: what was changed must not give anything away either."""
    reading = _reading(shop)
    changing = [*_team(shop), *_selling(shop), *_cards(shop), *_buying(shop), *_office(shop), *_own(shop)]
    return [*reading, *changing, *reading]


def every_card(shop: Business) -> list[Call]:
    """Each card there is now: its page, and the search bar on its serial."""
    with shop.database() as session:
        cards = session.execute(select(Card.id, Card.serial).order_by(Card.id)).all()
    return [
        call
        for card_id, serial in cards
        for call in (
            Call("GET /inventory/cards/{card_id}", {"card_id": card_id}),
            Call("GET /search", query=f"?q={serial}"),
        )
    ]


def _reading(shop: Business) -> list[Call]:
    card, sold, binder = shop.cards[20], shop.cards[7], shop.ids["stream_binder"]
    fixed = {
        "show_id": shop.ids["show"],
        "user_id": shop.ids["user"],
        "view": "inventory",
        "source": "whatnot",
    }
    plain = """
        /auth/email /auth/sessions /auth/me /auth/second-step /users /users/me/views/{view} /update /connections/states
        /users/me/notification-settings /users/me/alert-emails /business /business/home-links /notifications /achievements /achievements/steps
        /achievements/progress /what-we-track/week-reel /calendar/events /calendar/shows /tasks /notes /note-subjects
        /show-jobs /sales/below-lowest /sales/waiting /sales/waiting/cards /sales/waiting/without-fee /consignments /whatnot/shows
        /whatnot/plan /card-shows/open /card-shows/to-wrap-up /card-shows/{show_id} /events /inventory/summary
        /inventory/teams /inventory/cards/filter-choices /inventory/contents /inventory/imports /inventory/low-value
        /inventory/lost-cards /inventory/lots/changes /inventory/grading /sabo/ebay /sabo/ebay/required-details
        /sabo/seasons /sabo/sat-too-long /sabo/still-live /sabo/double-sales /sabo/ebay-health /sabo/list-again
        /sabo/ebay-auto-end /sabo/shipping /sabo/watches /sabo/suggestions /purchase-draft /card-shows/{show_id}/results
        /performance/avoidable-costs /performance/data-check /performance/lots /performance/goals
        /performance/goals/history /performance/goals/audiences /performance/outside-analytics/{source}
        /performance/listing-views /sabo/listed-prices /mileage/legs
        /mileage/shows-without-drive /mileage/shows/{show_id}/legs /home /papers/to-agree /support /help /business/bundle-box
        /bookkeeping/expense-kinds /business/sales-tax /business/owners /workers/names /inventory/lost-cards/not-received
        /team /roles /home/roles /users/{user_id}/permissions /people /business/features /business/owners/shares
        /business/folders
    """.split()
    months = f"?date_from={shop.day(300)}&date_to={shop.day(0)}"
    pages = [Call(f"GET {path}", fixed) for path in plain]
    with_more = [
        Call("GET /users/{user_id}/picture", fixed, fails=(404,)),
        Call("GET /business/logo", fails=(404,)),
        Call("GET /business/sales-tax/on/{day}", {"day": shop.day(0)}),
        Call("GET /mileage/legs/file", query=f"?year={shop.today.year}"),
        Call("GET /tasks/scoreboard", query=f"?month={shop.today:%Y-%m}"),
        *(Call("GET /names/suggestions", query=f"?kind={kind}&search=te") for kind in ("vendor", "buyer")),
        Call("GET /whatnot/shows/{show_id}", {"show_id": shop.ids["stream"]}),
        Call("GET /card-shows/{show_id}", {"show_id": shop.ids["old_show"]}),
        Call("GET /card-shows/{show_id}/results", {"show_id": shop.ids["old_show"]}),
        Call("GET /inventory/listed-between", query=months),
        Call("GET /inventory/cards", query="?limit=500"),
        Call("GET /inventory/cards", query="?search=player2&status=hold&sort=description&descending=true"),
        Call("GET /inventory/cards", query="?watch=hold_unassigned"),
        Call("GET /inventory/cards/title-suggestions", query="?search=test"),
        *(
            Call("GET /inventory/cards/{card_id}", {"card_id": each})
            for each in (card, sold, shop.cards[17], shop.cards[41])
        ),
        Call("GET /inventory/cards/{card_id}", {"card_id": binder}, fails=(404,)),  # taken back later
        Call("GET /inventory/cards/by-serial/{serial}", {"serial": "CL-000001"}),
        Call("GET /inventory/low-value", query=f"?pile_id={shop.ids['pile']}"),
        Call("GET /inventory/low-value/count", query=f"?on={shop.day(0)}"),
        Call("GET /sabo/ebay/listing-choices", fails=(NO_EBAY,)),
        Call("GET /sabo/cards/{card_id}/photos/{side}", {"card_id": shop.cards[34], "side": "front"}, fails=(404,)),
        Call("GET /sabo/cards/{card_id}/listing-preview", {"card_id": card}),
        Call("GET /sabo/listed-now", query=f"?card_id={shop.cards[35]}"),
        *(Call("GET /search", query=f"?q={text}") for text in ("TEST", "TEST-PAYOUT", "Purchase", "Player7")),
        Call("GET /performance/purchases", query=months),
        Call("GET /performance/sales", query=months),
        Call("GET /bookkeeping/accounts/import-template"),
        Call("POST /sabo/price-checks", body={"card_ids": [shop.cards[34]]}),
        Call("POST /sabo/table-prices", body={"card_ids": [shop.cards[34], card]}),
    ]
    return pages + with_more


def _team(shop: Business) -> list[Call]:
    ids = shop.ids
    event = {"title": "TEST lunch", "start_date": shop.day(-4)}
    return [
        Call("POST /achievements", body={"name": "TEST", "step": "card.edit", "target": 3, "per": "day"}),
        Call("DELETE /achievements/{id}".replace("id", "achievement_id"), {"achievement_id": ids["achievement"]}),
        Call("PUT /what-we-track/week-reel", body={"areas": [], "days": 7}),
        Call("POST /calendar/events", body=event),
        Call("PATCH /calendar/events/{event_id}", {"event_id": ids["event"]}, body=event),
        Call("DELETE /calendar/events/{event_id}", {"event_id": ids["event"]}),
        Call("POST /tasks", body={"owner": "test-approver", "text": "TEST"}),
        Call("PATCH /tasks/{todo_id}", {"todo_id": ids["todo"]}, body={"done": True}),
        Call("DELETE /tasks/{todo_id}", {"todo_id": ids["todo"]}),
        Call("POST /notes", body={"to_name": "test-approver", "text": "TEST"}),
        Call("PATCH /notes/{note_id}", {"note_id": ids["note"]}, body={"text": "TEST more"}),
        Call("DELETE /notes/{note_id}", {"note_id": ids["note"]}),
        Call("PUT /team/{person_id}/color", {"person_id": DRIVER}, body={"color": "TEST"}, fails=(400, 403, 404)),
        Call("POST /calendar/events/{event_id}/show", {"event_id": ids["show_day"]}, body={"day": shop.day(-9)}),
    ]


def _selling(shop: Business) -> list[Call]:
    ids, cards, today = shop.ids, shop.cards, shop.day(0)
    show, stream = {"show_id": ids["show"]}, {"show_id": ids["stream"]}
    planned, dropped = {"show_id": ids["planned_1"]}, {"show_id": ids["planned_2"]}
    plan = {"name": "TEST plan", "show_date": today}
    booked = {"entry_date": today, "reference": "TEST"}
    paid = {
        **booked,
        "payment_method": "paypal",
        "buyer_state": "OH",
        "cards": [{"card_id": cards[21], "price_cents": 9000}],
    }
    count = {**booked, "expected_cash_cents": 100, "counted_cash_cents": 100}
    logged = [{"card_id": cards[22], "price_cents": 9000, "payment_method": "venmo"}]
    shipped = {"kind": "sale", "row_id": ids["sold_sale"]}
    return [
        Call("POST /sales/waiting", body=waiting(shop, 23)),
        Call("POST /sales/below-lowest", body={"card_id": ids["theirs_4"], "price_cents": 80000}),
        Call("POST /sales/below-lowest/{request_id}/yes", {"request_id": ids["asked_5"]}),
        Call("POST /sales/below-lowest/{request_id}/no", {"request_id": ids["asked_6"]}),
        Call("PUT /sales/waiting/{sale_id}", {"sale_id": ids["waiting_14"]}, body=waiting(shop, 14)),
        Call("POST /sales/waiting/{sale_id}/paid", {"sale_id": ids["waiting_14"]}, body={"paid_on": today}),
        Call(
            "POST /consignments/{consignment_id}/sold",
            {"consignment_id": ids["deal_out"]},
            body={"card_id": cards[5], "sale_date": today, "price_cents": 90000},
        ),
        Call("POST /whatnot/shows", body={**plan, "cards": [{"card_id": cards[24], "listed_cents": 500}]}),
        Call(
            "PUT /whatnot/shows/{show_id}/cards/{card_id}/mark",
            {**stream, "card_id": cards[12]},
            body={"mark": "sold", "sold_cents": 3000, "with_card_id": cards[13]},
        ),
        Call(
            "PUT /whatnot/shows/{show_id}/order",
            stream,
            body={"card_ids": [cards[13], cards[12], ids["stream_binder"]]},
        ),
        Call("POST /whatnot/shows/{show_id}/giveaways", stream, body={"change": 1}),
        Call("POST /whatnot/shows/{show_id}/pile-sales", stream, body={"cards": 4, "sold_cents": 700}),
        Call("PUT /whatnot/plan", body={**plan, "cards": [{"card_id": cards[25], "listed": "5"}]}),
        Call("DELETE /whatnot/plan", query="?version=1"),
        Call("POST /card-shows", body={**plan, "client_id": "TEST-show-3", "start_cash_cents": 1}, fails=(400,)),
        Call("POST /card-shows/plan", body={**plan, "client_id": "TEST-plan-3"}),
        Call("PUT /card-shows/{show_id}", planned, body=plan),
        Call("PUT /card-shows/{show_id}/tax-place", planned, body={"state": "", "place": ""}),
        Call("DELETE /card-shows/{show_id}", dropped),
        # Two cards without a price and some low-value ones: nobody told the seller what they are worth.
        Call("POST /card-shows/{show_id}/sales", show, body=show_sale("TEST-sale-3", cards[26], cards[27], None)),
        Call(
            "PUT /card-shows/{show_id}/sales/{client_id}",
            {**show, "client_id": "TEST-sale-3"},
            body=show_sale("TEST-sale-4", cards[26], cards[27], None, total=212000),
        ),
        *(
            Call(
                "PUT /card-shows/{show_id}/drafts/{client_id}",
                {**show, "client_id": f"TEST-draft-{number}"},
                body=draft(kind, {"total": "1.00"}) | {"device_id": "TEST-device-2", "take_over": True},
            )
            for number, kind in ((3, "sale"), (2, "sale"))
        ),
        Call(
            "DELETE /card-shows/{show_id}/drafts/{client_id}",
            {**show, "client_id": "TEST-draft-3"},
            query="?device_id=TEST-device-2",
        ),
        Call("POST /card-shows/{show_id}/close", show, body={"counted_cash_cents": 300000}),
        Call("POST /card-shows/{show_id}/open-again", show),
        Call("POST /card-shows/{show_id}/close", show, body={"counted_cash_cents": 300000}),
        Call("POST /card-shows/{show_id}/start", planned, body={"start_cash_cents": 5000}),
        Call("POST /bookkeeping/events/direct-sale", body=paid | {"from_pile": [{"count": 3, "price_cents": 300}]}),
        Call(
            "POST /bookkeeping/events/sales/{sale_id}/fee",
            {"sale_id": ids["no_fee"]},
            body={"fee_cents": 100, "entry_date": today},
        ),
        Call("POST /bookkeeping/events/show-sales", body=count | {"sales": logged}, fails=(403,)),
        Call("POST /bookkeeping/events/show-cash-count", body=count, fails=(403,)),
        Call(
            "POST /sabo/cards/{card_id}/sold-on-ebay", {"card_id": cards[28]}, body={"order_number": "11-11111-11111"}
        ),
        Call("POST /sabo/shipping/{kind}/{row_id}/shipped", shipped),
        Call("DELETE /sabo/shipping/{kind}/{row_id}/shipped", shipped),
        *_refunding(shop, stream),
        Call(
            "POST /whatnot/shows/{show_id}/results",
            stream,
            body={"results": [], "giveaway_cards": 2},
            fails=(400,),
        ),
    ]


def _refunding(shop: Business, stream: dict) -> list[Call]:
    ids, day = shop.ids, {"entry_date": shop.day(0)}
    refund = [{"sale_item_id": ids["sold_too_item"], "amount_cents": 1000}]
    double = {"row_id": ids["double"]}
    return [
        Call("POST /sales/waiting/{sale_id}/cancel", {"sale_id": ids["waiting_15"]}),
        Call("DELETE /whatnot/shows/{show_id}/pile-sales/{card_id}", {**stream, "card_id": ids["stream_binder"]}),
        Call(
            "DELETE /card-shows/{show_id}/sales/{client_id}",
            {"show_id": ids["old_show"], "client_id": "TEST-sale-1"},
        ),
        Call("POST /bookkeeping/events/sales/{sale_id}/cancel", {"sale_id": ids["sold_sale"]}, body=day),
        Call(
            "POST /bookkeeping/events/sales/{sale_id}/refund",
            {"sale_id": ids["sold_too_sale"]},
            body=day | {"refunds": refund},
        ),
        Call(
            "POST /bookkeeping/events/sale-items/{sale_item_id}/return-received",
            {"sale_item_id": ids["returned_item"]},
            body=day | {"condition_ok": True},
        ),
        Call(
            "POST /bookkeeping/events/sale-pile-items/{pile_item_id}/returned",
            {"pile_item_id": 9999},
            body=day | {"cards_back": 1},
            fails=(400,),
        ),
        Call("POST /sabo/double-sales/{row_id}/cancel", double, fails=(NO_EBAY,)),
        Call("POST /sabo/double-sales/{row_id}/cancelled", double),
        Call("POST /sabo/double-sales/{row_id}/refunded", double),
        Call("POST /sabo/cards/{card_id}/ebay-order-cancelled", {"card_id": shop.cards[38]}),
    ]


def _cards(shop: Business) -> list[Call]:
    ids, cards, today = shop.ids, shop.cards, shop.day(0)
    deal_in, deal_out = {"consignment_id": ids["deal_in"]}, {"consignment_id": ids["deal_out"]}
    new_deal = {"name": "TEST New", "start_date": today, "fee_basis_points": 1000}
    listing = {"link": "https://www.ebay.com/itm/110000000001", "price_cents": 9900}
    live, again = {"row_id": ids["live"]}, {"row_id": ids["again"]}
    photo = {"file": ("test.jpg", JPEG, "image/jpeg")}
    return [
        Call("POST /consignments/in", body=new_deal | {"cards": [{"description": "TEST new one"}]}),
        Call("POST /consignments/out", body=new_deal | {"cards": [{"card_id": cards[29]}]}),
        Call("PUT /consignments/{consignment_id}", deal_in, body={"notes": "TEST"}, fails=(400,)),
        Call("POST /consignments/{consignment_id}/back", deal_out, body={"card_ids": [cards[6]], "back_date": today}),
        Call("PUT /inventory/cards/{card_id}", {"card_id": cards[20]}, body={"location": "TEST shelf"}),
        Call(
            "POST /inventory/low-value/binders", body={"move_date": today, "cards": 3, "description": "TEST binder 2"}
        ),
        Call("POST /inventory/low-value/back", body={"pile_id": ids["their_pile"], "move_date": today, "cards": 2}),
        Call(
            "POST /inventory/low-value/cards",
            body={"move_date": today, "card": {"description": "TEST p"}, "lot": "TEST lot"},
            fails=(400,),  # who sees costs has to say what it cost
        ),
        Call(
            "PUT /inventory/grading/{submission_id}",
            {"submission_id": ids["submission"]},
            body={"grader": "TEST", "sent_date": shop.day(29)},
        ),
        Call(
            "POST /inventory/grading/received",
            body={"returned_date": today, "cards": [{"card_id": cards[0], "grade": "9"}]},
        ),
        Call("POST /inventory/card-scans", files={"front": photo["file"]}, fails=(400,)),
        Call("PUT /sabo/cards/{card_id}/seen-sold", {"card_id": cards[34]}, body={"price_cents": 700}),
        Call("PUT /sabo/cards/{card_id}/photos/{side}", {"card_id": cards[34], "side": "front"}, files=photo),
        Call("POST /sabo/listings", body={"card_id": cards[34], "price_cents": 9900}, fails=(NO_EBAY,)),
        Call(
            "POST /sabo/lots", body={"card_ids": cards[34:36], "title": "TEST", "price_cents": 9900}, fails=(NO_EBAY,)
        ),
        Call(
            "POST /sabo/choices",
            body={"cards": [{"card_id": cards[34], "price_cents": 9900}], "title": "TEST"},
            fails=(NO_EBAY,),
        ),
        Call("POST /sabo/listing-fees", body={"card_id": cards[34], "price_cents": 9900}, fails=(NO_EBAY,)),
        Call("POST /sabo/cards/{card_id}/listed-by-hand", {"card_id": cards[34]}, body=listing),
        Call("POST /sabo/cards/{card_id}/end-listing", {"card_id": cards[34]}, fails=(NO_EBAY,)),
        Call("POST /sabo/still-live/{row_id}/end", live, fails=(NO_EBAY,)),
        Call("POST /sabo/double-sales/{row_id}/keep", {"row_id": ids["double"]}, fails=(400,)),
        Call("POST /sabo/list-again/{row_id}", again, fails=(NO_EBAY,)),
        Call("POST /sabo/list-again/{row_id}/no", again),
        Call("POST /sabo/still-live/{row_id}/ended", live),
        Call("POST /sabo/ebay/matches", fails=(NO_EBAY,)),
        Call(
            "POST /sabo/ebay/matches/confirm",
            body={"picks": [{"ebay_item_id": "110000000002", "card_id": cards[20]}]},
            fails=(NO_EBAY,),
        ),
        Call("PUT /sabo/ebay/matches/skipped", body={"ebay_item_id": "110000000003", "skipped": True}),
        Call("PATCH /sabo/watches/{key}", {"key": "listed_too_long"}, body={"number": 31}),
        Call("POST /sabo/suggestions/check"),
        Call("POST /sabo/suggestions/{finding_id}/not-now", {"finding_id": ids["finding"]}),
    ]


def _buying(shop: Business) -> list[Call]:
    """What only a manager can do of this. Their amounts are typed here, so they are no secret."""
    ids, cards, today = shop.ids, shop.cards, shop.day(0)
    day, show = {"entry_date": today}, {"show_id": ids["planned_1"]}
    card = {"description": "TEST new", "price_cents": 500}
    pile = {"move_date": today, "cards": 5, "note": "TEST"}
    lost = {"card_id": cards[37]}
    return [
        Call(
            "POST /consignments/{consignment_id}/lost",
            {"consignment_id": ids["deal_in"]},
            body=day | {"card_id": ids["theirs_1"], "owed_cents": 100},
        ),
        Call("POST /bookkeeping/events/write-off", body=day | {"card_id": cards[31], "reason": "TEST"}),
        Call("POST /bookkeeping/events/write-off/several", body=day | {"card_ids": [cards[32]], "reason": "TEST"}),
        Call("PATCH /inventory/cards/bulk", body={"card_ids": cards[:3], "changes": {"location": "TEST box"}}),
        Call(
            "POST /inventory/cards/bulk/undo",
            body={"items": [{"id": cards[0], "old": {"location": ""}, "now": {"location": "TEST box"}}]},
        ),
        Call("POST /inventory/import-previews", files={"file": ("TEST.csv", SHEET, "text/csv")}),
        Call("POST /inventory/low-value/giveaways", body=pile),
        Call("POST /inventory/low-value/lost", body=pile),
        Call("POST /inventory/low-value/count", body={"count_date": today, "counted": 200, "are_gone": False}),
        Call("DELETE /inventory/low-value/moves/{move_id}", {"move_id": ids["move"]}, fails=(400,)),
        Call("POST /inventory/lost-cards", body={"serial": f"CL-{cards[36]:06}", "shipped_on": shop.day(8)}),
        Call("PATCH /inventory/lost-cards/{card_id}", lost, body={"claim": "filed"}),
        Call("POST /inventory/lost-cards/{card_id}/came-back", lost),
        Call("POST /inventory/lost-cards/not-received/{inquiry_id}/done", {"inquiry_id": "TEST-1"}, fails=(404,)),
        Call("POST /sabo/buy-check", body={"title": "2024 TEST Set Player8 #8", "asked_cents": 100000}),
        Call("DELETE /inventory/lots/changes/{change_id}", {"change_id": ids["lot_change"]}),
        Call("POST /inventory/lots/split", body={"lot": "TEST lot", "new_lot": "TEST part", "card_ids": [cards[34]]}),
        Call("POST /inventory/lots/rename", body={"lot": "TEST part", "new_name": "TEST renamed"}),
        Call("POST /inventory/lots/join", body={"lot": "TEST renamed", "into": "TEST lot"}),
        Call("PUT /performance/sheet-channel", body={"card_ids": [cards[36]], "channel": "ebay"}, fails=()),
        Call("PUT /purchase-draft", body={"client_id": "TEST-draft-8", "content": {"total": "5.00"}}),
        Call(
            "POST /consignments/payments",
            body={
                "contact_id": ids["owner"],
                "direction": "in",
                "amount_cents": 100,
                "payment_method": "bank",
                "paid_date": today,
            },
        ),
        Call("POST /card-shows/{show_id}/buys", show, body=show_buy("TEST-buy-4", 300)),
        Call(
            "PUT /card-shows/{show_id}/buys/{client_id}",
            {**show, "client_id": "TEST-buy-4"},
            body=show_buy("TEST-buy-5", 400),
        ),
        Call("POST /card-shows/{show_id}/trades", show, body=show_trade("TEST-trade-4", cards[33], 5000)),
        Call(
            "PUT /card-shows/{show_id}/trades/{client_id}",
            {**show, "client_id": "TEST-trade-4"},
            body=show_trade("TEST-trade-5", cards[33], 6000),
        ),
        Call("DELETE /card-shows/{show_id}/buys/{client_id}", {**show, "client_id": "TEST-buy-5"}),
        Call(
            "POST /bookkeeping/events/purchase",
            body=day | {"reference": "TEST", "cards": [card], "cards_total_cents": 500, "payment": BANK},
        ),
        Call(
            "POST /bookkeeping/events/trade",
            body=day
            | {"reference": "TEST", "cards_out": [{"card_id": cards[40], "credit_cents": 500}], "cards_in": [card]},
        ),
        Call(
            "POST /bookkeeping/events/grading",
            body=day | {"reference": "TEST", "card_ids": [cards[39]], "fee_per_card_cents": 100, "payment": BANK},
        ),
        Call("POST /inventory/low-value/piles", body={"name": "TEST new box"}),
        Call("PUT /inventory/low-value/piles/{pile_id}", {"pile_id": ids["pile"]}, body={"name": "TEST other box"}),
        Call("POST /inventory/low-value/add", body=pile | {"cost_cents": 100, "payment": BANK}),
        Call("PUT /inventory/low-value/lots", body={"lot": "TEST lot", "cost_cents": 99999999}, fails=(400,)),
        Call(
            "PUT /inventory/low-value/moves/{move_id}",
            {"move_id": ids["move"]},
            body=pile | {"cards": 310, "cost_cents": 12000},
            fails=(403,),
        ),
        Call(
            "POST /inventory/grading",
            body={"grader": "TEST", "sent_date": today, "card_ids": [cards[2], cards[3]]},
        ),
        Call("PUT /performance/goals", query="?period=month", body={"cards": 5}),
        Call("PUT /performance/goals/audiences", body={"metric": "cards", "roles": ["accountant"]}),
        Call(
            "PUT /sabo/seasons",
            body={"sport": "Hockey", "start_month": 10, "start_day": 1, "end_month": 4, "end_day": 1},
        ),
    ]


def _own(shop: Business) -> list[Call]:
    spent = {"entry_date": shop.day(0), "reference": "TEST tape", "category": "shipping_supplies", "amount_cents": 500}
    proof, show = {"current_password": TEST_PASSWORD}, {"show_id": shop.ids["old_show"]}
    receipt = {"file": ("test.jpg", JPEG, "image/jpeg")}
    return [
        Call("POST /bookkeeping/entries/{entry_id}/receipt", {"entry_id": shop.ids["entry"]}, files=receipt),
        Call("POST /bookkeeping/events/expense", body=spent | {"payment": BANK}),
        Call("POST /mileage/legs", body=leg(shop)),
        Call("PUT /mileage/shows/{show_id}/no-drive", show, body={"no_drive": True}),
        Call("POST /mileage/shows/{show_id}/legs", show, body=[leg(shop)]),
        Call("DELETE /mileage/legs/{leg_id}", {"leg_id": shop.ids["leg"]}),
        # Only for who sees what the owners get.
        Call("PUT /performance/owners/{owner_id}/tax-rate", {"owner_id": 1}, body={"rate": 2400}, fails=(403,)),
        Call(
            "POST /performance/owners/{owner_id}/hours",
            {"owner_id": 1},
            body={"day": shop.day(1), "minutes": 60},
            fails=(400, 403),
        ),
        Call("DELETE /performance/owners/hours/{hours_id}", {"hours_id": 9999}, fails=(403, 404)),
        Call("PUT /home", body={"hidden": [], "figures": ["cost"]}),
        Call("DELETE /home"),
        Call("DELETE /auth/see-as"),
        Call("DELETE /purchase-draft/{client_id}", {"client_id": "TEST-nothing"}),
        Call("POST /notifications/read", body={"notification_ids": [1, 2, 3], "read": True}),
        Call("PUT /users/me/notification-settings", body={"kinds": [{"kind": "ebay_sold", "shown": False}]}),
        Call("PUT /users/me/alert-emails", body={"kinds": {"ebay_sold_twice": False}}),
        Call(
            "PUT /users/me/alert-emails/times",
            body={"quiet_from": 21, "quiet_to": 8, "summary": True, "summary_at": 9},
        ),
        Call("POST /users/me/alert-emails/code", fails=(400,)),
        Call("POST /users/me/alert-emails/confirm", body={"code": "000000"}, fails=(400,)),
        Call("PUT /users/me/views/{view}", {"view": "inventory"}, body={"columns": ["serial"]}),
        Call("POST /help/ask", body={"kind": "idea", "text": "TEST", "page": "home"}, fails=(400,)),
        Call("PATCH /users/me", body={"display_name": "TEST me"}),
        Call("PUT /users/me/picture", files=receipt, fails=(400,)),
        Call("DELETE /users/me/picture"),
        Call("PUT /auth/email", body={"email": "test@example.com", **proof}),
        Call("POST /auth/sign-out-others"),
        Call("POST /auth/password-again", body=proof),
        Call("POST /auth/second-step/start", body=proof),
        Call("POST /auth/second-step/confirm", body={"code": "000000"}, fails=(400,)),
        Call("POST /auth/second-step/recovery-codes", body=proof, fails=(400,)),
        Call("POST /auth/second-step/off", body=proof),
        Call("POST /auth/change-password", body={**proof, "new_password": "test-password-456"}),
    ]


def _office(shop: Business) -> list[Call]:
    """The people and the settings of the business. None of the ready-made roles without the figures may do these, but a
    business can make a role that does."""
    other, role = {"user_id": shop.ids["other"]}, {"role_id": 9999}
    fee = {"percent": "2.5", "fixed_cents": 10}
    place = {"name": "TEST place", "payment_method": "bank", "collects_tax": False, "fee": fee}
    new_role = {"name": "TEST role", "started_from": "helper", "permissions": ["see_cards"]}
    invited = {"name": "TEST New", "email": "test-new@example.com", "role": "helper"}
    policies = {"payment_policy_id": "1", "return_policy_id": "1", "shipping_policy_id": "1"}
    day, some = {"from_day": shop.day(-30)}, (400, 403, 404)
    logo = {"file": ("test.jpg", JPEG, "image/jpeg")}
    return [
        Call("POST /roles", body=new_role),
        Call("PUT /roles/{role_id}", role, body=new_role | {"name": "TEST role 2"}, fails=some),
        Call("DELETE /roles/{role_id}", role, fails=some),
        Call("PUT /home/roles/{role_key}", {"role_key": "helper"}, body={"layout": {}, "is_locked": False}),
        Call("DELETE /home/roles/{role_key}", {"role_key": "helper"}),
        Call("PUT /users/{user_id}/permissions", other, body={"role": "seller"}),
        Call("PATCH /users/{user_id}", other, body={"role": "helper"}),
        Call("POST /users/{user_id}/see-as", other),
        Call("DELETE /auth/see-as"),
        Call("POST /people/invitations", body=invited),
        Call("POST /people/invitations/{invitation_id}/send-again", {"invitation_id": 9999}, fails=some),
        Call("DELETE /people/invitations/{invitation_id}", {"invitation_id": 9999}, fails=some),
        Call("PUT /people/{user_id}/last-day", other, body={"last_day": None}),
        Call("POST /people/{user_id}/switch-off", other, body={}),
        Call("POST /people/{user_id}/switch-on", other),
        Call("POST /people/{user_id}/hand-over", other, fails=(403,)),
        Call("POST /note-subjects", body={"name": "TEST subject"}),
        Call("PUT /note-subjects/order", body={"ids": []}),
        Call("PATCH /note-subjects/{subject_id}", {"subject_id": 9999}, body={"name": "TEST"}, fails=some),
        Call("PUT /business", body={"legal_name": "TEST LLC", "state": "MI"}),
        Call("GET /first-start"),
        Call("PUT /first-start/page", body={"page": 2}),
        Call("PUT /first-start/what-we-do", body={"used": list(first_start.ASKED), "sells_sports": True}),
        Call("PUT /first-start/came-from", body={"came_from": "nothing"}),
        Call("PUT /first-start/steps/{key}", {"key": "cards"}, body={"put": "later"}),
        Call("POST /first-start/look-around"),
        Call("POST /first-start/close", fails=(400,)),  # the pages aren't finished
        Call("PUT /business/logo", files=logo, fails=(400,)),
        Call("DELETE /business/logo"),
        Call("PUT /business/sign-in-page", body={"shows_business": False}),
        Call("GET /business/ebay-listing-text"),
        Call("PUT /business/ebay-listing-text", body={"text": "TEST text"}),
        Call("PUT /business/bundle-box", body={"name": "TEST box", "after_showings": 3}),
        Call("PUT /business/sports", body={"hidden": [], "added": []}),
        Call("POST /business/folders", body={"name": "TEST folder"}),
        Call("PATCH /business/folders", body={"name": "TEST folder", "new_name": "TEST papers"}),
        Call("PUT /business/home-links", body=[{"title": "TEST", "url": "https://example.com"}]),
        Call("PUT /business/usual-fees", body={"venmo": fee}),
        Call("POST /business/selling-places", body=place),
        Call("PUT /business/selling-places/{place_id}", {"place_id": 9999}, body=place, fails=some),
        Call("PUT /business/selling-places/{place_id}/on", {"place_id": 9999}, body={"on": True}, fails=some),
        Call("PUT /business/price-groups", body=[2000, 10000]),
        Call("PUT /business/kinds", body=["sports", "game"]),
        Call("PUT /business/main-color", body={"color": "blue"}),
        Call("PUT /business/sales-tax", body=[MICHIGAN_TAX]),
        Call("PUT /business/tax-changes/{from_day}", day, body={"treatment": "TEST"}, fails=some),
        Call("DELETE /business/tax-changes/{from_day}", day, fails=some),
        Call("PUT /business/owners/shares", body={"shares": []}, fails=some),
        Call("DELETE /business/owners/shares", fails=some),
        Call("PUT /business/owners/{owner_id}", {"owner_id": 1}, body={"name": "TEST Owner"}, fails=some),
        Call("PUT /business/features/{key}", {"key": "workers"}, body={"on": True}),
        Call("PUT /performance/owners/who-sees", body={"only_own": True}),
        Call("PUT /performance/owners/log-hours", body={"on": True}),
        Call("PUT /show-jobs", body=[]),
        Call("PUT /sabo/ebay/listing-settings", body=policies, fails=(NO_EBAY,)),
        Call("PUT /sabo/ebay-auto-end", body={"on": False}),
    ]
