"""Cards for the inventory screens: /api/inventory/cards (issues 16 and 49), and the dashboard's /summary.

Cards are created by bookkeeping events (purchase, trade, contribution), and their cost, status and Whatnot
showings move only through events (sale, grading, Whatnot results). The details a person keeps by hand
(description, sport, lot, dates, listed price, who has it and where it is) are edited here.
"""

from __future__ import annotations

from dataclasses import asdict
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import audit
from ..db import one_of
from ..deps import CurrentUser, DbSession
from ..errors import BookkeepingError, NotFound
from ..imports.card_title import is_wrong_sport, teams_by_sport
from ..models import Card, CardPhoto, CardStatus, Channel, PhotoSide, User
from ..permissions import Permission, may, require
from ..services import (
    business,
    ebay_ending,
    ebay_listing,
    not_received,
    opening,
    price_check,
    sabo_watches,
    show_posting,
    show_prices,
)
from ..services.card_names import use_one_spelling
from ..services.card_photos import photos_of
from ..services.card_search import CardFilters, CardSort, check_shows_no_cost, filter_choices, in_order, matching_cards
from ..services.cards import back_with_us, card_leaving, check_answers, ruled_out_by, sold_in_app
from ..services.completed_sales import CompletedSale, latest_sale
from ..services.import_names import names_by_card
from ..services.inventory_summary import inventory_summary
from ..services.lots import check_lot_date
from ..services.text_search import contains_text, match_rank
from ..services.waiting_sales import waiting_for
from .card_facts import CardFacts
from .events import CardOut, NewCardIn

router = APIRouter(prefix="/api/inventory", tags=["inventory"])

MAX_CARDS_PER_PAGE = 500
MOST_CARDS_FROM_ONE = 500
SUGGESTIONS_SHOWN = 8
MAX_TITLE_SUGGESTIONS = 100
# Anything shorter would match far too many titles.
SHORTEST_PLAYER_NAME = 3
TOTAL_COUNT_HEADER = "X-Total-Count"
# Of every card that matches: a group counts as all its cards, where the count above is one for its row.
TOTAL_CARDS_HEADER, TOTAL_COST_HEADER = "X-Total-Cards", "X-Total-Cost-Cents"


@router.get("/summary")
def get_summary(session: DbSession, _user: CurrentUser) -> dict:
    """The inventory dashboard's figures, as of today. See services/inventory_summary.py for the fields."""
    return asdict(inventory_summary(session, business.today(session)))


# A filter that can repeat in the address: ?sport=Hockey&sport=Baseball.
Values = Annotated[list[str] | None, Query()]


def _card_filters(
    status: Annotated[list[CardStatus] | None, Query()] = None,
    search: str = "",
    kind: Values = None,
    sport: Values = None,
    lot: Values = None,
    assigned_to: Values = None,
    location: Values = None,
    player: Values = None,
    team: Values = None,
    year: Values = None,
    manufacturer: Values = None,
    set_name: Values = None,
    card_number: Values = None,
    insert_name: Values = None,
    variation: Values = None,
    grader: Values = None,
    grade: Values = None,
    language: Values = None,
    came_in_with: Values = None,
    is_rookie: bool | None = None,
    is_autographed: bool | None = None,
    is_relic: bool | None = None,
    is_color_match: bool | None = None,
    is_number_match: bool | None = None,
    numbered: bool | None = None,
    cost_min_cents: int | None = None,
    cost_max_cents: int | None = None,
    listed_price_min_cents: int | None = None,
    listed_price_max_cents: int | None = None,
    purchased_from: date | None = None,
    purchased_to: date | None = None,
    listed_from: date | None = None,
    listed_to: date | None = None,
    extra_field: str = "",
    extra_contains: str = "",
) -> CardFilters:
    values = {
        "kind": kind,
        "sport": sport,
        "lot": lot,
        "assigned_to": assigned_to,
        "location": location,
        "player": player,
        "team": team,
        "year": year,
        "manufacturer": manufacturer,
        "set_name": set_name,
        "card_number": card_number,
        "insert_name": insert_name,
        "variation": variation,
        "grader": grader,
        "grade": grade,
        "language": language,
    }
    flags = {
        "is_rookie": is_rookie,
        "is_autographed": is_autographed,
        "is_relic": is_relic,
        "is_color_match": is_color_match,
        "is_number_match": is_number_match,
    }
    return CardFilters(
        search=search,
        statuses=status or [],
        values={name: chosen for name, chosen in values.items() if chosen},
        flags={name: ticked for name, ticked in flags.items() if ticked is not None},
        imports=came_in_with or [],
        numbered=numbered,
        cost_min_cents=cost_min_cents,
        cost_max_cents=cost_max_cents,
        listed_price_min_cents=listed_price_min_cents,
        listed_price_max_cents=listed_price_max_cents,
        purchased_from=purchased_from,
        purchased_to=purchased_to,
        listed_from=listed_from,
        listed_to=listed_to,
        extra_field=extra_field,
        extra_contains=extra_contains,
    )


