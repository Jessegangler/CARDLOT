"""Bank feed and reconcile endpoints (flowchart B7): /api/bookkeeping/feed-lines, /rules, /accounts/:id/reconcile."""

from __future__ import annotations

from dataclasses import asdict
from datetime import date

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import joinedload, selectinload

from ..deps import CurrentUser, DbSession
from ..errors import NotFound
from ..models import FeedLine, FeedLineStatus, MatchRule, Payout, PayoutStatus
from ..services import feeds, renewal_costs
from .bookkeeping import EntryOut, entry_detail

router = APIRouter(prefix="/api/bookkeeping", tags=["bookkeeping feeds"])


class SuggestionOut(BaseModel):
    kind: str
    label: str
    entry_ids: list[int]
    rule_id: int | None
    account_id: int | None
    show_id: int | None  # kind "show": wrap up this card show first, its payments are not in the books yet
    document_id: int | None  # kind "renewal": the paper this pays for (#234). ``label`` is the entry's description


class FeedLineOut(BaseModel):
    id: int
    account_id: int
    account_name: str
    line_date: date
    description: str
    amount_cents: int
    balance_cents: int | None
    status: str
    matched_entry_ids: list[int]
    suggestion: SuggestionOut | None
    note: str
    flag: str  # why a person must look at it first; empty for most lines


class MatchIn(BaseModel):
    entry_ids: list[int]


class CreateFromLineIn(BaseModel):
    account_id: int
    description: str
    save_rule_pattern: str = ""
    contact_id: int | None = None
    document_id: int | None = None  # the renewed paper this pays for (#234): it goes with the entry as its receipt


class NoteIn(BaseModel):
    note: str = Field(max_length=2000)


class CandidateOut(BaseModel):
    entry_id: int
    entry_date: date
    reference: str
    amount_cents: int


class SplitIn(BaseModel):
    account_id: int
    amount_cents: int
    description: str


class SplitLineIn(BaseModel):
    splits: list[SplitIn]


class RuleIn(BaseModel):
    pattern: str
    account_id: int
    description: str = ""


class RuleOut(RuleIn):
    id: int
    account_code: str | None
    account_name: str


class ReconcileOut(BaseModel):
    account_id: int
    statement_balance_cents: int | None
    statement_date: str | None
    book_balance_cents: int
    difference_cents: int | None
    unmatched_lines: list[FeedLineOut]


class BooksSummaryOut(BaseModel):
    payouts_waiting: int
    feed_lines_unmatched: int


@router.get("/feed-lines")
def list_feed_lines(
    session: DbSession, user: CurrentUser, account_id: int | None = None, status: FeedLineStatus | None = None
) -> list[FeedLineOut]:
    query = (
        select(FeedLine)
        .options(joinedload(FeedLine.account), selectinload(FeedLine.matches))
        .order_by(FeedLine.line_date.desc(), FeedLine.id.desc())
    )
    if account_id is not None:
        query = query.where(FeedLine.account_id == account_id)
    if status is not None:
        query = query.where(FeedLine.status == status)
    return [_line_out(session, line, user) for line in session.scalars(query)]


@router.post("/feed-lines/{line_id}/match")
def match_line(line_id: int, body: MatchIn, session: DbSession, user: CurrentUser) -> FeedLineOut:
    """Confirm a line against booked entries (several entries = a split line). Jesse only."""
    line = feeds.match_line(session, user, _load(session, line_id), body.entry_ids)
    session.commit()
    return _line_out(session, line, user)


@router.post("/feed-lines/{line_id}/create")
def create_from_line(
    line_id: int, body: CreateFromLineIn, request: Request, session: DbSession, user: CurrentUser
) -> EntryOut:
    """No match: code the line to an account (9000 with a note if unsure). Posted and reconciled at once."""
    entry = feeds.create_from_line(
        session,
        user,
        _load(session, line_id),
        body.account_id,
        body.description,
        body.save_rule_pattern,
        body.contact_id,
    )
    if body.document_id is not None:
        paper = renewal_costs.paid_by_entry(session, user, body.document_id, entry, request.app.state.files_dir)
        paper.cost_account_id = body.account_id  # for next time
    session.commit()
    return entry_detail(entry)


@router.get("/feed-lines/{line_id}/candidates")
def match_candidates(line_id: int, session: DbSession, _user: CurrentUser) -> list[CandidateOut]:
    """Find & Match: booked entries this line could confirm, closest amount first."""
    return [CandidateOut(**asdict(c)) for c in feeds.match_candidates(session, _load(session, line_id))]


@router.put("/feed-lines/{line_id}/note")
def set_note(line_id: int, body: NoteIn, session: DbSession, user: CurrentUser) -> FeedLineOut:
    """Discuss: keep a note on a line. Anyone who can write; the accountant only reads."""
    line = feeds.set_note(session, user, _load(session, line_id), body.note)
    session.commit()
    return _line_out(session, line, user)


