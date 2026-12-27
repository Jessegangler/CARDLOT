"""What Sabo watches and what it found: /api/sabo/watches and /api/sabo/suggestions (issue 202)."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter
from pydantic import BaseModel

from ..deps import CurrentUser, DbSession
from ..models import User
from ..permissions import Permission, require
from ..services import business, features, sabo_watches

router = APIRouter(prefix="/api/sabo", tags=["sabo"])


class WatchOut(BaseModel):
    """``number`` is None for a watch with no number; ``number_words`` says what it means ("days")."""

    key: str
    job: str
    about: str
    active: bool
    number: int | None
    number_words: str
    number_min: int
    number_max: int
    bell: bool
    source: str
    link: dict[str, str]
    always_on: bool


class WatchIn(BaseModel):
    """Only what is sent changes. The service checks the number, so a refusal says which numbers are allowed."""

    active: bool | None = None
    number: int | None = None
    bell: bool | None = None


class SuggestionOut(BaseModel):
    id: int
    watch: str
    job: str
    text: str
    count: int
    first_seen_at: datetime
    link: dict[str, str]
    can_put_off: bool  # "Not now" is offered


class SuggestionsOut(BaseModel):
    """``last_checked`` is None before Sabo's first look."""

    suggestions: list[SuggestionOut]
    last_checked: datetime | None


def _watch_out(state: sabo_watches.WatchState, off: list[str]) -> WatchOut:
    watch = state.watch
    about, source = watch.words(off)
    return WatchOut(
        key=watch.key,
        job=watch.job,
        about=about,
        active=state.active,
        number=state.number,
        number_words=watch.number_words,
        number_min=watch.number_range[0],
        number_max=watch.number_range[1],
        bell=state.bell,
        source=source,
        link=sabo_watches.link_of(watch),
        always_on=watch.always_on,
    )


def _suggestions_out(session: DbSession, user: User) -> SuggestionsOut:
    found = sabo_watches.suggestions(session, user, business.today(session))
    return SuggestionsOut(
        suggestions=[
            SuggestionOut(
                id=item.finding.id,
                watch=item.watch.key,
                job=item.watch.job,
                text=item.text,
                count=item.finding.count,
                first_seen_at=item.finding.first_seen_at,
                link=sabo_watches.link_of(item.watch),
                can_put_off=sabo_watches.can_put_off(session, item.watch),
            )
            for item in found
        ],
        last_checked=sabo_watches.last_checked(session),
    )


@router.get("/watches")
def list_watches(session: DbSession, user: CurrentUser) -> list[WatchOut]:
    off = features.turned_off(session)
    return [_watch_out(state, off) for state in sabo_watches.states_for(session, user)]


@router.patch("/watches/{key}")
def change_watch(key: str, body: WatchIn, session: DbSession, user: CurrentUser) -> WatchOut:
    """Any partner; the accountant's login is read-only. Sabo looks again at once, so the box matches."""
    state = sabo_watches.change_watch(session, user, key, active=body.active, number=body.number, bell=body.bell)
    sabo_watches.run_checks(session, business.today(session))
    session.commit()
    return _watch_out(state, features.turned_off(session))


@router.get("/suggestions")
def list_suggestions(session: DbSession, user: CurrentUser) -> SuggestionsOut:
    return _suggestions_out(session, user)


@router.post("/suggestions/check")
def check_now(session: DbSession, user: CurrentUser) -> SuggestionsOut:
    """Look now instead of waiting for the hourly check. Sabo only reads, but the accountant can't start it."""
    require(user, "ask Sabo to look again", Permission.LIST_ON_EBAY)
    sabo_watches.run_checks(session, business.today(session))
    session.commit()
    return _suggestions_out(session, user)


@router.post("/suggestions/{finding_id}/not-now")
def not_now(finding_id: int, session: DbSession, user: CurrentUser) -> SuggestionsOut:
    sabo_watches.not_now(session, user, finding_id, business.today(session))
    session.commit()
    return _suggestions_out(session, user)
