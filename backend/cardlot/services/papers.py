"""The papers customers agree to, such as the terms and the privacy policy (#448), and who agreed to which version.

Each version is a file of its own, ``papers/<paper>/<the day it counts from>.md``, and stays there, so what someone
agreed to can always be read. **A new version is only a new file.** One with a later day is announced until that day.
Say what is different in a line that starts with "What changed:" under its title.

A version with the line DRAFT can be read, and nobody is asked to agree to it.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import PaperAgreement, User
from ..permissions import Permission, may, require
from . import business

FOLDER = Path(__file__).resolve().parents[1] / "papers"
# In the order they are listed, and whether the owner is asked to read and agree. Only those are announced when they
# change, so a paper that promises that has to be True.
PAPERS = {
    "terms": True,
    "privacy": True,
    "data-processing": True,
    "acceptable-use": True,
    "refunds": True,
    "helpers": True,
    "not-advice": False,
    "security": False,
}
DRAFT = "DRAFT, not reviewed by a lawyer"
WHAT_CHANGED = "What changed:"


@dataclass(frozen=True)
class Paper:
    """``text`` is Markdown without the title. ``counts_from`` is also the version's name."""

    key: str
    title: str
    counts_from: date
    is_draft: bool
    what_changed: str
    text: str


def versions(key: str, folder: Path = FOLDER) -> list[Paper]:
    """Every version of a paper, the oldest first."""
    if key not in PAPERS:
        raise NotFound("There is no such paper.")
    return [_read(key, path) for path in sorted((folder / key).glob("*.md"))]


def _read(key: str, path: Path) -> Paper:
    title, _, rest = path.read_text(encoding="utf-8").partition("\n")
    changed = re.search(rf"^{WHAT_CHANGED} *(.+)$\n*", rest, re.MULTILINE)
    return Paper(
        key=key,
        title=title.removeprefix("# ").strip(),
        counts_from=date.fromisoformat(path.stem),
        is_draft=DRAFT in rest,
        what_changed=changed[1] if changed else "",
        text=(rest.replace(changed[0], "", 1) if changed else rest).strip(),
    )


def current(key: str, today: date, folder: Path = FOLDER) -> Paper:
    """The one that counts today. Before the first one counts, that first one."""
    found = versions(key, folder)
    return next((paper for paper in reversed(found) if paper.counts_from <= today), found[0])


def announced(key: str, today: date, folder: Path = FOLDER) -> Paper | None:
    """The next version, while it doesn't count yet."""
    return next((paper for paper in versions(key, folder) if paper.counts_from > today), None)


def to_agree(session: Session, user: User, folder: Path = FOLDER) -> list[Paper]:
    """What this person should be asked: only someone who may agree for the business, and not twice. A version that was
    announced can be agreed to early, once the one that counts now is agreed to."""
    if not may(user, Permission.ACCOUNT):
        return []
    today = business.today(session)
    agreed = {(row.paper, row.version) for row in session.scalars(select(PaperAgreement))}
    found = []
    for key, needs_agreement in PAPERS.items():
        if not needs_agreement:
            continue
        now, later = current(key, today, folder), announced(key, today, folder)
        open_ones = [
            paper for paper in (now, later) if paper and not paper.is_draft and (key, paper.counts_from) not in agreed
        ]
        found += open_ones[:1]
    return found


def agree(session: Session, user: User, seen: Mapping[str, date], folder: Path = FOLDER) -> None:
    """``seen`` is the version of each paper that was on the screen. A newer one put in meanwhile isn't agreed to."""
    require(user, "agree for the business", Permission.ACCOUNT)
    asked = {paper.key: paper for paper in to_agree(session, user, folder)}
    if not seen or any(key not in asked or asked[key].counts_from != version for key, version in seen.items()):
        raise BookkeepingError("These papers changed meanwhile. Open CARDLOT again and look once more.")
    for key, version in seen.items():
        session.add(PaperAgreement(paper=key, version=version, user_id=user.id, username=user.username))
        audit.log(session, user, "paper.agree", "paper", key, f"{asked[key].title}, version of {version}")


def agreements(session: Session) -> list[PaperAgreement]:
    """The newest first."""
    return list(session.scalars(select(PaperAgreement).order_by(PaperAgreement.id.desc())))
