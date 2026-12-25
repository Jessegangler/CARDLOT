"""Half-typed sales, buys and trades of a running card show, kept on the server (#233).

A phone hotspot drops, a tablet runs out of battery: what was typed is still there, and any device can go on with it.
Nothing here touches the books, the cards or the cash box.
"""

from __future__ import annotations

import enum
import json
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..errors import BookkeepingError
from ..models import CardShow, CardShowBuy, CardShowDraft, CardShowSale, User
from ..permissions import Permission, require

MAX_CONTENT_CHARS = 200_000  # hundreds of cards in one sale


class DraftKind(enum.StrEnum):
    SALE = "sale"
    BUY = "buy"
    TRADE = "trade"


def save(
    session: Session,
    user: User | None,
    show: CardShow,
    *,
    client_id: str,
    kind: DraftKind,
    content: dict[str, Any],
    device_id: str,
    device: str,
    take_over: bool,
) -> None:
    """Keep what is typed. Once another device took a draft over, the first one can't save over it any more."""
    require(user, "save an unfinished sale", Permission.SELL)
    text = json.dumps(content)
    if len(text) > MAX_CONTENT_CHARS:
        raise BookkeepingError("This is too much for one entry. Split it in two.")
    if _is_booked(session, client_id):
        return  # Typed just before it was sold, but it arrived later.
    draft = session.scalars(select(CardShowDraft).where(CardShowDraft.client_id == client_id)).first()
    if draft is None:
        draft = CardShowDraft(client_id=client_id)
        show.drafts.append(draft)
    elif draft.show_id != show.id:
        raise BookkeepingError("This unfinished entry belongs to another show.")
    elif draft.device_id != device_id and not take_over:
        raise BookkeepingError(f"Someone went on with this one on another device ({draft.device}).")
    draft.kind, draft.content = kind.value, text
    draft.device_id, draft.device, draft.user = device_id, device.strip(), user
    session.flush()


def drop(session: Session, user: User | None, show: CardShow, client_id: str, device_id: str) -> None:
    """Its boxes were emptied. Nothing happens to one that another device took over."""
    require(user, "delete an unfinished sale", Permission.SELL)
    ours = CardShowDraft.show_id == show.id, CardShowDraft.device_id == device_id
    session.execute(delete(CardShowDraft).where(CardShowDraft.client_id == client_id, *ours))


def booked(session: Session, show: CardShow, client_id: str) -> None:
    """The sale, buy or trade is in the books, so it isn't unfinished any more."""
    session.execute(delete(CardShowDraft).where(CardShowDraft.client_id == client_id))
    session.expire(show, ["drafts"])


def _is_booked(session: Session, client_id: str) -> bool:
    return any(
        session.scalars(select(table.id).where(table.client_id == client_id)).first() is not None
        for table in (CardShowSale, CardShowBuy)
    )
