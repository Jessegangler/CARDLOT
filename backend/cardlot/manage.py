"""Admin commands run on the server.

    python -m cardlot.manage add-user <username> <approver|partner|accountant> [--name "Display Name"]
    python -m cardlot.manage password-link <username>
    python -m cardlot.manage second-step-off <username>
    python -m cardlot.manage backup
    python -m cardlot.manage restore <file>
    python -m cardlot.manage ebay-notices

add-user asks for the password on the terminal, so it never lands in shell history.
password-link prints a link to pick a new password, for someone who forgot theirs. Give it only to that person.
second-step-off is for someone who lost both their phone and their recovery codes. Make sure it is really them.
backup makes a checked backup now, in data/backups and in the second folder if there is one (safe while the app is
running, which also makes one a day by itself).
restore puts a backup in place of the books, with CARDLOT closed. The books as they were are saved first.
ebay-notices shows what to paste at eBay for its account deletion notices (receiver/README.md).
"""

from __future__ import annotations

import argparse
import getpass
from pathlib import Path

from sqlalchemy import select

from .config import Settings, load_settings
from .db import init_db, make_engine, make_session_factory, session_scope
from .errors import BookkeepingError
from .models import Role, User
from .services import password_links, second_step
from .services.auth import create_user
from .services.backups import BackupPlan, back_up, copy_to_second_folder
from .services.restore_pending import restore_from_command_line


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m cardlot.manage")
    commands = parser.add_subparsers(dest="command", required=True)
    add_user = commands.add_parser("add-user", help="create a login")
    add_user.add_argument("username")
    add_user.add_argument("role", choices=[role.value for role in Role])
    add_user.add_argument("--name", default="")
    password_link = commands.add_parser("password-link", help="make a link to pick a new password")
    password_link.add_argument("username")
    step_off = commands.add_parser("second-step-off", help="let someone sign in with only their password")
    step_off.add_argument("username")
    commands.add_parser("backup", help="back up the database and files now")
    restore_command = commands.add_parser("restore", help="put a backup in place of the books, with CARDLOT closed")
    restore_command.add_argument("file", type=Path)
    commands.add_parser("ebay-notices", help="show what to paste at eBay for its account deletion notices")
    args = parser.parse_args()

    settings = load_settings()
    if args.command == "backup":
        print(f"Saved {backup_database(settings)}.")
        return
    if args.command == "restore":
        print(restore_backup(settings, args.file))
        return
    if args.command == "ebay-notices":
        print(what_to_paste_at_ebay(settings))
        return
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    engine = make_engine(settings.db_url)
    init_db(engine)
    if args.command in ("password-link", "second-step-off"):
        with session_scope(make_session_factory(engine)) as session:
            user = session.scalar(select(User).where(User.username == args.username))
            if user is None:
                raise SystemExit(f"There is no login {args.username}.")
            if args.command == "second-step-off":
                second_step.switch_off(session, user, by=None)
                print(f"{user.username} now signs in with only the password.")
                return
            try:
                link = password_links.new_link(session, user, settings.address)
            except BookkeepingError as refused:
                raise SystemExit(str(refused)) from refused
            print(f"Works once, for an hour: {link}")
        return
    password = getpass.getpass("Password: ")
    with session_scope(make_session_factory(engine)) as session:
        create_user(session, args.username, password, Role(args.role), args.name)
    print(f"Created {args.username}.")


def backup_database(settings: Settings) -> Path:
    plan = _backup_plan(settings)
    try:
        path = back_up(plan).path
    except BookkeepingError as refused:
        raise SystemExit(str(refused)) from refused
    try:
        copy_to_second_folder(plan)
    except BookkeepingError as refused:
        raise SystemExit(f"Saved {path}. {refused}") from refused
    return path


def restore_backup(settings: Settings, backup: Path) -> str:
    try:
        restored = restore_from_command_line(_backup_plan(settings), backup)
    except BookkeepingError as refused:
        raise SystemExit(str(refused)) from refused
    contents = restored.contents
    done = f"Restored {backup.name}: {contents.journal_entries} journal entries and {contents.cards} cards."
    if restored.saved_first is not None:
        done += f"\nThe books as they were are in {restored.saved_first}."
    done += "\nOn a new PC, set the same bank and eBay keys as before: then both work without connecting them again."
    return done


def what_to_paste_at_ebay(settings: Settings) -> str:
    receiver = settings.notice_receiver
    if receiver is None:
        raise SystemExit("Set EBAY_NOTICES_URL and EBAY_NOTICES_PASSWORD first (receiver/README.md).")
    return f"Address: {receiver.address_for_ebay}\nVerification token: {receiver.verification_token}"


def _backup_plan(settings: Settings) -> BackupPlan:
    return BackupPlan(
        settings.db_url,
        settings.files_dir,
        settings.backups_dir,
        settings.second_backup_dir,
        choice_allowed=not settings.practice_copy,  # the practice copy never uses the folder picked in Settings
    )


if __name__ == "__main__":
    main()
