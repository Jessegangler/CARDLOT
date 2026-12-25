"""The practice copy: a second CARDLOT for trying a month out, started by scripts/start-practice-copy.bat (issue #140).

It must never open the real books. A folder it made holds a marker file, and it refuses any other folder that already
has something in it, so a wrong CARDLOT_DATA_DIR stops it before it touches anything.

The tools that clear all the data (development/) ask ``refuse_real_books`` first, every time.
"""

from __future__ import annotations

from pathlib import Path

from sqlalchemy.orm import Session

from .errors import PermissionDenied

MARKER_FILE_NAME = "PRACTICE COPY - not the real books.txt"
MARKER_TEXT = "This folder belongs to the CARDLOT practice copy. The real books are in another folder.\n"


def open_practice_folder(data_dir: Path) -> None:
    """Make the practice copy's folder the first time, and refuse one that is not its own."""
    marker = data_dir / MARKER_FILE_NAME
    if marker.exists():
        return
    if data_dir.exists() and any(data_dir.iterdir()):
        raise ValueError(
            f"The practice copy will not open {data_dir}: the folder is not empty and the practice copy did not make "
            "it, so it could be the real books. Nothing was changed."
        )
    data_dir.mkdir(parents=True, exist_ok=True)
    marker.write_text(MARKER_TEXT, encoding="utf-8")


def refuse_real_books(started_as_practice_copy: bool, session: Session, *kept_files: Path | None) -> None:
    """Raise unless this is certainly the practice copy. The setting alone doesn't count: the folder of the database
    that is open now, asked from SQLite itself, must hold the marker file, and ``kept_files`` (the database file and
    folders that are about to be used) must really be in that same folder, also after following links. Whatever can't
    be checked is refused."""
    try:
        certain = started_as_practice_copy is True and _all_in_practice_folder(_open_database(session), kept_files)
    except OSError:
        certain = False
    if not certain:
        raise PermissionDenied("This only works in the practice copy. Nothing was changed.")


def _open_database(session: Session) -> Path | None:
    connection = session.connection()
    if connection.dialect.name != "sqlite":
        return None
    rows = connection.exec_driver_sql("PRAGMA database_list")
    open_files = {name: file for _, name, file in rows if name != "temp"}  # SQLite's own scratch space
    # One in memory has no file, and a second one attached could be anything.
    if set(open_files) != {"main"} or not open_files["main"]:
        return None
    return Path(open_files["main"]).resolve(strict=True)


def _all_in_practice_folder(database: Path | None, kept_files: tuple[Path | None, ...]) -> bool:
    if database is None or None in kept_files:
        return False
    folder = database.parent
    marker = folder / MARKER_FILE_NAME
    if marker.is_symlink() or not marker.is_file() or marker.read_text(encoding="utf-8") != MARKER_TEXT:
        return False
    return all(path.resolve().parent.samefile(folder) for path in kept_files)