@router.get("/cards")
def list_cards(
    response: Response,
    session: DbSession,
    user: CurrentUser,
    filters: Annotated[CardFilters, Depends(_card_filters)],
    sort: CardSort = CardSort.SERIAL,
    descending: bool = False,
    limit: Annotated[int, Query(ge=1, le=MAX_CARDS_PER_PAGE)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
    watch: str = "",
    watch_bought: date | None = None,
    watch_lot: str | None = None,
) -> list[CardOut]:
    """The cards that match every filter. ``status`` and the filters typed ``Values`` can repeat
    (``?status=hold&status=listed`` = cards in stock) and an empty one means not filled in. Each word of ``search``
    must be in the serial, description, lot, player or an extra field, ignoring case. The ``X-Total-Count`` header
    holds how many cards match in all, for "showing 100 of 562", and two more headers what they add up to. ``watch``
    leaves only the cards one of Sabo's watches means (#264), and ``watch_bought`` with ``watch_lot`` only those from
    one purchase."""
    sees_cost = may(user, Permission.SEE_COST)
    if not sees_cost:
        check_shows_no_cost(filters, sort)
    matching = matching_cards(filters, with_extra_fields=sees_cost)
    if watch:
        meant = sabo_watches.card_ids(session, user, watch, business.today(session), watch_bought, watch_lot)
        matching = matching.where(one_of(Card.id, meant))
    every = matching.subquery()
    figures = select(func.count(), func.sum(every.c.group_count), func.sum(every.c.cost_cents)).select_from(every)
    headers = (TOTAL_COUNT_HEADER, TOTAL_CARDS_HEADER, TOTAL_COST_HEADER)
    for header, figure in zip(headers, session.execute(figures).one(), strict=True):
        response.headers[header] = str(figure or 0)
    page = in_order(matching, sort, descending).limit(limit).offset(offset)
    return _with_shows(session, [CardOut.of(card) for card in session.scalars(page)])


def _with_shows(session: Session, cards: list[CardOut]) -> list[CardOut]:
    ids = [card.id for card in cards]
    sheets = names_by_card(session, ids)
    names, buyers = show_posting.names_by_card(session, ids), waiting_for(session)
    fronts = select(CardPhoto.card_id).where(CardPhoto.card_id.in_(ids), CardPhoto.side == PhotoSide.FRONT)
    pictured = set(session.scalars(fronts))
    return [
        card.model_copy(
            update={
                "show_to_wrap_up": names.get(card.id, ""),
                "waiting_for": buyers.get(card.id, ""),
                "has_front_photo": card.id in pictured,
                "came_in_with": sheets.get(card.id, ""),
            }
        )
        for card in cards
    ]


class TitleSuggestion(BaseModel):
    """A card title for the search box's dropdown, and how many cards have that title."""

    title: str
    cards: int


# Declared before /cards/{card_id}, which would otherwise take "title-suggestions" as a card id.
@router.get("/teams")
def teams(_user: CurrentUser) -> dict[str, list[dict[str, str]]]:
    """The teams of each sport, for the Team box (#484)."""
    return teams_by_sport()


@router.get("/cards/title-suggestions")
def suggest_titles(
    session: DbSession,
    _user: CurrentUser,
    search: str = "",
    status: Annotated[list[CardStatus] | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=MAX_TITLE_SUGGESTIONS)] = SUGGESTIONS_SHOWN,
) -> list[TitleSuggestion]:
    """The card titles that best match what has been typed so far. A match at the start of the title or of a word
    comes before one inside a word; then the title with the most cards comes first."""
    text = search.strip()
    if not text:
        return []
    cards = func.count()
    titles = select(Card.description, cards).where(contains_text(text, Card.description)).group_by(Card.description)
    if status:
        titles = titles.where(Card.status.in_(status))
    best_first = titles.order_by(match_rank(text, Card.description), cards.desc(), Card.description)
    rows = session.execute(best_first.limit(limit))
    return [TitleSuggestion(title=title, cards=count) for title, count in rows]


