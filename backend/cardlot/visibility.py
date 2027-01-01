"""Hidden means not sent (#437): what a person may not see is taken out of every answer here, in one place.

The twin of permissions.py: that says who may ask, this says what is left out of the answer. Someone who may see costs
and the books gets every answer untouched. For anyone else:

* a field named under SEE_COST or SEE_BOOKS is left out. Not sent as null: a screen would show that as $0.00;
* **a number that isn't named here is left out too**, and so is anything without a type. A new field starts hidden, and
  test_hidden_figures.py fails until it is named;
* an amount in a text becomes HIDDEN, unless the text is named as open. In an error, the error says whose amount it is;
* a file is refused, unless its route is named.

What the filter can't know is done where it is worked out: which searches, notices and Sabo's lines a person gets, which
filters they may use, and how one price is split over several cards. Words that people type ("paid forty") stay.
"""

from __future__ import annotations

import dataclasses
import enum
import json
import re
import typing
from collections.abc import Callable
from decimal import Decimal
from functools import cache
from typing import Any

from pydantic import BaseModel
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .errors import Figures
from .permissions import ROUTE_PERMISSIONS, Permission, shows_figures
from .services.card_search import FilterChoices
from .services.inventory_summary import InventorySummary

HIDDEN = "$•••"  # in the place of an amount
AMOUNT = re.compile(r"-?\$\s?\d[\d,]*(?:\.\d+)?|\b\d[\d,.]*\s(?:cents|dollars)\b")

