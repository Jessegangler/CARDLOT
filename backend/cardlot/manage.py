"""Admin commands run on the server.

    python -m cardlot.manage add-user <username> <approver|partner|accountant> [--name "Display Name"]
    python -m cardlot.manage backup

add-user asks for the password on the terminal, so it never lands in shell history.
backup copies the SQLite database to data/backups/cardlot-<date-time>.db (safe while the app is running).
"""

from __future__ import annotations

import argparse
import getpass
import sqlite3
from datetime import UTC, datetime
from pathlib import Path

from .config import Settings, load_settings
from .db import init_db, make_engine, make_session_factory, session_scope
from .models import Role
from .services.auth import create_user

SQLITE_URL_PREFIX = "sqlite:///"


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m cardlot.manage")
    commands = parser.add_subparsers(dest="command", required=True)
    add_user = commands.add_parser("add-user", help="create a login")
    add_user.add_argument("username")
    add_user.add_argument("role", choices=[role.value for role in Role])
    add_user.add_argument("--name", default="")
    commands.add_parser("backup", help="copy the database to data/backups")
    args = parser.parse_args()

    settings = load_settings()
    if args.command == "backup":
        print(f"Saved {backup_database(settings)}.")
        return
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    engine = make_engine(settings.db_url)
    init_db(engine)
    password = getpass.getpass("Password: ")
    with session_scope(make_session_factory(engine)) as session:
        create_user(session, args.username, password, Role(args.role), args.name)
    print(f"Created {args.username}.")


def backup_database(settings: Settings) -> Path:
    """Copy the live SQLite database with SQLite's own backup API, so a backup taken mid-write is still whole."""
    if not settings.db_url.startswith(SQLITE_URL_PREFIX):
        raise SystemExit("backup works for the SQLite database; back up PostgreSQL with pg_dump.")
    source_path = settings.db_url.removeprefix(SQLITE_URL_PREFIX)
    settings.backups_dir.mkdir(parents=True, exist_ok=True)
    target = settings.backups_dir / f"cardlot-{datetime.now(UTC):%Y%m%d-%H%M%S}.db"
    with sqlite3.connect(source_path) as source, sqlite3.connect(target) as copy:
        source.backup(copy)
    return target


if __name__ == "__main__":
    main()
