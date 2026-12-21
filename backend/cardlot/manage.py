"""Admin commands run on the server.

    python -m cardlot.manage add-user <username> <approver|partner|accountant> [--name "Display Name"]
    python -m cardlot.manage backup

add-user asks for the password on the terminal, so it never lands in shell history.
backup copies the SQLite database to data/backups/cardlot-<date-time>.db (safe while the app is running).
"""

from __future__ import annotations

import argparse
import getpass
from pathlib import Path

from .config import Settings, load_settings
from .db import init_db, make_engine, make_session_factory, session_scope
from .errors import BookkeepingError
from .models import Role
from .services.auth import create_user
from .services.backups import save_backup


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
    try:
        return save_backup(settings.db_url, settings.backups_dir)
    except BookkeepingError as refused:
        raise SystemExit(str(refused)) from refused


if __name__ == "__main__":
    main()