@router.post("/feed-lines/{line_id}/create-split")
def create_split_from_line(line_id: int, body: SplitLineIn, session: DbSession, user: CurrentUser) -> EntryOut:
    """One line across several accounts (B7 D 'EBAY C' charges). Parts must add up to the line; a negative part
    goes the other way. Posted and reconciled at once. Jesse only."""
    splits = [feeds.LineSplit(split.account_id, split.amount_cents, split.description) for split in body.splits]
    entry = feeds.create_split_from_line(session, user, _load(session, line_id), splits)
    session.commit()
    return entry_detail(entry)


@router.post("/feed-lines/approve-matched")
def approve_matched(account_id: int, session: DbSession, user: CurrentUser) -> dict[str, int]:
    """One click: confirm every line whose suggestion is an entry or payout already booked."""
    confirmed = feeds.approve_suggested_matches(session, user, account_id)
    session.commit()
    return {"confirmed": confirmed}


@router.get("/rules")
def list_rules(session: DbSession, _user: CurrentUser) -> list[RuleOut]:
    return [_rule_out(rule) for rule in session.scalars(select(MatchRule).order_by(MatchRule.pattern))]


@router.post("/rules")
def create_rule(body: RuleIn, session: DbSession, user: CurrentUser) -> RuleOut:
    rule = feeds.save_rule(session, user, body.pattern, body.account_id, body.description)
    session.commit()
    return _rule_out(rule)


@router.put("/rules/{rule_id}")
def update_rule(rule_id: int, body: RuleIn, session: DbSession, user: CurrentUser) -> RuleOut:
    rule = feeds.update_rule(session, user, rule_id, body.pattern, body.account_id, body.description)
    session.commit()
    return _rule_out(rule)


@router.delete("/rules/{rule_id}")
def delete_rule(rule_id: int, session: DbSession, user: CurrentUser) -> dict[str, bool]:
    feeds.delete_rule(session, user, rule_id)
    session.commit()
    return {"deleted": True}


@router.get("/accounts/{account_id}/reconcile")
def reconcile(account_id: int, session: DbSession, user: CurrentUser) -> ReconcileOut:
    summary = feeds.reconcile_summary(session, account_id)
    return ReconcileOut(
        account_id=account_id,
        statement_balance_cents=summary.statement_balance_cents,
        statement_date=summary.statement_date,
        book_balance_cents=summary.book_balance_cents,
        difference_cents=summary.difference_cents,
        unmatched_lines=[_line_out(session, line, user) for line in feeds.unmatched_lines(session, account_id)],
    )


@router.get("/summary")
def books_summary(session: DbSession, _user: CurrentUser) -> BooksSummaryOut:
    """Tab badges: payouts waiting for Jesse, feed lines not yet matched."""
    waiting = session.scalar(select(func.count(Payout.id)).where(Payout.status == PayoutStatus.DRAFT))
    unmatched = session.scalar(select(func.count(FeedLine.id)).where(FeedLine.status == FeedLineStatus.UNMATCHED))
    return BooksSummaryOut(payouts_waiting=waiting, feed_lines_unmatched=unmatched)


def _load(session: DbSession, line_id: int) -> FeedLine:
    line = session.get(FeedLine, line_id)
    if line is None:
        raise NotFound("This bank line isn't in CARDLOT any more. Nothing was changed. Load this page again.")
    return line


def _line_out(session: DbSession, line: FeedLine, user: CurrentUser) -> FeedLineOut:
    suggestion = feeds.suggest(session, line, user) if line.status == FeedLineStatus.UNMATCHED else None
    return FeedLineOut(
        id=line.id,
        account_id=line.account_id,
        account_name=line.account.name,
        line_date=line.line_date,
        description=line.description,
        amount_cents=line.amount_cents,
        balance_cents=line.balance_cents,
        status=line.status.value,
        matched_entry_ids=[match.entry_id for match in line.matches],
        note=line.note,
        flag=line.flag,
        suggestion=SuggestionOut(
            kind=suggestion.kind,
            label=suggestion.label,
            entry_ids=list(suggestion.entry_ids),
            rule_id=suggestion.rule_id,
            account_id=suggestion.account_id,
            show_id=suggestion.show_id,
            document_id=suggestion.document_id,
        )
        if suggestion
        else None,
    )


def _rule_out(rule: MatchRule) -> RuleOut:
    return RuleOut(
        id=rule.id,
        pattern=rule.pattern,
        account_id=rule.account_id,
        description=rule.description,
        account_code=rule.account.code,
        account_name=rule.account.name,
    )
