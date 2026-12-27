"""The front desk's commands. On the server: ``cardlot-desk <command>``.

    cardlot-desk list
    cardlot-desk health
    cardlot-desk add "<business name>" <owner's email> <owner's username> [--name "<Owner's Name>"]
    cardlot-desk let-in <business number> <username> <email>
    cardlot-desk password-link <email>
    cardlot-desk second-step-off <email>
    cardlot-desk may-make-businesses <email>
    cardlot-desk may-help <email>
    cardlot-desk may-help-no-more <email>
    cardlot-desk ebay-off <business number>
    cardlot-desk ebay-on <business number>
    cardlot-desk ebay-notices

health shows how each business does: its version, when it was last used and backed up, what is broken, how far its
set-up is, and errors and slow pages of the last 7 days. Never its sales or books. add makes a new business and prints
a link for its first owner. let-in prints one for a login that a business has already: someone from a CARDLOT on a PC,
or an owner whose link was too old. Whoever opens the link gets that login, so give it only to that person. It works
once, for 7 days, and a password-link for an hour. ebay-off cuts one business off from eBay at once, when it breaks
eBay's rules: the others notice nothing. ebay-notices shows what to paste at eBay for its account deletion notices
(receiver/README.md).
"""

from __future__ import annotations

import argparse

from sqlalchemy.orm import Session, sessionmaker

from ..config import load_desk_settings
from ..db import make_session_factory, session_scope
from ..errors import BookkeepingError
from ..services import password_links, second_step
from . import accounts
from .businesses import DESK_DIR, MAKING, Businesses, Server
from .ebay_for_all import switch_ebay
from .new_business import NewBusiness, make
from .server import ThisServer
from .versions import Versions
from .watching import in_words

GET_IN = "{email} gets in with this link. It works once, for 7 days: {link}"
PASSWORD = "They pick a password here. It works once, for an hour: {link}"


def main() -> None:
    args = _parser().parse_args()
    businesses, server = Businesses(DESK_DIR), ThisServer()
    if args.command == "list":
        for business in businesses.all():
            state = business.state if business.state == MAKING or server.answers(business.number) else "doesn't answer"
            if business.delete_on is not None:
                state += f", closed by its owner and deleted on {business.delete_on.isoformat()}"
            print(f"{business.number}  {business.name}  ({state})")
        return
    if args.command == "health":
        print(in_words(businesses, server, Versions()))
        return
    settings = load_desk_settings()
    if args.command == "ebay-notices":
        if settings.notice_receiver is None:
            raise SystemExit("Set EBAY_NOTICES_URL and EBAY_NOTICES_PASSWORD first (receiver/README.md).")
        print(settings.notice_receiver.what_to_paste())
        return
    session_factory = make_session_factory(accounts.open_database(DESK_DIR))
    try:
        print(run(args, session_factory, businesses, server, settings.address))
    except BookkeepingError as problem:
        raise SystemExit(f"Nothing was changed: {problem}") from problem


def run(
    args: argparse.Namespace,
    session_factory: sessionmaker[Session],
    businesses: Businesses,
    server: Server,
    address: str,
) -> str:
    """Everything but ``list``, ``health`` and ``ebay-notices``. Answers what to print."""
    if args.command == "add":
        new = NewBusiness(args.business, args.email, args.username, args.name)
        made = make(session_factory, businesses, server, new, address, mailer=None)
        return f"{made.business.name} is business {made.business.number}.\n" + GET_IN.format(
            email=args.email, link=made.link
        )
    if args.command in ("ebay-off", "ebay-on"):
        return switch_ebay(businesses, server, args.number, args.command == "ebay-off")
    if args.command == "let-in":
        return _let_in(args, session_factory, businesses, address)
    with session_scope(session_factory) as session:
        person = accounts.load(session, args.email)
        if args.command == "password-link":
            return PASSWORD.format(link=password_links.new_link(session, person, address))
        if args.command == "second-step-off":
            second_step.switch_off(session, person, by=None)
            return f"{person.email} now signs in with only the password."
        if args.command in ("may-help", "may-help-no-more"):
            helps = args.command == "may-help"
            accounts.make_helper(session, person, helps)
            return f"{person.email} can {'now' if helps else 'no longer'} look at a business that lets support in."
        accounts.make_operator(session, person)
        return f"{person.email} can now make businesses on this server."


def _let_in(
    args: argparse.Namespace, session_factory: sessionmaker[Session], businesses: Businesses, address: str
) -> str:
    if args.number not in {business.number for business in businesses.open_ones()}:
        raise BookkeepingError(f"There is no business {args.number}.")
    with session_scope(session_factory) as session:
        link = accounts.new_login_link(session, args.number, args.username, "", args.email, address)
    return GET_IN.format(email=args.email, link=link)


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="cardlot-desk")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("list", help="show the businesses on this server")
    commands.add_parser("health", help="show how each business does, without its sales or books")
    add = commands.add_parser("add", help="make a new business with its first owner")
    add.add_argument("business")
    add.add_argument("email", help="the owner's, to sign in with")
    add.add_argument("username", help="the owner's name in the business: one word")
    add.add_argument("--name", default="", help="the owner's name in full")
    let_in = commands.add_parser("let-in", help="let someone with a login at a business sign in here")
    let_in.add_argument("number", type=int)
    let_in.add_argument("username")
    let_in.add_argument("email")
    for command, does in (("ebay-off", "cut a business off from eBay"), ("ebay-on", "let it use eBay again")):
        commands.add_parser(command, help=does).add_argument("number", type=int)
    commands.add_parser("ebay-notices", help="show what to paste at eBay for its account deletion notices")
    for command, does in (
        ("password-link", "a link to pick a new password"),
        ("second-step-off", "for who lost their phone and their recovery codes"),
        ("may-make-businesses", "let someone make businesses from their browser"),
        ("may-help", "let someone look, as support, at a business whose owner allows it for 24 hours"),
        ("may-help-no-more", "stop that"),
    ):
        commands.add_parser(command, help=does).add_argument("email")
    return parser


if __name__ == "__main__":
    main()
