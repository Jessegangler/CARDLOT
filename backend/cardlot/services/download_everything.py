"""Settings › Backups, "Download everything" (#446): one ZIP to leave CARDLOT with, or to look through without it.

It holds the spreadsheets of export_sheets.py, the photos, receipts and documents under names people can read, and a
page that explains them. It is made in the background, for the owner only, in a ``downloads`` folder beside the
backups. Only the newest is kept, and it goes after a week: it can be as big as the photos, and holds everything.

The backup ZIP (backup_zip.py) is something else: that one moves a whole CARDLOT, and only CARDLOT can read it.
"""

from __future__ import annotations

import html
import logging
import re
import shutil
import tempfile
import threading
import zipfile
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from .. import audit
from ..errors import BookkeepingError, NotFound
from ..models import Card, CardPhoto, Document, JournalEntry, Receipt, User, as_utc
from ..permissions import Permission, require
from ..us_time import local
from . import business, export_sheets
from .backups import UNFINISHED_SUFFIX
from .card_photos import PHOTOS_FOLDER
from .documents import DOCUMENTS_FOLDER
from .export_sheets import Column, Sheet
from .receipts import RECEIPTS_FOLDER

ZIP_PREFIX = "CARDLOT-everything-"
ZIP_STAMP = "%Y-%m-%d-%H%M%S"
SCRATCH_PREFIX = "making-"
PAGE = "START HERE.html"
KEPT_FOR = timedelta(days=7)
TIDY_EVERY_SECONDS = 60 * 60
SPARE_BYTES = 500 * 1024 * 1024  # the spreadsheets, and room left for the books themselves
NOT_ALLOWED_IN_NAMES = re.compile(r'[<>:"/\\|?*\x00-\x1f]+')
LONGEST_NAME = 100

# Each spreadsheet, and what the page says about it.
SPREADSHEETS = {
    "cards.xlsx": (
        export_sheets.own_cards,
        "Every card of yours, one row each, sold ones too. Columns starting with "
        f'"{export_sheets.EXTRA_PREFIX.strip()}" came from your own spreadsheets. CARDLOT can bring this file in '
        "again: Inventory, Bring in a spreadsheet.",
    ),
    "low-value-cards.xlsx": (
        export_sheets.low_value_cards,
        "The pile of cards kept by count. What is in it is the sum of these rows.",
    ),
    "cards-of-others.xlsx": (export_sheets.cards_of_others, "Cards you sell for somebody else, with their owner."),
    "sales.xlsx": (
        export_sheets.sales,
        "Sales made in CARDLOT, the cards in each, and the cards shown on Whatnot. The sheets belong together by the "
        "number under Sale. Trades and sales from before CARDLOT are only in cards.xlsx.",
    ),
    "contacts.xlsx": (export_sheets.contacts, "Buyers, vendors and everyone else you deal with."),
    "mileage.xlsx": (export_sheets.mileage, "Every drive in the mileage log."),
    "booked-lines.xlsx": (
        export_sheets.booked_lines,
        "Every booked line of the books, and the totals of each account since the start. A trial balance counts income "
        "and costs of this business year only, and puts earlier profit in Retained Earnings. Drafts have their own "
        "sheet and are in no total.",
    ),
}

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class KeptFile:
    """One photo, receipt or document. ``source`` is None when it isn't on the disk any more."""

    name: str  # in the ZIP
    source: Path | None
    belongs_to: str
    first_name: str  # as it was when somebody added it


@dataclass(frozen=True)
class Download:
    name: str
    made_at: datetime
    deleted_at: datetime
    size_bytes: int


@dataclass(frozen=True)
class Status:
    making: bool
    problem: str
    download: Download | None