# Which fields need which permission, by the class of the answer with the module it is in. A class that builds on
# another has its fields too. OPEN is for numbers, and texts with amounts, that everyone who gets the answer may see.
_FIELDS: dict[Permission, str] = {
    Permission.SEE_COST: """
        card_shows.BoughtCardOut: price_cents
        card_shows.BuyOut: price_cents received_cents pile_count
        card_shows.TradedCardOut: credit_cents
        card_shows.ShowOut: buys expected_cash_cents counted_cash_cents
        card_shows.ShowResultsOut: best_pickup buys profit_cents trades
        consignments.BalanceOut: open_cents
        consignments.ConsignedCardOut: lost_owed_cents
        consignments.ConsignmentOut: fee_basis_points fee_per_card_cents
        consignments.PaymentOut: amount_cents
        consignments.SoldOut: price_cents refunded_cents fee_cents owner_cents
        consignments.TheirPileOut: price_cents owner_cents lost_owed_cents
        events.CardConsignmentOut: fee_basis_points fee_per_card_cents
        events.CardOut: cost_cents purchase_fees_cents extra_fields
        events.WrittenOffOut: cost_cents
        grading.SentCardOut: added_cents
        import_previews.AskedRowOut: cost_cents card_cost_cents
        import_previews.BoxOut: cost_cents
        import_previews.DoubtOut: cost_cents
        import_previews.ImportOut: cost_cents
        import_previews.SomeCardsOut: cost_cents
        import_previews.TotalsOut: cost_cents purchase_fees_cents
        drafts.CardDraft: details extras lot_price_cents
        drafts.ProblemRow: values
        inventory.CardSaleOut: net_cents fees_known profit_before_fees_cents profit_cents
        inventory_summary.InventorySummary: cost_in_stock_cents stock_by_sport lot_returns
        inventory_summary.LotReturn: return_percent
        inventory_summary.SoldFigures: sales_cents profit_cents
        inventory_summary.SportStock: cost_cents
        low_value_cards.ExpectedOut: cost_cents
        low_value_cards.LowValueOut: cost_cents no_lot_cents
        low_value_cards.MonthSoldOut: price_cents
        low_value_cards.MoveOut: cost_cents
        low_value_cards.PileOut: cost_cents
        low_value_cards.Pool: cost_cents
        performance.Goals: average cards days fee_rate gross margin profit sales
        performance.GoalTargetOut: target
        purchase_drafts.DraftOut: content
        sabo.SatTooLongOut: cheap
        show_events.Event: sold_cents
        show_results.BestHour: total_cents
        show_results.BestPickup: cost_cents
        show_results.BestSale: price_cents profit_cents
        show_results.BuyTotals: total_cents
        show_results.Paid: cents
        show_results.RefundTotals: total_cents left_cents
        show_results.SalesTotals: total_cents tax_cents net_cents
        show_results.TradeTotals: cash_in_cents cash_out_cents value_out_cents tax_cents
        card_search.FilterChoices: extra_fields
        price_check.OwnSale: price_cents
        table_prices.BuyCheck: most_to_pay_cents
        table_prices.TablePrice: asking_cents lowest_cents
    """,
    Permission.SEE_BOOKS: """
        bookkeeping.EntrySummaryOut: entry_date reference source channel status total_cents reverses_entry_id
        bookkeeping.EntrySummaryOut: reversed_by_entry_id
        bookkeeping.EntryOut: lines
        bookkeeping.LineOut: debit_cents credit_cents
        business.BusinessOut: bank_account_id bank_choices bank_fixed_because
        card_shows.ShowOut: entry_id
        card_shows.ShowResultsOut: cash money_to_arrive table_fee waiting_entries
        grading.SubmissionOut: entry
        grading.UndescribedOut: entry
        low_value_cards.BooksOut: inventory_account_cents cards_cost_cents difference_cents
        low_value_cards.LowValueOut: books
        low_value_cards.MoveOut: entry_status
        show_results.CashCount: start_cents expected_cents counted_cents difference_cents
        show_table_fee.TableFee: cents
    """,
    Permission.OPEN: """
        achievements.AchievementOut: target
        achievements.ProgressOut: done target
        below_lowest.RequestOut: price_cents lowest_price_cents
        ebay_listing.ListingFee: amount_cents
        sabo.StillLiveOut: lower_to
        business.BundleBox: after_showings
        business.BusinessOut: first_month price_group_tops
        business.SalesTaxRuleOut: percent
        business.UsualFeeIO: fixed_cents
        alert_emails.TimesIn: quiet_from quiet_to summary_at
        calendar.EventOut: weekdays stop_count title notes location
        calendar.ReminderIO: minutes_before
        card_shows.ChangeOut: was
        card_shows.DraftOut: content
        card_shows.LineOut: count price_cents paid_cents description
        card_shows.SaleOut: total_cents tax_cents fee_cents
        card_shows.ShowOut: start_cash_cents
        card_shows.ShowResultsOut: people cards_without_cost
        auth.SecondStepOut: codes_left
        consignments.ConsignedCardOut: listed_price_cents lowest_price_cents
        consignments.TheirPileOut: asking_price_cents left sold given_back lost
        ebay_listing_match.Matches: listings
        events.CardOut: group_count listed_price_cents seen_sold_price_cents lowest_price_cents times_shown description
        events.SaleOut: tax_cents
        first_start.FirstStartOut: page
        grading.SubmissionOut: returned
        import_previews.DoubtOut: rows cards
        import_previews.BoxOut: row cards asking_price_cents cards_in_pile
        import_previews.ImportOut: pile_cards cards rows sold_cards rows_left_out rows_already_in
        import_previews.AskedRowOut: row
        import_previews.PreviewOut: more_boxes more_cards more_problems more_left_blank
        import_previews.SheetOut: heading_row rows_skipped cards
        import_previews.SomeCardsOut: rows cards
        import_previews.TotalsOut: cards rows sold listed problem_rows
        drafts.CardDraft: row
        drafts.ProblemRow: row columns
        matching.ColumnMatch: index
        inventory.BulkResult: changed undo ebay_price_problems
        inventory.CardDetailsOut: ebay_price_problems
        inventory.CardSaleOut: price_cents
        inventory.TitleSuggestion: cards title
        inventory_summary.AddedCard: description
        inventory_summary.AgeGroup: cards
        inventory_summary.Attention: listed_too_long hold_unassigned at_grader whatnot_awaiting_payout
        inventory_summary.GradingReturn: cards
        inventory_summary.InventorySummary: cards_in_stock cards_listed listed_value_cents listed_without_price
        inventory_summary.InventorySummary: sell_through_percent average_days_to_sell
        inventory_summary.NextShow: cards
        inventory_summary.SoldFigures: cards
        listed_prices.ListedPrice: price_cents worth_cents
        listed_prices.ListedPrices: nothing_to_compare_count
        low_value_cards.ExpectedOut: cards
        low_value_cards.LowValueOut: cards
        low_value_cards.MonthSoldOut: cards
        low_value_cards.MoveOut: cards
        low_value_cards.PileOut: asking_price_cents cards
        low_value_cards.Pool: cards
        owners.ShareOut: share
        owners.SharesOut: whole
        people.PersonOut: open_todos
        performance.HoursOut: minutes
        performance.TaxRateIn: rate
        mileage.LegOut: miles parking_cents tolls_cents
        receipts.ReceiptOut: size_bytes
        sabo.DoubleSaleOut: order_cents other_cards
        sabo.DoubleSalesOut: cancels_last_year
        sabo.ListAgainOut: price_cents
        sabo.SatCardOut: price_cents
        sabo.SatTooLongOut: cards
        sabo.SeasonIO: start_month start_day end_month end_day
        sabo.ShipmentOut: days_waiting
        sabo_watches.SuggestionOut: count text
        sabo_watches.WatchOut: number number_min number_max
        search.FoundOut: title detail
        search.GroupOut: total
        show_events.Event: sales bought
        show_jobs.JobOut: due_after job
        show_results.BestHour: sales
        show_results.BuyTotals: count cards
        show_results.Paid: count
        show_results.RefundTotals: count
        show_results.SalesTotals: count cards from_inventory from_pile
        show_results.TradeTotals: count cards_out cards_in even they_paid we_paid
        todos.NoteOut: x y rot text
        todos.ScoreOut: early on_time late missed
        todos.TodoOut: text
        waiting_sales.WaitingCardIO: price_cents
        waiting_sales.WaitingOut: shipping_cents total_cents version
        waiting_sales.WaitingPileIO: count price_cents
        waiting_sales.WithoutFee: received_cents
        what_we_track.WeekReelOut: days
        whatnot.ShowCardOut: listed_cents sold_cents bundle mark_cents mark_bundle pile_cards
        whatnot.ShowOut: giveaway_cards giveaways_given
    """,
}

