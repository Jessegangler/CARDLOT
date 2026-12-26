"""The kinds of expense (#586): /api/bookkeeping/expense-kinds. Everyone reads them; only the approver changes them."""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from ..deps import CurrentUser, DbSession
from ..models import Account, ExpenseKind
from ..services import expense_kinds
from ..services.chart_admin import account_label

router = APIRouter(prefix="/api/bookkeeping/expense-kinds", tags=["bookkeeping"])

LONGEST_NAME = ExpenseKind.name.type.length


class KindIn(BaseModel):
    name: str = Field(max_length=LONGEST_NAME)
    account_code: str


class KindChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, max_length=LONGEST_NAME)
    account_code: str | None = None
    hidden: bool | None = None


class KindOut(BaseModel):
    """``account`` is its code and name, or the code alone while the chart doesn't have it."""

    key: str
    name: str
    account_code: str
    account: str
    hidden: bool


class AccountChoiceOut(BaseModel):
    code: str
    label: str


def _out(session: DbSession, kinds: list[ExpenseKind]) -> list[KindOut]:
    codes = {kind.account_code for kind in kinds}
    accounts = session.scalars(select(Account).where(Account.books_as.in_(codes)))
    labels = {account.books_as: account_label(account) for account in accounts}
    return [
        KindOut(
            key=kind.key,
            name=kind.name,
            account_code=kind.account_code,
            account=labels.get(kind.account_code, kind.account_code),
            hidden=kind.hidden_at is not None,
        )
        for kind in kinds
    ]


@router.get("")
def list_kinds(session: DbSession, _user: CurrentUser) -> list[KindOut]:
    return _out(session, expense_kinds.kinds(session))


@router.get("/accounts")
def account_choices(session: DbSession, _user: CurrentUser) -> list[AccountChoiceOut]:
    """The accounts a kind may go to."""
    return [
        AccountChoiceOut(code=account.books_as, label=account_label(account))
        for account in expense_kinds.pickable_accounts(session)
    ]


@router.post("", status_code=201)
def add_kind(body: KindIn, session: DbSession, user: CurrentUser) -> KindOut:
    kind = expense_kinds.add(session, user, body.name, body.account_code)
    session.commit()
    return _out(session, [kind])[0]


@router.patch("/{key}")
def change_kind(key: str, body: KindChange, session: DbSession, user: CurrentUser) -> KindOut:
    kind = expense_kinds.change(session, user, key, body.name, body.account_code, body.hidden)
    session.commit()
    return _out(session, [kind])[0]
