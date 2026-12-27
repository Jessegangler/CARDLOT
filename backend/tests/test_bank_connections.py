"""Live bank feed (B7 A) against a stand-in for Plaid: connecting, syncing, no doubles, broken sign-ins."""

from datetime import UTC, date, datetime, timedelta

import pytest
from conftest import TEST_PASSWORD, account_id, account_ids, get_user, sign_in
from fastapi.testclient import TestClient
from sqlalchemy import select
from test_feeds import BANK, bank_file

from cardlot.api import create_app
from cardlot.config import load_settings
from cardlot.db import session_scope
from cardlot.errors import BookkeepingError, PermissionDenied
from cardlot.models import AuditLog, FeedLine, Notification, Role
from cardlot.plaid import CHANGED_WHILE_READING, CONNECTION_FAILED, SIGN_IN_REQUIRED, LinkPage, PlaidError
from cardlot.services import bank_connections, feeds
from cardlot.services.auth import create_user
from cardlot.services.chart import add_recommended_accounts
from cardlot.sign_in_keys import SESSION_INFO, SignInKeys

START = date(2026, 12, 1)
CHECKING = {"account_id": "TEST-checking", "name": "Checking", "mask": "0000", "balances": {"current": 100.1}}
SAVINGS = {"account_id": "TEST-savings", "name": "Savings", "mask": "1111", "balances": {"current": 5}}


def transaction(number, amount, day="2026-12-16", *, pending=False, text="TEST SHOP", account="TEST-checking"):
    return {
        "transaction_id": f"TEST-{number}",
        "account_id": account,
        "amount": amount,
        "date": day,
        "name": "Cleaned up name",
        "original_description": text,
        "pending": pending,
    }


class FakePlaid:
    """Answers like PlaidClient. ``pages`` holds the next answers of /transactions/sync; an error is raised."""

    environment = "sandbox"
    secret = "TEST-secret"

    def __init__(self):
        self.shared = [CHECKING]
        self.pages = []
        self.sessions = [
            {
                "finished_at": "2026-12-21T00:00:00Z",
                "results": {
                    "item_add_results": [{"public_token": "TEST-public", "institution": {"name": "Test Bank"}}]
                },
            }
        ]
        self.cursors_asked = []
        self.link_tokens_given = []
        self.removed = []
        self.bank_read_at = datetime.now(UTC)

    def will_send(self, added=(), modified=(), removed=(), more=False):
        self.pages.append(
            {
                "added": list(added),
                "modified": list(modified),
                "removed": [{"transaction_id": f"TEST-{number}"} for number in removed],
                "next_cursor": f"cursor-{len(self.cursors_asked) + len(self.pages) + 1}",
                "has_more": more,
            }
        )

    def create_link_page(self, user_id, access_token, since):
        self.link_tokens_given.append(access_token)
        return LinkPage("TEST-link", "https://bank.test/sign-in")

    def link_sessions(self, _link_token):
        return self.sessions

    def exchange_public_token(self, _public_token):
        return "TEST-access-token"

    def accounts(self, _access_token):
        return self.shared

    def bank_last_read_at(self, _access_token):
        return self.bank_read_at

    def transactions_page(self, access_token, cursor):
        assert access_token == "TEST-access-token"
        self.cursors_asked.append(cursor)
        if not self.pages:
            return {"added": [], "modified": [], "removed": [], "next_cursor": cursor, "has_more": False}
        page = self.pages.pop(0)
        if isinstance(page, PlaidError):
            raise page
        return page

    def remove_item(self, access_token):
        self.removed.append(access_token)


@pytest.fixture
def plaid():
    return FakePlaid()


@pytest.fixture
def approver(session):
    return get_user(session, "test-approver")


@pytest.fixture
def connect(session, plaid, approver):
    def finish():
        return bank_connections.finish_link(session, plaid, approver, account_id(session, BANK), "TEST-link", START)

    return finish


def amounts(session):
    return [line.amount_cents for line in feeds.unmatched_lines(session)]


