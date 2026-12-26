"""Making a business with its first owner (#443): from the screen or with ``cardlot-desk add``, the same way."""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy.orm import Session, sessionmaker

from ..db import session_scope
from ..mailer import Mailer
from ..services import password_links
from ..services.invitations import WORKS_FOR
from . import accounts
from .businesses import Business, Businesses, Server

SUBJECT = "Your CARDLOT is ready"
MAIL = """CARDLOT for {business} is ready. You are its owner.

Open it here, within {days} days:
{link}

The link works once and is only for you.
"""


@dataclass(frozen=True)
class NewBusiness:
    name: str
    owner_email: str
    owner_username: str
    owner_name: str = ""


@dataclass(frozen=True)
class Made:
    """``link``: with which the owner gets in. Never by their address alone: nobody has shown that it is theirs."""

    business: Business
    link: str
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
    link = ""

    def welcome(business: Business) -> None:
        nonlocal link
        owner = {"username": new.owner_username, "display_name": new.owner_name}
        server.ask(business.number, "first-owner", {"business_name": business.name, **owner})
        with session_scope(session_factory) as session:
            link = accounts.new_login_link(session, business.number, new.owner_username, new.owner_name, email, address)

    business = businesses.make(server, new.name, welcome)
    text = MAIL.format(business=business.name, days=WORKS_FOR.days, link=link)
    emailed = mailer is not None and mailer.send_or_log(email, SUBJECT, text)
    return Made(business, link, emailed)
