"""Runs a made-up business (#442) through CARDLOT the way its owner would: from an empty CARDLOT, over HTTP, to its
year-end package. test_six_businesses.py holds the results against the answers that were worked out by hand.

Nothing here knows an answer. What a business sold, bought and spent is in its month.json; only the files that eBay and
Whatnot would send are written here, from those same sales.
"""

from __future__ import annotations

import calendar
import csv
import json
from dataclasses import dataclass, field
from datetime import date, timedelta
from functools import cached_property
from io import BytesIO, StringIO
from itertools import groupby
from pathlib import Path
from zipfile import ZipFile

from conftest import TEST_PASSWORD, THIS_PC, THIS_PC_ADDRESS, session_of
from fastapi.testclient import TestClient
from sqlalchemy import select
from test_ebay_payouts import HEADER as EBAY_HEADER
from test_made_up_businesses import ROOT, cards_in, inventory_path, read_csv, read_json
from test_whatnot_payout_files import LEDGER_HEADER, WEEKLY_HEADER, file_of, ledger_row, weekly_row

from cardlot.api import create_app
from cardlot.db import session_scope
from cardlot.models import Card, CardStatus, JournalEntry, LowValuePile, Role, Sale, SaleItem
from cardlot.services.auth import create_user

BOOKS = "/api/bookkeeping"
EVENTS = f"{BOOKS}/events"
PILES = "/api/inventory/low-value"
FIRST = "/api/first-start"
SOLD_AT = {"ebay": "ebay", "whatnot": "whatnot", "show": "in_person"}  # the third first page
WHOLE = 630_000  # every share of the business is a part of this (services/owners.py)
# How each type of business answers "what is it" and "how does it file its taxes" in Settings.
TYPES = {
    "sole proprietor": ("individual", "owners_return"),
    "partnership (married couple)": ("partnership", "partnership"),
    "multi-owner LLC": ("llc", "partnership"),
    "S corporation": ("corporation", "s_corporation"),
    "single-owner LLC": ("llc", "owners_return"),
    "partnership": ("llc", "partnership"),
}
ACCOUNT_TYPES = {"bank": "Bank", "payment app": "Bank", "credit card": "Credit Card"}
CASH = "1280"
FILES_EVERY = {"monthly": "month", "quarterly": "quarter"}
KINDS = {
    "Postage": "postage_and_labels",
    "Giveaway postage": "postage_and_labels",
    "Sleeves and mailers": "shipping_supplies",
    "Supplies": "shipping_supplies",
    "Show table": "booth_and_table_fees",
    "Table": "booth_and_table_fees",
    "Software": "software_and_subscriptions",
    "Rent": "rent",
}
# Where a file has a number of its own for each row: the column of that number, and of what it is.
NUMBER_AND_NAME = {"florida_consignment": (1, 2), "oregon_shop": (2, 1)}
# $40.00 for five cards, typed beside the first of them.
LOTS_WITH_ONE_PRICE = {"ohio_one_person": {"sheet": "Sheet1", "column": 1, "rows": range(12, 17), "each": "8.00"}}
WORKERS, CONTRACTOR = "/api/workers", "Contractor, "
FEW = 10  # up to this many of a purchase become cards of their own; more are a pile kept by count


