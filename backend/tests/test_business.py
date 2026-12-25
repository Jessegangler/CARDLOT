"""Who this CARDLOT belongs to (#428)."""

from __future__ import annotations

import io
from datetime import UTC, date, datetime

import pytest
from conftest import get_user
from PIL import Image
from sqlalchemy.orm import Session

from cardlot.db import init_db, make_engine
from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import BusinessProfile, RestoreNote
from cardlot.services import business, business_logo
from cardlot.services.cards import create_card, next_serial

DETAILS = {"legal_name": " Test  Cards LLC ", "address": "1 Test Street, Columbus, OH"}


def test_only_the_approver_saves_and_the_show_name_follows_the_legal_one(session):
    approver, partner = get_user(session, "test-approver"), get_user(session, "test-partner")
    assert business.report_name(session) == "Your business"
    with pytest.raises(PermissionDenied):
        business.save(session, partner, DETAILS)
    with pytest.raises(BookkeepingError):
        business.save(session, approver, {"legal_name": "  "})

    saved = business.save(session, approver, DETAILS)

    assert (saved.legal_name, saved.display_name) == ("Test Cards LLC", "Test Cards LLC")
    assert business.report_name(session) == "Test Cards LLC"


def test_books_from_before_keep_our_names_and_a_new_copy_starts_empty(tmp_path):
    engine = make_engine(f"sqlite:///{tmp_path / 'books.db'}")
    init_db(engine)
    with Session(engine) as session:
        assert session.get(BusinessProfile, 1) is None
    BusinessProfile.__table__.drop(engine)  # the books as an older CARDLOT left them

    init_db(engine)

    with Session(engine) as session:
        assert session.get(BusinessProfile, 1).display_name == "CARDLOT LLC"
    engine.dispose()


def test_a_logo_is_kept_small_and_only_the_approver_changes_it(session, tmp_path):
    approver, partner = get_user(session, "test-approver"), get_user(session, "test-partner")
    picture = io.BytesIO()
    Image.new("RGBA", (1200, 600)).save(picture, "PNG")
    with pytest.raises(PermissionDenied):
        business_logo.save_logo(session, partner, picture.getvalue(), tmp_path)
    with pytest.raises(BookkeepingError):
        business_logo.save_logo(session, approver, b"TEST not a picture", tmp_path)

    business_logo.save_logo(session, approver, picture.getvalue(), tmp_path)

    with Image.open(business_logo.logo_path(session, tmp_path)) as saved:
        assert saved.size == (600, 300)


def test_the_day_is_counted_on_the_business_own_clock(session):
    approver = get_user(session, "test-approver")
    late = datetime(2026, 7, 2, 5, 30, tzinfo=UTC)  # 1:30 AM Eastern, still July 1 in Arizona
    assert business.today(session, late) == date(2026, 7, 2)
    with pytest.raises(BookkeepingError):
        business.save(session, approver, DETAILS | {"time_zone": "TEST nowhere"})

    business.save(session, approver, DETAILS | {"time_zone": "arizona"})

    assert business.today(session, late) == date(2026, 7, 1)


def test_card_numbers_start_with_the_business_own_letters_until_there_are_cards(session):
    approver = get_user(session, "test-approver")
    assert next_serial(session) == "CL-000001"
    with pytest.raises(BookkeepingError):
        business.save(session, approver, DETAILS | {"serial_prefix": "A1"})

    business.save(session, approver, DETAILS | {"serial_prefix": "tc"})
    card = create_card(session, description="TEST card", cost_cents=100, purchase_date=date(2026, 7, 1))

    assert card.serial == "TC-000001"
    with pytest.raises(BookkeepingError):
        business.save(session, approver, DETAILS | {"serial_prefix": ""})
    business.save(session, approver, DETAILS | {"serial_prefix": "TC"})


def test_a_number_used_before_a_restore_is_not_used_again_under_new_letters(session):
    for floor in ("CL-000040", "AB-000007"):
        session.add(RestoreNote(backup_name="b.db", saved_first="", asked_by="Tester", serial_floor=floor))
    session.flush()
    assert next_serial(session) == "CL-000041"


def test_the_state_is_picked_from_the_list(session):
    approver = get_user(session, "test-approver")

    assert business.save(session, approver, {**DETAILS, "state": "oh"}).state == "OH"
    with pytest.raises(BookkeepingError, match="Pick a state"):
        business.save(session, approver, {**DETAILS, "state": "ZZ"})


@pytest.mark.parametrize(("legal_name", "state"), [("JLJCARDLOT LLC", "MI"), ("Test Cards LLC", "")])
def test_only_our_own_books_get_our_state_on_the_update(tmp_path, legal_name, state):
    engine = make_engine(f"sqlite:///{tmp_path / 'books.db'}")
    init_db(engine)
    with Session(engine) as session:
        session.add(BusinessProfile(id=1, legal_name=legal_name))
        session.commit()
    with engine.begin() as connection:  # as before there was a state
        connection.exec_driver_sql("ALTER TABLE business_profile DROP COLUMN state")

    init_db(engine)

    with Session(engine) as session:
        assert session.get(BusinessProfile, 1).state == state
    engine.dispose()
