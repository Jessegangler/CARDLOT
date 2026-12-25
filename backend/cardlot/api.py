"""FastAPI app. The React frontend calls it under /api (Vite proxies /api to port 8000 in dev).

Run:  uvicorn cardlot.api:app --reload

Errors come back as {"detail": "<plain-English reason>"} with a 4xx status (docs/WORK_PLAN.md, section 3).
"""

from __future__ import annotations

import logging
import os
import signal
import threading
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from dataclasses import asdict
from pathlib import Path

from fastapi import Depends, FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, sessionmaker

from . import __version__
from .backup_schedule import keep_backed_up
from .bank_polling import poll_banks
from .card_reader import CardReader, load_card_reader
from .config import OWN_ADDRESS, load_settings
from .db import init_db, make_engine, make_session_factory, session_scope
from .deps import check_permission
from .development.routes import router as development_router  # DEVELOPMENT TOOLS: delete with the line below (#258)
from .ebay import EbayClient
from .ebay_notices import NoticeReceiver
from .errors import (
    BookkeepingError,
    ChangedMeanwhile,
    NotFound,
    NotSignedIn,
    PasswordNeeded,
    PermissionDenied,
    TooManyTries,
)
from .leaked_passwords import is_leaked
from .mailer import Mailer
from .marketing_sources import WhatnotClient, YouTubeClient
from .own_keys import OwnKeys
from .plaid import PlaidClient
from .practice_copy import open_practice_folder
from .routes import (
    accounts,
    achievements,
    auth,
    backups,
    bank_connections,
    bookkeeping,
    business,
    calendar,
    card_scans,
    card_shows,
    connections,
    consignments,
    contacts,
    dashboard,
    documents,
    download_everything,
    events,
    feeds,
    grading,
    history,
    import_previews,
    inventory,
    journals,
    lost_cards,
    lots,
    low_value_cards,
    mileage,
    names,
    note_subjects,
    notifications,
    papers,
    payouts,
    people,
    performance,
    periods,
    person_data,
    purchase_drafts,
    receipts,
    reports,
    roles,
    sabo,
    sabo_watches,
    sale_records,
    search,
    setup,
    show_events,
    show_jobs,
    starting_balances,
    statements,
    tasks,
    todos,
    updates,
    users,
    waiting_sales,
    what_we_track,
    whatnot,
    xero_comparison,
)
from .sabo_checking import keep_reminding, keep_watching
from .services import bank_connections as saved_banks
from .services import business as business_settings
from .services import (
    closed_ebay_accounts,
    ebay_account,
    ebay_ending,
    ebay_health,
    ebay_orders,
    restore_pending,
    restored_cards,
    second_step,
    uploads,
)
from .services.backups import SQLITE_URL_PREFIX, BackupPlan
from .services.card_names import use_one_spelling
from .services.chart import fill_missing_tax_rates
from .services.download_everything import DownloadMaker
from .services.notifications import fill_missing_kinds
from .services.outside_analytics import OutsideAnalytics
from .services.updates import UpdateChecker
from .services.youtube_connection import YouTubeConnection
from .sign_in_keys import KeyFileProblem, SignInKeys

HTTP_STATUS_BY_ERROR: list[tuple[type[BookkeepingError], int]] = [
    (NotSignedIn, 401),
    (PermissionDenied, 403),
    (NotFound, 404),
    (ChangedMeanwhile, 409),
    (PasswordNeeded, 428),
    (TooManyTries, 429),
    (BookkeepingError, 400),
]


logger = logging.getLogger(__name__)


