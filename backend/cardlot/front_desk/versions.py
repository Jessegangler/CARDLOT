"""Which version of CARDLOT each business on a server runs (#445). They get a new one in waves, so for a while there are
two next to each other. Each is whole: its own code, packages and screens (scripts/server/build-version.sh).

    /opt/cardlot-versions/<commit>        a version
    /opt/cardlot-versions/business/<n>    a link to the version of business <n>, which cardlot@<n>.service starts
    /opt/cardlot-versions/closed/<n>      while this is there, business <n> doesn't open: its books are being put back
    /opt/cardlot-versions/desk            a link to the front desk's, and to what a new business starts with

Only root can change these: cardlot-update (server_updater.py).
"""

from __future__ import annotations

import os
import re
from pathlib import Path

VERSIONS = Path("/opt/cardlot-versions")
DESK, BUSINESSES, CLOSED = "desk", "business", "closed"
HEADER, COOKIE = "x-cardlot-version", "cardlot_version"
COMMIT = re.compile("[0-9a-f]{40}")
PAGE = "frontend/dist/index.html"


class Versions:
    def __init__(self, root: Path = VERSIONS) -> None:
        self.root = root

    def folder(self, version: str) -> Path:
        return self.root / version

    def of_desk(self) -> str:
        return self._behind(self.root / DESK)

    def of(self, number: int) -> str:
        """One that never opened yet has no link: it starts with the front desk's."""
        return self._behind(self._link(number)) or self.of_desk()

    def use(self, number: int, version: str) -> None:
        self._point(self._link(number), version)

    def use_at_desk(self, version: str) -> None:
        self._point(self.root / DESK, version)

    def is_kept_closed(self, number: int) -> bool:
        return (self.root / CLOSED / str(number)).exists()

    def keep_closed(self, number: int) -> None:
        """Also when the server starts again (cardlot@.service)."""
        (self.root / CLOSED).mkdir(exist_ok=True)
        (self.root / CLOSED / str(number)).touch()

    def may_open(self, number: int) -> None:
        (self.root / CLOSED / str(number)).unlink(missing_ok=True)

    def page(self, version: str) -> str:
        """The page that starts the screens of this version, or of the front desk's if it isn't here (any more). It
        says which one it is, so that the browser can tell when the business has another one
        (frontend/src/lib/version.ts)."""
        if not COMMIT.fullmatch(version) or not (self.folder(version) / PAGE).exists():
            version = self.of_desk()
        text = (self.folder(version) / PAGE).read_text(encoding="utf-8")
        return text.replace("<head>", f'<head>\n    <meta name="cardlot-version" content="{version}" />', 1)

    def _link(self, number: int) -> Path:
        return self.root / BUSINESSES / str(number)

    @staticmethod
    def _behind(link: Path) -> str:
        try:
            return Path(os.readlink(link)).name
        except OSError:
            return ""

    def _point(self, link: Path, version: str) -> None:
        """In one move: the server can stop at any moment, and there is always a version behind the link."""
        link.parent.mkdir(exist_ok=True)
        new = link.with_name(link.name + ".new")
        new.unlink(missing_ok=True)
        new.symlink_to(self.folder(version))
        new.replace(link)