@router.get("/cards/filter-choices")
def get_filter_choices(session: DbSession, _user: CurrentUser) -> dict:
    """What the filter panel offers: the fields of ``FilterChoices``."""
    return asdict(filter_choices(session))


@router.get("/contents")
def get_contents(session: DbSession, _user: CurrentUser) -> dict:
    """``{cards, sold_in_app}``. When they are equal the inventory sheet can be imported as new: every card there is
    was sold in the app, or there is none."""
    sold = select(func.count(Card.id)).where(Card.id.in_(sold_in_app()))
    return {"cards": session.scalar(select(func.count(Card.id))), "sold_in_app": session.scalar(sold)}


class CardChanges(CardFacts):
    """Only the fields being changed are sent. Text fields cannot be null; a cleared date or price is null."""

    description: str = Field(default="", min_length=1, max_length=255)
    sport: str = Field(default="", max_length=40)
    lot: str = Field(default="", max_length=120)
    purchase_date: date | None = None
    listed_price_cents: int | None = Field(default=None, ge=0)
    listed_date: date | None = None
    assigned_to: str = Field(default="", max_length=40)
    location: str = Field(default="", max_length=60)


class CardEdit(CardChanges):
    """``sport_for_player``: a player's name. Every other card with that name in its title gets the new sport too."""

    sport_for_player: str | None = Field(default=None, min_length=SHORTEST_PLAYER_NAME, max_length=120)


class CardSaleOut(BaseModel):
    """``net_cents`` is the price after fees, or the price when ``fees_known`` is false. ``price_cents`` is only null
    for someone who may not see costs, when it would give a hidden amount away (``_price_tells_too_much``)."""

    sold_date: date
    price_cents: int | None
    net_cents: int
    fees_known: bool
    profit_before_fees_cents: int
    profit_cents: int


class CardDetailsOut(CardOut):
    """``sale`` is null when the card is not sold, or its sale is not recorded. ``photos`` says which sides have a
    picture; GET /api/sabo/cards/{card_id}/photos/{side} serves it."""

    sale: CardSaleOut | None
    photos: list[PhotoSide]
    # A listed card's new asking price that didn't reach eBay (#228): each line says eBay still has the old one.
    ebay_price_problems: list[str] = []
    # eBay's own search pages for this card, for a person to look at (#265). They use nothing from eBay.
    ebay_search_url: str = ""
    ebay_sold_search_url: str = ""
    # The day the eBay buyer said it hasn't arrived, until that has ended (#318).
    not_received_on: date | None = None


@router.get("/cards/{card_id}")
def get_card(card_id: int, session: DbSession, user: CurrentUser) -> CardDetailsOut:
    """One card, for the card details screen."""
    return _with_sale(session, user, _card(session, card_id))


def _price_tells_too_much(session: Session, sale: CompletedSale) -> bool:
    """What a card counted for in a trade is what the new cards cost, the price of someone else's card is our fee, and a
    price shared by several cards may be split by what they cost (#582)."""
    if sale.channel == Channel.TRADE.value or sale.consigned:
        return True
    return bool(show_prices.cards_that_share_a_price(session, [sale.card_id]))