def create_app(
    db_url: str,
    files_dir: Path | None = None,
    sign_in_required: bool = True,
    plaid: PlaidClient | None = None,
    ebay: EbayClient | None = None,
    card_reader: CardReader | None = None,
    backups_dir: Path | None = None,
    whatnot_api: WhatnotClient | None = None,
    youtube_api: YouTubeClient | None = None,
    practice_copy: bool = False,
    second_backup_dir: Path | None = None,
    update_checker: UpdateChecker | None = None,
    leaked_password_check: Callable[[str], bool] = is_leaked,
    notice_receiver: NoticeReceiver | None = None,
    address: str = OWN_ADDRESS,
    mailer: Mailer | None = None,
    online: bool = False,
    key_dir: Path | None = None,
) -> FastAPI:
    """Build the app on a database, creating any missing tables and columns. A new database starts empty:
    the chart of accounts comes from an import or the recommended chart (B10 D).

    Uploaded files are kept under ``files_dir`` (not kept when it is None, as in some tests).
    ``sign_in_required`` is the setting CARDLOT_SIGN_IN (see config.py).
    ``plaid`` turns the live bank feed on; the banks are checked in the background while the server runs.
    ``ebay`` lets Sabo look up prices on eBay and list cards there.
    ``card_reader`` fills in the add-inventory form from a card's pictures.
    ``backups_dir`` is where the books are backed up by themselves while the server runs (only from SQLite), and
    ``second_backup_dir`` gets a copy of each backup.
    ``whatnot_api`` and ``youtube_api`` fill in their boxes on Performance > Marketing.
    ``leaked_password_check`` says whether a new password is known from a break-in (leaked_passwords.py).
    ``notice_receiver`` is where eBay's account deletion notices are picked up.
    ``mailer`` sends the link for a forgotten password, which opens CARDLOT at ``address``.
    ``practice_copy`` tells the browser to say "Practice copy" on every page.
    ``online`` is a CARDLOT on a server, where closing it means it is opened again at once (docs/ONLINE.md).
    ``key_dir`` is where CARDLOT keeps its own key for the saved sign-ins (not kept when it is None, as in tests), and
    the keys typed on the Connections page (own_keys.py; without it, it takes none)."""
    backup_plan = None
    if backups_dir is not None and db_url.startswith(SQLITE_URL_PREFIX):
        choice_allowed = not (practice_copy or online)
        backup_plan = BackupPlan(db_url, files_dir, backups_dir, second_backup_dir, choice_allowed)
    # A restore asked for on the screen is done now, before anything opens the database (#263).
    restore_pending.at_start(backup_plan)

    engine = make_engine(db_url)
    init_db(engine)
    session_factory = make_session_factory(engine, SignInKeys(key_dir))
    restored_cards.guard(session_factory)  # after a restore (#263)
    uploads.forget_buyers(files_dir)
    with session_scope(session_factory) as session:
        closed_ebay_accounts.forget_again(session, files_dir)  # a backup may have brought one back
    _lock_sign_ins_with_newest_key(session_factory, ebay, plaid)
    if isinstance(ebay, EbayClient):

        def business_zone() -> int:
            with session_scope(session_factory) as session:
                return business_settings.clock(session)

        ebay.limits.shown_zone = business_zone  # "Trying again at 10:02 AM" is the business's own time (#428)
        if files_dir is not None:
            ebay.limits.keep_in(files_dir.parent)
    if ebay is not None:
        ebay_ending.end_after_saving(session_factory, ebay)  # #231 step 2, only once Jesse turns it on
    with session_scope(session_factory) as session:
        fill_missing_tax_rates(session)
        fill_missing_kinds(session)  # notices saved before they had a kind (#146)
        if practice_copy:
            ebay_health.forget(session)
        elif ebay is None:
            ebay_health.keys_gone(session)
        use_one_spelling(session)  # cards saved before names ignored capitals

    download_maker = None
    if backups_dir is not None:
        download_maker = DownloadMaker(session_factory, files_dir, backups_dir.parent / "downloads")

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        stop = threading.Event()
        if ebay is not None:  # first of all: eBay may have sold cards while CARDLOT was closed (#231)
            threading.Thread(
                target=ebay_orders.keep_checking, args=(session_factory, ebay, stop, files_dir), daemon=True
            ).start()
            if notice_receiver is not None:
                threading.Thread(
                    target=closed_ebay_accounts.keep_picking_up,
                    args=(session_factory, ebay, notice_receiver, files_dir, stop),
                    daemon=True,
                ).start()
        threading.Thread(target=poll_banks, args=(session_factory, plaid, stop), daemon=True).start()
        threading.Thread(target=keep_watching, args=(session_factory, stop), daemon=True).start()
        threading.Thread(target=keep_reminding, args=(session_factory, stop), daemon=True).start()
        if backup_plan is not None:
            threading.Thread(target=keep_backed_up, args=(backup_plan, session_factory, stop), daemon=True).start()
        if download_maker is not None:
            threading.Thread(target=download_maker.keep_tidy, args=(stop,), daemon=True).start()
        yield
        stop.set()
        ebay_health.look_now.set()  # wakes the eBay check, so it sees that it should stop

    app = FastAPI(title="CARDLOT", version=__version__, lifespan=lifespan, dependencies=[Depends(check_permission)])
    app.state.session_factory = session_factory
    app.state.files_dir = files_dir
    app.state.backups_dir = backups_dir
    app.state.backup_plan = backup_plan
    app.state.download_maker = download_maker
    app.state.sign_in_required = sign_in_required
    app.state.practice_copy = practice_copy
    app.state.address = address
    app.state.mailer = mailer
    app.state.restart = _close_to_be_opened_again if online else None
    app.state.second_step_key = second_step.load_key(files_dir.parent if files_dir else None)
    app.state.leaked_password_check = leaked_password_check
    app.state.plaid = plaid
    app.state.ebay = ebay
    app.state.notice_receiver = notice_receiver
    app.state.card_reader = card_reader
    app.state.outside_analytics = OutsideAnalytics(ebay, whatnot_api, youtube_api)
    app.state.youtube_connection = YouTubeConnection(
        OwnKeys(key_dir) if key_dir else None, app.state.outside_analytics, youtube_api
    )
    if not sign_in_required:
        logger.warning("Sign-in is off: browsers on this computer are signed in without a password.")
    app.include_router(auth.router)
    app.include_router(users.router)
    app.include_router(people.router)
    app.include_router(papers.router)
    app.include_router(roles.router)
    app.include_router(business.router)
    app.include_router(accounts.router)
    app.include_router(dashboard.router)
    app.include_router(tasks.router)
    app.include_router(achievements.router)
    app.include_router(connections.router)
    app.include_router(waiting_sales.router)
    app.include_router(what_we_track.router)
    app.include_router(calendar.router)
    app.include_router(todos.router)
    app.include_router(note_subjects.router)
    app.include_router(show_jobs.router)
    app.include_router(purchase_drafts.router)
    app.include_router(setup.router)
    app.include_router(starting_balances.router)
    app.include_router(statements.router)
    app.include_router(bookkeeping.router)
    app.include_router(journals.router)
    app.include_router(consignments.router)
    app.include_router(contacts.router)
    app.include_router(receipts.router)
    app.include_router(documents.router)
    app.include_router(whatnot.router)
    app.include_router(card_shows.router)
    app.include_router(show_events.router)
    app.include_router(events.router)
    app.include_router(sale_records.router)
    app.include_router(payouts.router)
    app.include_router(feeds.router)
    app.include_router(bank_connections.router)
    app.include_router(periods.router)
    app.include_router(reports.router)
    app.include_router(notifications.router)
    app.include_router(backups.router)
    app.include_router(download_everything.router)
    app.include_router(person_data.router)
    app.include_router(history.router)
    app.include_router(inventory.router)
    app.include_router(import_previews.router)
    app.include_router(low_value_cards.router)
    app.include_router(lost_cards.router)
    app.include_router(lots.router)
    app.include_router(grading.router)
    app.include_router(card_scans.router)
    app.include_router(development_router)  # DEVELOPMENT TOOLS: delete this line and the import (#258)
    app.include_router(performance.router)
    app.include_router(sabo.router)
    app.include_router(sabo_watches.router)
    app.include_router(names.router)
    app.include_router(mileage.router)
    app.include_router(xero_comparison.router)
    app.include_router(search.router)
    app.include_router(updates.router)
    app.add_exception_handler(BookkeepingError, _bookkeeping_error_response)
    app.add_exception_handler(OperationalError, _busy_response)
    app.add_exception_handler(RequestValidationError, _malformed_request_response)

    app.state.update_checker = update_checker or UpdateChecker()

    @app.get("/api/version")
    def version() -> dict:
        """The version running, by date, and whether a newer one is ready, with what changed (#257). Offline, the
        newest is null and nothing is said."""
        return asdict(app.state.update_checker.news())

    @app.get("/api/health")
    def health() -> dict[str, str | bool]:
        return {"status": "ok", "version": __version__, "practice_copy": practice_copy}

    return app