def test_connecting_brings_in_settled_transactions_since_the_start_date(session, plaid, connect):
    plaid.will_send([transaction(1, 6.1), transaction(2, -41.03), transaction(3, 9, pending=True)], more=True)
    plaid.will_send([transaction(4, 7, "2026-11-30"), transaction(5, 8, account="TEST-other")])

    connection = connect()

    assert amounts(session) == [-610, 4103]  # money out is negative, as on the bank's own statement
    assert feeds.unmatched_lines(session)[0].description == "TEST SHOP"
    assert (connection.institution_name, connection.bank_account_mask) == ("Test Bank", "0000")
    summary = feeds.reconcile_summary(session, connection.account_id)
    assert summary.statement_balance_cents == 10010
    assert "TEST-access-token" not in connection.access_token_encrypted


def test_the_next_check_continues_where_the_last_one_stopped(session, plaid, connect):
    plaid.will_send([transaction(1, 6)])
    connection = connect()
    saved = connection.cursor
    plaid.will_send([transaction(1, 6), transaction(2, 6)])  # equal purchases on one day are two lines

    added = bank_connections.sync(session, plaid, connection)

    assert plaid.cursors_asked == ["", saved]
    assert [line.external_id for line in added] == ["TEST-2"]
    assert amounts(session) == [-600, -600]


def test_starts_over_when_the_bank_data_changes_between_pages(session, plaid, connect):
    plaid.will_send([transaction(1, 6)], more=True)
    plaid.pages.append(PlaidError(CHANGED_WHILE_READING, "TEST"))
    plaid.will_send([transaction(1, 6)])
    connect()
    assert plaid.cursors_asked[0] == plaid.cursors_asked[2] == ""
    assert amounts(session) == [-600]


def test_an_old_bookmark_plaid_refuses_starts_over_without_doubles(session, plaid, connect):
    plaid.will_send([transaction(1, 6)])
    connection = connect()  # then a backup from long ago is restored
    plaid.pages.append(PlaidError("INVALID_FIELD", "Plaid refused the request: cursor is not valid (INVALID_FIELD)"))
    plaid.will_send([transaction(1, 6), transaction(2, 7)])
    added = bank_connections.sync(session, plaid, connection)
    assert plaid.cursors_asked[-1] == "" and [line.external_id for line in added] == ["TEST-2"]
    assert amounts(session) == [-600, -700]


def test_a_line_from_a_statement_file_is_not_added_twice(session, plaid, approver, connect):
    data = bank_file(
        '"12/15/2026","USPS TEST","","","-$6.00","$94.00"', '"12/02/2026","USPS TEST","","","-$6.00","$1.00"'
    )
    feeds.import_bank_file(session, approver, data)
    plaid.will_send([transaction(1, 6), transaction(2, 6)])
    connect()
    # One of the two on Dec 16 is the file's Dec 15 line; the other is new, as Dec 2 is too far away.
    assert [line.external_id for line in feeds.unmatched_lines(session)] == [None, "TEST-1", "TEST-2"]


def test_a_statement_file_after_the_feed_adds_only_what_is_missing(session, plaid, approver, connect):
    plaid.will_send([transaction(1, 6)])
    connect()
    data = bank_file('"12/17/2026","USPS A","","","-$6.00","$88.00"', '"12/16/2026","USPS B","","","-$6.00","$94.00"')
    assert len(feeds.import_bank_file(session, approver, data).added) == 1
    assert len(feeds.import_bank_file(session, approver, data).added) == 0
    assert amounts(session) == [-600, -600]


def test_corrections_change_open_lines_but_never_the_books(session, plaid, approver, connect):
    plaid.will_send([transaction(1, 6), transaction(2, 7), transaction(3, 8)])
    connection = connect()
    booked = session.scalars(select(FeedLine).where(FeedLine.external_id == "TEST-3")).one()
    feeds.create_from_line(session, approver, booked, account_id(session, "5300"), "TEST")

    plaid.will_send(modified=[transaction(1, 6.5), transaction(3, 80)], removed=[2, 3])
    bank_connections.sync(session, plaid, connection)

    assert amounts(session) == [-650]
    assert booked.amount_cents == -800
    noted = set(session.scalars(select(AuditLog.action).where(AuditLog.object_id == str(booked.id))))
    assert {"feed.changed_after_reconcile", "feed.removed_after_reconcile"} <= noted


