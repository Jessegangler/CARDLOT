"""Making a business with its first owner (#443): from the screen or with ``cardlot-desk add``, the same way."""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy.orm import Session, sessionmaker

from ..db import session_scope
from ..mailer import Mailer
from ..services import password_links
from . import accounts
from .businesses import Business, Businesses, Server

SUBJECT = "Your CARDLOT is ready"
MAIL = """CARDLOT for {business} is ready. You are its owner.

{how}

Sign in with this email address: {address}
"""
WITH_LINK = "Pick your password here, within an hour:\n{link}"
WITH_LOGIN = "You have a login here already, so sign in as you always do and pick {business}."


@dataclass(frozen=True)
class NewBusiness:
    name: str
    owner_email: str
    owner_username: str
    owner_name: str = ""


@dataclass(frozen=True)
class Made:
    """``link``: with which the owner picks a password, or None when they have one."""

    business: Business
    link: str | None
    emailed: bool


def make(
    session_factory: sessionmaker[Session],
    businesses: Businesses,
    server: Server,
    new: NewBusiness,
    address: str,
    mailer: Mailer | None,
) -> Made:
    email = password_links.clean_email(new.owner_email)
    link: str | None = None

    def welcome(business: Business) -> None:
        nonlocal link
        desk_key = accounts.new_key()
        owner = {"username": new.owner_username, "display_name": new.owner_name, "email": email}
        server.ask(business.number, "first-owner", {"business_name": business.name, "desk_key": desk_key, **owner})
        with session_scope(session_factory) as session:
            person = accounts.find(session, email) or accounts.add_person(session, email, new.owner_name)
            accounts.add_membership(session, person, business.number, desk_key)
            link = accounts.first_link(session, person, address)

    business = businesses.make(server, new.name, welcome)
    how = WITH_LINK.format(link=link) if link else WITH_LOGIN.format(business=business.name)
    text = MAIL.format(business=business.name, how=how, address=address)
    emailed = mailer is not None and mailer.send_or_log(email, SUBJECT, text)
    return Made(business, link, emailed)
