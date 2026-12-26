"""Chart of accounts endpoints, matching Xero's Chart of accounts screen (flowchart B9 B).

GET  /api/bookkeeping/accounts                 every account with its YTD and whether it can be deleted
GET  /api/bookkeeping/accounts/options         account types and tax rates for the forms
GET  /api/bookkeeping/accounts/posting-rule-check   accounts the posting rules need that the chart lacks
GET  /api/bookkeeping/accounts/uses            what CARDLOT books, and the account of this chart each goes to
PUT  /api/bookkeeping/accounts/uses            {accounts: {"1290": account id, or null for a new one}}
POST /api/bookkeeping/accounts/recommended     {posting_rule_accounts_only}  fill from the recommended chart
POST /api/bookkeeping/accounts                 Add account (or Add bank account: type "Bank", code optional)
PUT  /api/bookkeeping/accounts/:id             edit one account
POST /api/bookkeeping/accounts/archive         {account_ids}       ticked rows, Archive button
POST /api/bookkeeping/accounts/restore         {account_ids}       Archived tab, Restore button
POST /api/bookkeeping/accounts/delete          {account_ids}       Delete button (only accounts nothing points to)
POST /api/bookkeeping/accounts/tax-rate        {account_ids, tax_rate}   Change tax rate button
GET  /api/bookkeeping/accounts/export          CSV in Xero's columns, plus YTD
GET  /api/bookkeeping/accounts/import-template blank CSV with Xero's columns
POST /api/bookkeeping/accounts/import?apply=   multipart `file`; without apply it only says what would change
GET  /api/bookkeeping/accounts/pdf             the chart as a PDF to print

Changes are the approver's only (checked in services/chart_admin.py).
"""

from __future__ import annotations

from fastapi import APIRouter, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy.orm import object_session

from ..deps import CurrentUser, DbSession
from ..models import Account, AccountKind
from ..services import accounts as acct
from ..services import business, chart_admin, chart_files, chart_matching
from ..services.chart import KIND_BY_XERO_TYPE, TAX_EXEMPT

router = APIRouter(prefix="/api/bookkeeping/accounts", tags=["chart of accounts"])

CSV_MEDIA_TYPE = "text/csv"
PDF_MEDIA_TYPE = "application/pdf"


class AccountOut(BaseModel):
    id: int
    code: str | None
    books_as: str  # our own code for what is booked here, whatever code this chart gives it
    name: str
    kind: str
    xero_type: str
    description: str
    tax_rate: str
    bank_account_number: str
    is_bank: bool
    is_credit_card: bool
    active: bool
    ytd_cents: int
    # False when entries, statement lines or bank rules point to it, or the posting rules use it.
    can_delete: bool
    # True when the posting rules book to it: it can't be archived, and its code and name can't change.
    used_by_posting_rules: bool
    # True for the account the business banks in.
    business_bank: bool = False


class AccountIn(BaseModel):
    name: str
    xero_type: str
    code: str | None = None
    description: str = ""
    tax_rate: str = TAX_EXEMPT
    bank_account_number: str = ""


class AccountIdsIn(BaseModel):
    account_ids: list[int]


class TaxRateIn(AccountIdsIn):
    tax_rate: str


class OptionsOut(BaseModel):
    account_types: list[str]
    kind_by_type: dict[str, AccountKind]
    tax_rates: list[str]


class RecommendedIn(BaseModel):
    posting_rule_accounts_only: bool = False


class PostingRuleCheckOut(BaseModel):
    missing: list[str]


class UseOut(BaseModel):
    """One thing CARDLOT books, and which account of this chart it goes to."""

    code: str
    name: str
    kind: str
    account_id: int | None
    suggested_account_id: int | None
    is_fixed: bool


class MatchIn(BaseModel):
    accounts: dict[str, int | None]  # our code -> their account; null makes a new one


class ImportOut(BaseModel):
    added: list[str]
    updated: list[str]
    unchanged: int
    problems: list[str]
    applied: bool


@router.get("")
def list_accounts(session: DbSession, _user: CurrentUser) -> list[AccountOut]:
    ytd = chart_admin.ytd_by_account(session, business.today(session))
    in_use = chart_admin.accounts_with_activity(session)
    return [_out(account, ytd, in_use) for account in chart_admin.ordered_accounts(session)]


@router.get("/options")
def options(session: DbSession, _user: CurrentUser) -> OptionsOut:
    return OptionsOut(
        account_types=list(chart_admin.ACCOUNT_TYPES),
        kind_by_type=KIND_BY_XERO_TYPE,
        tax_rates=chart_admin.tax_rates(session),
    )


@router.get("/posting-rule-check")
def posting_rule_check(session: DbSession, _user: CurrentUser) -> PostingRuleCheckOut:
    return PostingRuleCheckOut(missing=chart_admin.missing_posting_rule_accounts(session))