def _with_sale(session: Session, user: User, card: Card) -> CardDetailsOut:
    sale = latest_sale(session, card)
    sale_out = CardSaleOut(**{name: getattr(sale, name) for name in CardSaleOut.model_fields}) if sale else None
    if sale_out and not may(user, Permission.SEE_COST) and _price_tells_too_much(session, sale):
        sale_out.price_cents = None
    photos = [side for side in PhotoSide if side in photos_of(session, card.id)]
    [shown] = _with_shows(session, [CardOut.of(card)])
    for_sale, sold = price_check.ebay_pages(card)
    return CardDetailsOut(
        **shown.model_dump(),
        sale=sale_out,
        photos=photos,
        ebay_search_url=for_sale,
        ebay_sold_search_url=sold,
        not_received_on=not_received.opened_on(session, card),
    )


class OpenIn(BaseModel):
    opened_on: date
    cards: list[NewCardIn] = Field(max_length=MOST_CARDS_FROM_ONE)


class OpenedOut(BaseModel):
    box: CardDetailsOut
    cards: list[CardOut]


@router.post("/cards/{card_id}/open", status_code=201)
def open_sealed(card_id: int, body: OpenIn, session: DbSession, user: CurrentUser) -> OpenedOut:
    """Open one sealed box or pack: its cost goes to the cards that came out (#436). Nothing is booked."""
    opened = opening.open_one(session, user, card_id, [card.to_service() for card in body.cards], body.opened_on)
    session.commit()
    return OpenedOut(box=_with_sale(session, user, opened.box), cards=[CardOut.of(card) for card in opened.cards])


@router.get("/cards/{card_id}/openings")
def get_openings(card_id: int, session: DbSession, _user: CurrentUser) -> list[opening.Opening]:
    """The times one of them was opened, the newest first, and why it can't be undone any more."""
    return opening.openings(session, _card(session, card_id).id)


@router.delete("/openings/{opening_id}")
def undo_opening(opening_id: int, session: DbSession, user: CurrentUser) -> CardDetailsOut:
    box = opening.undo(session, user, opening_id)
    session.commit()
    return _with_sale(session, user, box)


@router.put("/cards/{card_id}")
def update_card(
    card_id: int, body: CardEdit, request: Request, session: DbSession, user: CurrentUser
) -> CardDetailsOut:
    """Save the card details screen, and a new sport on the player's other cards when ``sport_for_player`` is sent.
    Each change is written to the audit log with its old and new value."""
    require(user, "edit cards", Permission.EDIT_CARDS)
    if body.sport_for_player:
        require(user, "change many cards at once", Permission.BULK_CHANGE)
    card = _card(session, card_id)
    price_before = card.listed_price_cents
    new_values = body.model_dump(exclude_unset=True, exclude={"sport_for_player"})
    lot, bought = new_values.get("lot", card.lot), new_values.get("purchase_date", card.purchase_date)
    if (lot, bought) != (card.lot, card.purchase_date):
        check_lot_date(session, lot, bought, card.id)
    _apply(session, user, card, new_values)
    if ANSWERED & new_values.keys():
        check_answers(card)
    if body.sport_for_player and new_values.get("sport"):
        same_player = select(Card).where(contains_text(body.sport_for_player, Card.description), Card.id != card.id)
        for other in session.scalars(same_player):
            _apply(session, user, other, {"sport": new_values["sport"]})
    use_one_spelling(session, user)
    session.commit()
    # Saved first: the new price stands in CARDLOT whatever eBay says.
    problems = ebay_listing.follow_price(session, request.app.state.ebay, user, [(card, price_before)])
    session.commit()
    return _with_sale(session, user, card).model_copy(update={"ebay_price_problems": problems})