class DownloadMaker:
    """Makes one ZIP at a time, in its own thread. What it is doing is forgotten when CARDLOT closes: then it is
    asked for again."""

    def __init__(self, factory: sessionmaker[Session], files_dir: Path | None, folder: Path) -> None:
        self._factory = factory
        self._files_dir = files_dir
        self.folder = folder
        self._busy = threading.Lock()
        self._problem = ""

    def start(self, session: Session, user: User | None) -> None:
        require(user, "download everything", Permission.ACCOUNT)
        if not self._busy.acquire(blocking=False):
            raise BookkeepingError("It is being made already.")
        try:
            self._problem = ""
            audit.log(session, user, "everything.make", "download")
            session.commit()
            threading.Thread(target=self._make, daemon=True).start()
        except BaseException:
            self._busy.release()
            raise

    def status(self, user: User | None) -> Status:
        require(user, "download everything", Permission.ACCOUNT)
        making = self._busy.locked()  # before looking for the file, so a finished one is never missed
        found = _downloads(self.folder)
        return Status(making, "" if making else self._problem, _described(found[0]) if found else None)

    def file(self, session: Session, user: User | None, name: str) -> Path:
        """Only a name CARDLOT gave, so nobody can ask for another file."""
        require(user, "download everything", Permission.ACCOUNT)
        found = next((path for path in _downloads(self.folder) if path.name == name), None)
        if found is None:
            raise NotFound("That download isn't there any more. Make a new one.")
        audit.log(session, user, "everything.download", "download", "", name)
        return found

    def delete_made(self) -> None:
        """The file that is ready has the name of a person who was just deleted."""
        _delete(iter(_downloads(self.folder)))

    def keep_tidy(self, stop: threading.Event) -> None:
        """Runs in its own thread until ``stop`` is set."""
        with self._busy:  # what is unfinished now was left behind when CARDLOT closed
            _delete(self.folder.glob(f"{ZIP_PREFIX}*{UNFINISHED_SUFFIX}"))
            _delete(self.folder.glob(f"{SCRATCH_PREFIX}*"))
        while not stop.is_set():
            _delete(path for path in _downloads(self.folder) if _described(path).deleted_at <= datetime.now(UTC))
            stop.wait(TIDY_EVERY_SECONDS)

    def _make(self) -> None:
        try:
            made = make_zip(self._factory, self._files_dir, self.folder)
            _delete(path for path in _downloads(self.folder) if path != made)
        except BookkeepingError as problem:
            self._problem = str(problem)
        except OSError as error:
            logger.exception("The download of everything was not made.")
            self._problem = f"The file was not made: {error.strerror or 'the disk could not be used'}."
        except Exception:
            logger.exception("The download of everything was not made.")
            self._problem = "The file was not made. The server window shows the details."
        finally:
            self._busy.release()


def make_zip(factory: sessionmaker[Session], files_dir: Path | None, folder: Path) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    with factory() as session:
        now = local(business.clock(session), datetime.now(UTC))
    target = folder / f"{ZIP_PREFIX}{now:{ZIP_STAMP}}.zip"
    unfinished = target.with_name(target.name + UNFINISHED_SUFFIX)
    try:
        with factory() as session, tempfile.TemporaryDirectory(dir=folder, prefix=SCRATCH_PREFIX) as scratch:
            _hold_still(session)
            files = list(_kept_files(session, files_dir))
            _enough_room(folder, sum(file.source.stat().st_size for file in files if file.source))
            # Spreadsheets and pictures are packed already: packing them twice only takes time.
            with zipfile.ZipFile(unfinished, "w", zipfile.ZIP_STORED, strict_timestamps=False) as archive:
                counts = {}
                for name, (sheets, _about) in SPREADSHEETS.items():
                    counts[name] = _add_book(archive, Path(scratch), name, sheets(session))
                counts["files.xlsx"] = _add_book(archive, Path(scratch), "files.xlsx", [_list_of(files)])
                archive.writestr(PAGE, _page(session, counts, files))
                for file in files:
                    if file.source:
                        archive.write(file.source, file.name)
        with zipfile.ZipFile(unfinished) as archive:
            if archive.testzip() is not None:
                raise BookkeepingError("The file came out damaged, so it was thrown away. Try again.")
        unfinished.replace(target)
    finally:
        unfinished.unlink(missing_ok=True)
    return target


def _hold_still(session: Session) -> None:
    """Everything is read as it is at this moment, while people go on working: otherwise a sale made halfway would be
    in one spreadsheet and not in the other."""
    connection = session.connection()
    if connection.dialect.name == "sqlite":
        connection.exec_driver_sql("BEGIN")
    else:
        connection.exec_driver_sql("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")


def _enough_room(folder: Path, files_bytes: int) -> None:
    if shutil.disk_usage(folder).free < files_bytes + SPARE_BYTES:
        needed = (files_bytes + SPARE_BYTES) / 1024**3
        raise BookkeepingError(f"The disk is nearly full, so the file was not made. It needs {needed:.1f} GB free.")


def _add_book(archive: zipfile.ZipFile, scratch: Path, name: str, sheets: list[Sheet]) -> dict[str, int]:
    path = scratch / name
    counts = export_sheets.write_book(path, sheets)
    archive.write(path, name)
    path.unlink()
    return counts


# The photos, receipts and documents


def _kept_files(session: Session, files_dir: Path | None) -> Iterator[KeptFile]:
    photos = select(Card.serial, CardPhoto.side, CardPhoto.stored_name).join(Card, Card.id == CardPhoto.card_id)
    for serial, side, stored_name in session.execute(photos.order_by(Card.serial, CardPhoto.side)):
        name = f"photos/{_safe(f'{serial}-{side.value}{Path(stored_name).suffix}')}"
        yield KeptFile(name, _on_disk(files_dir, PHOTOS_FOLDER, stored_name), f"Card {serial}", "")
    receipts = select(
        Receipt.id, Receipt.entry_id, Receipt.file_name, Receipt.stored_name, JournalEntry.entry_date
    ).join(JournalEntry, JournalEntry.id == Receipt.entry_id)
    for row in session.execute(receipts.order_by(JournalEntry.entry_date, Receipt.id)):
        name = f"receipts/{_safe(f'{row.entry_date} entry {row.entry_id} ({row.id}) {row.file_name}')}"
        source = _on_disk(files_dir, RECEIPTS_FOLDER, row.stored_name)
        yield KeptFile(name, source, f"Entry {row.entry_id}", row.file_name)
    documents = select(Document.id, Document.folder, Document.name, Document.file_key, Document.deleted_at)
    replaced = set(session.scalars(select(Document.replaces_id).where(Document.replaces_id.is_not(None))))
    for row in session.execute(documents.order_by(Document.folder, Document.id)):
        where = "Deleted" if row.deleted_at else "Earlier versions" if row.id in replaced else row.folder
        name = f"documents/{_safe(where)}/{_safe(f'{row.id} {row.name}')}"
        yield KeptFile(name, _on_disk(files_dir, DOCUMENTS_FOLDER, row.file_key), row.folder, row.name)


