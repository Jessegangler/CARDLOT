"""What the Connections page says about each outside service (#440). "Connected" only once CARDLOT really reached it."""

from __future__ import annotations

import enum
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime

from sqlalchemy import ColumnElement, func, select
from sqlalchemy.orm import Session

from ..ebay import EbayClient
from ..models import Account, BankConnection, Channel, FeedLine, Payout, as_utc
from ..plaid import PlaidClient
from . import accounts as acct
from . import ebay_account, ebay_health, notifications
from .outside_analytics import OutsideAnalytics, Source, SourceFigures
from .outside_analytics import State as FiguresState

# Of what ebay_health can say, these are about the connection. The rest is about one listing, payouts or notices.
EBAY_IS_BROKEN = (
    ebay_health.SIGN_IN,
    ebay_health.KEYS,
    ebay_health.PERMISSION,
    ebay_health.NO_ANSWER,
    ebay_health.REFUSED,
)

REMIND_AFTER_DAYS = 30

BELL_NAMES = {Source.WHATNOT: "Whatnot", Source.YOUTUBE: "YouTube"}


class State(enum.StrEnum):
    NOT_CONNECTED = "not_connected"
    NOT_CHECKED = "not_checked"  # it has its key, but hasn't been asked for anything since CARDLOT started
    CONNECTED = "connected"
    BROKEN = "broken"
    BY_FILE = "by_file"  # the bank: nothing to sign in to, because they bring in its files (#463)


@dataclass(frozen=True)
class Connection:
    """``problem`` says what went wrong and what to do. ``checked_at`` is when CARDLOT last reached the service, or
    last tried when it's broken."""

    state: State
    problem: str = ""
    checked_at: datetime | None = None


NOT_CONNECTED = Connection(State.NOT_CONNECTED)


def bank(session: Session, plaid: PlaidClient | None) -> Connection:
    banks: Sequence[BankConnection] = session.scalars(select(BankConnection).order_by(BankConnection.id)).all()
    if not banks:
        last_file = newest_in_files(session)["bank"]
        return Connection(State.BY_FILE, checked_at=last_file.brought_in) if last_file else NOT_CONNECTED
    if plaid is None:
        return Connection(State.BROKEN, "CARDLOT can't reach your bank. Ask whoever runs this CARDLOT.")
    broken = next((each for each in banks if each.error_code), None)
    if broken is not None:
        return Connection(State.BROKEN, broken.error_message, _utc(broken.last_synced_at))
    checked = [each.last_synced_at for each in banks]
    if None in checked:
        return Connection(State.NOT_CHECKED)
    return Connection(State.CONNECTED, checked_at=_utc(min(checked)))  # the one that waits longest


def brought_in_by_the_bank(session: Session) -> int:
    connected = select(BankConnection.account_id)
    lines = select(func.count()).where(FeedLine.external_id.is_not(None), FeedLine.account_id.in_(connected))
    return session.scalar(lines) or 0


def ebay(session: Session, client: EbayClient | None) -> Connection:
    """Without its keys the sign-in is still there, and ebay_health says that the keys are gone."""
    problem = ebay_health.problem_now(session)
    last_looked = ebay_health.last_looked(session)
    if problem is not None and problem.kind in EBAY_IS_BROKEN:
        return Connection(State.BROKEN, problem.body, last_looked)
    if client is None or ebay_account.connection(session, client) is None:
        return NOT_CONNECTED
    return Connection(State.CONNECTED, checked_at=last_looked)


@dataclass(frozen=True)
class LastFile:
    brought_in: datetime
    newest: date  # the last day in it


def newest_in_files(session: Session) -> dict[str, LastFile | None]:
    """What comes in as files (#440, #463): a bank's statements, PayPal, Venmo and Whatnot's payouts. None: none yet."""

    def last(*of: ColumnElement) -> LastFile | None:
        brought_in, newest = session.execute(select(*of)).one()
        return LastFile(as_utc(brought_in), newest) if brought_in else None

    def lines(wanted: ColumnElement[bool]) -> LastFile | None:
        files = FeedLine.account_id.in_(select(Account.id).where(wanted)), FeedLine.file_name != ""
        return last(*(func.max(column).filter(*files) for column in (FeedLine.imported_at, FeedLine.line_date)))

    apps = acct.PAYPAL, acct.VENMO
    whatnot = Payout.channel == Channel.WHATNOT
    return {
        "bank": lines((Account.xero_type == "Bank") & Account.name.not_in(apps)),
        "paypal": lines(Account.name == acct.PAYPAL),
        "venmo": lines(Account.name == acct.VENMO),
        "whatnot": last(*(func.max(column).filter(whatnot) for column in (Payout.imported_at, Payout.deposit_date))),
    }


def remind_of_bank_file(session: Session, today: date) -> None:
    """A quiet notice when someone who brings in bank files hasn't for a month (#463). It goes once one is in, or a
    bank is connected."""
    is_connected = session.scalars(select(BankConnection.id).limit(1)).first() is not None
    last_file = None if is_connected else newest_in_files(session)["bank"]
    is_due = last_file is not None and (today - last_file.brought_in.date()).days >= REMIND_AFTER_DAYS
    notifications.keep_bank_file_due(session, last_file.newest if last_file and is_due else None)


def figures(analytics: OutsideAnalytics, source: Source) -> Connection:
    """Whatnot and YouTube, from the last time their figures were asked for. Asks for nothing itself."""
    if not analytics.has_key(source):
        return NOT_CONNECTED
    last = analytics.last_look(source)
    if last is None:
        return Connection(State.NOT_CHECKED)
    read_at = datetime.fromisoformat(last.read_at)
    if last.state == FiguresState.ERROR:
        return Connection(State.BROKEN, last.error, read_at)
    return Connection(State.CONNECTED, checked_at=read_at)


def keep_notice(session: Session, source: Source, last: SourceFigures | None) -> None:
    """Rings the bell when Whatnot or YouTube needs a person, and stops once it works or is disconnected (``last`` is
    None). A failure that passes by itself changes nothing. eBay has its own notice (ebay_health.py)."""
    if source not in BELL_NAMES or (last is not None and last.passes_by_itself):
        return
    problem = last.error if last is not None and last.state == FiguresState.ERROR else ""
    notifications.keep_connection_broke(session, BELL_NAMES[source], problem)


def _utc(moment: datetime | None) -> datetime | None:
    return as_utc(moment) if moment else None
