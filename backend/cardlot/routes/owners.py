"""/api/business/owners: who owns the business, for the lists of names everywhere and Settings › My business (#429)."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..deps import CurrentUser, DbSession
from ..services import business, first_start, owner_accounts, owners

router = APIRouter(prefix="/api/business/owners", tags=["business"])


class OwnerOut(BaseModel):
    id: int
    key: str  # what purchases, drives and partner money are sent with
    name: str
    user_id: int | None
    username: str  # their login's; "" without one
    capital_account: str  # as the chart has it, such as "3100 Capital Account - Ann"
    draws_account: str
    now: bool  # False for who left, or comes later


class OwnerEdit(BaseModel):
    name: str = Field(max_length=60)
    user_id: int | None = None


class ShareIn(BaseModel):
    """``share`` is out of ``whole`` in ``SharesOut``. ``owner_id`` or, for somebody new, ``name``."""

    owner_id: int | None = None
    name: str = Field(default="", max_length=60)
    share: int


class ChangeIn(BaseModel):
    from_day: date | None = None  # None: since the start of the business
    shares: list[ShareIn] = Field(max_length=50)


class ShareOut(BaseModel):
    owner_id: int
    share: int
    words: str  # "40%" or "1/3"


class ChangeOut(BaseModel):
    from_day: date | None
    shares: list[ShareOut]


class SharesOut(BaseModel):
    whole: int
    closed_through: date | None  # shares up to this day can't change any more
    changes: list[ChangeOut]


def _day_in(day: date | None) -> date:
    return day or owners.SINCE_THE_START


def _shares(session: DbSession) -> SharesOut:
    return SharesOut(
        whole=owners.WHOLE,
        closed_through=business.closed_through(session),
        changes=[
            ChangeOut(
                from_day=None if change.from_day == owners.SINCE_THE_START else change.from_day,
                shares=[
                    ShareOut(owner_id=owner_id, share=share, words=owners.share_words(share))
                    for owner_id, share in change.shares.items()
                ],
            )
            for change in owners.changes(session)
        ],
    )


@router.get("")
def list_owners(session: DbSession, _user: CurrentUser) -> list[OwnerOut]:
    """Everyone who owns part of the business, or did, or will."""
    now = owners.shares_on(session, business.today(session))
    ever = {owner_id for change in owners.changes(session) for owner_id in change.shares}
    return [
        OwnerOut(
            id=owner.id,
            key=owner.key,
            name=owner.name,
            user_id=owner.user_id,
            username=owner.user.username if owner.user else "",
            capital_account=owner_accounts.capital_label(session, owner),
            draws_account=owner_accounts.draws_label(session, owner),
            now=owner.id in now,
        )
        for owner in owner_accounts.all_owners(session)
        if owner.id in ever
    ]


@router.get("/shares")
def list_shares(session: DbSession, _user: CurrentUser) -> SharesOut:
    return _shares(session)


@router.put("/shares")
def save_shares(body: ChangeIn, session: DbSession, user: CurrentUser) -> SharesOut:
    new = [owners.NewShare(each.share, each.owner_id, each.name) for each in body.shares]
    owners.save_change(session, user, _day_in(body.from_day), new)
    first_start.forget_wrong_names(session)
    session.commit()
    return _shares(session)


@router.delete("/shares")
def remove_shares(session: DbSession, user: CurrentUser, from_day: date | None = None) -> SharesOut:
    owners.remove_change(session, user, _day_in(from_day))
    session.commit()
    return _shares(session)


@router.put("/{owner_id}")
def edit_owner(owner_id: int, body: OwnerEdit, session: DbSession, user: CurrentUser) -> list[OwnerOut]:
    owners.edit_owner(session, user, owner_id, body.name, body.user_id)
    session.commit()
    return list_owners(session, user)