def test_an_expired_sign_in_is_kept_for_the_screen_and_fixed_by_signing_in_again(session, plaid, approver, connect):
    connection = connect()
    plaid.pages.append(PlaidError(SIGN_IN_REQUIRED, "The bank wants you to sign in again."))
    assert bank_connections.sync(session, plaid, connection) == []
    assert connection.error_code == SIGN_IN_REQUIRED
    plaid.pages.append(PlaidError(SIGN_IN_REQUIRED, "The bank wants you to sign in again."))
    bank_connections.sync(session, plaid, connection)
    assert len(session.scalars(select(Notification)).all()) == 1  # told once, not at every check

    bank_connections.start_link(session, plaid, approver, connection.account_id)
    assert plaid.link_tokens_given == ["TEST-access-token"]  # repairs this connection instead of adding one
    assert connect() is connection
    assert connection.error_code == ""


def test_waits_while_the_bank_page_is_open_and_says_when_it_was_closed(session, plaid, connect):
    plaid.sessions = []
    assert connect() is None
    plaid.sessions = [{"finished_at": "2026-12-21T00:00:00Z", "results": None}]
    with pytest.raises(BookkeepingError, match="closed before it finished"):
        connect()


def test_jesse_chooses_when_several_accounts_were_shared(session, plaid, approver, connect):
    plaid.shared = [CHECKING, SAVINGS]
    plaid.will_send([transaction(1, 6)])
    connection = connect()
    assert connection.plaid_account_id == "" and amounts(session) == []
    with pytest.raises(BookkeepingError, match="did not share"):
        bank_connections.choose_bank_account(session, plaid, approver, connection, "TEST-other")
    bank_connections.choose_bank_account(session, plaid, approver, connection, "TEST-checking")
    assert amounts(session) == [-600]


def test_the_account_number_picks_the_account_by_itself(session, plaid, connect):
    plaid.shared = [CHECKING, SAVINGS]
    connect_account = session.get(feeds.Account, account_id(session, BANK))
    connect_account.bank_account_number = "TEST-1111"
    assert connect().plaid_account_id == "TEST-savings"


def test_a_business_that_leaves_ends_every_connection_at_plaid(session, plaid, connect):
    connect()
    assert bank_connections.end_all(session, plaid) == 1
    assert plaid.removed == ["TEST-access-token"]
    assert bank_connections.end_all(session, plaid) == 0


def test_only_the_approver_connects_and_only_bank_accounts(session, plaid, approver):
    with pytest.raises(PermissionDenied):
        bank_connections.start_link(session, plaid, get_user(session, "test-partner"), account_id(session, BANK))
    with pytest.raises(BookkeepingError, match="bank accounts"):
        bank_connections.start_link(session, plaid, approver, account_id(session, "5300"))


def test_an_account_the_bank_stopped_sharing_is_reported(session, plaid, connect):
    connection = connect()
    plaid.shared = [SAVINGS]
    bank_connections.sync(session, plaid, connection)
    assert connection.error_code == bank_connections.ACCOUNT_NOT_SHARED


def test_starts_from_the_last_statement_day(session, approver):
    bank = account_id(session, BANK)
    assert bank_connections.default_start_date(session, bank) == date.today().replace(day=1)
    feeds.import_bank_file(session, approver, bank_file('"12/16/2026","TEST","","","-$1.00",""'))
    assert bank_connections.default_start_date(session, bank) == date(2026, 12, 16)


def test_a_changed_secret_changes_nothing_and_a_missing_key_is_explained(session, plaid, connect):
    connection = connect()
    plaid.secret = "TEST-another"
    bank_connections.sync(session, plaid, connection)
    assert connection.error_code == ""
    session.info[SESSION_INFO] = SignInKeys(None)  # as on another computer
    bank_connections.sync(session, plaid, connection)
    assert connection.error_code == bank_connections.UNREADABLE_TOKEN
    assert "another computer" in connection.error_message and "connect it again" in connection.error_message


def test_settings_turn_the_feed_on(monkeypatch):
    monkeypatch.delenv("PLAID_CLIENT_ID", raising=False)
    monkeypatch.setenv("PLAID_SECRET", "TEST-secret")
    monkeypatch.delenv("PLAID_ENV", raising=False)
    assert load_settings().plaid is None
    monkeypatch.setenv("PLAID_CLIENT_ID", "TEST-id")
    assert load_settings().plaid.environment == "sandbox"
    monkeypatch.setenv("PLAID_ENV", "typo")
    with pytest.raises(ValueError, match="PLAID_ENV"):
        load_settings()


