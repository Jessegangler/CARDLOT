"""What fits the way a business files its federal income taxes (#514): its forms, and what its accountant asks for.

CARDLOT asks how the business already files and never works it out: two one-owner LLCs can file differently. It files
nothing, runs no payroll and makes no tax choice. Without a clear answer there are no forms here, only what to ask."""

from __future__ import annotations

from dataclasses import dataclass, replace

from sqlalchemy.orm import Session

from . import business, owners


@dataclass(frozen=True)
class Filing:
    """``treatment``, ``forms`` and ``checklist`` are empty while ``review`` says what to ask first."""

    title: str
    forms: str = ""
    checklist: tuple[str, ...] = ()
    review: str = ""
    treatment: str = ""  # of business.TAX_TREATMENTS


NEEDS_REVIEW = "How the business files needs a look"
PAYROLL = "Pay for an owner's work goes through payroll. CARDLOT runs none, so bring the payroll reports."
FILINGS = {
    business.OWNERS_RETURN: Filing(
        "Filed on the owner's own tax return",
        "Schedule C with the owner's Form 1040, and Schedule SE for self-employment tax.",
        (
            "What the owner took out is a draw: not an expense and not pay, so it doesn't lower the profit.",
            "Costs the owner paid with their own money are in the books.",
        ),
    ),
    business.PARTNERSHIP: Filing(
        "Filed as a partnership",
        "Form 1065, with a Schedule K-1 for each partner.",
        (
            "The shares are the ones in the partnership's agreement.",
            "A fixed amount promised to a partner for work (a guaranteed payment) is told apart from draws.",
        ),
    ),
    "s_corporation": Filing(
        "Filed as an S corporation",
        "Form 1120-S, with a Schedule K-1 for each shareholder.",
        (
            "The letter in which the IRS accepted the S corporation choice (Form 2553) is at hand.",
            PAYROLL,
            "Every owner who works in the business was paid a reasonable wage before other money was taken out.",
            "What the books call draws is looked at one by one: pay, a payment out of profit, or a loan.",
        ),
    ),
    "c_corporation": Filing(
        "Filed as a C corporation",
        "Form 1120. The corporation pays tax on its own profit.",
        (
            PAYROLL,
            "What the books call draws is looked at one by one: pay, a dividend (Form 1099-DIV), or a loan.",
        ),
    ),
}
# Answers that can't both be right.
NEVER_TOGETHER = {
    ("individual", business.PARTNERSHIP),
    ("individual", "s_corporation"),
    ("individual", "c_corporation"),
    ("partnership", business.OWNERS_RETURN),
    ("corporation", business.OWNERS_RETURN),
    ("corporation", business.PARTNERSHIP),
}


def filing(session: Session, year: int) -> Filing:
    """What fits business year ``year``, or what needs a review before anything can."""
    first, last = business.year_bounds(session, year)
    ways = business.treatments_between(session, first, last)
    if why := _review(session, year, ways):
        return Filing(NEEDS_REVIEW, review=why)
    return replace(FILINGS[ways[0]], treatment=ways[0])


def _review(session: Session, year: int, ways: list[str]) -> str:
    if len(ways) > 1:
        return f"How the business files its taxes changed during {year}: ask your accountant how to divide the year."
    if ways[0] not in FILINGS:
        return "Say in Settings › My business how the business files its taxes first. Not sure? Ask your accountant."
    if (business.profile(session).legal_structure, ways[0]) in NEVER_TOGETHER:
        return (
            "What the business is and how it files its taxes don't go together in Settings › My business: ask your "
            "accountant which one is right."
        )
    parts = owners.parts(session, *business.year_bounds(session, year))
    counts = {len(part.shares) for part in parts if part.shares}
    if ways[0] == business.OWNERS_RETURN and max(counts, default=0) > 1:
        return "More than one owner, but not filed as a partnership: ask your accountant how to split the profit."
    if ways[0] == business.PARTNERSHIP and counts == {1}:
        return "A partnership has at least two owners, but one is listed: ask your accountant how the business files."
    return ""
