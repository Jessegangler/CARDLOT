"""CARDLOT's own key for the saved eBay and bank sign-ins, and the day's eBay calls after a restart (#584)."""

import logging
import zipfile
from datetime import UTC, date, datetime, timedelta

import pytest
from conftest import BANK, account_id

from cardlot import manage
from cardlot.api import create_app
from cardlot.config import REPO_DIR, Settings, load_settings
from cardlot.db import session_scope
from cardlot.ebay import EbayClient, EbayError
from cardlot.ebay_limits import CALLS_FILE, CallLimits
from cardlot.models import BankConnection, EbayConnection
from cardlot.plaid import PlaidClient, PlaidError
from cardlot.services import backup_zip, bank_connections, ebay_account, token_cipher
from cardlot.services.backups import BackupPlan
from cardlot.services.chart import add_recommended_accounts
from cardlot.sign_in_keys import KEY_FILE, KeyFileProblem, SignInKeys, keys_of

TRAFFIC = "/sell/analytics/v1/traffic_report"
NOON = datetime(2026, 12, 22, 20, 0, tzinfo=UTC)  # in California


@pytest.fixture
def key_dir(tmp_path):
    return tmp_path / "key"


@pytest.fixture
def start(tmp_path, key_dir):
    """Starts CARDLOT on the same books, with these secrets of eBay and Plaid, and gives its session factory."""

    def start_with(secret, keys_in=key_dir):
        data = tmp_path / "data"
        data.mkdir(exist_ok=True)
        ebay = EbayClient("TEST-id", secret, "TEST-name", "sandbox")
        plaid = PlaidClient("TEST-id", secret, "sandbox")
        app = create_app(f"sqlite:///{data / 'cardlot.db'}", data / "files", ebay=ebay, plaid=plaid, key_dir=keys_in)
        return app.state

    return start_with


def save_the_old_way(state, secret):
    """Both sign-ins, locked with the service's own secret as before #584."""
    with session_scope(state.session_factory) as session:
        add_recommended_accounts(session)
        ebay_token = token_cipher.encrypt(ebay_account.TOKEN_KEY_PURPOSE, secret, "TEST-refresh")
        bank_token = token_cipher.encrypt(bank_connections.TOKEN_KEY_PURPOSE, secret, "TEST-access")
        session.add(EbayConnection(environment="sandbox", refresh_token_encrypted=ebay_token))
        session.add(
            BankConnection(
                account_id=account_id(session, BANK),
                environment="sandbox",
                institution_name="Test Bank",
                access_token_encrypted=bank_token,
                start_date=date(2026, 12, 1),
            )
        )


def opened(state):
    with session_scope(state.session_factory) as session:
        bank = session.query(BankConnection).one()
        return ebay_account.refresh_token(session, state.ebay), bank_connections._access_token(state.plaid, bank)


BOTH = ("TEST-refresh", "TEST-access")


def test_old_sign_ins_move_over_and_a_changed_secret_then_breaks_nothing(start, key_dir):
    state = start("TEST-secret")
    assert not key_dir.exists()  # made only when there is something to lock
    save_the_old_way(state, "TEST-secret")
    assert opened(state) == BOTH  # also before the move
    start("TEST-secret")
    assert opened(start("TEST-changed")) == BOTH


def test_a_new_key_locks_what_is_saved_and_the_old_one_still_opens_the_rest(start, key_dir, tmp_path):
    save_the_old_way(start("TEST-secret"), "TEST-secret")
    state = start("TEST-secret")
    [old] = SignInKeys(key_dir).all()
    manage.make_new_sign_in_key(Settings(data_dir=tmp_path / "data", db_url="", key_dir=key_dir))
    new, kept = SignInKeys(key_dir).all()
    assert kept == old != new
    assert opened(state) == BOTH  # still locked with the old one
    state = start("TEST-secret")
    (key_dir / KEY_FILE).write_text(new)
    assert opened(state) == BOTH


def test_on_another_computer_it_asks_to_connect_again(start, key_dir, tmp_path):
    save_the_old_way(start("TEST-secret"), "TEST-secret")
    start("TEST-secret")
    state = start("TEST-secret", keys_in=tmp_path / "another")
    with session_scope(state.session_factory) as session:
        with pytest.raises(EbayError, match="another computer.*Connect eBay again"):
            ebay_account.refresh_token(session, state.ebay)
        with pytest.raises(PlaidError, match="another computer"):
            bank_connections._access_token(state.plaid, session.query(BankConnection).one())
    assert opened(start("TEST-secret")) == BOTH  # and nothing was lost for the first one


