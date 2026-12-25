""" "Today" is the business's own day, whatever clock the server has (#81)."""

from datetime import UTC, date, datetime

from cardlot.models import BusinessProfile
from cardlot.services import business
from cardlot.services.bank_connections import default_start_date


def test_in_the_evening_it_is_still_the_business_day(session, monkeypatch):
    monkeypatch.setattr(business, "utcnow", lambda: datetime(2026, 3, 1, 7, 0, tzinfo=UTC))
    assert default_start_date(session, account_id=0) == date(2026, 3, 1)  # 2 AM on the East Coast

    session.merge(BusinessProfile(**{**vars_of(business.profile(session)), "time_zone": "pacific"}))
    session.flush()
    assert default_start_date(session, account_id=0) == date(2026, 2, 1)  # and 11 PM the day before out west


def vars_of(profile):
    return {column.key: getattr(profile, column.key) for column in BusinessProfile.__table__.columns}
