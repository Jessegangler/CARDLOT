"""Admin commands run on the server.

    python -m cardlot.manage add-user <username> <approver|partner|accountant> [--name "Display Name"]
    python -m cardlot.manage backup

add-user asks for the password on the terminal, so it never lands in shell history.
backup makes a checked backup now, in data/backups and in the second folder if there is one (safe while the app is
running, which also makes one a day by itself).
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
from .services.backups import BackupPlan, back_up, copy_to_second_folder


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m cardlot.manage")
    commands = parser.add_subparsers(dest="command", required=True)
    add_user = commands.add_parser("add-user", help="create a login")
    add_user.add_argument("username")
    add_user.add_argument("role", choices=[role.value for role in Role])
    add_user.add_argument("--name", default="")
    commands.add_parser("backup", help="back up the database and files now")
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
    plan = BackupPlan(settings.db_url, settings.files_dir, settings.backups_dir, settings.second_backup_dir)
    try:
        path = back_up(plan).path
    except BookkeepingError as refused:
        raise SystemExit(str(refused)) from refused
    try:
        copy_to_second_folder(plan)
    except BookkeepingError as refused:
        raise SystemExit(f"Saved {path}. {refused}") from refused
    return path


if __name__ == "__main__":
    main()
