"""What the Connections page says about each outside service (#440). "Connected" only once CARDLOT really reached it."""

from __future__ import annotations

import enum
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime

from sqlalchemy import func, select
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

BELL_NAMES = {Source.WHATNOT: "Whatnot", Source.YOUTUBE: "YouTube"}


class State(enum.StrEnum):
    NOT_CONNECTED = "not_connected"
    NOT_CHECKED = "not_checked"  # it has its key, but hasn't been asked for anything since CARDLOT started
    CONNECTED = "connected"
    BROKEN = "broken"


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
        return NOT_CONNECTED
    if plaid is None:
        return Connection(State.BROKEN, "CARDLOT no longer has its Plaid keys, so it can't read the bank.")
    broken = next((each for each in banks if each.error_code), None)
    if broken is not None:
        return Connection(State.BROKEN, broken.error_message, _utc(broken.last_synced_at))
    checked = [each.last_synced_at for each in banks]
    if None in checked:
        return Connection(State.NOT_CHECKED)
    return Connection(State.CONNECTED, checked_at=_utc(min(checked)))  # the one that waits longest


def ebay(session: Session, client: EbayClient | None) -> Connection:
    """Without its keys the sign-in is still there, and ebay_health says that the keys are gone."""
    problem = ebay_health.problem_now(session)
    last_looked = ebay_health.last_looked(session)
    if problem is not None and problem.kind in EBAY_IS_BROKEN:
        return Connection(State.BROKEN, problem.body, last_looked)
    if client is None or ebay_account.connection(session, client) is None:
        return NOT_CONNECTED
    return Connection(State.CONNECTED, checked_at=last_looked)


def newest_in_files(session: Session) -> dict[str, date | None]:
    """PayPal, Venmo and Whatnot's payouts come in as files: the newest day each one has reached, or None (#440)."""

    def newest_line(account: str) -> date | None:
        lines = select(func.max(FeedLine.line_date)).join(Account, Account.id == FeedLine.account_id)
        return session.scalar(lines.where(Account.name == account))

    payouts = select(func.max(Payout.deposit_date)).where(Payout.channel == Channel.WHATNOT)
    return {"paypal": newest_line(acct.PAYPAL), "venmo": newest_line(acct.VENMO), "whatnot": session.scalar(payouts)}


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