# Bulk edit (issue 147): the fields a person keeps by hand, what is on the card, and Hold <-> Listed.
# Never cost, purchase date, serial or the statuses that book something (Sold, At grader, Lost / gone): those go
# through their own events.
MAX_BULK_CARDS = 2000
# Fields that have to agree with each other (#483).
ANSWERED = {"graded_answer", "numbered_answer", "grader", "grade", "cert_number", "condition", "print_run"}
# What a card is being marked as when the answer rules out this detail.
MARKED = {
    **dict.fromkeys(("grader", "grade", "cert_number"), "not graded"),
    "condition": "graded",
    "print_run": "not numbered",
}
BULK_STATUSES = (CardStatus.HOLD, CardStatus.LISTED)
NAMED_CARDS = 5


class BulkChanges(BaseModel):
    """Only the fields sent change. ``price_change_percent`` moves each card's own asking price, e.g. -10."""

    model_config = ConfigDict(str_strip_whitespace=True)

    sport: str = Field(default="", max_length=40)
    lot: str = Field(default="", max_length=120)
    listed_price_cents: int | None = Field(default=None, ge=0)
    price_change_percent: float | None = Field(default=None, ge=-90, le=500)
    listed_date: date | None = None
    assigned_to: str = Field(default="", max_length=40)
    location: str = Field(default="", max_length=60)
    status: Literal["hold", "listed"] | None = None
    # What is on the card, with the lengths of CardFacts. Not what differs on every card: print run, cert number, notes.
    player: str = Field(default="", max_length=120)
    team: str = Field(default="", max_length=60)
    year: str = Field(default="", max_length=10)
    manufacturer: str = Field(default="", max_length=40)
    set_name: str = Field(default="", max_length=80)
    insert_name: str = Field(default="", max_length=80)
    variation: str = Field(default="", max_length=80)
    card_number: str = Field(default="", max_length=20)
    graded_answer: Literal["", "Yes", "No"] = ""
    numbered_answer: Literal["", "Yes", "No"] = ""
    grader: str = Field(default="", max_length=20)
    grade: str = Field(default="", max_length=10)
    condition: str = Field(default="", max_length=30)
    is_rookie: bool = False
    is_autographed: bool = False
    is_relic: bool = False
    is_color_match: bool = False
    is_number_match: bool = False


class BulkEdit(BaseModel):
    card_ids: list[int] = Field(min_length=1, max_length=MAX_BULK_CARDS)
    changes: BulkChanges
    # What a person saw and agreed to clear, because the new graded or numbered answer rules it out (#483),
    # or because the team belongs to another sport than the new one (#484):
    # card id -> field -> its value, such as {7: {"print_run": "12/99"}}.
    clear: dict[int, dict[str, str]] = Field(default_factory=dict)


class BulkResult(BaseModel):
    """``undo``: each card's own old values, to send back to /cards/bulk/undo; ``now``: what was saved."""

    changed: int
    cards: list[CardOut]
    undo: list[dict]
    ebay_price_problems: list[str] = []  # as on CardDetailsOut


class UndoItem(BaseModel):
    id: int
    old: dict[str, object]
    now: dict[str, object]


class BulkUndo(BaseModel):
    items: list[UndoItem] = Field(min_length=1, max_length=MAX_BULK_CARDS)


def _named(cards: list[Card]) -> str:
    names = ", ".join(card.serial for card in cards[:NAMED_CARDS])
    return names + (f" and {len(cards) - NAMED_CARDS} more" if len(cards) > NAMED_CARDS else "")


def _agreed_to_clear(card: Card, values: dict[str, object], agreed: dict[str, str]) -> list[str]:
    """The details that the new answers rule out, and a team of another sport than the new one. Refuses one that the
    person didn't see: the card may have changed since they looked. A value sent along is never cleared:
    ``check_answers`` refuses it."""
    marked = MARKED
    held = {field: getattr(card, field) for field in ruled_out_by(values) if field not in values}
    if "team" not in values and is_wrong_sport(str(values.get("sport") or ""), card.team):
        held["team"], marked = card.team, MARKED | {"team": values["sport"]}
    held = {field: value for field, value in held.items() if value}
    for field, value in held.items():
        if agreed.get(field) != value:
            raise BookkeepingError(
                f"{card.serial} has {value}, so it can't be marked {marked[field]} unless you agree to clear that. It "
                "may have changed since you looked. Nothing was changed. Check again."
            )
    return list(held)