@dataclass
class Business:
    name: str  # its folder
    folder: Path
    about: dict = field(init=False)
    month: dict = field(init=False)
    workers: dict[str, int] = field(default_factory=dict)  # by name
    where: dict[str, dict] = field(default_factory=dict)  # the cards of a purchase: {"pile": id} or {"cards": [ids]}
    shows: dict[str, dict] = field(default_factory=dict)  # the card shows by day

    def __post_init__(self) -> None:
        self.about, self.month = read_json(self.name, "about.json"), read_json(self.name, "month.json")
        self.folder.mkdir()
        self.app = create_app(
            f"sqlite:///{self.folder / 'cardlot.db'}", self.folder / "files", backups_dir=self.folder / "backups"
        )
        self.client = TestClient(self.app, base_url=THIS_PC, client=THIS_PC_ADDRESS)
        with session_scope(self.app.state.session_factory) as session:
            create_user(session, "test-owner", TEST_PASSWORD, Role.APPROVER)
        signed_in = self.client.post("/api/auth/sign-in", json={"username": "test-owner", "password": TEST_PASSWORD})
        self.headers = session_of(self.client, signed_in)

    # Asking CARDLOT

    def ask(self, method: str, path: str, body: object = None, **more):
        """One step, as its owner. The story stops where CARDLOT refuses one."""
        answer = self.client.request(method, path, json=body, headers=self.headers, **more)
        assert answer.is_success, f"{self.name}: {method} {path}: {answer.text}"
        return answer.json() if "json" in answer.headers.get("content-type", "") else answer.content

    def rows(self, query) -> list:
        with session_scope(self.app.state.session_factory) as session:
            return session.execute(query).all()

    @property
    def first_day(self) -> date:
        return date.fromisoformat(self.about["month"] + "-01")

    @property
    def last_day(self) -> date:
        return self.first_day.replace(day=calendar.monthrange(self.first_day.year, self.first_day.month)[1])

    @property
    def year(self) -> int:
        """The business year, which CARDLOT names after the year it starts in."""
        return self.first_day.year - (self.first_month > self.first_day.month)

    @property
    def first_month(self) -> int:
        return int(self.about["year_ends"].split("-")[0]) % 12 + 1

    @property
    def accounts(self) -> dict[str, int]:
        found = self.ask("GET", f"{BOOKS}/accounts")
        return {key: each["id"] for each in found for key in (each["name"], each["code"]) if key}

    @property
    def main_account(self) -> dict:
        """The one the statement is of."""
        return self.about["accounts"][0]

    @property
    def paid_by_statement(self) -> str:
        return "bank" if self.main_account["kind"] == "bank" else f"account:{self.accounts[self.main_account['name']]}"

    def way_to_pay(self, paid: str) -> str:
        return "show_cash" if paid == "cash" else self.paid_by_statement

    def run(self) -> None:
        self.set_up()
        self.bring_in_the_cards()
        self.live_the_month()
        self.reconcile()

    # Setting it up

    def set_up(self) -> None:
        structure, treatment = TYPES[self.about["type"]]
        details = {"legal_name": self.about["business"], "state": self.about["state"], "first_month": self.first_month}
        details |= {"legal_structure": structure, "tax_treatment": treatment}
        self.ask("PUT", "/api/business", details)
        self.say_who_owns_it()
        self.finish_the_first_pages()
        for account in self.about["accounts"]:
            if kind := ACCOUNT_TYPES.get(account["kind"]):
                self.ask("POST", f"{BOOKS}/accounts", {"name": account["name"], "xero_type": kind})
        if self.main_account["kind"] != "bank":  # where eBay pays, or where the app's money goes
            self.ask("POST", f"{BOOKS}/accounts", {"name": "TEST Checking", "xero_type": "Bank"})
        bank = self.main_account["name"] if self.main_account["kind"] == "bank" else "TEST Checking"
        self.ask("PUT", "/api/business", details | {"bank_account_id": self.accounts[bank]})
        self.say_the_sales_tax()
        self.add_the_places()
        self.list_the_workers()

    def finish_the_first_pages(self) -> None:
        """What a new business does is asked once (#441), and its list of accounts comes along."""
        said = " ".join(self.about["sells_on"]).lower()
        used = [key for word, key in SOLD_AT.items() if word in said]
        used += ["consignment"] if "consignment" in self.about else []
        self.ask("PUT", f"{FIRST}/what-we-do", {"used": used, "sells_sports": True, "other_cards": []})
        self.ask("PUT", f"{FIRST}/came-from", {"came_from": "spreadsheet"})
        assert self.ask("PUT", f"{FIRST}/page", {"page": 5})["show"] == "list"

    def say_who_owns_it(self) -> None:
        changes: dict[str | None, list[dict]] = {}
        for owner in self.about["owners"]:
            changes.setdefault(owner.get("from"), []).append(owner)
        for from_day, listed in changes.items():
            known = {each["name"]: each["id"] for each in self.ask("GET", "/api/business/owners")}
            shares = [
                {"owner_id": known.get(owner["name"]), "name": owner["name"], "share": owner["percent"] * WHOLE // 100}
                for owner in listed
            ]
            self.ask("PUT", "/api/business/owners/shares", {"from_day": from_day, "shares": shares})

    def say_the_sales_tax(self) -> None:
        places = self.about["sales_tax"]["places"]
        if not places:
            return
        answers = {
            "state": self.about["state"],
            "files": FILES_EVERY[places[0]["files"]],
            "rates": [
                {"percent": place["rate_percent"], "place": "" if number == 0 else place["name"]}
                for number, place in enumerate(places)
            ],
            "shipping_taxed": places[0]["taxes_shipping"],
            "shows_include_tax": places[0]["price_includes_tax"],
            "trade_in_off": False,
        }
        self.ask("PUT", "/api/business/sales-tax", [answers])

    def add_the_places(self) -> None:
        """Where they sell that CARDLOT doesn't know by itself (#493)."""
        self.places = {}
        for name in {sale["channel"] for sale in self.month["sales"]} - {"eBay", "Whatnot", "show"}:
            paid = "show_cash" if name == "flea market" else "bank"
            place = {"name": name, "payment_method": paid, "collects_tax": False}
            made = self.ask("POST", "/api/business/selling-places", place)
            [self.places[name]] = [each["id"] for each in made["places"] if each["name"] == name]

    # What was there on the first morning

    def bring_in_the_cards(self) -> None:
        path = inventory_path(self.name, self.folder)
        file = {"files": {"file": (path.name, path.read_bytes())}}
        asked = self.ask("POST", "/api/inventory/import-previews", **file)
        boxes = [{"sheet": box["sheet"], "row": box["row"], "becomes": "pile"} for box in asked["boxes"]]
        theirs = self.theirs(path)
        for box in boxes:
            box["becomes"] = "out" if box["row"] in theirs else "pile"
        answers = {"boxes": json.dumps(boxes), "typed": json.dumps(self.typed_costs())}
        if theirs:
            asked_about = {box["row"] for box in boxes}
            singles = [{"sheet": boxes[0]["sheet"], "row": row} for row in theirs if row not in asked_about]
            answers["leave_out"] = json.dumps(singles)
        seen = self.ask("POST", "/api/inventory/import-previews", data=answers, **file)
        said = {"cards": seen["totals"]["cards"], "cost_cents": seen["totals"]["cost_cents"], "seen": seen["seen"]}
        self.ask("POST", "/api/inventory/imports", data=answers | said, **file)
        self.take_in(theirs)
        self.start_the_books()

    def typed_costs(self) -> list[dict]:
        """One price stands beside the first card of a lot of five. The owner types what each of them cost."""
        lot = LOTS_WITH_ONE_PRICE.get(self.name)
        if lot is None:
            return []
        each = {"sheet": lot["sheet"], "column": lot["column"], "value": lot["each"]}
        return [each | {"row": row} for row in lot["rows"]]

    def start_the_books(self) -> None:
        in_stock = sum(row[0] for row in self.rows(select(Card.cost_cents).where(Card.status != CardStatus.SOLD)))
        in_stock += sum(pile["cost_cents"] for pile in self.ask("GET", PILES)["piles"])
        lines = [{"account_id": self.accounts["1290"], "debit_cents": in_stock}]
        for account in self.about["accounts"]:
            known = self.accounts[CASH if account["kind"] == "cash" else account["name"]]
            lines.append({"account_id": known, "debit_cents": account.get("opening_cents", 0)})
            lines[-1]["credit_cents"] = account.get("opening_owed_cents", 0)
        day_before = str(self.first_day - timedelta(days=1))
        self.ask(
            "POST",
            f"{BOOKS}/starting-balances",
            {
                "balance_date": day_before,
                "lines": [line for line in lines if any(line.values())],
                "rest_to_owners": True,
            },
        )

    def list_the_workers(self) -> None:
        """Who isn't an owner, with what a contractor was paid earlier in the year."""
        people = [each for each in self.about.get("people", []) if each.get("kind") in ("employee", "contractor")]
        if people:
            self.ask("PUT", "/api/business/features/workers", {"on": True})
        for person in people:
            worker = {"name": person["name"], "kind": person["kind"]}
            if earlier := person.get("paid_earlier_this_year_cents"):
                worker |= {"earlier_year": self.first_day.year, "earlier_cents": earlier}
            self.workers[person["name"]] = self.ask("POST", WORKERS, worker)["id"]

    def theirs(self, path: Path) -> dict[int, list[str]]:
        """The rows of their file that belong to somebody else, by the row's number in the file."""
        if "consignment" not in self.about:
            return {}
        consignors = self.about["consignment"]["consignors"]
        return {number: row for number, row in enumerate(read_csv(path), start=1) if row[0] in consignors}

    def take_in(self, theirs: dict[int, list[str]]) -> None:
        """Somebody else's cards come in under Consignment, at the share the shop keeps."""
        by_owner: dict[str, list[list[str]]] = {}
        for row in theirs.values():
            by_owner.setdefault(row[0], []).append(row)
        for code, rows in by_owner.items():
            counts = [(row[2], int(row[3].replace(",", ""))) for row in rows]
            deal = {
                "name": self.about["consignment"]["consignors"][code],
                "start_date": str(self.first_day),
                "fee_basis_points": self.about["consignment"]["shop_keeps_percent"] * 100,
                "cards": [{"description": title} for title, count in counts if count == 1],
                "piles": [{"name": title, "cards": count} for title, count in counts if count > 1],
            }
            self.ask("POST", "/api/consignments/in", deal)

    # The month

    def live_the_month(self) -> None:
        """Everything they wrote down, day by day. On one day they buy before they sell."""
        steps = [(each["date"], 0, self.buy, each) for each in self.month["purchases"]]
        steps += [(each["date"], 1, self.sell, each) for each in self.month["sales"]]
        steps += [(each["date"], 2, self.spend, each) for each in self.month["expenses"]]
        steps += [(each["date"], 2, self.log_the_pay_run, each) for each in self.month.get("pay_runs", [])]
        steps += [(each["date"], 3, self.trade, each) for each in self.month.get("trades", [])]
        steps += [(each["date"], 3, self.refund, each) for each in self.month.get("refunds", [])]
        steps += [(each["date"], 3, self.send_to_the_grader, each) for each in self.month.get("grading", [])]
        steps += [(each["date"], 3, self.log_the_drive, each) for each in self.month.get("drives", [])]
        for day, todays in groupby(sorted(steps, key=lambda step: step[:2]), key=lambda step: step[0]):
            for _day, _order, do, what in todays:
                do(what)
            if day in self.shows:
                self.finish(self.shows[day])

    def payment(self, paid: str) -> dict:
        return {"method": self.way_to_pay(paid)}

    def buy(self, bought: dict) -> None:
        if bought["cards"] > FEW:
            self.ask("POST", f"{PILES}/piles", {"name": bought["what"]})
            [pile_id] = [each["id"] for each in self.ask("GET", PILES)["piles"] if each["name"] == bought["what"]]
            more = {"pile_id": pile_id, "move_date": bought["date"], "cards": bought["cards"], "post_now": True}
            more |= {"cost_cents": bought["cost_cents"], "payment": self.payment(bought["paid"])}
            self.ask("POST", f"{PILES}/add", more)
            self.where[bought["id"]] = {"pile": pile_id}
            return
        each = bought["cost_cents"] // bought["cards"]
        made = self.ask(
            "POST",
            f"{EVENTS}/purchase",
            {
                "entry_date": bought["date"],
                "reference": bought["what"],
                "cards": [{"description": bought["what"], "price_cents": each}] * bought["cards"],
                "cards_total_cents": bought["cost_cents"],
                "payment": self.payment(bought["paid"]),
                "post_now": True,
            },
        )
        self.where[bought["id"]] = {"cards": [card["id"] for card in made["cards"]]}

    def log_the_pay_run(self, run: dict) -> None:
        amounts = {key: run[key] for key in ("gross_cents", "employer_tax_cents")}
        amounts |= {"held_back_cents": run["withheld_cents"], "paid_on": run["date"], "post_now": True}
        self.ask("POST", f"{WORKERS}/pay-runs", amounts | {"payment_method": "bank"})

    def spend(self, spent: dict) -> None:
        if spent["what"].startswith(CONTRACTOR):
            pay = {"paid_on": spent["date"], "amount_cents": spent["cents"], "post_now": True}
            pay["payment"] = self.payment(spent["paid"])
            worker = self.workers[spent["what"].removeprefix(CONTRACTOR)]
            self.ask("POST", f"{WORKERS}/{worker}/payments", pay)
            return
        kind = next((key for what, key in KINDS.items() if spent["what"].startswith(what)), "paid_help")
        expense = {"entry_date": spent["date"], "reference": spent["what"], "category": kind, "post_now": True}
        expense |= {"amount_cents": spent["cents"], "payment": self.payment(spent["paid"])}
        self.ask("POST", f"{EVENTS}/expense", expense)

    def pick(self, items: list) -> list[dict]:
        """What a sale took: {"card_id": id} for each card, or {"pile_id": id, "count": how many}."""
        picked = []
        for item, count in items:
            if item in self.where:
                bought = self.where[item]
                if "pile" in bought:
                    picked.append({"pile_id": bought["pile"], "count": count})
                else:
                    taken, bought["cards"] = bought["cards"][:count], bought["cards"][count:]
                    picked += [{"card_id": card_id} for card_id in taken]
                continue
            found = [self.stock[number] for number in cards_in(item)]
            picked += [each | {"count": count} if "pile_id" in each else each for each in found]
        return picked

    @cached_property
    def stock(self) -> dict[str, dict]:
        """What came with their file, by the number or the title it has there."""
        found = {name: {"pile_id": pile} for pile, name in self.rows(select(LowValuePile.id, LowValuePile.name))}
        for card, description, extras in self.rows(select(Card.id, Card.description, Card.extra_fields)):
            found |= {str(value): {"card_id": card} for value in (extras or {}).values()}
            found[description] = {"card_id": card}
        if self.name in NUMBER_AND_NAME:
            number, name = NUMBER_AND_NAME[self.name]
            for row in read_csv(ROOT / self.name / "inventory.csv"):
                if len(row) > max(number, name) and row[name] in found:
                    found[row[number]] = found[row[name]]
        return found

    def sell(self, sold: dict) -> None:
        if sold["channel"] in ("eBay", "Whatnot"):
            return  # they come in with their payout
        picked = self.pick(sold["items"])
        if sold["channel"] == "show":
            self.sell_at_a_show(sold, picked)
            return
        prices = even(sold["price_cents"], len(picked))
        sale = {
            "entry_date": sold["date"],
            "reference": f"TEST {sold['id']}",
            "cards": [
                {**each, "price_cents": price} for each, price in zip(picked, prices, strict=True) if "card_id" in each
            ],
            "from_pile": [
                {**each, "price_cents": price} for each, price in zip(picked, prices, strict=True) if "pile_id" in each
            ],
            "place_id": self.places[sold["channel"]],
            "payment_method": "bank",  # its place says how it is paid
            "buyer_state": self.about["state"],
            "shipping_cents": sold.get("shipping_cents", 0),
            "fee_cents": sold.get("fee_cents", 0),
            "post_now": True,
        }
        self.ask("POST", f"{EVENTS}/direct-sale", sale)

    def paid_in_cash(self, sold: dict) -> bool:
        """At a show: what they wrote down, or everything when the statement has only cash that was brought there."""
        return sold.get("paid") == "cash" or self.main_account["kind"] == "bank"

    def sell_at_a_show(self, sold: dict, picked: list[dict]) -> None:
        show = self.shows.get(sold["date"])
        if show is None:
            body = {"client_id": f"TEST-{sold['date']}", "name": "TEST show", "show_date": sold["date"]}
            show = self.ask("POST", "/api/card-shows", body | {"start_cash_cents": 0})
            self.shows[sold["date"]] = show
            place = "" if sold["tax_place"] == self.about["sales_tax"]["places"][0]["name"] else sold["tax_place"]
            self.ask("PUT", f"/api/card-shows/{show['id']}/tax-place", {"state": self.about["state"], "place": place})
        sale = {
            "client_id": f"TEST-sale-{sold['id']}",
            "payment_method": self.way_to_pay("cash" if self.paid_in_cash(sold) else "statement"),
            "total_cents": sold["price_cents"],
            "cards": picked,
        }
        if not self.paid_in_cash(sold):
            sale["fee_cents"] = sold.get("fee_cents", 0)
        self.ask("POST", f"/api/card-shows/{show['id']}/sales", sale)

    def trade(self, trade: dict) -> None:
        [given] = self.pick([[trade["gives"], 1]])
        body = {
            "client_id": f"TEST-trade-{trade['id']}",
            "cards_out": [{"card_id": given["card_id"], "credit_cents": trade["worth_cents"]}],
            "cards_in": [{"description": trade["gets"], "price_cents": trade["gets_worth_cents"]}],
            "cash_received_cents": trade["cash_received_cents"],
        }
        self.ask("POST", f"/api/card-shows/{self.shows[trade['date']]['id']}/trades", body)

    def refund(self, refund: dict) -> None:
        """One card of a sale comes back, and its buyer gets the price of it back."""
        [item, sale] = self.rows(
            select(SaleItem.id, SaleItem.sale_id)
            .join(JournalEntry, JournalEntry.id == Sale.entry_id)
            .join(Sale, Sale.id == SaleItem.sale_id)
            .where(JournalEntry.reference.contains(f"TEST {refund['sale']}"))
            .limit(1)
        )[0]
        back = {"entry_date": refund["date"], "post_now": True, "card_coming_back": refund["comes_back"]}
        back["refunds"] = [{"sale_item_id": item, "amount_cents": refund["cents"]}]
        self.ask("POST", f"{EVENTS}/sales/{sale}/refund", back)
        arrived = {"entry_date": refund["date"], "post_now": True, "condition_ok": True}
        self.ask("POST", f"{EVENTS}/sale-items/{item}/return-received", arrived)

    def send_to_the_grader(self, sent: dict) -> None:
        body = {
            "entry_date": sent["date"],
            "reference": "TEST grading",
            "card_ids": [card["card_id"] for card in self.pick([[sent["card"], 1]])],
            "fee_per_card_cents": sent["fee_cents"],
            "shipping_and_insurance_cents": sent["shipping_cents"],
            "payment": self.payment(sent["paid"]),
            "post_now": True,
        }
        self.ask("POST", f"{EVENTS}/grading", body)

    def log_the_drive(self, drive: dict) -> None:
        """The drive goes in the mileage log, and is booked with its month: the business owes it to the driver."""
        [driver] = [each["key"] for each in self.ask("GET", "/api/business/owners") if each["name"] == drive["by"]]
        leg = {"trip_date": drive["date"], "driver": driver, "from_place": drive["from"], "to_place": drive["to"]}
        leg |= {"miles": drive["miles"], "tolls_cents": drive["tolls_cents"]}
        logged = self.ask("POST", "/api/mileage/legs", leg)
        trip = {"trip_date": drive["date"], "miles": drive["miles"], "tolls_cents": drive["tolls_cents"]}
        trip["rate_cents_per_mile"] = drive["cents_a_mile"]
        month = {"entry_date": str(self.last_day), "partner": driver, "trips": [trip], "leg_ids": [logged["id"]]}
        self.ask("POST", f"{EVENTS}/mileage", month | {"post_now": True})

    def finish(self, show: dict) -> None:
        """The cash is what it should be, and the owner gives the OK."""
        path = f"/api/card-shows/{show['id']}"
        expected = self.ask("GET", path)["expected_cash_cents"]
        self.ask("POST", f"{path}/close", {"counted_cash_cents": expected})
        self.ask("POST", f"{path}/book", {"version": self.ask("GET", f"{path}/booking")["version"]})

    # What eBay, Whatnot and the bank say

    def reconcile(self) -> None:
        """The statement and the payout files come in, and every line is told what it was."""
        file = {"files": {"file": ("statement.csv", (ROOT / self.name / "statement.csv").read_bytes())}}
        account = self.accounts[self.main_account["name"]]
        answers = {"account_id": account}
        if self.main_account["kind"] == "credit card":
            answers["plus_is_out"] = "true"
        seen = self.ask("POST", f"{BOOKS}/statements/preview", data=answers, **file)
        self.ask("POST", f"{BOOKS}/statements", data=answers | {"seen": seen["seen"]}, **file)
        for channel, files_of in (("eBay", ebay_files), ("Whatnot", whatnot_files)):
            if payouts := self.payouts_of(channel):
                self.bring_in_payouts(payouts, files_of(payouts))
        for line in self.open_lines():
            self.say_what_it_was(line)

    def open_lines(self) -> list[dict]:
        account = self.accounts[self.main_account["name"]]
        return self.ask("GET", f"{BOOKS}/feed-lines", params={"account_id": account, "status": "unmatched"})

    def payouts_of(self, channel: str) -> list[Payout]:
        """Each with the day it was sent: the one before the statement has it, or after the sale when it isn't there."""
        sales = {sale["id"]: sale for sale in self.month["sales"] if sale["channel"] == channel}
        groups = [payout["sales"] for payout in self.month["payouts"]] or [[key] for key in sales]
        lines = {line["amount_cents"]: date.fromisoformat(line["line_date"]) for line in self.open_lines()}
        found = []
        for group in groups:
            if not set(group) <= set(sales):
                continue
            payout = Payout([sales[key] for key in group], date.min)
            last_sale = date.fromisoformat(max(sale["date"] for sale in payout.sales))
            arrived = lines.get(payout.cents, last_sale + timedelta(days=1))
            found.append(Payout(payout.sales, arrived - timedelta(days=1)))
        return found

    def bring_in_payouts(self, payouts: list[Payout], files: list[tuple[str, str]]) -> None:
        upload = [("files", (name, text.encode(), "text/csv")) for name, text in files]
        reviewed = self.ask("POST", f"{BOOKS}/payout-batch/review", files=upload)
        approved = json.dumps([{"payout_ref": each["payout_ref"], "line_id": each["deposit_id"]} for each in reviewed])
        self.ask("POST", f"{BOOKS}/payout-batch/approve", files=upload, data={"approved": approved})
        sales = {sale["id"]: sale for payout in payouts for sale in payout.sales}
        for waiting in self.ask("GET", f"{BOOKS}/payouts", params={"status": "draft"}):
            for line in self.ask("GET", f"{BOOKS}/payouts/{waiting['id']}")["lines"]:
                if line["kind"] == "order" and not line["card"] and not line["pile"]:
                    self.say_what_sold(waiting["id"], line["id"], sales[line["order_number"].removeprefix("TEST-")])

    def say_what_sold(self, payout_id: int, line_id: int, sale: dict) -> None:
        picked = self.pick(sale["items"])
        if "pile_id" in picked[0]:
            [body] = [{"pile": each} for each in picked]
        else:
            body = {"cards": picked}
        self.ask("POST", f"{BOOKS}/payouts/{payout_id}/lines/{line_id}/match", body)

    def say_what_it_was(self, line: dict) -> None:
        suggested = line["suggestion"]
        path = f"{BOOKS}/feed-lines/{line['id']}"
        if suggested and suggested["entry_ids"]:
            self.ask("POST", f"{path}/match", {"entry_ids": suggested["entry_ids"]})
            return
        account = self.account_of(line)
        self.ask("POST", f"{path}/create", {"account_id": self.accounts[account], "description": line["description"]})

    def account_of(self, line: dict) -> str:
        """For a line that nothing in the books is about yet: where the owner says it goes."""
        if "CASH DEPOSIT" in line["description"]:
            return CASH
        [what] = {each["what"] for each in self.month["other_lines"] if each["cents"] == line["amount_cents"]}
        return self.owners_draw if "personal" in what else "TEST Checking"

    @property
    def owners_draw(self) -> str:
        return f"Owner Draws - {self.about['owners'][0]['name']}"

    # The year's end

    def end_the_year(self) -> dict[str, list[list[str]]]:
        """The year's package, each table of it as rows. The profit is split first where a business splits it."""
        self.summary = self.ask("GET", f"{BOOKS}/year-end/{self.year}/summary")
        if self.summary["partner_shares"]:
            self.ask("POST", f"{BOOKS}/year-end/{self.year}/profit-split")
        self.package = ZipFile(BytesIO(self.ask("GET", f"{BOOKS}/year-end/{self.year}/package")))
        return {
            name: list(csv.reader(StringIO(self.package.read(name).decode("utf-8-sig"))))
            for name in self.package.namelist()
            if name.endswith(".csv") and "/" not in name
        }


@dataclass(frozen=True)
class Payout:
    """What a platform paid out at once."""

    sales: list[dict]
    sent_on: date

    @property
    def cents(self) -> int:
        return sum(net(sale) for sale in self.sales)


def net(sale: dict) -> int:
    return sale["price_cents"] + sale.get("shipping_cents", 0) - sale.get("fee_cents", 0)


def dollars(cents: int) -> str:
    return f"{cents / 100:.2f}"


def a_row(header: str, values: dict[str, str]) -> str:
    return ",".join(f'"{values.get(name.strip(chr(34)), "")}"' for name in header.split(","))


def ebay_files(payouts: list[Payout]) -> list[tuple[str, str]]:
    """eBay's file of each payout."""
    files = []
    for payout in payouts:
        ref = f"TEST-{payout.sent_on}"
        rows = [
            a_row(
                EBAY_HEADER,
                {
                    "Transaction creation date": f"{date.fromisoformat(sale['date']):%b %d, %Y}",
                    "Type": "Order",
                    "Order number": f"TEST-{sale['id']}",
                    "Net amount": dollars(net(sale)),
                    "Payout date": f"{payout.sent_on:%b %d, %Y}",
                    "Payout ID": ref,
                    "Item title": f"TEST {sale['id']}",
                    "Item subtotal": dollars(sale["price_cents"]),
                    "Shipping and handling": dollars(sale.get("shipping_cents", 0)),
                    "Final Value Fee - variable": dollars(-sale["fee_cents"]),
                    "Gross transaction amount": dollars(sale["price_cents"] + sale.get("shipping_cents", 0)),
                },
            )
            for sale in payout.sales
        ]
        top = ['"Seller","test-seller"', f'"Amount","{dollars(payout.cents)} USD"', ""]
        files.append((f"{ref}.csv", file_of(*top, EBAY_HEADER, *rows)))
    return files


def whatnot_files(payouts: list[Payout]) -> list[tuple[str, str]]:
    """Whatnot's Ledger of the month, and its report of each week."""
    ledger, weeks = [], {}
    for payout in payouts:
        day = payout.sent_on
        for sale in payout.sales:
            order = f"TEST-{sale['id']}"
            ledger.append(ledger_row(f"${dollars(net(sale))}", "SALES", f"{day:%b %d, %Y}, 9:00:00 AM", order))
            prices = tuple(dollars(cents) for cents in (sale["price_cents"], 0, sale["fee_cents"], 0, 0, 0))
            monday = day - timedelta(days=day.weekday())
            row = weekly_row(dollars(net(sale)), "ORDER_EARNINGS", f"{day} 14:00:00", order, f"t{sale['id']}", prices)
            weeks.setdefault(monday, []).append(row.replace("2027-01-11", str(monday), 1))
        ledger.append(ledger_row(f"(${dollars(payout.cents)})", "PAYOUT", f"{day:%b %d, %Y}, 10:00:00 AM"))
    first = date.fromisoformat(payouts[0].sales[0]["date"])
    ledger = [row.replace("Jan 14, 2027", f"{first:%b %d, %Y}") for row in ledger]
    files = [("ledger.csv", file_of(LEDGER_HEADER, *ledger))]
    return files + [(f"week-{day}.csv", file_of(WEEKLY_HEADER, *rows)) for day, rows in weeks.items()]


def even(cents: int, parts: int) -> list[int]:
    each, over = divmod(cents, parts)
    return [each + (number < over) for number in range(parts)]
