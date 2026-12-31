"""Upload and payout endpoints: /api/bookkeeping/uploads and /api/bookkeeping/payouts (flowchart B2, B11 A)."""

from __future__ import annotations

import json
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Form, Request, UploadFile
from pydantic import BaseModel, TypeAdapter
from sqlalchemy import select

from ..deps import CurrentUser, DbSession
from ..errors import BookkeepingError, NotFound
from ..models import FeedLine, Payout, PayoutLine, PayoutStatus, SalePileItem
from ..services import ebay_matching, ebay_payouts, payout_batch, payout_fetch, payout_reconcile, uploads
from .bookkeeping import EntryOut, entry_detail
from .events import CardOut

router = APIRouter(prefix="/api/bookkeeping", tags=["bookkeeping payouts"])


class PayoutLineOut(BaseModel):
    id: int
    row_number: int
    kind: str
    raw_type: str
    order_number: str
    item_id: str
    title: str
    custom_label: str
    description: str
    item_cents: int
    shipping_cents: int
    fees_cents: dict[str, int]
    net_cents: int
    ebay_tax_cents: int
    card: CardOut | None
    cards_sold: int
    serials: list[str]
    pile: str | None  # the low-value cards it sold by count, in words
    match_method: str | None
    net_after_fees_cents: int | None
    profit_cents: int | None
    review_reason: str


class PayoutSummaryOut(BaseModel):
    id: int
    channel: str
    payout_ref: str
    payout_date: str | None
    deposit_date: str
    net_cents: int
    status: str
    needs_review: bool


class PayoutOut(PayoutSummaryOut):
    file_name: str
    file_amount_cents: int | None
    entry_id: int | None
    cogs_entry_id: int | None
    failed_checks: list[str]
    lines: list[PayoutLineOut]


class UploadOut(BaseModel):
    file_name: str
    kind: str
    payouts: list[PayoutSummaryOut]
    feed_lines_added: int
    feed_lines_skipped: int
    summary: str


class DepositOut(BaseModel):
    id: int
    line_date: date
    description: str
    amount_cents: int


class BatchReviewOut(BaseModel):
    """One payout of a batch, before it is booked. ``entries`` is what OK would post: nothing is saved yet, so
    their ids mean nothing."""

    file_name: str
    payout_ref: str
    payout_date: date | None
    net_cents: int | None
    status: payout_batch.BatchStatus
    reason: str
    entries: list[EntryOut]
    deposits: list[DepositOut]
    deposit_id: int | None


class BatchApprovalIn(BaseModel):
    payout_ref: str
    line_id: int | None = None


class BatchResultOut(BaseModel):
    payout_ref: str
    reconciled: bool
    payout_id: int | None
    problem: str


APPROVALS = TypeAdapter(list[BatchApprovalIn])


class PickedCardIn(BaseModel):
    card_id: int
    count: int = 1


class PickedPileIn(BaseModel):
    """Low-value cards by count. No ``pile_id``: the ones in no named pile."""

    pile_id: int | None = None
    count: int


class MatchIn(BaseModel):
    """One card, or for a lot ``cards``: every card it had. Or a ``pile`` they were counted out of."""

    card_id: int | None = None
    cards: list[PickedCardIn] = []
    pile: PickedPileIn | None = None


class FetchedOut(BaseModel):
    payouts: list[PayoutSummaryOut]
    already_booked: int
    problems: list[str]


class PayoutReconcileOut(BaseModel):
    reconciled: bool
    payout: PayoutSummaryOut


@router.post("/uploads")
async def upload_files(
    files: list[UploadFile],
    request: Request,
    session: DbSession,
    user: CurrentUser,
    expected_kind: Annotated[str | None, Form()] = None,
    date_from: Annotated[date | None, Form()] = None,
    date_to: Annotated[date | None, Form()] = None,
    account_name: Annotated[str | None, Form()] = None,
) -> list[UploadOut]:
    """Drop one or many files. Every file must import cleanly or nothing from this upload is saved.

    From the Imports and exports form: ``expected_kind`` (ebay_payout, bank_statement, xero_journal_report,
    inventory_sheet) refuses any other kind of file; ``date_from`` and ``date_to`` are the dates a Journal Report
    covers; ``account_name`` is the account a statement is for."""
    if expected_kind is not None and expected_kind not in uploads.KIND_NAMES:
        raise BookkeepingError(f"Unknown kind of file: {expected_kind}.")
    covering = (date_from, date_to) if date_from and date_to else None
    results = []
    for upload in files:
        data = await upload.read()
        result = uploads.import_upload(
            session,
            user,
            data,
            upload.filename or "",
            request.app.state.files_dir,
            expected_kind,
            covering,
            account_name,
        )
        results.append(
            UploadOut(
                file_name=upload.filename or "",
                kind=result.kind,
                payouts=[_summary(p) for p in result.payouts],
                feed_lines_added=result.feed_lines_added,
                feed_lines_skipped=result.feed_lines_skipped,
                summary=result.summary,
            )
        )
    session.commit()
    return results