def _bulk_values(card: Card, changes: BulkChanges, agreed: dict[str, str]) -> dict[str, object]:
    values = changes.model_dump(exclude_unset=True, exclude={"price_change_percent", "status"})
    values |= dict.fromkeys(_agreed_to_clear(card, values, agreed), "")
    if changes.status is not None:
        values["status"] = CardStatus(changes.status)
    if changes.price_change_percent is not None:
        values["listed_price_cents"] = round(card.listed_price_cents * (100 + changes.price_change_percent) / 100)
    return values


def _check_bulk(session: Session, cards: list[Card], changes: BulkChanges) -> None:
    """Every check before anything changes, so it is all the cards or none of them."""
    sent = changes.model_dump(exclude_unset=True)
    if not sent:
        raise BookkeepingError("Choose at least one thing to change.")
    if "listed_price_cents" in sent and changes.price_change_percent is not None:
        raise BookkeepingError("Set a new price or move it by a percentage, not both.")
    if changes.status is not None:
        locked = [card for card in cards if card.status not in BULK_STATUSES]
        if locked:
            raise BookkeepingError(
                f"Only Hold and Listed cards can change status here. Sold, at the grader or lost: {_named(locked)}. "
                "Nothing was changed."
            )
    if changes.price_change_percent is not None:
        unpriced = [card for card in cards if card.listed_price_cents is None]
        if unpriced:
            raise BookkeepingError(
                f"These cards have no asking price to move: {_named(unpriced)}. Nothing was changed."
            )
    if "lot" in sent and changes.lot:
        dates = {card.purchase_date for card in cards if card.purchase_date is not None}
        if len(dates) > 1:
            raise BookkeepingError("Cards bought on different dates can't be in the same lot. Nothing was changed.")
        for card in cards:
            check_lot_date(session, changes.lot, card.purchase_date, card.id)


@router.patch("/cards/bulk")
def bulk_edit(body: BulkEdit, request: Request, session: DbSession, user: CurrentUser) -> BulkResult:
    """Change many cards at once: all of them or none. One audit log entry per card, as a single edit makes.
    Nothing here touches the books."""
    require(user, "edit cards", Permission.BULK_CHANGE)
    ids = list(dict.fromkeys(body.card_ids))
    cards = list(session.scalars(select(Card).where(Card.id.in_(ids))))
    missing = sorted(set(ids) - {card.id for card in cards})
    if missing:
        raise NotFound(f"No card {', '.join(str(card_id) for card_id in missing[:NAMED_CARDS])}.")
    _check_bulk(session, cards, body.changes)
    prices_before = [(card, card.listed_price_cents) for card in cards]
    changed: list[tuple[Card, dict[str, object]]] = []  # with each card's own old values
    for card in cards:
        values = _bulk_values(card, body.changes, body.clear.get(card.id, {}))
        old = {field: _plain(getattr(card, field)) for field in values}
        applied = _apply(session, user, card, values)
        if ANSWERED & values.keys():
            check_answers(card)  # the request stops here with nothing committed: all of the cards or none
        if applied:
            changed.append((card, old))
    use_one_spelling(session, user)
    # Only now: a name may just have got another spelling, and undo compares the cards with what was saved.
    undo = [
        {"id": card.id, "old": old, "now": {field: _plain(getattr(card, field)) for field in old}}
        for card, old in changed
    ]
    session.commit()
    problems = ebay_listing.follow_price(session, request.app.state.ebay, user, prices_before)
    session.commit()
    return BulkResult(
        changed=len(changed), cards=[CardOut.of(card) for card in cards], undo=undo, ebay_price_problems=problems
    )


