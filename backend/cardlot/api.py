"""FastAPI app. The React frontend calls it under /api (Vite proxies /api to port 8000 in dev).

Run:  uvicorn cardlot.api:app --reload
"""

from __future__ import annotations

from fastapi import FastAPI

from . import __version__
from .config import load_settings
from .db import init_db, make_engine, make_session_factory, session_scope
from .services.chart import seed_chart_of_accounts

settings = load_settings()
settings.data_dir.mkdir(parents=True, exist_ok=True)
engine = make_engine(settings.db_url)
init_db(engine)
session_factory = make_session_factory(engine)
with session_scope(session_factory) as startup_session:
    seed_chart_of_accounts(startup_session)

app = FastAPI(title="CARDLOT", version=__version__)


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok", "version": __version__}
