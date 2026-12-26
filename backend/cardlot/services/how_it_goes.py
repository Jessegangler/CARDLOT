"""What a business tells whoever keeps CARDLOT running for it (#445): whether it works, and nothing about its trade. No
amounts, no names, and not how many cards or sales there are."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Account, AuditLog, BankConnection, Card, User, as_utc
from . import backups, ebay_health, support

OWNER, CHART, FIRST_CARD = "the owner signs in", "a chart of accounts", "a first card"


@dataclass(frozen=True)
class HowItGoes:
    last_used_at: datetime | None  # when a person last saved something
    backed_up_at: datetime | None
    broken_connections: list[str]
    still_to_set_up: list[str]
    support_until: datetime | None  # the owner let support in


def look(session: Session, backups_dir: Path | None) -> HowItGoes:
    last_used = session.scalar(select(func.max(AuditLog.at)).where(AuditLog.user_id.is_not(None)))
    newest = backups.newest_good(backups_dir) if backups_dir else None
    return HowItGoes(
        last_used_at=as_utc(last_used) if last_used else None,
        backed_up_at=newest.made_at if newest else None,
        broken_connections=_broken(session),
        still_to_set_up=_still_to_set_up(session),
        support_until=support.until(session),
    )


def _broken(session: Session) -> list[str]:
    bank = session.scalar(select(BankConnection.id).where(BankConnection.error_code != "").limit(1))
    ebay = ebay_health.problem_now(session)
    # Its kind only: the title and the reason can name a card.
    return [*(["bank"] if bank is not None else []), *([f"eBay ({ebay.kind})"] if ebay else [])]


def _still_to_set_up(session: Session) -> list[str]:
    there = {
        OWNER: select(User.id).where(User.desk_key.is_not(None)),
        CHART: select(Account.id),
        FIRST_CARD: select(Card.id),
    }
    return [step for step, query in there.items() if session.scalar(query.limit(1)) is None]
