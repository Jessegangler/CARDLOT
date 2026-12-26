"""See CARDLOT as someone else (#583): POST /api/users/{id}/see-as, and DELETE /api/auth/see-as to go back."""

from __future__ import annotations

from fastapi import APIRouter

from ..deps import CurrentUser, DbSession, PersonSignedIn, SeeAsSession
from ..services import see_as

router = APIRouter(prefix="/api", tags=["roles"])


@router.post("/users/{user_id}/see-as")
def start(user_id: int, session: DbSession, user: CurrentUser, token: SeeAsSession) -> dict[str, int]:
    """From the next request on, this session gets what that person gets, and can't save anything."""
    person = see_as.start(session, user, token, user_id)
    session.commit()
    return {"seeing_as": person.id}


@router.delete("/auth/see-as")
def stop(session: DbSession, _user: PersonSignedIn, token: SeeAsSession) -> dict[str, bool]:
    """Also works when they may not see it as that person any more, so nobody gets stuck. ``stopped``: they were
    looking as someone."""
    stopped = see_as.stop(session, token)
    session.commit()
    return {"stopped": stopped}
