"""Urgent news by email (#364): who gets it, when, and that it gives nothing away. Made-up people and a pretend mailbox."""

from datetime import UTC, datetime, timedelta

import pytest
from conftest import get_user, sign_in
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from cardlot import alert_mailing
from cardlot.errors import BookkeepingError
from cardlot.models import AlertAddress, Notification, NotificationRead, NotificationSetting, Role
from cardlot.services import alert_emails, daily_summary, notifications

START = datetime(2027, 1, 5, 12, tzinfo=UTC)
ADDRESS = "https://cards.example.com/"
URL = "/api/users/me/alert-emails"


class PretendMailer:
    def __init__(self):
        self.sent, self.is_down = [], False

    def send_or_log(self, to, subject, text, reply_to=""):
        if not self.is_down:
            self.sent.append((to, subject, text))
        return not self.is_down


@pytest.fixture
def mailer():
    return PretendMailer()


def confirmed(session, username, now=START):
    user = get_user(session, username)
    user.email = f"{username}@example.com"
    assert alert_emails.confirm(session, user, alert_emails.new_code(session, user, now), now)
    return user


@pytest.fixture
def owner(session):
    """Without quiet hours and a summary: those are in test_daily_summary.py."""
    user = confirmed(session, "test-approver")
    daily_summary.save_times(session, user, daily_summary.Times(quiet_from=0, quiet_to=0, summary=False), START)
    return user


def notice(session, kind, minutes=1, title="TEST CL-000001 sold twice for $40.00"):
    made = Notification(title=title, body="TEST buyer", screen="sabo", kind=kind)
    made.created_at = START + timedelta(minutes=minutes)
    session.add(made)
    session.commit()
    return made


def look(session, mailer, minutes):
    factory = sessionmaker(session.get_bind())
    session.commit()
    alert_mailing.send_due(factory, mailer, ADDRESS, START + timedelta(minutes=minutes))
    session.expire_all()
    return len(mailer.sent)


def test_urgent_news_goes_out_once_after_five_minutes_and_gives_nothing_away(session, owner, mailer):
    notice(session, notifications.EBAY_SOLD_TWICE)
    notice(session, notifications.BACKUP_FAILED)
    notice(session, notifications.EBAY_SOLD)  # not urgent
    assert [look(session, mailer, minutes) for minutes in (4, 7, 8, 600)] == [0, 1, 1, 1]
    ((to, subject, text),) = mailer.sent
    assert (to, subject) == ("test-approver@example.com", "CARDLOT: 2 things need you")
    assert "A card sold twice" in text and "A backup failed" in text and "https://cards.example.com\n" in text
    assert not any(secret in text for secret in ("CL-", "$", "buyer"))


def test_what_was_read_or_is_over_or_from_before_is_not_sent(session, owner, mailer):
    read = notice(session, notifications.EBAY_SOLD_TWICE)
    session.add(NotificationRead(notification_id=read.id, user_id=owner.id))
    notice(session, notifications.BANK_FEED_STOPPED)  # no feed is stopped now
    notice(session, notifications.EBAY_SOLD_TWICE, minutes=-10)  # before the address was confirmed
    session.delete(notice(session, notifications.EBAY_LISTING_NOT_ENDED))
    assert look(session, mailer, 10) == 0


def test_each_kind_can_be_switched_off_and_on(session, owner, mailer):
    alert_emails.choose(session, owner, {notifications.EBAY_SOLD_TWICE: False}, START)
    notice(session, notifications.EBAY_SOLD_TWICE)
    notice(session, notifications.EBAY_ACCOUNT_CLOSED)
    assert look(session, mailer, 10) == 1 and "sold twice" not in mailer.sent[0][2]
    alert_emails.choose(session, owner, {notifications.EBAY_SOLD_TWICE: True}, START + timedelta(minutes=20))
    assert look(session, mailer, 30) == 1  # nothing from while it was off
    notice(session, notifications.EBAY_SOLD_TWICE, minutes=40)
    assert look(session, mailer, 50) == 2
    with pytest.raises(BookkeepingError, match="no email for this kind"):
        alert_emails.choose(session, owner, {notifications.EBAY_SOLD: True}, START)


def test_an_owner_gets_no_email_about_what_they_switched_off_under_the_bell(session, owner, mailer):
    session.add(NotificationSetting(user_id=owner.id, kind=notifications.EBAY_NOT_RECEIVED, shown=False))
    notice(session, notifications.EBAY_NOT_RECEIVED)
    assert look(session, mailer, 10) == 0
    alert_emails.choose(session, owner, {notifications.EBAY_NOT_RECEIVED: True}, START)  # only the email
    assert look(session, mailer, 11) == 1