@router.get("/uses")
def account_uses(session: DbSession, _user: CurrentUser) -> list[UseOut]:
    return [_use_out(use) for use in chart_matching.uses(session)]


@router.put("/uses")
def match_accounts(body: MatchIn, session: DbSession, user: CurrentUser) -> list[UseOut]:
    uses = chart_matching.match(session, user, body.accounts)
    session.commit()
    return [_use_out(use) for use in uses]


@router.post("/recommended")
def add_recommended(body: RecommendedIn, session: DbSession, user: CurrentUser) -> dict[str, list[str]]:
    """A new install's chart is empty: this fills it, or adds only what the posting rules need."""
    added = chart_admin.add_recommended(session, user, body.posting_rule_accounts_only)
    session.commit()
    return {"added": [chart_admin.account_label(account) for account in added]}


@router.post("")
def create_account(body: AccountIn, session: DbSession, user: CurrentUser) -> AccountOut:
    account = chart_admin.create_account(session, user, chart_admin.AccountInput(**body.model_dump()))
    session.commit()
    return _out_one(session, account)


@router.put("/{account_id}")
def update_account(account_id: int, body: AccountIn, session: DbSession, user: CurrentUser) -> AccountOut:
    account = chart_admin.update_account(session, user, account_id, chart_admin.AccountInput(**body.model_dump()))
    session.commit()
    return _out_one(session, account)


@router.post("/archive")
def archive(body: AccountIdsIn, session: DbSession, user: CurrentUser) -> dict[str, int]:
    changed = chart_admin.archive_accounts(session, user, body.account_ids)
    session.commit()
    return {"archived": len(changed)}


@router.post("/restore")
def restore(body: AccountIdsIn, session: DbSession, user: CurrentUser) -> dict[str, int]:
    changed = chart_admin.restore_accounts(session, user, body.account_ids)
    session.commit()
    return {"restored": len(changed)}


@router.post("/delete")
def delete(body: AccountIdsIn, session: DbSession, user: CurrentUser) -> dict[str, int]:
    deleted = chart_admin.delete_accounts(session, user, body.account_ids)
    session.commit()
    return {"deleted": deleted}


@router.post("/tax-rate")
def change_tax_rate(body: TaxRateIn, session: DbSession, user: CurrentUser) -> dict[str, int]:
    changed = chart_admin.set_tax_rate(session, user, body.account_ids, body.tax_rate)
    session.commit()
    return {"changed": len(changed)}


@router.get("/export", response_class=Response)
def export(session: DbSession, _user: CurrentUser) -> Response:
    return _download(chart_files.export_csv(session, business.today(session)), CSV_MEDIA_TYPE, "chart-of-accounts.csv")


@router.get("/import-template", response_class=Response)
def import_template(_user: CurrentUser) -> Response:
    return _download(chart_files.import_template(), CSV_MEDIA_TYPE, "chart-of-accounts-template.csv")


@router.post("/import")
async def import_chart(file: UploadFile, session: DbSession, user: CurrentUser, apply: bool = False) -> ImportOut:
    """Without ``apply``: what the file would add and update, and any problem rows. With it: do the import."""
    result = chart_files.import_chart(session, user, await file.read(), apply)
    if result.applied:
        session.commit()
    return ImportOut(**result.__dict__)


@router.get("/pdf", response_class=Response)
def chart_pdf(session: DbSession, _user: CurrentUser) -> Response:
    content = chart_files.chart_pdf(session, business.report_name(session), business.today(session))
    return _download(content, PDF_MEDIA_TYPE, "chart-of-accounts.pdf")


def _out_one(session: DbSession, account: Account) -> AccountOut:
    ytd = chart_admin.ytd_by_account(session, business.today(session))
    return _out(account, ytd, chart_admin.accounts_with_activity(session))


def _out(account: Account, ytd: dict[int, int], in_use: set[int]) -> AccountOut:
    used_by_rules = chart_admin.is_used_by_posting_rules(account)
    return AccountOut(
        id=account.id,
        code=account.code,
        books_as=account.books_as,
        name=account.name,
        kind=account.kind.value,
        xero_type=account.xero_type,
        description=account.description,
        tax_rate=account.tax_rate,
        bank_account_number=account.bank_account_number,
        is_bank=account.is_bank,
        is_credit_card=account.is_credit_card,
        active=account.active,
        ytd_cents=ytd.get(account.id, 0),
        can_delete=not used_by_rules and account.id not in in_use,
        used_by_posting_rules=used_by_rules,
        business_bank=account.id == acct.find_account_id(object_session(account), acct.BUSINESS_BANK),
    )


def _download(content: str | bytes, media_type: str, file_name: str) -> Response:
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{file_name}"'},
    )


def _use_out(use: chart_matching.Use) -> UseOut:
    return UseOut(
        code=use.code,
        name=use.name,
        kind=use.kind.value,
        account_id=use.account.id if use.account else None,
        suggested_account_id=use.suggested.id if use.suggested else None,
        is_fixed=use.is_fixed,
    )