@router.post("/payouts/from-ebay")
def payouts_from_ebay(request: Request, session: DbSession, user: CurrentUser) -> FetchedOut:
    """Get the payouts eBay has sent that aren't booked yet (#229). Same rules as a dropped file."""
    found = payout_fetch.fetch_payouts(session, request.app.state.ebay, user, request.app.state.files_dir)
    session.commit()
    return FetchedOut(
        payouts=[_summary(p) for p in found.added], already_booked=found.already_booked, problems=found.problems
    )


@router.post("/payout-batch/review")
async def review_payout_batch(files: list[UploadFile], session: DbSession, user: CurrentUser) -> list[BatchReviewOut]:
    """Reconcile: drop several eBay payout CSVs at once. Says which deposit each payout is and what OK would book.
    Saves nothing. Jesse only."""
    rows = payout_batch.review_files(session, user, await _payout_files(files))
    return [_review_out(row) for row in rows]


@router.post("/payout-batch/approve")
async def approve_payout_batch(
    files: list[UploadFile],
    approved: Annotated[str, Form()],
    request: Request,
    session: DbSession,
    user: CurrentUser,
) -> list[BatchResultOut]:
    """The same files again, with ``approved``: a JSON list of ``{payout_ref, line_id}`` from the review."""
    try:
        choices = APPROVALS.validate_json(approved)
    except ValueError as problem:
        raise BookkeepingError("The list of approved payouts could not be read.") from problem
    results = payout_batch.approve_payouts(
        session,
        user,
        await _payout_files(files),
        [payout_batch.ApprovedPayout(**choice.model_dump()) for choice in choices],
        request.app.state.files_dir,
    )
    session.commit()
    return [
        BatchResultOut(
            payout_ref=result.payout_ref,
            reconciled=result.reconciled,
            payout_id=result.payout.id if result.payout else None,
            problem=result.problem,
        )
        for result in results
    ]


async def _payout_files(files: list[UploadFile]) -> list[payout_batch.PayoutFile]:
    return [payout_batch.PayoutFile(file.filename or "", await file.read()) for file in files]


def _review_out(row: payout_batch.ReviewedPayout) -> BatchReviewOut:
    return BatchReviewOut(
        file_name=row.file_name,
        payout_ref=row.payout_ref,
        payout_date=row.payout.payout_date if row.payout else None,
        net_cents=row.payout.net_cents if row.payout else None,
        status=row.status,
        reason=row.reason,
        entries=[entry_detail(entry) for entry in row.entries],
        deposits=[
            DepositOut(
                id=line.id, line_date=line.line_date, description=line.description, amount_cents=line.amount_cents
            )
            for line in row.deposits
        ],
        deposit_id=row.deposit.id if row.deposit else None,
    )


@router.post("/feed-lines/{line_id}/payout-file")
async def reconcile_with_payout_file(
    line_id: int, file: UploadFile, request: Request, session: DbSession, user: CurrentUser
) -> PayoutReconcileOut:
    """Sabo in Reconcile: the eBay payout CSV for this bank line. Imported, booked and matched to the line when
    the payout is clean; otherwise it waits in Payouts for review (``reconciled`` false). Jesse only."""
    line = session.get(FeedLine, line_id)
    if line is None:
        raise NotFound("This bank line isn't in CARDLOT any more. Nothing was changed. Load this page again.")
    result = payout_reconcile.reconcile_with_payout_file(
        session, user, line, await file.read(), file.filename or "", request.app.state.files_dir
    )
    session.commit()
    return PayoutReconcileOut(reconciled=result.reconciled, payout=_summary(result.payout))


@router.get("/payouts")
def list_payouts(session: DbSession, _user: CurrentUser, status: PayoutStatus | None = None) -> list[PayoutSummaryOut]:
    query = select(Payout).order_by(Payout.deposit_date.desc(), Payout.id.desc())
    if status is not None:
        query = query.where(Payout.status == status)
    return [_summary(payout) for payout in session.scalars(query)]


