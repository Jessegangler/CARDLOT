"""The Performance tab: /api/performance (work plan item 7). See services/performance.py."""

from __future__ import annotations

from dataclasses import asdict
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field, field_validator

from ..deps import CurrentUser, DbSession
from ..errors import BookkeepingError
from ..models import Channel, ExpenseNoteKind, GoalMetric, GoalPeriod
from ..permissions import Permission, may
from ..services import (
    avoidable_costs,
    business,
    connections,
    goal_audience,
    goals,
    owners_money,
    performance,
    report_files,
)
from ..services.beside_profit import beside_profit
from ..services.completed_sales import completed_sales, set_sheet_channel
from ..services.lots import lot_figures
from ..services.outside_analytics import Source
from ..services.performance import PeriodLength
from ..services.report_files import FileFormat

router = APIRouter(prefix="/api/performance", tags=["performance"])


@router.get("/purchases")
def purchases_summary(
    session: DbSession,
    _user: CurrentUser,
    date_from: date,
    date_to: date,
    period: PeriodLength = PeriodLength.MONTH,
) -> list[dict]:
    """Money spent on cards and collections: ``[{period, vendor_id, vendor, channel, purchases, cards,
    cards_cents, shipping_cents, sales_tax_cents, total_cents}]``, one row per period, vendor and channel."""
    _check_range(date_from, date_to)
    return [asdict(row) for row in performance.purchases_summary(session, date_from, date_to, period)]


@router.get("/sales")
def sales_list(session: DbSession, _user: CurrentUser, date_from: date, date_to: date) -> list[dict]:
    """Every card sold and kept sold, oldest first: ``[{card_id, serial, description, sport, lot, channel, sold_date,
    price_cents, net_cents, fees_known, cost_cents, profit_cents, days_to_sell}]``. ``channel`` is
    ``unknown`` for a sale that came in with the inventory sheet, and ``net_cents`` is the price when the fees are not
    known."""
    _check_range(date_from, date_to)
    return [vars(sale) for sale in completed_sales(session, date_from, date_to)]


@router.get("/expenses")
def expenses_by_month(session: DbSession, _user: CurrentUser, date_from: date, date_to: date) -> list[dict]:
    """Booked fees and expenses: ``[{month, account_id, code, name, amount_cents}]``, one row per month and expense
    account. The cost of the cards sold is not in it."""
    _check_range(date_from, date_to)
    return [asdict(row) for row in performance.expenses_by_month(session, date_from, date_to)]


@router.get("/beside-profit")
def get_beside_profit(session: DbSession, _user: CurrentUser, year: Annotated[int, Query(ge=2000, le=9998)]) -> list:
    """What isn't in the profit, for each month of the year: ``[{month, new_cards_cents, sales_tax_cents, draws_cents,
    booked, drafts}]``."""
    return [asdict(month) for month in beside_profit(session, year)]


class WhoSees(BaseModel):
    only_own: bool


class LogHours(BaseModel):
    on: bool


class TaxRateIn(BaseModel):
    """In hundredths of a percent: 24% is 2400. None takes the estimate away."""

    rate: int | None


class HoursIn(BaseModel):
    day: date
    minutes: int


class HoursOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    day: date
    minutes: int


@router.get("/owners")
def get_owners_money(session: DbSession, user: CurrentUser, date_from: date, date_to: date) -> dict:
    """What each owner gets (#430): ``{lines, owners, drafts, nobodys_cents, paid_back_to_unknown_cents, note, only_own,
    sees_everyone, cash}``. Someone who may only see their own figures gets no other owner's."""
    return {
        **asdict(owners_money.owners_money(session, user, date_from, date_to)),
        "cash": asdict(owners_money.cash_now(session)),
    }


@router.get("/owners/pay-out")
def try_pay_out(session: DbSession, user: CurrentUser, amount_cents: int) -> dict:
    """What if that much was paid out: ``{amount_cents, owners: [[id, name, cents]], left_cents, too_much}``. It books
    nothing."""
    return asdict(owners_money.try_pay_out(session, user, amount_cents))


@router.put("/owners/who-sees")
def set_who_sees_owners(body: WhoSees, session: DbSession, user: CurrentUser) -> WhoSees:
    owners_money.set_only_own_figures(session, user, body.only_own)
    session.commit()
    return body


@router.put("/owners/log-hours")
def set_owners_log_hours(body: LogHours, session: DbSession, user: CurrentUser) -> LogHours:
    owners_money.set_logs_hours(session, user, body.on)
    session.commit()
    return body


