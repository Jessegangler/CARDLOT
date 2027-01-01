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

from fastapi import Depends, FastAPI
from sqlalchemy.orm import Session, sessionmaker

from . import __version__
from .alert_mailing import keep_mailing
from .backup_schedule import keep_backed_up
from .card_reader import CardReader, load_card_reader
from .config import OWN_ADDRESS, load_settings
from .db import init_db, make_engine, make_session_factory, session_scope
from .deps import check_permission
from .development.routes import router as development_router  # DEVELOPMENT TOOLS: delete with the line below (#258)
from .ebay import EbayClient
from .ebay_notices import NoticeReceiver
from .error_answers import add_error_answers
from .help_desk import HelpDesk
from .leaked_passwords import is_leaked
from .look_around import FOLDER as LOOK_AROUND_FOLDER
from .look_around import AskTheRightOne, LookAround
from .mailer import Mailer
from .marketing_sources import WhatnotClient, YouTubeClient
from .outside_work import OutsideWork
from .own_keys import OwnKeys
from .plaid import PlaidClient
from .practice_copy import open_practice_folder
from .routes import (
    accounts,
    achievements,
    alert_emails,
    auth,
    backups,
    bank_connections,
    below_lowest,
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
    expense_kinds,
    feeds,
    first_start,
    front_desk,
    grading,
    help,
    history,
    home_layout,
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
    owners,
    papers,
    pay_runs,
    payouts,
    people,
    performance,
    periods,
    person_data,
    purchase_drafts,
    quickbooks_history,
    receipts,
    reports,
    roles,
    sabo,
    sabo_watches,
    sale_records,
    search,
    see_as,
    setup,
    show_events,
    show_jobs,
    starting_balances,
    statements,
    support,
    tasks,
    team,
    todos,
    updates,
    users,
    waiting_sales,
    what_we_track,
    whatnot,
    workers,
    xero_comparison,
)
from .sabo_checking import keep_reminding, keep_watching
from .services import bank_connections as saved_banks
from .services import (
    closed_ebay_accounts,
    ebay_account,
    ebay_ending,
    ebay_health,
    restore_pending,
    restored_cards,
    second_step,
    uploads,
)
from .services.backups import SQLITE_URL_PREFIX, BackupPlan
from .services.card_names import use_one_spelling
from .services.chart import fill_missing_tax_rates
from .services.download_everything import DownloadMaker
from .services.ebay_keys import EbayKeys, EbayNotices
from .services.notifications import fill_missing_kinds
from .services.outside_analytics import OutsideAnalytics
from .services.plaid_keys import PlaidKeys
from .services.updates import UpdateChecker, UpdateNews, running_version
from .services.whatnot_connection import WhatnotConnection
from .services.youtube_connection import YouTubeConnection
from .sign_in_keys import KeyFileProblem, SignInKeys
from .troubles import CountSlowPages, Troubles
from .visibility import HiddenFigures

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
    help_desk: HelpDesk | None = None,
    online: bool = False,
    key_dir: Path | None = None,
    business_id: str = "",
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
    ``help_desk`` gets what people ask under Help.
    ``practice_copy`` tells the browser to say "Practice copy" on every page.
    ``online`` is a CARDLOT on a server, where closing it means it is opened again at once (docs/ONLINE.md).
    ``key_dir`` is where CARDLOT keeps its own key for the saved sign-ins (not kept when it is None, as in tests), and
    the keys typed on the Connections page (own_keys.py; without it, it takes none).
    ``business_id`` tells this business from the others on the same server; empty where it is the only one."""
    backup_plan = None
    if backups_dir is not None and db_url.startswith(SQLITE_URL_PREFIX):
        choice_allowed = not (practice_copy or online)
        backup_plan = BackupPlan(db_url, files_dir, backups_dir, second_backup_dir, choice_allowed)
    # A restore asked for on the screen is done now, before anything opens the database (#263).
    restore_pending.at_start(backup_plan)

    own_keys = OwnKeys(key_dir) if key_dir and not practice_copy else None
    # CARDLOT's own keys at eBay and Plaid. Of several businesses on a server nobody may type them: they share those in
    # the server's settings.
    keys_of_this_cardlot = None if business_id else own_keys
    ebay_keys = EbayKeys(keys_of_this_cardlot, ebay)
    ebay_notices = EbayNotices(keys_of_this_cardlot, notice_receiver)
    plaid_keys = PlaidKeys(keys_of_this_cardlot, plaid)
    ebay, notice_receiver, plaid = ebay_keys.client, ebay_notices.receiver, plaid_keys.client

    engine = make_engine(db_url)
    init_db(engine)
    session_factory = make_session_factory(engine, SignInKeys(key_dir))
    restored_cards.guard(session_factory)  # after a restore (#263)
    uploads.forget_buyers(files_dir)
    with session_scope(session_factory) as session:
        closed_ebay_accounts.forget_again(session, files_dir)  # a backup may have brought one back
    _lock_sign_ins_with_newest_key(session_factory, ebay, plaid)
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
        if business_id:
            app.state.troubles.listen()
        work.open()
        threading.Thread(target=keep_watching, args=(session_factory, stop), daemon=True).start()
        threading.Thread(target=keep_reminding, args=(session_factory, stop), daemon=True).start()
        if mailer is not None and not practice_copy:  # a copy would tell everybody the same news again
            threading.Thread(target=keep_mailing, args=(session_factory, mailer, address, stop), daemon=True).start()
        if backup_plan is not None:
            threading.Thread(target=keep_backed_up, args=(backup_plan, session_factory, stop), daemon=True).start()
        if download_maker is not None:
            threading.Thread(target=download_maker.keep_tidy, args=(stop,), daemon=True).start()
        yield
        stop.set()
        work.close()
        app.state.troubles.stop()

    app = FastAPI(title="CARDLOT", version=__version__, lifespan=lifespan, dependencies=[Depends(check_permission)])
    app.add_middleware(HiddenFigures)
    look_around = (
        LookAround(files_dir.parent / LOOK_AROUND_FOLDER, create_app) if files_dir and not practice_copy else None
    )
    app.state.look_around = look_around
    app.state.session_factory = session_factory
    app.state.files_dir = files_dir
    app.state.backups_dir = backups_dir
    app.state.backup_plan = backup_plan
    app.state.download_maker = download_maker
    app.state.sign_in_required = sign_in_required
    app.state.practice_copy = practice_copy
    app.state.address = address
    app.state.business_id = business_id
    app.state.troubles = Troubles()
    app.state.mailer = mailer
    app.state.help_desk = help_desk
    app.state.restart = _close_to_be_opened_again if online else None
    app.state.second_step_key = second_step.load_key(files_dir.parent if files_dir else None)
    app.state.leaked_password_check = leaked_password_check
    app.state.plaid = plaid
    app.state.ebay = ebay
    app.state.notice_receiver = notice_receiver
    app.state.card_reader = card_reader
    # The server's own key at YouTube serves every business on it, each with its own channel, and a key at Whatnot is
    # always one seller's (#463).
    shared_youtube = youtube_api if business_id else None
    if business_id:
        whatnot_api = youtube_api = None
    app.state.outside_analytics = OutsideAnalytics(ebay, whatnot_api, youtube_api)
    app.state.ebay_keys, app.state.ebay_notices, app.state.plaid_keys = ebay_keys, ebay_notices, plaid_keys
    app.state.whatnot_connection = WhatnotConnection(own_keys, app.state.outside_analytics, whatnot_api)
    app.state.youtube_connection = YouTubeConnection(own_keys, app.state.outside_analytics, youtube_api, shared_youtube)
    work = OutsideWork(app.state, session_factory)
    if isinstance(ebay, EbayClient):
        work.set_limits(ebay)
    ebay_keys.changed, ebay_notices.changed, plaid_keys.changed = work.use_ebay, work.use_receiver, work.use_plaid
    ebay_ending.end_after_saving(session_factory, lambda: app.state.ebay)  # #231 step 2, only once it's switched on
    if not sign_in_required:
        logger.warning("Sign-in is off: browsers on this computer are signed in without a password.")
    app.include_router(auth.router)
    app.include_router(users.router)
    app.include_router(alert_emails.router)
    app.include_router(people.router)
    app.include_router(papers.router)
    app.include_router(roles.router)
    app.include_router(see_as.router)
    app.include_router(business.router)
    app.include_router(owners.router)
    app.include_router(first_start.router)
    app.include_router(accounts.router)
    app.include_router(dashboard.router)
    app.include_router(tasks.router)
    app.include_router(achievements.router)
    app.include_router(connections.router)
    app.include_router(waiting_sales.router)
    app.include_router(below_lowest.router)
    app.include_router(what_we_track.router)
    app.include_router(calendar.router)
    app.include_router(todos.router)
    app.include_router(team.router)
    app.include_router(note_subjects.router)
    app.include_router(expense_kinds.router)
    app.include_router(show_jobs.router)
    app.include_router(purchase_drafts.router)
    app.include_router(setup.router)
    app.include_router(starting_balances.router)
    app.include_router(quickbooks_history.router)
    app.include_router(statements.router)
    app.include_router(bookkeeping.router)
    app.include_router(journals.router)
    app.include_router(consignments.router)
    app.include_router(contacts.router)
    app.include_router(receipts.router)
    app.include_router(documents.router)
    app.include_router(whatnot.router)
    app.include_router(pay_runs.router)
    app.include_router(workers.router)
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
    app.include_router(help.router)
    app.include_router(history.router)
    app.include_router(home_layout.router)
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
    app.include_router(support.router)
    add_error_answers(app)

    if business_id:
        # An app of its own: these aren't for a signed-in person, so no permission belongs to them.
        for_front_desk = FastAPI(openapi_url=None)
        for_front_desk.state = app.state
        for_front_desk.include_router(front_desk.router)
        add_error_answers(for_front_desk)
        app.mount("/front-desk", for_front_desk)
        app.add_middleware(CountSlowPages, troubles=app.state.troubles)

    if look_around is not None:
        app.add_middleware(AskTheRightOne, look_around=look_around)  # last, so it comes before everything else

    app.state.update_checker = update_checker or UpdateChecker()

    @app.get("/api/version")
    def version() -> dict:
        """The version running, by date, and whether a newer one is ready, with what changed (#257). Offline, the
        newest is null and nothing is said. Neither on a server: it gets new versions by itself (server_updater.py)."""
        if app.state.restart is not None:
            return asdict(UpdateNews(running_version(), None, newer=False))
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
    help_desk=settings.help_desk,
    online=settings.online,
    key_dir=settings.key_dir,
    business_id=settings.business_id,
)