def _on_disk(files_dir: Path | None, folder: str, stored_name: str) -> Path | None:
    """None too for a link that leads out of the folder: what it points to isn't CARDLOT's to hand out."""
    if files_dir is None:
        return None
    path = (files_dir / folder / stored_name).resolve()
    return path if path.is_file() and path.is_relative_to((files_dir / folder).resolve()) else None


def _safe(name: str) -> str:
    """A file name that Windows and a Mac both take. The end stays, because it says what kind of file it is."""
    cleaned = NOT_ALLOWED_IN_NAMES.sub("_", name).strip(" .")
    ending = Path(cleaned).suffix
    return cleaned if len(cleaned) <= LONGEST_NAME else cleaned[: LONGEST_NAME - len(ending)] + ending


def _list_of(files: list[KeptFile]) -> Sheet:
    columns = [
        Column("File", lambda file: file.name),
        Column("Belongs to", lambda file: file.belongs_to),
        Column("Name when it was added", lambda file: file.first_name),
        Column("Missing", lambda file: "Not on the disk any more" if file.source is None else ""),
    ]
    return Sheet("Files", columns, files)


# The page


def _page(session: Session, counts: dict[str, dict[str, int]], files: list[KeptFile]) -> str:
    made_at = local(business.clock(session), datetime.now(UTC))
    about = {name: words for name, (_sheets, words) in SPREADSHEETS.items()}
    about["files.xlsx"] = "Which card, entry or folder each photo, receipt and document belongs to."
    rows = "".join(
        f"<tr><td>{name}</td><td>{html.escape(words)}</td><td>{_counted(counts[name])}</td></tr>"
        for name, words in about.items()
    )
    missing = sum(file.source is None for file in files)
    warning = f"<p><b>{missing:,} files weren't on the disk any more. files.xlsx names them.</b></p>" if missing else ""
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Everything from CARDLOT</title>
<style>body{{font:16px/1.5 sans-serif;max-width:900px;margin:24px auto;padding:0 16px}}
td{{border-top:1px solid #ccc;padding:8px;vertical-align:top}}</style></head><body>
<h1>Everything from CARDLOT</h1>
<p>{html.escape(business.report_name(session))}, {made_at:%B} {made_at.day}, {made_at.year}.
The spreadsheets open in Excel, Numbers or Google Sheets. You don't need CARDLOT for them.</p>
<p><b>Keep this private.</b> It has your books, and names and details of buyers.</p>{warning}
<table>{rows}</table>
<p>The folders <b>photos</b>, <b>receipts</b> and <b>documents</b> have the files themselves. A photo is named after its
card's inventory number, a receipt after its date and entry. Documents that were deleted or replaced have folders of
their own.</p>
<p>An entry has the same number in every file, under Entry.</p>
<h2>Not in here</h2>
<p>Passwords, sign-ins and connections to eBay or a bank. Bank lines that aren't booked, sales nobody paid yet, the
calendar, to-dos, notes and settings. To move all of CARDLOT to another computer, use a backup instead.</p>
</body></html>
"""


def _counted(sheets: dict[str, int]) -> str:
    return "<br>".join(f"{html.escape(name)}: {count:,} rows" for name, count in sheets.items())


# What is in the downloads folder


def _downloads(folder: Path) -> list[Path]:
    """The finished ones, newest first. Only files CARDLOT named itself."""
    pattern = re.compile(rf"{ZIP_PREFIX}\d{{4}}-\d\d-\d\d-\d{{6}}\.zip")
    return sorted((path for path in folder.glob(f"{ZIP_PREFIX}*") if pattern.fullmatch(path.name)), reverse=True)


def _described(path: Path) -> Download:
    facts = path.stat()
    made_at = as_utc(datetime.fromtimestamp(facts.st_mtime, UTC))
    return Download(path.name, made_at, made_at + KEPT_FOR, facts.st_size)


def _delete(paths: Iterator[Path]) -> None:
    for path in list(paths):
        try:
            shutil.rmtree(path) if path.is_dir() else path.unlink(missing_ok=True)
        except OSError:  # somebody is downloading it, and Windows holds it: the next round takes it
            logger.warning("%s could not be deleted yet.", path)