@router.put("/owners/{owner_id}/tax-rate")
def set_tax_rate(owner_id: int, body: TaxRateIn, session: DbSession, user: CurrentUser) -> TaxRateIn:
    """For their own estimate. No other login is ever sent it."""
    owners_money.set_tax_rate(session, user, owner_id, body.rate)
    session.commit()
    return body


@router.get("/owners/{owner_id}/hours")
def list_hours(owner_id: int, session: DbSession, user: CurrentUser, date_from: date, date_to: date) -> list[HoursOut]:
    return [HoursOut.model_validate(each) for each in owners_money.hours(session, user, owner_id, date_from, date_to)]


@router.post("/owners/{owner_id}/hours", status_code=201)
def log_hours(owner_id: int, body: HoursIn, session: DbSession, user: CurrentUser) -> HoursOut:
    logged = owners_money.log_hours(session, user, owner_id, body.day, body.minutes)
    session.commit()
    return HoursOut.model_validate(logged)


@router.delete("/owners/hours/{hours_id}")
def remove_hours(hours_id: int, session: DbSession, user: CurrentUser) -> dict:
    owners_money.remove_hours(session, user, hours_id)
    session.commit()
    return {"deleted": True}


@router.get("/owners/{owner_id}/pdf")
def owner_pdf(owner_id: int, session: DbSession, user: CurrentUser, date_from: date, date_to: date) -> Response:
    """One owner's figures on one page."""
    grid = owners_money.owner_page(session, user, owner_id, date_from, date_to)
    grid.organisation = business.report_name(session)
    return Response(
        content=report_files.write(grid, FileFormat.PDF),
        media_type=report_files.MEDIA_TYPES[FileFormat.PDF],
        headers={"Content-Disposition": f'attachment; filename="owner-{date_from}-to-{date_to}.pdf"'},
    )


@router.get("/avoidable-costs")
def get_avoidable_costs(session: DbSession, _user: CurrentUser) -> dict:
    """``{costs, notes}``, over all time. costs: ``[{kind, card_id, description, on, amount_cents, price_cents,
    note}]``, where ``kind`` is lost_card or high_fees. notes, what the partners wrote: ``[{id, kind, text,
    amount_cents, about_id}]``, where ``kind`` is cost or lesson and ``about_id`` the written cost a lesson answers."""
    return {
        "costs": [asdict(cost) for cost in avoidable_costs.avoidable_costs(session)],
        "notes": [
            {
                "id": note.id,
                "kind": note.kind,
                "text": note.text,
                "amount_cents": note.amount_cents,
                "about_id": note.about_id,
            }
            for note in avoidable_costs.notes(session)
        ],
    }


class ExpenseNoteIn(BaseModel):
    kind: ExpenseNoteKind
    text: str = Field(max_length=300)
    amount_cents: int | None = Field(default=None, gt=0)
    about_id: int | None = None


@router.post("/expense-notes")
def add_expense_note(body: ExpenseNoteIn, session: DbSession, user: CurrentUser) -> dict:
    """Write down an avoidable cost or a lesson: ``{id}``."""
    note = avoidable_costs.add_note(session, user, body.kind, body.text, body.amount_cents, body.about_id)
    session.commit()
    return {"id": note.id}


@router.delete("/expense-notes/{note_id}")
def delete_expense_note(note_id: int, session: DbSession, user: CurrentUser) -> dict:
    avoidable_costs.delete_note(session, user, note_id)
    session.commit()
    return {"deleted": True}


@router.get("/data-check")
def get_data_check(session: DbSession, _user: CurrentUser) -> dict:
    """What there is to work with: ``{cards, recorded_sales, sold_without_sale, booked_expenses,
    booked_purchases}``."""
    return asdict(performance.data_check(session))


@router.get("/lots")
def get_lots(session: DbSession, _user: CurrentUser) -> list[dict]:
    """Every lot's money back against its cost. See services/lots.py for the fields."""
    return [vars(lot) for lot in lot_figures(session)]


class SheetChannel(BaseModel):
    card_ids: list[int] = Field(min_length=1)
    channel: Channel

    @field_validator("channel")
    @classmethod
    def _sells(cls, channel: Channel) -> Channel:
        if channel in (Channel.CONSIGNMENT, Channel.NONE):
            raise ValueError("Pick where the cards were sold.")
        return channel


