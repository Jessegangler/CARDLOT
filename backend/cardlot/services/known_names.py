"""The vendors and buyers used before, for the suggestions under the forms' name boxes.

The purchase, trade, expense and sale screens send the name inside the entry's reference ("Purchase from Pastime"),
because they have no contact picker yet, so names are read back out of the references as well as from the contacts.
"""

from __future__ import annotations

import enum
from collections import defaultdict
from dataclasses import dataclass

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Contact, ContactKind, JournalEntry


class NameKind(enum.StrEnum):
    """Which box is asking. A trade-in store counts as a vendor."""

    VENDOR = "vendor"
    BUYER = "buyer"


PURCHASE_FROM = "Purchase from "
# What the frontend's forms put before the name (NewPurchaseModal, TradeModal, expenseApi.ts, saleApi.ts).
REFERENCE_PREFIXES = {
    NameKind.VENDOR: (PURCHASE_FROM, "Trade at ", "Expense: "),
    NameKind.BUYER: ("Direct sale to ", "Cash sale to "),
}
# Reconcile adds a contact without asking what kind it is, so "other" can be either.
CONTACT_KINDS = {
    NameKind.VENDOR: (ContactKind.VENDOR, ContactKind.OTHER),
    NameKind.BUYER: (ContactKind.BUYER, ContactKind.OTHER),
}


# Stands where the name of a person we deleted was (services/person_data.py). Never suggested.
DELETED_NAME = "deleted customer"


@dataclass(frozen=True)
class KnownName:
    name: str
    times_used: int


def matching_names(session: Session, kind: NameKind, text: str, limit: int) -> list[KnownName]:
    """The names that contain ``text``, ignoring case: a match at the start of the name first, then at the start of a
    word, then inside one; then the name used most. A name spelled in different cases is one name."""
    wanted = text.strip().casefold()
    if not wanted:
        return []
    spellings: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    for name, times in _contacts(session, kind) + _names_in_references(session, kind):
        if wanted in name.casefold() and name.casefold() != DELETED_NAME:
            spellings[name.casefold()][name] += times
    names = [
        KnownName(
            name=max(times_by_spelling, key=times_by_spelling.__getitem__), times_used=sum(times_by_spelling.values())
        )
        for times_by_spelling in spellings.values()
    ]
    names.sort(key=lambda known: (_match_rank(wanted, known.name), -known.times_used, known.name.casefold()))
    return names[:limit]


def _contacts(session: Session, kind: NameKind) -> list[tuple[str, int]]:
    names = session.scalars(select(Contact.name).where(Contact.kind.in_(CONTACT_KINDS[kind])))
    return [(name.strip(), 0) for name in names]


def _names_in_references(session: Session, kind: NameKind) -> list[tuple[str, int]]:
    found = []
    for prefix in REFERENCE_PREFIXES[kind]:
        reference = JournalEntry.reference
        uses = select(reference, func.count()).where(reference.startswith(prefix)).group_by(reference)
        found += [(text.removeprefix(prefix).strip(), times) for text, times in session.execute(uses)]
    return found


def _match_rank(wanted: str, name: str) -> int:
    """The same order as match_rank in services/text_search.py, for names that are not in a column of their own."""
    lower = name.casefold()
    if lower.startswith(wanted):
        return 0
    return 1 if f" {wanted}" in lower else 2