def _lock_sign_ins_with_newest_key(
    session_factory: sessionmaker[Session], ebay: EbayClient | None, plaid: PlaidClient | None
) -> None:
    """A problem with the key file must not keep CARDLOT closed: the sign-ins then stay as they are."""
    try:
        with session_scope(session_factory) as session:
            if ebay is not None:
                ebay_account.lock_with_newest_key(session, ebay)
            if plaid is not None:
                saved_banks.lock_with_newest_key(session, plaid)
    except KeyFileProblem:
        logger.exception("The saved sign-ins were not moved to CARDLOT's newest key.")


def _bookkeeping_error_response(_request: Request, error: Exception) -> JSONResponse:
    status = next(code for error_type, code in HTTP_STATUS_BY_ERROR if isinstance(error, error_type))
    return JSONResponse(status_code=status, content={"detail": str(error)})


def _malformed_request_response(_request: Request, error: Exception) -> JSONResponse:
    """FastAPI's own answer, without what was sent: that can be a key or a password (#440)."""
    problems = [{name: value for name, value in problem.items() if name != "input"} for problem in error.errors()]
    return JSONResponse(status_code=422, content={"detail": jsonable_encoder(problems)})


def _busy_response(_request: Request, error: Exception) -> JSONResponse:
    if "database is locked" not in str(error):
        raise error
    return JSONResponse(
        status_code=503,
        content={"detail": "Someone else is saving something big, such as an import. Nothing was saved. Try again."},
    )


def _close_to_be_opened_again() -> None:
    """The server's service (scripts/server/cardlot.service) opens CARDLOT again whenever it closes."""
    os.kill(os.getpid(), signal.SIGTERM)


settings = load_settings()
if settings.practice_copy:
    open_practice_folder(settings.data_dir)
settings.data_dir.mkdir(parents=True, exist_ok=True)
app = create_app(
    settings.db_url,
    settings.files_dir,
    settings.sign_in_required,
    settings.plaid,
    settings.ebay,
    load_card_reader(),
    settings.backups_dir,
    settings.whatnot,
    settings.youtube,
    settings.practice_copy,
    settings.second_backup_dir,
    notice_receiver=settings.notice_receiver,
    address=settings.address,
    mailer=settings.mailer,
    online=settings.online,
    key_dir=settings.key_dir,
)