@router.get("/payouts/{payout_id}")
def get_payout(payout_id: int, session: DbSession, _user: CurrentUser) -> PayoutOut:
    return _detail(session, _load(session, payout_id))


@router.get("/payouts/{payout_id}/lines/{line_id}/suggestions")
def line_suggestions(payout_id: int, line_id: int, session: DbSession, _user: CurrentUser) -> list[CardOut]:
    """Title suggestions for an unmatched order line. Jesse confirms; the app never guesses."""
    line = session.get(PayoutLine, line_id)
    if line is None or line.payout_id != payout_id:
        raise NotFound("This line isn't on the payout any more. Nothing was changed. Load this page again.")
    return [CardOut.of(card) for card in ebay_payouts.title_suggestions(session, line)]


@router.post("/payouts/{payout_id}/lines/{line_id}/match")
def match_line(payout_id: int, line_id: int, body: MatchIn, session: DbSession, user: CurrentUser) -> PayoutOut:
    payout = _load(session, payout_id)
    if body.card_id is not None:
        ebay_payouts.match_line(session, user, payout, line_id, body.card_id)
    elif body.pile is not None:
        ebay_payouts.match_line_to_pile(
            session, user, payout, line_id, ebay_matching.FromPile(**body.pile.model_dump())
        )
    else:
        picked = [ebay_payouts.PickedCard(each.card_id, each.count) for each in body.cards]
        ebay_payouts.match_line_to_cards(session, user, payout, line_id, picked)
    session.commit()
    return _detail(session, payout)


@router.post("/payouts/{payout_id}/approve")
def approve(payout_id: int, session: DbSession, user: CurrentUser) -> PayoutOut:
    """Posts the payout entry and the COGS entry together. Jesse only."""
    payout = ebay_payouts.approve_payout(session, user, _load(session, payout_id))
    session.commit()
    return _detail(session, payout)


def _load(session: DbSession, payout_id: int) -> Payout:
    payout = session.get(Payout, payout_id)
    if payout is None:
        raise NotFound("This payout isn't in CARDLOT any more. Nothing was changed. Load this page again.")
    return payout


def _summary(payout: Payout) -> PayoutSummaryOut:
    return PayoutSummaryOut(
        id=payout.id,
        channel=payout.channel.value,
        payout_ref=payout.payout_ref,
        payout_date=payout.payout_date.isoformat() if payout.payout_date else None,
        deposit_date=payout.deposit_date.isoformat(),
        net_cents=payout.net_cents,
        status=payout.status.value,
        needs_review=bool(payout.failed_checks) or any(line.review_reason for line in payout.lines),
    )


def _detail(session: DbSession, payout: Payout) -> PayoutOut:
    lines = []
    for line in payout.lines:
        cards = ebay_payouts.sold_items(session, line)
        pile = session.get(SalePileItem, line.pile_item_id) if line.pile_item_id else None
        items = [*cards, pile] if pile else cards
        nets = [item.net_after_fees_cents for item in items]
        net_after_fees = sum(nets) if nets and None not in nets else None
        lines.append(
            PayoutLineOut(
                id=line.id,
                row_number=line.row_number,
                kind=line.kind,
                raw_type=line.raw_type,
                order_number=line.order_number,
                item_id=line.item_id,
                title=line.title,
                custom_label=line.custom_label,
                description=line.description,
                item_cents=line.item_cents,
                shipping_cents=line.shipping_cents,
                fees_cents=json.loads(line.fees_json),
                net_cents=line.net_cents,
                ebay_tax_cents=line.ebay_tax_cents,
                card=CardOut.of(line.card) if line.card else None,
                cards_sold=pile.count if pile else len(cards),
                serials=list(dict.fromkeys(item.card.serial for item in cards)),
                pile=f"{pile.count:,} x {pile.description}" if pile else None,
                match_method=line.match_method.value if line.match_method else None,
                net_after_fees_cents=net_after_fees,
                profit_cents=net_after_fees - sum(item.cost_cents for item in items)
                if net_after_fees is not None
                else None,
                review_reason=line.review_reason,
            )
        )
    return PayoutOut(
        **_summary(payout).model_dump(),
        file_name=payout.file_name,
        file_amount_cents=payout.file_amount_cents,
        entry_id=payout.entry_id,
        cogs_entry_id=payout.cogs_entry_id,
        failed_checks=[check for check in payout.failed_checks.split("\n") if check],
        lines=lines,
    )
