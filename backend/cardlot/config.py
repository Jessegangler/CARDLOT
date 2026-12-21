"""Runtime settings, read from environment variables.

CARDLOT_DATA_DIR    folder for the SQLite database, uploaded files and backups (default ./data)
CARDLOT_DB_URL      SQLAlchemy URL; defaults to SQLite inside the data folder.
                    PostgreSQL works too, e.g. postgresql+psycopg://user:pass@host/cardlot
CARDLOT_SECRET_KEY  signs the login session cookie. MUST be set in production.
CARDLOT_COMPANY     company name printed on reports (Xero layout)
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    data_dir: Path
    db_url: str
    secret_key: str
    company_name: str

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
        secret_key=os.environ.get("CARDLOT_SECRET_KEY", "dev-only-change-me"),
        company_name=os.environ.get("CARDLOT_COMPANY", "JLJCARDLOT LLC"),
    )