@router.post("/cards/bulk/undo")
def bulk_undo(body: BulkUndo, request: Request, session: DbSession, user: CurrentUser) -> BulkResult:
    """Put back each card's own old values from a bulk edit. Refuses, and changes nothing, if any of those cards
    was changed since (its value is no longer what the bulk edit saved)."""
    require(user, "edit cards", Permission.BULK_CHANGE)
    allowed = set(BulkChanges.model_fields) - {"price_change_percent"} | {"cert_number", "print_run"}
    cards = {card.id: card for card in session.scalars(select(Card).where(Card.id.in_([i.id for i in body.items])))}
    moved = []
    for item in body.items:
        card = cards.get(item.id)
        if card is None or not set(item.old) <= allowed or set(item.now) != set(item.old):
            raise BookkeepingError("This undo doesn't match the bulk edit. Nothing was changed.")
        # A bulk edit only ever moves cards between Hold and Listed, so an undo can only put them back there.
        if "status" in item.old and item.old["status"] not in {status.value for status in BULK_STATUSES}:
            raise BookkeepingError("This undo doesn't match the bulk edit. Nothing was changed.")
        if any(_plain(getattr(card, field)) != value for field, value in item.now.items()):
            moved.append(card)
    if moved:
        raise BookkeepingError(f"These cards were changed since: {_named(moved)}. Nothing was undone.")
    prices_before = [(cards[item.id], cards[item.id].listed_price_cents) for item in body.items]
    changed = 0
    for item in body.items:
        card = cards[item.id]
        values = {field: _parsed(field, value) for field, value in item.old.items()}
        if values.get("status") == CardStatus.LISTED and card.status != CardStatus.LISTED:
            if ebay_ending.listing_is_over(session, card):
                values.pop("status")  # its eBay listing was ended meanwhile, so it isn't Listed any more
            else:
                back_with_us(session, [card])
        changed += _apply(session, user, card, values)
        if ANSWERED & values.keys():
            check_answers(card)  # a detail filled in since may contradict the old answer
    session.commit()
    problems = ebay_listing.follow_price(session, request.app.state.ebay, user, prices_before)
    session.commit()
    return BulkResult(
        changed=changed,
        cards=[CardOut.of(cards[item.id]) for item in body.items],
        undo=[],
        ebay_price_problems=problems,
    )


def _plain(value: object) -> object:
    """A value as JSON carries it, so undo can compare what it sent with what is stored."""
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, CardStatus):
        return value.value
    return value


def _parsed(field: str, value: object) -> object:
    if value is None:
        return None
    if field == "listed_date":
        return date.fromisoformat(str(value))
    if field == "status":
        return CardStatus(str(value))
    return value


def _apply(session: Session, user: User, card: Card, new_values: dict[str, object]) -> bool:
    """Set the fields that really change, with one audit log entry for the card."""
    changes = []
    if card.status == CardStatus.LISTED and new_values.get("status", CardStatus.LISTED) != CardStatus.LISTED:
        card_leaving(session, [card], Channel.NONE)  # taken off Listed: its eBay listing may still be up
    for field, value in new_values.items():
        old = getattr(card, field)
        if value != old:
            setattr(card, field, value)
            changes.append(f"{field}: {_shown(old)} -> {_shown(value)}")
    if changes:
        audit.log(session, user, "card.edit", "card", card.id, f"{card.serial}; " + "; ".join(changes))
    return bool(changes)


def _card(session: Session, card_id: int) -> Card:
    card = session.get(Card, card_id)
    if card is None:
        raise NotFound(f"No card {card_id}.")
    return card


def _shown(value: object) -> str:
    return "(blank)" if value in (None, "") else str(value)


@router.get("/cards/by-serial/{serial}")
def card_by_serial(serial: str, session: DbSession, _user: CurrentUser) -> CardOut:
    """Exact lookup, e.g. CL-000412. Case is ignored."""
    card = session.scalars(select(Card).where(Card.serial == serial.strip().upper())).first()
    if card is None:
        raise NotFound(f"No card with serial {serial}.")
    return CardOut.of(card)
