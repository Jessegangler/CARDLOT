"""Saying a card isn't graded or numbered, and not letting it hold those details anyway (#483)."""

from datetime import date

import pytest
from conftest import get_user

from cardlot.errors import BookkeepingError
from cardlot.services.cards import create_card


def _new(session, **details):
    return create_card(
        session, description="TEST card", cost_cents=100, purchase_date=date(2026, 7, 1), details=details
    )


def test_a_card_cannot_hold_what_its_answers_rule_out(session):
    get_user(session, "test-approver")
    kept = _new(session, graded_answer="No", numbered_answer="No", condition="Mint", card_number="220")
    assert kept.card_number == "220"
    assert _new(session, graded_answer="Yes", grader="PSA", grade="10").grade == "10"
    with pytest.raises(BookkeepingError, match="not graded"):
        _new(session, graded_answer="No", grade="10")
    with pytest.raises(BookkeepingError, match="marked graded"):
        _new(session, graded_answer="Yes", condition="Mint")
    with pytest.raises(BookkeepingError, match="not numbered"):
        _new(session, numbered_answer="No", print_run="12/99")