@pytest.fixture
def make_client(tmp_path):
    def make(plaid):
        app = create_app(f"sqlite:///{tmp_path / 'test.db'}", plaid=plaid)
        with session_scope(app.state.session_factory) as db:
            add_recommended_accounts(db)
            create_user(db, "test-approver", TEST_PASSWORD, Role.APPROVER)
        client = TestClient(app)
        client.headers.update(sign_in(client, "test-approver"))
        return client

    return make


URL = "/api/bookkeeping/bank-connections"


def test_the_whole_flow_over_http(make_client, plaid):
    client = make_client(plaid)
    bank = account_ids(client, {})[BANK]
    assert client.get(URL).json() == {"environment": "sandbox", "connections": []}
    link = client.post(f"{URL}/link", json={"account_id": bank}).json()
    assert link["url"] == "https://bank.test/sign-in"
    plaid.will_send([transaction(1, 6)])
    finish = {"account_id": bank, "link_token": link["link_token"], "start_date": "2026-12-01"}
    connection = client.post(f"{URL}/finish", json=finish).json()["connection"]
    assert connection["institution_name"] == "Test Bank" and not connection["needs_account_choice"]
    tasks = client.get("/api/bookkeeping/dashboard").json()["reconcile_tasks"]
    task = next(task for task in tasks if task["account_id"] == bank)
    assert task["lines_to_reconcile"] == 1

    (alert,) = client.get("/api/notifications").json()
    assert (alert["title"], alert["screen"], alert["account_id"]) == ("New bank transaction: -$6.00", "reconcile", bank)
    assert "TEST SHOP" in alert["body"] and not alert["read"]
    client.post("/api/notifications/read", json={"notification_ids": [alert["id"]], "read": True})
    client.post("/api/notifications/read", json={"notification_ids": [alert["id"], 999], "read": True})
    assert client.get("/api/notifications").json()[0]["read"]
    client.post("/api/notifications/read", json={"notification_ids": [alert["id"]], "read": False})
    assert not client.get("/api/notifications").json()[0]["read"]

    assert client.post(f"{URL}/{connection['id']}/sync").status_code == 200
    assert client.delete(f"{URL}/{connection['id']}").json() == {"disconnected": True}
    assert plaid.removed == ["TEST-access-token"]
    assert client.get(URL).json()["connections"] == []
    assert len(client.get("/api/bookkeeping/feed-lines").json()) == 1  # lines already in stay


def test_without_keys_the_screen_is_told_so(make_client):
    client = make_client(None)
    assert client.get(URL).json()["environment"] == ""
    answer = client.post(f"{URL}/link", json={"account_id": 1})
    assert answer.status_code == 400 and "not set up" in answer.json()["detail"]


def warnings(session):
    return [note.title for note in session.scalars(select(Notification).order_by(Notification.id))]


def test_pretend_banks_are_left_alone_when_the_app_runs_on_real_ones(session, plaid, connect):
    connect()
    asked = len(plaid.cursors_asked)
    plaid.environment = "production"
    bank_connections.check_all(session, plaid)
    assert len(plaid.cursors_asked) == asked and warnings(session) == []


def test_a_real_bank_nobody_can_check_is_reported(session, connect):
    connect().environment = "production"
    bank_connections.check_all(session, None)  # started without the Plaid keys
    assert warnings(session) == ["The live feed from Test Bank has stopped"]


def test_a_bank_that_wants_a_new_sign_in_is_not_asked_again_but_brought_up_every_day(session, plaid, connect):
    connection = connect()
    plaid.pages.append(PlaidError(SIGN_IN_REQUIRED, "TEST"))
    bank_connections.check_all(session, plaid)
    asked = len(plaid.cursors_asked)

    bank_connections.check_all(session, plaid)
    assert len(plaid.cursors_asked) == asked
    assert warnings(session) == ["Test Bank needs you to sign in again"]

    connection.warned_at -= timedelta(days=1)
    bank_connections.check_all(session, plaid)
    assert len(warnings(session)) == 2

    connect()  # signed in again
    bank_connections.check_all(session, plaid)
    assert connection.warned_at is None and len(warnings(session)) == 2


