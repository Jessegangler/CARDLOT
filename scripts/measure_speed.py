"""How fast every page's data loads for a big seller (#480). All cards, sales and entries it makes are made up.

Not part of the tests. From the repo root, with the backend installed (README.md, "Running it"):

    python scripts/measure_speed.py make big.db --cards 15000 --sales 20000
    python scripts/measure_speed.py time big.db
    python scripts/measure_speed.py time big.db --save before     # also keeps every answer, in the folder "before"
    python scripts/measure_speed.py compare before after          # says which answers aren't the same

To see that a change leaves every figure as it was: ``time --save`` on the old code and on the new code, on the same
day and the same file, then ``compare``. Never point it at real books: ``make`` only writes to a new file.
"""

from __future__ import annotations

import argparse
import json
import os
import random
import shutil
import sys
import tempfile
import time
from collections import defaultdict
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from statistics import median

# Loading the app opens the database of its settings; this keeps it away from the real one.
SCRATCH = Path(tempfile.mkdtemp(prefix="cardlot-speed-"))
os.environ["CARDLOT_DATA_DIR"] = str(SCRATCH)
os.environ.pop("CARDLOT_DB_URL", None)

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import insert, select  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from cardlot.api import create_app  # noqa: E402
from cardlot.db import init_db, make_engine, make_session_factory, session_scope  # noqa: E402
from cardlot.models import (  # noqa: E402
    Account,
    AuditLog,
    Card,
    CardStatus,
    Channel,
    Contact,
    ContactKind,
    EntrySource,
    EntryStatus,
    FeedLine,
    FeedLineStatus,
    FeedMatch,
    GradingCard,
    GradingSubmission,
    JournalEntry,
    JournalLine,
    LowValueMove,
    LowValueMoveKind,
    MatchMethod,
    Payout,
    PayoutLine,
    PayoutStatus,
    Role,
    Sale,
    SaleItem,
    SaleItemOutcome,
    User,
)
from cardlot.services import accounts as acct  # noqa: E402
from cardlot.services.chart import add_recommended_accounts  # noqa: E402

SEED = 480
YEARS_OF_HISTORY = 2
ROWS_PER_INSERT = 5000
TIMES_ASKED = 3
SLOW_SECONDS = 1.0

SPORTS = ("Baseball", "Basketball", "Football", "Hockey", "Soccer")
MAKERS = ("Topps Chrome", "Bowman", "Panini Prizm", "Donruss Optic", "Upper Deck", "Select", "Topps Heritage", "Mosaic")
PARALLELS = ("", "", "", "Refractor", "Silver Prizm", "Gold /50", "Blue /199", "Green /99", "Holo", "Pink Shimmer")
FIRST_NAMES = ("Alan", "Ben", "Carl", "Dario", "Eli", "Felix", "Gus", "Hugo", "Ivan", "Jonas", "Karl", "Leo", "Milo")
LAST_NAMES = ("Testman", "Sample", "Mockley", "Dummett", "Placeholder", "Fakename", "Trialson", "Exemplar", "Protos")
GRADERS = ("", "", "", "", "PSA 10", "PSA 9", "BGS 9.5", "SGC 10")
WHERE_SOLD = [(Channel.EBAY, 55), (Channel.WHATNOT, 20), (Channel.IN_PERSON, 12), (Channel.DIRECT, 8), (None, 5)]
EXPENSES = (acct.SHIPPING_AND_POSTAGE, acct.ADVERTISING, acct.EQUIPMENT_AND_TOOLS)


