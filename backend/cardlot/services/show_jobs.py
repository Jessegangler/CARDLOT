"""The jobs Sabo suggests for every card show (#517). Set up under Settings › My business."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import ShowJob, User, utcnow
from ..permissions import Permission, require
from . import features

# What a new shop starts with: the job, and how many days after the show it is due.
FIRST_JOBS = [
    ("Print and check the run sheet", 0),
    ("Get the cash box ready", 0),
    ("Ship what's been sold before leaving", 0),
    ("Deposit the show's cash", 1),
    ("Check the drive is in the mileage log", 1),
]
# Those of them that are about a part a business may turn off.
FIRST_NEEDS = {"Check the drive is in the mileage log": "mileage"}


@dataclass
class JobInput:
    job: str
    owner: str
    due_after: int
    id: int | None = None  # None: a new one
    needs: str = ""  # a part of the business, or "" for none


def jobs(session: Session) -> list[ShowJob]:
    """In the order they are due."""
    listed = select(ShowJob).where(ShowJob.removed_at.is_(None))
    return list(session.scalars(listed.order_by(ShowJob.due_after, ShowJob.id)))


def save(session: Session, user: User | None, wanted: Sequence[JobInput]) -> list[ShowJob]:
    """Make the list ``wanted``. A job left out is taken away; to-dos made from it stay as they are."""
    require(user, "change the show jobs", Permission.BUSINESS)
    names = [" ".join(each.job.split()) for each in wanted]
    if not all(names):
        raise BookkeepingError("Say what every job is, or remove it.")
    if len({name.casefold() for name in names}) < len(names):
        raise BookkeepingError("Two jobs have the same name.")
    if any(each.needs and each.needs not in features.FEATURES for each in wanted):
        raise BookkeepingError("CARDLOT has no such part to turn on or off.")
    known = {each.id: each for each in jobs(session)}
    kept = set()
    for name, each in zip(names, wanted, strict=True):
        row = ShowJob() if each.id is None else known.get(each.id)
        if row is None or each.id in kept:
            raise NotFound("The list was changed by someone else. Open this page again.")
        row.job, row.owner, row.due_after, row.needs = name, each.owner.strip(), each.due_after, each.needs
        session.add(row)
        kept.add(each.id)
    for job_id, row in known.items():
        if job_id not in kept:
            row.removed_at = utcnow()
    session.flush()
    saved = jobs(session)
    said = "; ".join(f"{each.job} ({each.owner or 'nobody yet'}, day {each.due_after:+d})" for each in saved)
    audit.log(session, user, "show_job.save", "show_job", 0, said or "none")
    return saved
