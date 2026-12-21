"""Runtime settings, read from environment variables.

CARDLOT_DATA_DIR    folder for the SQLite database, uploaded files and backups (default ./data)
CARDLOT_DB_URL      SQLAlchemy URL; defaults to SQLite inside the data folder.
                    PostgreSQL works too, e.g. postgresql+psycopg://user:pass@host/cardlot
CARDLOT_AUTO_SIGN_IN_USER
                    TESTING ONLY. A username: browsers on this computer are signed in as that user without
                    typing a password. Unset (the default) means everyone signs in normally. Turn it off before
                    go-live (docs/GO_LIVE.md).
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

# The business name shown at the top of the bookkeeping screens and on printed reports.
ORGANISATION_NAME = "JLJCARDLOT LLC"


@dataclass(frozen=True)
class Settings:
    data_dir: Path
    db_url: str
    auto_sign_in_user: str | None = None

    @property
    def files_dir(self) -> Path:
        return self.data_dir / "files"

    @property
    def backups_dir(self) -> Path:
        return self.data_dir / "backups"


def load_settings() -> Settings:
    data_dir = Path(os.environ.get("CARDLOT_DATA_DIR", "data")).resolve()
    db_url = os.environ.get("CARDLOT_DB_URL") or f"sqlite:///{data_dir / 'cardlot.db'}"
    return Settings(
        data_dir=data_dir,
        db_url=db_url,
        auto_sign_in_user=os.environ.get("CARDLOT_AUTO_SIGN_IN_USER", "").strip().lower() or None,
    )