def test_who_may_not_see_it_or_cannot_sign_in_gets_nothing(session, mailer):
    helper = confirmed(session, "test-partner")
    helper.role = Role.HELPER
    assert not any(alert_emails.choices(session, helper).values())
    wanted = dict.fromkeys(alert_emails.choices(session, helper), True)
    assert notifications.BANK_FEED_STOPPED not in wanted and notifications.BACKUP_FAILED not in wanted
    alert_emails.choose(session, helper, wanted, START)
    notice(session, notifications.BACKUP_FAILED)
    assert look(session, mailer, 10) == 0
    notice(session, notifications.EBAY_SOLD_TWICE)
    helper.switched_off_at = START
    assert look(session, mailer, 10) == 0


def test_a_problem_that_lasts_is_one_email_a_day(session, owner, mailer):
    for minutes in (1, 30, 60):
        notice(session, notifications.BACKUP_FAILED, minutes=minutes)
        look(session, mailer, minutes + 6)
    assert len(mailer.sent) == 1
    notice(session, notifications.BACKUP_FAILED, minutes=24 * 60)
    assert look(session, mailer, 24 * 60 + 10) == 2


def test_at_most_twenty_a_day(session, owner, mailer):
    for number in range(25):
        notice(session, notifications.EBAY_SOLD_TWICE, minutes=10 * number + 1)
        look(session, mailer, 10 * number + 8)
    assert len(mailer.sent) == alert_emails.MOST_A_DAY


def test_a_mail_service_that_is_down_is_tried_again_and_not_for_ever(session, owner, mailer):
    notice(session, notifications.EBAY_SOLD_TWICE)
    mailer.is_down = True
    look(session, mailer, 7)
    mailer.is_down = False
    assert [look(session, mailer, 8), look(session, mailer, 13)] == [0, 1]
    notice(session, notifications.EBAY_SOLD_TWICE, minutes=20)
    mailer.is_down = True
    for minutes in range(30, 1000, 10):
        look(session, mailer, minutes)
    mailer.is_down = False
    assert look(session, mailer, 1200) == 1


def test_another_address_has_to_be_confirmed_again(session, owner, mailer):
    owner.email = "someone-else@example.com"
    notice(session, notifications.EBAY_SOLD_TWICE)
    assert look(session, mailer, 10) == 0


def test_a_code_works_once_for_an_hour_and_cannot_be_guessed(session):
    user = get_user(session, "test-approver")
    with pytest.raises(BookkeepingError, match="Save your email"):
        alert_emails.new_code(session, user, START)
    user.email = "test@example.com"
    code = alert_emails.new_code(session, user, START)
    assert code not in session.scalars(select(AlertAddress)).one().code_hash
    with pytest.raises(BookkeepingError, match="doesn't work"):
        alert_emails.confirm(session, user, code, START + timedelta(minutes=61))
    for _ in range(alert_emails.MOST_WRONG):
        assert not alert_emails.confirm(session, user, "nothing", START)
    with pytest.raises(BookkeepingError, match="doesn't work"):
        alert_emails.confirm(session, user, code, START)
    alert_emails.new_code(session, user, START)
    code = alert_emails.new_code(session, user, START)
    with pytest.raises(BookkeepingError, match="several codes"):
        alert_emails.new_code(session, user, START)
    assert alert_emails.confirm(session, user, f" {code[:3]} {code[3:]}", START)
    with pytest.raises(BookkeepingError, match="doesn't work"):
        alert_emails.confirm(session, user, code, START)


def test_the_screen_asks_for_a_code_and_saves_the_switches(client, mailer):
    headers = sign_in(client, "test-approver")
    first = client.get(URL, headers=headers).json()
    assert (first["can_send"], first["confirmed"], set(first["kinds"])) == (False, False, set(alert_emails.URGENT))
    assert client.post(f"{URL}/code", headers=headers).status_code == 400
    client.app.state.mailer = mailer
    with client.app.state.session_factory() as session:
        get_user(session, "test-approver").email = "test@example.com"
        session.commit()
    assert client.post(f"{URL}/code", headers=headers).json() == {"sent_to": "test@example.com"}
    assert client.post(f"{URL}/confirm", headers=headers, json={"code": "x"}).status_code == 400
    code = mailer.sent[0][2].split("\n\n")[1]
    assert client.post(f"{URL}/confirm", headers=headers, json={"code": code}).json()["confirmed"] is True
    off = client.put(URL, headers=headers, json={"kinds": {"backup_failed": False}}).json()["kinds"]
    assert off["backup_failed"] is False and off["ebay_sold_twice"] is True