class MadeUpBooks:
    """Collects the rows of a made-up business and writes them in one go: going through the app would take an hour."""

    def __init__(self, session: Session, cards_in_stock: int, sales: int, today: date) -> None:
        self.session = session
        self.cards_in_stock = cards_in_stock
        self.sales = sales
        self.today = today
        self.random = random.Random(SEED)
        self.rows: dict[type, list[dict]] = defaultdict(list)
        self.accounts = {row.code or row.name: row.id for row in session.scalars(select(Account))}

    def make(self) -> None:
        self._contacts()
        self._cards_and_purchases()
        self._grading()
        self._low_value_pile()
        self._sales()
        self._expenses()
        self._statement_lines()
        self._history()
        for table, rows in self.rows.items():
            columns = {name for row in rows for name in row}
            whole = [dict.fromkeys(columns) | row for row in rows]
            for start in range(0, len(whole), ROWS_PER_INSERT):
                self.session.execute(insert(table), whole[start : start + ROWS_PER_INSERT])

    def _add(self, table: type, **values: object) -> int:
        rows = self.rows[table]
        rows.append({"id": len(rows) + 1, **values})
        return len(rows)

    def _day(self, days_ago_most: int, days_ago_least: int = 0) -> date:
        return self.today - timedelta(days=self.random.randint(days_ago_least, days_ago_most))

    def _entry(
        self,
        day: date,
        reference: str,
        source: EntrySource,
        lines: list[tuple[str, int, int | None]],
        channel: Channel = Channel.NONE,
        status: EntryStatus = EntryStatus.POSTED,
    ) -> int:
        """``lines`` are (account, cents, card): above zero is a debit, below zero a credit."""
        if sum(cents for _account, cents, _card in lines):
            raise ValueError(f"{reference} doesn't balance")
        entry_id = self._add(
            JournalEntry,
            entry_date=day,
            reference=reference,
            source=source,
            channel=channel,
            status=status,
            contact_id=1 + len(self.rows[JournalEntry]) % len(self.rows[Contact]),
            created_by_id=1,
            created_at=_noon(day),
        )
        for account, cents, card_id in lines:
            if cents:
                self._add(
                    JournalLine,
                    entry_id=entry_id,
                    account_id=self.accounts[account],
                    debit_cents=max(cents, 0),
                    credit_cents=max(-cents, 0),
                    description=self.rows[Card][card_id - 1]["description"] if card_id else reference,
                    card_id=card_id,
                    is_grading=reference.startswith("Grading"),
                )
        return entry_id

    def _contacts(self) -> None:
        for number in range(1, 301):
            self._add(Contact, name=f"TEST person {number}", kind=ContactKind.VENDOR, state="OH")

    def _cards_and_purchases(self) -> None:
        """Every card is in a lot bought on one day. The sold ones are spread over all lots."""
        total = self.cards_in_stock + self.sales
        sold = set(self.random.sample(range(total), self.sales))
        made = 0
        while made < total:
            day = self._day(365 * YEARS_OF_HISTORY, 5)
            size = min(self.random.choice((1, 1, 3, 10, 40, 100, 300)), total - made)
            lot = f"TEST lot {len(self.rows[JournalEntry]) + 1}" if size > 1 else ""
            ids = [self._card(day, lot, made + offset in sold) for offset in range(size)]
            made += size
            costs = [(acct.CARD_INVENTORY, self.rows[Card][card_id - 1]["cost_cents"], card_id) for card_id in ids]
            paid = sum(cents for _account, cents, _card in costs)
            self._entry(day, f"Purchase {made}", EntrySource.PURCHASE, [*costs, (acct.BUSINESS_BANK, -paid, None)])

    def _card(self, bought: date, lot: str, is_sold: bool) -> int:
        rng = self.random
        number = len(self.rows[Card]) + 1
        player = f"{rng.choice(FIRST_NAMES)} {rng.choice(LAST_NAMES)}"
        maker, parallel, grade = rng.choice(MAKERS), rng.choice(PARALLELS), rng.choice(GRADERS)
        year, card_number = rng.randint(2015, 2026), rng.randint(1, 300)
        cost = rng.choice((25, 100, 100, 500, 1500, 1500, 4000, 25000))
        status = CardStatus.SOLD if is_sold else rng.choices((CardStatus.HOLD, CardStatus.LISTED), (55, 45))[0]
        listed = status == CardStatus.LISTED
        return self._add(
            Card,
            serial=f"TEST-{number:06d}",
            description=" ".join(f"{year} {maker} {player} #{card_number} {parallel} {grade}".split()),
            status=status,
            cost_cents=cost,
            purchase_fees_cents=rng.choice((None, None, 50)),
            group_count=1 if is_sold else rng.choice((1,) * 19 + (12,)),
            purchase_date=bought if rng.random() < 0.98 else None,
            lot=lot,
            ebay_item_id=f"9{number:011d}" if listed else "",
            listed_price_cents=cost * 2 + 99 if listed and rng.random() < 0.97 else None,
            listed_date=min(bought + timedelta(days=rng.randint(1, 60)), self.today) if listed else None,
            sport=rng.choice(SPORTS) if rng.random() < 0.95 else "",
            assigned_to=rng.choice(("", "", "TEST partner")),
            location=f"Box {rng.randint(1, 60)}",
            times_shown=rng.randint(0, 3),
            player=player,
            year=str(year),
            manufacturer=maker.split()[0],
            card_number=str(card_number),
        )

    def _grading(self) -> None:
        """Forty submissions of ten cards; the last five are still at the grader."""
        in_stock = [card for card in self.rows[Card] if card["status"] == CardStatus.HOLD][:400]
        for start in range(0, len(in_stock), 10):
            cards = in_stock[start : start + 10]
            is_out = start >= len(in_stock) - 50
            sent = self._day(60, 10) if is_out else self._day(500, 90)
            fees = [(acct.CARD_INVENTORY, 2000, card["id"]) for card in cards]
            paid = (acct.BUSINESS_BANK, -2000 * len(cards), None)
            entry_id = self._entry(sent, f"Grading {start}", EntrySource.PURCHASE, [*fees, paid])
            due = sent + timedelta(days=45)
            submission_id = self._add(
                GradingSubmission, grader="PSA", sent_date=sent, expected_return=due, entry_id=entry_id
            )
            for card in cards:
                card["cost_cents"] += 2000
                if is_out:
                    card["status"] = CardStatus.AT_GRADER
                returned = None if is_out else due
                self._add(
                    GradingCard,
                    submission_id=submission_id,
                    card_id=card["id"],
                    added_cents=2000,
                    returned_date=returned,
                )

    def _low_value_pile(self) -> None:
        for number in range(1, 101):
            day = self._day(600)
            lines = [(acct.CARD_INVENTORY, 1000, None), (acct.BUSINESS_BANK, -1000, None)]
            entry_id = self._entry(day, f"Bulk {number}", EntrySource.PURCHASE, lines)
            move = {"move_date": day, "cards": 200, "cost_cents": 1000, "entry_id": entry_id}
            self._add(LowValueMove, kind=LowValueMoveKind.ADDED, lot=f"TEST lot {number}", **move)

    def _sales(self) -> None:
        """Marketplace sales come in weekly payouts, the others each have an entry. A few are refunded or traded."""
        channels, weights = zip(*WHERE_SOLD, strict=True)
        payouts: dict[tuple[Channel, date], list[tuple[dict, int]]] = defaultdict(list)
        for card in [card for card in self.rows[Card] if card["status"] == CardStatus.SOLD]:
            bought = card["purchase_date"] or self.today - timedelta(days=400)
            day = min(bought + timedelta(days=self.random.randint(1, 300)), self._day(7))
            channel = self.random.choices(channels, weights)[0]
            price = max(100, int(card["cost_cents"] * self.random.uniform(0.6, 3)))
            if channel is None:
                card |= {
                    "sheet_sold_date": day,
                    "sheet_sold_price_cents": price,
                    "sheet_sold_net_cents": price * 8 // 10,
                }
                continue
            card["sold_channel"] = channel
            if channel in (Channel.EBAY, Channel.WHATNOT):
                payouts[channel, day + timedelta(days=6 - day.weekday())].append((card, price))
            elif self.random.random() < 0.05:
                card["sold_channel"] = Channel.TRADE
                self._trade(card, price, day)
            else:
                self._direct_sale(card, price, day, channel)
        for (channel, week), sold in sorted(payouts.items(), key=lambda payout: payout[0][1]):
            self._payout(channel, min(week, self.today), sold)

    def _trade(self, card: dict, price: int, day: date) -> None:
        lines = [
            (acct.CARD_INVENTORY, price, None),
            (acct.SALE_OF_GOODS, -price, card["id"]),
            (acct.COST_OF_GOODS_SOLD, card["cost_cents"], card["id"]),
            (acct.CARD_INVENTORY, -card["cost_cents"], card["id"]),
        ]
        self._entry(day, f"Trade {card['serial']}", EntrySource.PURCHASE, lines, Channel.TRADE)

    def _direct_sale(self, card: dict, price: int, day: date, channel: Channel) -> None:
        method = self.random.choice(("paypal", "venmo")) if channel == Channel.DIRECT else "show_cash"
        paid_into = acct.ACCOUNT_BY_PAYMENT_METHOD[acct.PaymentMethod(method)]
        lines = [
            (acct.SALE_OF_GOODS, -price, card["id"]),
            (acct.COST_OF_GOODS_SOLD, card["cost_cents"], card["id"]),
            (acct.CARD_INVENTORY, -card["cost_cents"], card["id"]),
            (paid_into, price, None),
        ]
        entry_id = self._entry(day, f"Sale {card['serial']}", EntrySource.SALE, lines, channel)
        self._sale(card, price, day, channel, entry_id, None, method)

    def _sale(
        self, card: dict, price: int, day: date, channel: Channel, entry_id: int, net: int | None, method: str = ""
    ) -> int:
        number = len(self.rows[Sale]) + 1
        sale_id = self._add(
            Sale,
            channel=channel,
            sale_date=day,
            order_number=f"TEST-{number}",
            buyer_contact_id=1 + number % len(self.rows[Contact]),
            buyer_state="OH",
            payment_method=method,
            entry_id=entry_id,
        )
        chance = self.random.random()
        outcome = SaleItemOutcome.LOST_OR_REFUNDED if chance < 0.01 else SaleItemOutcome.SOLD
        return self._add(
            SaleItem,
            sale_id=sale_id,
            card_id=card["id"],
            price_cents=price,
            cost_cents=card["cost_cents"],
            refunded_cents=price if chance < 0.01 else price // 4 if chance < 0.03 else 0,
            net_after_fees_cents=net,
            outcome=outcome,
        )

    def _payout(self, channel: Channel, day: date, sold: list[tuple[dict, int]]) -> None:
        nets = [price * 85 // 100 for _card, price in sold]
        total = sum(nets)
        prices = [(acct.SALE_OF_GOODS, -price, card["id"]) for card, price in sold]
        fees = (acct.EBAY_FEES, sum(price for _card, price in sold) - total, None)
        reference = f"{channel.value} payout {day}"
        lines = [*prices, fees, (acct.BUSINESS_BANK, total, None)]
        entry_id = self._entry(day, reference, EntrySource.PAYOUT, lines, channel, EntryStatus.RECONCILED)
        costs = [(acct.COST_OF_GOODS_SOLD, card["cost_cents"], card["id"]) for card, _price in sold]
        costs += [(acct.CARD_INVENTORY, -card["cost_cents"], card["id"]) for card, _price in sold]
        cogs_entry_id = self._entry(day, f"Cost of {reference}", EntrySource.COGS, costs, channel)
        payout_id = self._add(
            Payout,
            channel=channel,
            payout_ref=f"TEST-{len(self.rows[Payout]) + 1}",
            payout_date=day,
            deposit_date=day,
            net_cents=total,
            status=PayoutStatus.RECONCILED,
            entry_id=entry_id,
            cogs_entry_id=cogs_entry_id,
        )
        for row, ((card, price), net) in enumerate(zip(sold, nets, strict=True), start=1):
            sale_item_id = self._sale(card, price, day, channel, entry_id, net)
            self._add(
                PayoutLine,
                payout_id=payout_id,
                row_number=row,
                kind="order",
                raw_type="Order",
                order_number=f"TEST-{sale_item_id}",
                title=card["description"],
                custom_label=card["serial"],
                item_cents=price,
                net_cents=net,
                card_id=card["id"],
                sale_item_id=sale_item_id,
                match_method=MatchMethod.CUSTOM_LABEL,
            )
        self._statement_line(day, f"{channel.value.upper()} DEPOSIT", total, entry_id)

    def _expenses(self) -> None:
        for number in range(2000):
            day, cents = self._day(365 * YEARS_OF_HISTORY), self.random.randint(300, 9000)
            lines = [(self.random.choice(EXPENSES), cents, None), (acct.BUSINESS_BANK, -cents, None)]
            is_draft = number % 100 == 0
            status = EntryStatus.DRAFT if is_draft else EntryStatus.POSTED
            entry_id = self._entry(day, f"Expense {number}", EntrySource.EXPENSE, lines, status=status)
            if not is_draft:
                self._statement_line(day, f"TEST SHOP {number}", -cents, entry_id)

    def _statement_line(self, day: date, description: str, cents: int, entry_id: int | None = None) -> None:
        line_id = self._add(
            FeedLine,
            account_id=self.accounts[acct.BUSINESS_BANK],
            line_date=day,
            description=description,
            amount_cents=cents,
            dedup_key=f"TEST-{len(self.rows[FeedLine])}",
            status=FeedLineStatus.RECONCILED if entry_id else FeedLineStatus.UNMATCHED,
        )
        if entry_id:
            self._add(FeedMatch, feed_line_id=line_id, entry_id=entry_id)

    def _statement_lines(self) -> None:
        """What is waiting in Reconcile: some lines have an entry with their amount, some don't."""
        purchases = [entry for entry in self.rows[JournalEntry] if entry["reference"].startswith("Purchase")]
        paid: dict[int, int] = defaultdict(int)
        for line in self.rows[JournalLine]:
            paid[line["entry_id"]] -= line["credit_cents"]
        for entry in purchases[:100]:
            self._statement_line(entry["entry_date"], "TEST SELLER", paid[entry["id"]])
        for number in range(100):
            self._statement_line(self._day(60), f"TEST UNKNOWN {number}", -self.random.randint(100, 9999))

    def _history(self) -> None:
        for entry in self.rows[JournalEntry]:
            for action in ("entry.draft", "entry.post"):
                self._logged(action, "journal_entry", entry["id"], entry["reference"], entry["entry_date"])
        for card in self.rows[Card]:
            day = card["purchase_date"] or self.today
            self._logged("card.edit", "card", card["id"], card["serial"], day)

    def _logged(self, action: str, object_type: str, object_id: int, detail: str, day: date) -> None:
        who = {"user_id": 1, "username": "test-approver", "at": _noon(day)}
        self._add(AuditLog, action=action, object_type=object_type, object_id=str(object_id), detail=detail, **who)


def _noon(day: date) -> datetime:
    return datetime(day.year, day.month, day.day, 12, tzinfo=UTC)


def make(path: Path, cards: int, sales: int) -> None:
    if path.exists():
        sys.exit(f"{path} is there already. Pick a new name, or delete it first.")
    engine = make_engine(f"sqlite:///{path}")
    init_db(engine)
    with session_scope(make_session_factory(engine)) as session:
        add_recommended_accounts(session)
        session.add(User(username="test-approver", role=Role.APPROVER))
        session.flush()
        MadeUpBooks(session, cards, sales, date.today()).make()
    print(f"{path}: {cards:,} cards in stock and {sales:,} sold ones.")


def pages(client: TestClient, only: str) -> Iterator[tuple[str, dict]]:
    """Every address that loads something, with what it needs to be asked. A new one is found by itself, and one that
    needs an answer not given here is skipped out loud."""
    today = date.today()
    accounts = client.get("/api/bookkeeping/accounts").json()
    bank = next(account["id"] for account in accounts if account["name"] == acct.BUSINESS_BANK)
    month_ago = today.replace(day=1) - timedelta(days=1)
    with client.app.state.session_factory() as session:
        line = session.scalars(select(FeedLine.id).where(FeedLine.status == FeedLineStatus.UNMATCHED)).first()
    known = {
        "date_from": f"{today.year}-01-01",
        "date_to": today.isoformat(),
        "as_of": today.isoformat(),
        "year": today.year,
        "month": f"{month_ago:%Y-%m}",
        "quarter": f"{today.year}-Q{(today.month - 1) // 3 + 1}",
        "account_id": bank,
        "line_id": line,
        "payout_id": 1,
        "entry_id": 1,
        "card_id": 1,
        "serial": "TEST-000001",
        "kind": "vendor",
        "start": today.replace(day=1).isoformat(),
        "end": today.isoformat(),
        "q": "testman",
        "search": "testman",
    }
    for path, methods in client.app.openapi()["paths"].items():
        parameters = methods.get("get", {}).get("parameters", [])
        if "get" not in methods or only not in path:
            continue
        missing = [each["name"] for each in parameters if each["required"] and each["name"] not in known]
        if missing:
            print(f"  skipped {path}: needs {', '.join(missing)}")
            continue
        asked = {each["name"]: known[each["name"]] for each in parameters if each["required"]}
        yield (
            path.format(**asked),
            {each["name"]: asked[each["name"]] for each in parameters if each["required"] and each["in"] == "query"},
        )
    # The same addresses as the screens ask them, where that is more than the shortest question.
    yield "/api/performance/sales", {"date_from": "2000-01-01", "date_to": known["date_to"]}  # Home, Goals
    yield "/api/inventory/cards", {"search": "testman prizm", "limit": 100}
    yield "/api/inventory/cards", {"watch": "sat_too_long", "limit": 100}
    yield "/api/bookkeeping/entries", {"status": "draft"}
    yield "/api/bookkeeping/feed-lines", {"account_id": bank}
    yield "/api/bookkeeping/reports/account-transactions", {**_dates(known), "account_id": bank}
    yield "/api/bookkeeping/reports/profit-and-loss", {**_dates(known), "compare": 11}
    yield "/api/bookkeeping/reports/balance-sheet", {"as_of": known["as_of"], "compare": 11}
    yield "/api/bookkeeping/sale-records", {"search": "testman"}
    yield "/api/search", {"q": "testman"}
    yield "/api/history", {"q": "testman"}


def _dates(known: dict) -> dict:
    return {"date_from": known["date_from"], "date_to": known["date_to"]}


def time_pages(path: Path, save_to: Path | None, only: str) -> None:
    copy = shutil.copy(path, SCRATCH / "timed.db")  # signing in writes to it, and the next run must start the same
    client = TestClient(
        create_app(f"sqlite:///{copy}", sign_in_required=False),
        base_url="http://localhost:5173",
        client=("127.0.0.1", 50000),
    )
    client.headers["Authorization"] = f"Bearer {client.post('/api/auth/auto-sign-in').json()['token']}"
    results = []
    for address, params in pages(client, only):
        if only not in address:
            continue
        seconds = []
        for _time in range(TIMES_ASKED):
            start = time.perf_counter()
            response = client.get(address, params=params)
            seconds.append(time.perf_counter() - start)
            if seconds[0] > 5 * SLOW_SECONDS:
                break  # slow enough to know
        results.append((median(seconds), len(response.content), response.status_code, address, params))
        if results[-1][0] > SLOW_SECONDS:
            print(f"  {address} takes {results[-1][0]:.1f} s", flush=True)
        if save_to:
            _save(save_to, len(results), address, params, response)
    for seconds, size, status, address, params in sorted(results, key=lambda result: -result[0]):
        asked = " ".join(f"{name}={value}" for name, value in params.items())
        problem = "" if status == 200 else f" [{status}]"
        mark = "SLOW" if seconds > SLOW_SECONDS else "    "
        print(f"{mark} {seconds:7.2f} s {size / 1e6:7.2f} MB  {address} {asked}{problem}")


def _save(folder: Path, number: int, address: str, params: dict, response) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    is_json = response.headers.get("content-type", "").startswith("application/json")
    answer = response.json() if is_json else f"{len(response.content)} bytes"
    asked = {"address": address, "params": params, "status": response.status_code, "answer": answer}
    (folder / f"{number:03d}.json").write_text(json.dumps(asked, indent=1))


def compare(before: Path, after: Path) -> None:
    """Goes by the address and what was asked, so a new address doesn't move the others."""
    old, new = _saved(before), _saved(after)
    different = [asked for asked in old if asked in new and old[asked] != new[asked]]
    for asked in different:
        print(f"NOT THE SAME: {asked}")
    for asked in old.keys() ^ new.keys():
        print(f"Only in one of the two: {asked}")
    print(f"{len(old.keys() & new.keys()) - len(different)} answers are the same, {len(different)} are not.")
    if different:
        sys.exit(1)


def _saved(folder: Path) -> dict[str, tuple]:
    answers = [json.loads(path.read_text()) for path in sorted(folder.glob("*.json"))]
    return {f"{each['address']} {each['params']}": (each["status"], each["answer"]) for each in answers}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    making = commands.add_parser("make", help="write a new database of made-up cards and sales")
    making.add_argument("database", type=Path)
    making.add_argument("--cards", type=int, default=15_000, help="cards in stock")
    making.add_argument("--sales", type=int, default=20_000, help="cards sold before today")
    timing = commands.add_parser("time", help="time every page's data, the slowest first")
    timing.add_argument("database", type=Path)
    timing.add_argument("--save", type=Path, help="a folder to keep every answer in")
    timing.add_argument("--only", default="", help="only addresses with this in them")
    comparing = commands.add_parser("compare", help="compare two folders of kept answers")
    comparing.add_argument("before", type=Path)
    comparing.add_argument("after", type=Path)
    asked = parser.parse_args()
    if asked.command == "make":
        make(asked.database.resolve(), asked.cards, asked.sales)
    elif asked.command == "time":
        if not asked.database.exists():
            sys.exit(f"{asked.database} isn't there. Make it first.")
        time_pages(asked.database.resolve(), asked.save, asked.only)
    else:
        compare(asked.before, asked.after)
    shutil.rmtree(SCRATCH, ignore_errors=True)


if __name__ == "__main__":
    main()