@router.put("/sheet-channel")
def put_sheet_channel(body: SheetChannel, session: DbSession, user: CurrentUser) -> dict:
    """Say where sales from the inventory sheet happened: ``{changed}``."""
    changed = set_sheet_channel(session, user, body.card_ids, body.channel)
    session.commit()
    return {"changed": changed}


class Goals(BaseModel):
    """What to reach every month, quarter or year, in the units of ``GoalMetric``. For ``days`` and ``fee_rate`` it is
    the most it may be. null means no goal."""

    sales: int | None = Field(default=None, gt=0)
    profit: int | None = Field(default=None, gt=0)
    cards: int | None = Field(default=None, gt=0)
    days: int | None = Field(default=None, gt=0)
    gross: int | None = Field(default=None, gt=0)
    margin: int | None = Field(default=None, gt=0, le=100)
    average: int | None = Field(default=None, gt=0)
    fee_rate: int | None = Field(default=None, gt=0, le=100)


@router.get("/goals")
def get_goals(session: DbSession, user: CurrentUser, period: GoalPeriod = GoalPeriod.MONTH) -> Goals:
    """The goals for every month, quarter or year (``period``, monthly when left out). One that isn't for this person
    is null, as if there were none."""
    return Goals(**goals.goals_seen_by(session, user, period))


class GoalTargetOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    metric: GoalMetric
    starts: date
    target: int | None


@router.get("/goals/history")
def get_goal_history(
    session: DbSession, user: CurrentUser, period: GoalPeriod = GoalPeriod.MONTH
) -> list[GoalTargetOut]:
    """What each goal was from which period on (#516)."""
    return [GoalTargetOut.model_validate(row) for row in goals.targets_seen_by(session, user, period)]


class RoleToPickOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    key: str
    own_name: str | None


class GoalAudiencesOut(BaseModel):
    """``audiences``: the roles that see a goal, for each goal that isn't for everyone who may see profit."""

    roles: list[RoleToPickOut]
    audiences: dict[GoalMetric, list[str]]


class GoalAudienceIn(BaseModel):
    metric: GoalMetric
    roles: list[str] | None = Field(max_length=200)


@router.get("/goals/audiences")
def get_goal_audiences(
    session: DbSession, user: CurrentUser, period: GoalPeriod = GoalPeriod.MONTH
) -> GoalAudiencesOut:
    """Who sees each goal (#516). Empty for someone who may not change goals."""
    if not may(user, Permission.GOALS):
        return GoalAudiencesOut(roles=[], audiences={})
    return GoalAudiencesOut(
        roles=[RoleToPickOut.model_validate(each) for each in goal_audience.roles_to_pick(session)],
        audiences=goal_audience.audiences(session, period),
    )


@router.put("/goals/audiences")
def put_goal_audience(
    body: GoalAudienceIn, session: DbSession, user: CurrentUser, period: GoalPeriod = GoalPeriod.MONTH
) -> GoalAudiencesOut:
    """``roles`` null: everyone who may see profit. Empty: only who may change goals."""
    goal_audience.set_audience(session, user, period, body.metric, body.roles)
    session.commit()
    return get_goal_audiences(session, user, period)


@router.put("/goals")
def put_goals(body: Goals, session: DbSession, user: CurrentUser, period: GoalPeriod = GoalPeriod.MONTH) -> Goals:
    """Only the goals sent are changed."""
    targets = {GoalMetric(k): v for k, v in body.model_dump(exclude_unset=True).items()}
    goals.set_goals(session, user, period, targets)
    session.commit()
    return Goals(**goals.goals_for(session, period))


@router.get("/outside-analytics/{source}")
def get_outside_analytics(source: Source, request: Request, session: DbSession, _user: CurrentUser) -> dict:
    """What eBay, Whatnot or YouTube counts: ``{state, error, figures, show_title, show_date, read_at,
    passes_by_itself}``. ``state`` is not_connected, ready or error. See services/outside_analytics.py."""
    found = request.app.state.outside_analytics.figures(session, source)
    connections.keep_notice(session, source, found)
    return asdict(found)


@router.get("/listing-views")
def get_listing_views(request: Request, session: DbSession, _user: CurrentUser) -> dict:
    """eBay's views of each card listed now: ``{state, error, views, since, until, left_out}``, with the item number as
    the name in ``views`` (#395). See services/outside_analytics.py."""
    return asdict(request.app.state.outside_analytics.listing_views(session))


def _check_range(date_from: date, date_to: date) -> None:
    if date_from > date_to:
        raise BookkeepingError("The start date is after the end date.")
