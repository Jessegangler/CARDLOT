"""What CARDLOT does at eBay and the bank by itself while it is open. New keys on the Connections page (#440) start it
again with the new client, so nobody has to restart CARDLOT."""

from __future__ import annotations

import threading
from collections.abc import Callable

from sqlalchemy.orm import Session, sessionmaker
from starlette.datastructures import State

from .bank_polling import poll_banks
from .db import session_scope
from .ebay import EbayClient
from .ebay_notices import NoticeReceiver
from .plaid import PlaidClient
from .services import business, closed_ebay_accounts, ebay_health, ebay_orders


class OutsideWork:
    """One per app. The clients are in ``state`` (``ebay``, ``plaid`` and ``notice_receiver``), where every page finds
    them too. Nothing runs before ``open``, as in most tests."""

    def __init__(self, state: State, factory: sessionmaker[Session]) -> None:
        self._state, self._factory = state, factory
        self._lock = threading.Lock()
        self._is_open = False
        self._stop_ebay, self._stop_bank = threading.Event(), threading.Event()

    def open(self) -> None:
        with self._lock:
            self._is_open = True
            self._start_ebay()  # first of all: eBay may have sold cards while CARDLOT was closed (#231)
            self._start_bank()

    def close(self) -> None:
        with self._lock:
            self._is_open = False
            self._stop_ebay.set()
            self._stop_bank.set()
            ebay_health.look_now.set()  # wakes the eBay check, so it sees that it should stop

    def use_ebay(self, ebay: EbayClient | None) -> None:
        """From now on, also in the checks that are running."""
        with self._lock:
            before = self._state.ebay
            if isinstance(ebay, EbayClient):
                if isinstance(before, EbayClient):
                    ebay.limits = before.limits  # today's calls go on counting
                else:
                    self.set_limits(ebay)
            self._state.ebay = ebay
            self._state.outside_analytics.use_ebay(ebay)
            self._start_ebay()

    def use_receiver(self, receiver: NoticeReceiver | None) -> None:
        with self._lock:
            self._state.notice_receiver = receiver
            self._start_ebay()

    def use_plaid(self, plaid: PlaidClient | None) -> None:
        with self._lock:
            self._state.plaid = plaid
            self._start_bank()

    def set_limits(self, ebay: EbayClient) -> None:
        def business_zone() -> int:
            with session_scope(self._factory) as session:
                return business.clock(session)

        ebay.limits.shown_zone = business_zone  # "Trying again at 10:02 AM" is the business's own time (#428)
        if self._state.business_id:
            ebay.limits.share()
        if self._state.files_dir is not None:
            ebay.limits.keep_in(self._state.files_dir.parent)

    def _start_ebay(self) -> None:
        self._stop_ebay.set()
        if not self._is_open:
            return
        ebay_health.look_now.set()  # the old check stops, and the new one looks at once
        self._stop_ebay = stop = threading.Event()
        ebay, receiver, files_dir = self._state.ebay, self._state.notice_receiver, self._state.files_dir
        if ebay is None:
            return
        _run(ebay_orders.keep_checking, self._factory, ebay, stop, files_dir)
        if receiver is not None:
            _run(closed_ebay_accounts.keep_picking_up, self._factory, ebay, receiver, files_dir, stop)

    def _start_bank(self) -> None:
        self._stop_bank.set()
        if not self._is_open:
            return
        self._stop_bank = stop = threading.Event()
        _run(poll_banks, self._factory, self._state.plaid, stop)


def _run(work: Callable[..., None], *given: object) -> None:
    threading.Thread(target=work, args=given, daemon=True).start()