def test_the_key_is_not_in_the_data_folder_a_backup_or_the_log(start, key_dir, tmp_path, caplog):
    caplog.set_level(logging.DEBUG)
    save_the_old_way(start("TEST-secret"), "TEST-secret")
    start("TEST-secret")
    data = tmp_path / "data"
    [key] = SignInKeys(key_dir).all()
    plan = BackupPlan(f"sqlite:///{data / 'cardlot.db'}", data / "files", data / "backups")
    with zipfile.ZipFile(backup_zip.make_zip(plan).path) as backup:
        contents = [backup.read(name) for name in backup.namelist()]
    contents += [file.read_bytes() for file in data.rglob("*") if file.is_file()]
    assert contents and not any(key.encode() in content for content in contents)
    assert key not in caplog.text


def test_a_key_file_that_cannot_be_read_is_never_replaced(start, key_dir):
    save_the_old_way(start("TEST-secret"), "TEST-secret")
    (key_dir / KEY_FILE).mkdir(parents=True)  # nobody can read a folder as a file, also not root
    state = start("TEST-secret")  # it opens all the same
    with session_scope(state.session_factory) as session:
        with pytest.raises(KeyFileProblem):
            keys_of(session).newest()
        with pytest.raises(EbayError, match="can't read its key"):
            ebay_account.refresh_token(session, state.ebay)
    assert (key_dir / KEY_FILE).is_dir()


@pytest.mark.parametrize("inside", ["repo", "data", "backups"])
def test_the_key_folder_must_be_somewhere_else(tmp_path, monkeypatch, inside):
    monkeypatch.setenv("CARDLOT_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("CARDLOT_BACKUP_DIR", str(tmp_path / "backups"))
    folder = {"repo": REPO_DIR, "data": tmp_path / "data", "backups": tmp_path / "backups"}[inside]
    monkeypatch.setenv("CARDLOT_KEY_DIR", str(folder / "key"))
    with pytest.raises(ValueError, match="CARDLOT_KEY_DIR"):
        load_settings()


# The day's eBay calls


def limits_at(moment, folder):
    limits = CallLimits(now=lambda: moment)
    limits.keep_in(folder)
    return limits


def test_the_count_goes_on_after_a_restart_and_a_new_day_starts_at_zero(tmp_path):
    before = limits_at(NOON, tmp_path)
    assert [before.before_call(TRAFFIC) for _ in range(70)] == [None] * 70
    after = limits_at(NOON + timedelta(hours=1), tmp_path)
    assert after.used_today(TRAFFIC) == 70
    assert sum(after.before_call(TRAFFIC) is None for _ in range(30)) == 5
    # Midnight on eBay's clock, in California: 8 hours behind UTC.
    assert limits_at(datetime(2026, 12, 23, 7, 59, tzinfo=UTC), tmp_path).used_today(TRAFFIC) == 75
    assert limits_at(datetime(2026, 12, 23, 8, 0, tzinfo=UTC), tmp_path).used_today(TRAFFIC) == 0


def test_a_restart_does_not_end_the_wait_ebay_asked_for(tmp_path):
    limits_at(NOON, tmp_path).slow_down(TRAFFIC, "7200")
    assert "slow down" in limits_at(NOON + timedelta(hours=1), tmp_path).before_call(TRAFFIC)
    assert limits_at(NOON + timedelta(hours=3), tmp_path).before_call(TRAFFIC) is None


def test_a_damaged_count_does_not_stop_cardlot(tmp_path):
    (tmp_path / CALLS_FILE).write_text("[]")
    assert limits_at(NOON, tmp_path).before_call(TRAFFIC) is None
    assert limits_at(NOON, tmp_path).used_today(TRAFFIC) == 1


def test_the_running_app_keeps_the_count_in_its_data_folder(start):
    start("TEST-secret").ebay.limits.before_call(TRAFFIC)
    assert start("TEST-secret").ebay.limits.used_today(TRAFFIC) == 1
