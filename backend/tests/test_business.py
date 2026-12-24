"""Who this CARDLOT belongs to (#428)."""

from __future__ import annotations

import io

import pytest
from conftest import get_user
from PIL import Image
from sqlalchemy.orm import Session

from cardlot.db import init_db, make_engine
from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import BusinessProfile
from cardlot.services import business, business_logo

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
