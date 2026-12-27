"""What the sign-in page shows of the business (#494): nothing, until the owner puts its name and logo there.

Everyone who can open the page sees it, also without a login. So it starts off, and never holds more than these two."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from sqlalchemy.orm import Session

from ..errors import NotFound
from ..models import BusinessChoice, User
from ..permissions import Permission, require
from . import business, business_choices, business_logo

SIGN_IN_PAGE = "sign_in_page"


@dataclass(frozen=True)
class SignInPage:
    shows_business: bool
    name: str = ""
    has_logo: bool = False


def sign_in_page(session: Session) -> SignInPage:
    row = session.get(BusinessChoice, SIGN_IN_PAGE)
    if row is None or not row.value["shows_business"]:
        return SignInPage(shows_business=False)
    profile = business.profile(session)
    # Saved without a name to show, the profile has the legal name there too (business.save). Nobody chose to show that.
    is_legal_name = profile.display_name.casefold() == profile.legal_name.casefold()
    return SignInPage(True, name="" if is_legal_name else profile.display_name, has_logo=bool(profile.logo_name))


def save(session: Session, user: User | None, shows_business: bool) -> SignInPage:
    require(user, "change the sign-in page", Permission.BUSINESS)
    said = f"name and logo on the sign-in page: {'shown' if shows_business else 'not shown'}"
    business_choices.save(session, user, SIGN_IN_PAGE, {"shows_business": shows_business}, said)
    return sign_in_page(session)


def logo_path(session: Session, files_dir: Path | None) -> Path:
    if not sign_in_page(session).shows_business:
        raise NotFound("There is no logo.")
    return business_logo.logo_path(session, files_dir)
