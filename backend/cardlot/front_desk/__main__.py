"""The front desk's commands. On the server: ``cardlot-desk <command>``.

    cardlot-desk list
    cardlot-desk add "<business name>" <owner's email> <owner's username> [--name "<Owner's Name>"]
    cardlot-desk let-in <business number> <username> <email>
    cardlot-desk password-link <email>
    cardlot-desk second-step-off <email>
    cardlot-desk may-make-businesses <email>

add makes a new business and prints a link for its first owner to pick a password. let-in is for a login that a business
has already, such as after moving a CARDLOT from a PC: from then on this person signs in with that email address. The
links work once, for an hour: give them only to that person.
"""

from __future__ import annotations

import argparse

from sqlalchemy.orm import Session, sessionmaker

from ..config import load_desk_settings
from ..db import make_session_factory, session_scope
from ..errors import BookkeepingError
from ..services import password_links, second_step
from . import accounts
from .businesses import DESK_DIR, OPEN, Businesses, Server
from .new_business import NewBusiness, make
from .server import ThisServer

LINK = "They pick a password here. It works once, for an hour: {link}"
HAS_PASSWORD = "They sign in with the password they have."


def main() -> None:
    args = _parser().parse_args()
    businesses, server = Businesses(DESK_DIR), ThisServer()
    if args.command == "list":
        for business in businesses.all():
            state = business.state if business.state != OPEN or server.answers(business.number) else "doesn't answer"
            print(f"{business.number}  {business.name}  ({state})")
        return
    session_factory = make_session_factory(accounts.open_database(DESK_DIR))
    try:
        print(run(args, session_factory, businesses, server, load_desk_settings().address))
    except BookkeepingError as problem:
        raise SystemExit(f"Nothing was changed: {problem}") from problem


def run(
    args: argparse.Namespace,
    session_factory: sessionmaker[Session],
    businesses: Businesses,
    server: Server,
    address: str,
) -> str:
    """Everything but ``list``. Answers what to print."""
    if args.command == "add":
        new = NewBusiness(args.business, args.email, args.username, args.name)
        made = make(session_factory, businesses, server, new, address, mailer=None)
        return f"{made.business.name} is business {made.business.number}.\n{_how_to_get_in(made.link)}"
    if args.command == "let-in":
        return _let_in(args, session_factory, businesses, server, address)
    with session_scope(session_factory) as session:
        person = accounts.load(session, args.email)
        if args.command == "password-link":
            return LINK.format(link=password_links.new_link(session, person, address))
        if args.command == "second-step-off":
            second_step.switch_off(session, person, by=None)
            return f"{person.email} now signs in with only the password."
        accounts.make_operator(session, person)
        return f"{person.email} can now make businesses on this server."


def _let_in(
    args: argparse.Namespace,
    session_factory: sessionmaker[Session],
    businesses: Businesses,
    server: Server,
    address: str,
) -> str:
    if args.number not in {business.number for business in businesses.open_ones()}:
        raise BookkeepingError(f"There is no business {args.number}.")
    desk_key = accounts.new_key()
    email = password_links.clean_email(args.email)
    server.ask(args.number, "let-in", {"username": args.username, "desk_key": desk_key, "email": email})
    with session_scope(session_factory) as session:
        person = accounts.find(session, email) or accounts.add_person(session, email, args.username)
        accounts.add_membership(session, person, args.number, desk_key)
        link = accounts.first_link(session, person, address)
    return f"{email} is {args.username} at business {args.number}.\n{_how_to_get_in(link)}"


def _how_to_get_in(link: str | None) -> str:
    return LINK.format(link=link) if link else HAS_PASSWORD


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="cardlot-desk")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("list", help="show the businesses on this server")
    add = commands.add_parser("add", help="make a new business with its first owner")
    add.add_argument("business")
    add.add_argument("email", help="the owner's, to sign in with")
    add.add_argument("username", help="the owner's name in the business: one word")
    add.add_argument("--name", default="", help="the owner's name in full")
    let_in = commands.add_parser("let-in", help="let someone with a login at a business sign in here")
    let_in.add_argument("number", type=int)
    let_in.add_argument("username")
    let_in.add_argument("email")
    for command, does in (
        ("password-link", "a link to pick a new password"),
        ("second-step-off", "for who lost their phone and their recovery codes"),
        ("may-make-businesses", "let someone make businesses from their browser"),
    ):
        commands.add_parser(command, help=does).add_argument("email")
    return parser


if __name__ == "__main__":
    main()