# Answers without a type that hold nothing hidden from whoever may ask for them, and what is in them.
WHOLE = {
    ("POST", "/api/auth/sign-out-others"),  # how many sessions
    ("GET", "/api/users/me/views/{view}"),  # how this person set up a screen
    ("PUT", "/api/users/me/views/{view}"),
    ("GET", "/api/names/suggestions"),
    ("PUT", "/api/business/price-groups"),  # what they typed
    ("POST", "/api/users/{user_id}/see-as"),  # whose CARDLOT it is now
    ("DELETE", "/api/performance/owners/hours/{hours_id}"),
    ("GET", "/api/whatnot/plan"),  # cards, with the asking price as typed
    ("PUT", "/api/whatnot/plan"),
    ("DELETE", "/api/whatnot/plan"),
    ("GET", "/api/inventory/contents"),  # two counts of cards
    ("GET", "/api/inventory/listed-between"),  # the same
    ("GET", "/api/inventory/lost-cards"),  # claims and their days
    ("POST", "/api/inventory/lost-cards"),
    ("POST", "/api/inventory/lost-cards/not-received/{inquiry_id}/done"),
    ("PATCH", "/api/inventory/lost-cards/{card_id}"),
    ("POST", "/api/inventory/lost-cards/{card_id}/came-back"),
    ("GET", "/api/sabo/ebay/listing-choices"),  # names of eBay policies
    ("GET", "/api/sabo/cards/{card_id}/listing-preview"),  # what goes on eBay for everyone to see
    ("PUT", "/api/sabo/cards/{card_id}/seen-sold"),  # the price they typed
    ("PUT", "/api/sabo/cards/{card_id}/photos/{side}"),
    ("POST", "/api/sabo/listings"),  # the asking price they typed
    ("POST", "/api/sabo/lots"),
    ("POST", "/api/sabo/choices"),
    ("POST", "/api/sabo/listing-fees"),  # what eBay charges for that
    ("POST", "/api/sabo/list-again/{row_id}"),
    ("DELETE", "/api/mileage/legs/{leg_id}"),
    # Costs, profit and goals: only for who may see those, and without anything of the bank.
    ("GET", "/api/performance/purchases"),
    ("GET", "/api/performance/sales"),
    ("GET", "/api/performance/avoidable-costs"),
    ("GET", "/api/performance/data-check"),
    ("GET", "/api/performance/lots"),
    ("GET", "/api/performance/goals"),
    ("PUT", "/api/performance/goals"),
    ("GET", "/api/performance/goals/history"),
    ("GET", "/api/performance/outside-analytics/{source}"),
    ("GET", "/api/performance/listing-views"),
    ("PUT", "/api/performance/sheet-channel"),
    ("POST", "/api/sabo/price-checks"),
}
# Answers sent as a dict, whose fields are those of a class.
SENT_AS = {
    ("GET", "/api/inventory/summary"): InventorySummary,
    ("GET", "/api/inventory/cards/filter-choices"): FilterChoices,
}
# The headers of our own that say something about the figures. Another one is left out until it is named here.
HEADERS = {
    b"x-total-count": Permission.OPEN,
    b"x-total-cards": Permission.OPEN,
    b"x-total-cost-cents": Permission.SEE_COST,
}
# Files without a figure in them.
OPEN_FILES = {
    ("GET", "/api/users/{user_id}/picture"),
    ("GET", "/api/business/logo"),
    ("GET", "/api/sabo/cards/{card_id}/photos/{side}"),
    ("GET", "/api/bookkeeping/accounts/import-template"),
    ("GET", "/api/mileage/legs/file"),  # miles, parking and tolls, as on the mileage page
}


