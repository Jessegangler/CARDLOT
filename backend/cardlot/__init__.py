"""CARDLOT workflow manager backend: the bookkeeping engine and its HTTP API.

Layout (see backend/README.md):

* ``cardlot.config``   settings from environment variables
* ``cardlot.money``    integer-cent money helpers (never use floats for money)
* ``cardlot.models``   database tables (SQLAlchemy ORM)
* ``cardlot.db``       engine and session helpers
* ``cardlot.audit``    append-only audit log
* ``cardlot.services`` business logic: chart of accounts, ledger (drafts, posting, reversals)
* ``cardlot.imports``  file parsers (eBay payout CSV, bank CSV; Xero exports next)
* ``cardlot.api``      the FastAPI app the React frontend talks to under /api
"""

__version__ = "0.1.0"