def test_plaid_losing_the_bank_is_noticed_although_it_answers_normally(session, plaid, connect):
    connection = connect()
    plaid.bank_read_at = datetime.now(UTC) - timedelta(days=2)
    bank_connections.check_all(session, plaid)
    assert connection.error_code == bank_connections.BANK_NOT_READ
    assert warnings(session) == ["The live feed from Test Bank has stopped"]

    plaid.bank_read_at = datetime.now(UTC)
    bank_connections.check_all(session, plaid)
    assert connection.error_code == "" and connection.warned_at is None


def test_a_short_loss_of_internet_is_not_reported_but_a_long_one_is(session, plaid, connect):
    connection = connect()
    plaid.pages += [PlaidError(CONNECTION_FAILED, "TEST"), PlaidError(CONNECTION_FAILED, "TEST")]
    bank_connections.check_all(session, plaid)
    assert warnings(session) == []
    connection.last_synced_at = datetime.now(UTC) - timedelta(days=2)
    bank_connections.check_all(session, plaid)
    assert warnings(session) == ["The live feed from Test Bank has stopped"]


def test_an_answer_the_app_cannot_handle_is_reported(session, plaid, connect):
    connection = connect()
    session.commit()
    plaid.pages.append({"unexpected": "TEST"})
    bank_connections.check_all(session, plaid)
    assert connection.error_code == bank_connections.CHECK_CRASHED
    assert warnings(session) == ["The live feed from Test Bank has stopped"]


def test_an_account_nobody_chose_is_brought_up(session, plaid, connect):
    plaid.shared = [CHECKING, SAVINGS]
    connect()
    bank_connections.check_all(session, plaid)
    assert warnings(session) == ["Choose the account at Test Bank"]


def feed_that_stopped(session, plaid, connect):
    """The live feed last read the bank on Dec 16: a $6.00 line that day, and $94.00 in the account."""
    plaid.shared = [{**CHECKING, "balances": {"current": 94}}]
    plaid.will_send([transaction(1, 4, "2026-12-14"), transaction(2, 6)])
    connection = connect()
    connection.balance_date = date(2026, 12, 16)
    session.flush()
    return lambda day: feeds.bank_balance_at(session, account_id(session, BANK), date(2026, 12, day))


def test_a_statement_newer_than_the_feed_leaves_earlier_balances_alone(session, plaid, approver, connect):
    balance_on = feed_that_stopped(session, plaid, connect)
    feeds.import_bank_file(session, approver, bank_file('"12/20/2026","USPS","","","-$20.00","$74.00"'))
    assert [balance_on(day) for day in (13, 14, 15, 16, 20)] == [10400, 10000, 10000, 9400, 7400]


def test_a_line_that_came_after_the_feed_read_the_bank_that_day(session, plaid, approver, connect):
    balance_on = feed_that_stopped(session, plaid, connect)
    data = bank_file('"12/16/2026","USPS LATE","","","-$5.00","$89.00"', '"12/16/2026","USPS","","","-$6.00","$94.00"')
    assert len(feeds.import_bank_file(session, approver, data).added) == 1
    assert [balance_on(day) for day in (15, 16)] == [10000, 8900]
    assert feeds.reconcile_summary(session, account_id(session, BANK)).statement_balance_cents == 8900


def test_a_line_already_in_the_feeds_balance_is_not_counted_again(session, plaid, approver, connect):
    """The file came first: the bank's balance has its line in it, though the feed doesn't list the line yet."""
    feeds.import_bank_file(session, approver, bank_file('"12/16/2026","USPS","","","-$5.00","$89.00"'))
    balance_on = feed_that_stopped(session, plaid, connect)
    assert [balance_on(day) for day in (15, 16)] == [10500, 9400]


def test_a_statement_balance_for_the_day_asked_for_comes_first(session, plaid, approver, connect):
    balance_on = feed_that_stopped(session, plaid, connect)
    feeds.import_bank_file(session, approver, bank_file('"12/15/2026","USPS","","","-$1.00","$99.50"'))
    assert balance_on(15) == 9950