def _needs() -> dict[tuple[str, str], Permission]:
    found = {}
    for permission, lines in _FIELDS.items():
        for name, fields in re.findall(r"^\s*(\w+\.\w+): (.+)$", lines, flags=re.MULTILINE):
            found |= {(name, field): permission for field in fields.split()}
    return found


FIELD_PERMISSIONS = _needs()


def name_of(model: type) -> str:
    return f"{model.__module__.rpartition('.')[2]}.{model.__name__}"


def is_model(shape: Any) -> bool:
    return isinstance(shape, type) and (dataclasses.is_dataclass(shape) or issubclass(shape, BaseModel))


class Unnamed(enum.Enum):
    """What happens to a field that isn't in the list."""

    LEFT_OUT = "left out"  # a number, or something without a type
    LOOKED_THROUGH = "looked through"


@cache
def plan(model: type) -> dict[str, tuple[Any, Permission | Unnamed]]:
    """For each field of an answer: its type, and which permission it needs."""
    fields = model.model_fields if issubclass(model, BaseModel) else {each.name for each in dataclasses.fields(model)}
    shapes = {name: shape for name, shape in typing.get_type_hints(model).items() if name in fields}
    found = {}
    for name, shape in shapes.items():
        named = [FIELD_PERMISSIONS.get((name_of(each), name)) for each in model.__mro__]
        is_id = name == "id" or name.endswith(("_id", "_ids"))
        unnamed = Unnamed.LEFT_OUT if has_figures(shape, numbers=not is_id) else Unnamed.LOOKED_THROUGH
        found[name] = shape, next((each for each in named if each is not None), unnamed)
    return found


def has_figures(shape: Any, numbers: bool = True) -> bool:
    """A number, or something without a type. The fields of a class inside it have a plan of their own."""
    if shape in (Any, object, dict, list):
        return True
    if typing.get_origin(shape) is typing.Literal:
        return False
    if inside := typing.get_args(shape):
        return any(has_figures(each, numbers) for each in inside)
    if not isinstance(shape, type) or issubclass(shape, (bool, enum.Enum)):
        return False
    return numbers and issubclass(shape, (int, float, Decimal))


