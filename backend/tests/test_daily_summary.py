"""The daily summary by email and the quiet hours (#364). START is 7 AM Eastern on January 5."""

from datetime import timedelta

import pytest
from conftest import get_user
from test_alert_emails import START, confirmed, look, mailer, notice  # noqa: F401 (fixture)

from cardlot.errors import BookkeepingError
from cardlot.models import NotificationRead, Role
from cardlot.services import alert_emails, daily_summary, notifications
from cardlot.services.daily_summary import Times

HOUR, DAY = 60, 24 * 60
NO_QUIET = {"quiet_from": 0, "quiet_to": 0}


@pytest.fixture
def owner(session):
    return confirmed(session, "test-approver")


def subjects(mailer):  # noqa: F811
    return [subject for _, subject, _ in mailer.sent]


def test_the_summary_counts_what_is_not_read_yet_once_a_day(session, owner, mailer):  # noqa: F811
    look(session, mailer, 1)
    for kind in (notifications.EBAY_SOLD, notifications.EBAY_SOLD, notifications.BANK_LINES):
        notice(session, kind, minutes=2)
    read = notice(session, notifications.BANK_LINES, minutes=3)
    session.add(NotificationRead(notification_id=read.id, user_id=owner.id))
    notifications.save_settings(session, owner, {notifications.ACHIEVEMENTS: False})
    notice(session, notifications.ACHIEVEMENTS, minutes=3)
    assert [look(session, mailer, minutes) for minutes in (50, HOUR, HOUR + 1, DAY, DAY + HOUR)] == [0, 1, 1, 1, 1]
    ((_, subject, text),) = mailer.sent
    assert subject == "CARDLOT: 3 new things to read"
    assert "- 1 x New bank transactions to match\n- 2 x A card sold on eBay\n\n" in text
    assert "CL-" not in text and "$" not in text


def test_what_went_out_right_away_is_not_in_the_summary(session, owner, mailer):  # noqa: F811
    look(session, mailer, 0)
    notice(session, notifications.EBAY_SOLD_TWICE, minutes=1)
    assert look(session, mailer, 10) == 1
    assert look(session, mailer, HOUR) == 1


def test_a_summary_that_could_not_be_sent_comes_later(session, owner, mailer):  # noqa: F811
    look(session, mailer, 0)
    notice(session, notifications.EBAY_SOLD, minutes=1)
    mailer.is_down = True
    look(session, mailer, HOUR)
    mailer.is_down = False
    assert [look(session, mailer, HOUR + 1), look(session, mailer, 2 * HOUR)] == [0, 1]


def test_a_mail_service_that_keeps_failing_is_not_asked_all_day(session, owner, mailer, monkeypatch):  # noqa: F811
    look(session, mailer, 0)
    notice(session, notifications.EBAY_SOLD, minutes=1)
    tries = []
    monkeypatch.setattr(mailer, "send_or_log", lambda *mail: tries.append(mail))  # None: not sent
    for minutes in range(0, 2 * DAY, 10):
        look(session, mailer, minutes)
    assert len(tries) == 2 * 4


def test_what_waited_for_the_night_is_not_in_the_summary_of_the_same_minute(session, owner, mailer):  # noqa: F811
    notice(session, notifications.BACKUP_FAILED, minutes=15 * HOUR)
    for minutes in (0, HOUR, 15 * HOUR + 10, DAY + HOUR, DAY + HOUR + 1):
        look(session, mailer, minutes)
    assert subjects(mailer) == ["CARDLOT: A backup failed"]


def test_at_night_only_a_card_that_sold_twice_comes_through(session, owner, mailer):  # noqa: F811
    at_night = 15 * HOUR  # 10 PM
    notice(session, notifications.BACKUP_FAILED, minutes=at_night)
    notice(session, notifications.EBAY_SOLD_TWICE, minutes=at_night)
    look(session, mailer, at_night + 10)
    assert subjects(mailer) == ["CARDLOT: A card sold twice"]
    look(session, mailer, DAY + HOUR)
    assert subjects(mailer)[1:] == ["CARDLOT: A backup failed"]


def test_everyone_picks_their_own_hours(session, owner, mailer):  # noqa: F811
    daily_summary.save_times(session, owner, Times(summary=False, **NO_QUIET), START)
    notice(session, notifications.EBAY_SOLD)
    notice(session, notifications.BACKUP_FAILED, minutes=15 * HOUR)
    look(session, mailer, 15 * HOUR + 10)
    assert subjects(mailer) == ["CARDLOT: A backup failed"]
    later = START + timedelta(hours=16)
    daily_summary.save_times(session, owner, Times(summary=True, summary_at=9, **NO_QUIET), later)
    assert look(session, mailer, 16 * HOUR + 1) == 1  # nothing from while it was off
    notice(session, notifications.EBAY_SOLD, minutes=17 * HOUR)
    assert [look(session, mailer, DAY + HOUR), look(session, mailer, DAY + 2 * HOUR)] == [1, 2]
    with pytest.raises(BookkeepingError, match="Pick hours"):
        daily_summary.save_times(session, owner, Times(summary_at=24), START)


def test_it_starts_on_for_owners_only_and_follows_what_they_may_see(session, mailer):  # noqa: F811
    helper = get_user(session, "test-accountant")
    helper.role = Role.HELPER
    confirmed(session, "test-accountant")
    assert not daily_summary.times(session, helper).summary
    daily_summary.save_times(session, helper, Times(), START)
    notice(session, notifications.BANK_LINES)
    assert look(session, mailer, HOUR) == 0
    assert not alert_emails.is_owner(session, helper)
