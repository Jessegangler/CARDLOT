"""Admin commands run on the server.

    python -m cardlot.manage add-user <username> <approver|partner|accountant> [--name "Display Name"]

The password is asked for on the terminal, so it never lands in shell history.
"""

from __future__ import annotations

import argparse
import getpass

from .config import load_settings
from .db import init_db, make_engine, make_session_factory, session_scope
from .models import Role
from .services.auth import create_user


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m cardlot.manage")
    commands = parser.add_subparsers(dest="command", required=True)
    add_user = commands.add_parser("add-user", help="create a login")
    add_user.add_argument("username")
    add_user.add_argument("role", choices=[role.value for role in Role])
    add_user.add_argument("--name", default="")
    args = parser.parse_args()

    settings = load_settings()
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    engine = make_engine(settings.db_url)
    init_db(engine)
    password = getpass.getpass("Password: ")
    with session_scope(make_session_factory(engine)) as session:
        create_user(session, args.username, password, Role(args.role), args.name)
    print(f"Created {args.username}.")


if __name__ == "__main__":
    main()