def _only_what_they_see(value: Any, shape: Any, may: frozenset[Permission]) -> Any:
    if isinstance(value, str):
        return AMOUNT.sub(HIDDEN, value)
    if isinstance(value, list):
        inside = next((typing.get_args(each)[0] for each in _choices(shape) if typing.get_origin(each) is list), Any)
        return [_only_what_they_see(each, inside, may) for each in value]
    if isinstance(value, dict):
        for each in _choices(shape):
            if is_model(each):
                return _fields_they_see(value, each, may)
            if typing.get_origin(each) is dict:
                inside = typing.get_args(each)[1]
                return {key: _only_what_they_see(item, inside, may) for key, item in value.items()}
        return {}  # nobody said what is in it
    return value


def _choices(shape: Any) -> tuple[Any, ...]:
    """``ShowOut | None`` is either of the two."""
    is_a_choice = typing.get_origin(shape) not in (None, list, dict)
    return typing.get_args(shape) if is_a_choice else (shape,)


def _fields_they_see(value: dict, model: type, may: frozenset[Permission]) -> dict:
    fields, seen = plan(model), {}
    for name, item in value.items():
        shape, needs = fields.get(name, (None, Unnamed.LEFT_OUT))
        if needs is Unnamed.LEFT_OUT or (needs in _HIDDEN_WITHOUT and needs not in may):
            continue
        whole = needs is not Unnamed.LOOKED_THROUGH and not _has_models(shape)
        seen[name] = item if whole else _only_what_they_see(item, shape, may)
    if adjust := _ADJUST.get(name_of(model)):
        adjust(seen, may)
    return seen


# The permissions a field can need. OPEN needs none.
_HIDDEN_WITHOUT = frozenset({Permission.SEE_COST, Permission.SEE_BOOKS})


def _has_models(shape: Any) -> bool:
    return is_model(shape) or any(_has_models(each) for each in typing.get_args(shape))


def _show(show: dict, may: frozenset[Permission]) -> None:
    """A buy or trade that is still being typed has its price in it."""
    if Permission.SEE_COST not in may:
        show["drafts"] = [draft for draft in show.get("drafts", []) if draft["kind"] == "sale"]


def _show_sale(sale: dict, may: frozenset[Permission]) -> None:
    """One price shared by several cards may be split by what they cost (services/show_prices.py)."""
    shared = [line for line in sale["lines"] if line["paid_cents"] is None]
    if Permission.SEE_COST not in may and len(shared) > 1:
        for line in shared:
            del line["price_cents"]


_ADJUST: dict[str, Callable[[dict, frozenset[Permission]], None]] = {
    "card_shows.ShowOut": _show,
    "card_shows.SaleOut": _show_sale,
}


def seen_by(answer: Any, key: tuple[str, str], response_model: Any, may: frozenset[Permission]) -> Any:
    """The answer of one route, as far as this person may see it."""
    if key in WHOLE or ROUTE_PERMISSIONS.get(key) is Permission.OPEN:
        return answer
    shape = SENT_AS.get(key, response_model)
    if _has_models(shape):
        return _only_what_they_see(answer, shape, may)
    # Such as {"shipped": true}: only a number that says which row it is.
    return _only_what_they_see(_only_ids(answer), shape, may)


def _only_ids(answer: Any) -> Any:
    if not isinstance(answer, dict):
        return answer
    is_number = {key: isinstance(each, (int, float)) and not isinstance(each, bool) for key, each in answer.items()}
    return {key: each for key, each in answer.items() if not is_number[key] or str(key).endswith("id")}


def _error_seen_by(raw: bytes, figures: Figures, may: frozenset[Permission]) -> bytes:
    if figures is Figures.TYPED or (figures is Figures.COST and Permission.SEE_COST in may):
        return raw
    return _as_json(_without_amounts(json.loads(raw)))


