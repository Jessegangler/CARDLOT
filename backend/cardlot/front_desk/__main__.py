"""The front desk's commands. On the server: ``cardlot-desk <command>``.

    cardlot-desk list
    cardlot-desk add "<business name>" <owner's username> [--name "<Owner's Name>"]

add makes a new business and prints a link for its first owner to pick a password. It works once, for an hour: give it
only to that person.
"""

from __future__ import annotations

import argparse

from .businesses import Businesses, DeskProblem, Owner
from .server import ThisServer


def main() -> None:
    parser = argparse.ArgumentParser(prog="cardlot-desk")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("list", help="show the businesses on this server")
    add = commands.add_parser("add", help="make a new business with its first owner")
    add.add_argument("business")
    add.add_argument("username")
    add.add_argument("--name", default="", help="the owner's name")
    args = parser.parse_args()

    businesses, server = Businesses(), ThisServer()
    if args.command == "list":
        for business in businesses.all():
            state = business.state if business.state != "open" or server.answers(business.number) else "doesn't answer"
            print(f"{business.number}  {business.name}  ({state})")
        return
    try:
        business, link = businesses.make(server, args.business, Owner(args.username, args.name))
    except DeskProblem as problem:
        raise SystemExit(f"No business was made: {problem}") from problem
    print(f"{business.name} is business {business.number}.")
    print(f"{args.username} picks a password here. It works once, for an hour: {link}")


if __name__ == "__main__":
    main()