def _without_amounts(value: Any) -> Any:
    if isinstance(value, dict):
        return {key: _without_amounts(each) for key, each in value.items()}
    if isinstance(value, list):
        return [_without_amounts(each) for each in value]
    return AMOUNT.sub(HIDDEN, value) if isinstance(value, str) else value


class HiddenFigures:
    """Around the whole app, so no route can forget it. What the person may see comes from ``check_permission``; when
    that didn't get that far, they may see nothing."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        state = scope.setdefault("state", {})
        if not scope["path"].startswith("/api/"):  # the framework's own pages about the routes, without any data
            await self.app(scope, receive, send)
            return
        body = bytearray()

        async def receive_and_look() -> Message:
            message = await receive()
            body.extend(message.get("body", b""))
            state["sent_a_hidden_amount"] = _has_hidden(bytes(body))
            return message

        is_json = _header(scope["headers"], b"content-type").startswith(b"application/json")
        await self.app(scope, receive_and_look if is_json else receive, _Answer(scope["method"], state, send))


class _Answer:
    """Passes on what is sent, or holds it until it is whole to take the figures out."""

    def __init__(self, method: str, state: dict, send: Send) -> None:
        self.method, self.state, self.send = method, state, send
        self.start: Message | None = None
        self.body: list[bytes] = []
        self.passes = False

    async def __call__(self, message: Message) -> None:
        if message["type"] == "http.response.start":
            self.passes = self._may_pass(message)
            if not self.passes:
                self.start = message
                return
        if self.passes:
            await self.send(message)
            return
        self.body.append(message.get("body", b""))
        if not message.get("more_body"):
            await self._send_what_they_see()

    def _key(self) -> tuple[str, str]:
        route = self.state.get("route")
        return self.method, route.path if route else ""

    def _may_pass(self, start: Message) -> bool:
        key = self._key()
        is_open = ROUTE_PERMISSIONS.get(key) is Permission.OPEN or (start["status"] < 400 and key in OPEN_FILES)
        return is_open or shows_figures(self.state.get("may", frozenset()))

    async def _send_what_they_see(self) -> None:
        raw, may = b"".join(self.body), self.state.get("may", frozenset())
        if raw and not _header(self.start["headers"], b"content-type").startswith(b"application/json"):
            await _send_json(self.send, 403, {"detail": "This file has figures in it that you may not see."})
            return
        if raw and self.start["status"] >= 400:
            raw = _error_seen_by(raw, self.state.get("figures_in_error", Figures.BOOKS), may)
        elif raw and (route := self.state.get("route")):
            raw = _as_json(seen_by(json.loads(raw), self._key(), route.response_model, may))
        elif raw:
            raw = b"{}"  # no route that check_permission knows
        headers = [(name, value) for name, value in self.start["headers"] if _may_send(name.lower(), may)]
        headers.append((b"content-length", str(len(raw)).encode()))
        await self.send({**self.start, "headers": headers})
        await self.send({"type": "http.response.body", "body": raw})


def _header(headers: typing.Iterable[tuple[bytes, bytes]], name: bytes) -> bytes:
    return next((value for key, value in headers if key.lower() == name), b"")


def _may_send(header: bytes, may: frozenset[Permission]) -> bool:
    if header == b"content-length":
        return False  # it gets a new one
    needed = HEADERS.get(header)
    return not header.startswith(b"x-") or needed is Permission.OPEN or needed in may


def _has_hidden(body: bytes) -> bool:
    """deps.py refuses that: a text saved with an amount taken out of it would lose that amount for everyone."""
    return HIDDEN.encode() in body or json.dumps(HIDDEN)[1:-1].encode() in body


def _as_json(content: Any) -> bytes:
    """Written as FastAPI writes it."""
    return json.dumps(content, ensure_ascii=False, separators=(",", ":")).encode()


async def _send_json(send: Send, status: int, content: dict) -> None:
    raw = _as_json(content)
    headers = [(b"content-type", b"application/json"), (b"content-length", str(len(raw)).encode())]
    await send({"type": "http.response.start", "status": status, "headers": headers})
    await send({"type": "http.response.body", "body": raw})
