# CARDLOT workflow manager

The internal app for CARDLOT LLC: home and calendar, inventory, performance, bookkeeping, Sabo (the AI helper),
operations and notifications.

Right now the **frontend is a faithful port of the clickable mockup**: every screen looks and behaves like the
mockup, but all data is mock data. The **backend** is a FastAPI skeleton; the real bookkeeping engine is the next
step and will replace the Bookkeeping mock data first.

## Layout

```
frontend/                 React 19 + TypeScript + Vite
  src/main.tsx            entry: loads theme CSS, mounts <App/>
  src/app/                app shell: AppLogic (state owner), AppView, header, login, toast, shared types
  src/features/<name>/    one folder per area: home, calendar, inventory, performance, bookkeeping,
                          sabo, operations, notifications
      *View.tsx, *Tab.tsx   views (render only, read everything from the view model `v`)
      viewModel.js          handlers and computed values for that area (mixed into AppLogic)
      initialState.js       that area's slice of state (mock data for now)
      <name>.css            styles used only by that area
  src/theme/              themes.css (colour themes) and base.css (shared components)
  src/assets/             logo and Sabo avatar
  src/lib/css.ts          turns the mockup's inline CSS strings into React style objects
backend/                  Python 3.11+, FastAPI, SQLAlchemy 2 (SQLite by default, Postgres-ready)
  cardlot/                config, money (integer cents), models, db, audit log, file parsers, api
  tests/                  pytest, synthetic fixtures only
docs/backend-notes.md     every BACKEND note from the views, indexed by feature
scripts/backend_notes.py  regenerates docs/backend-notes.md
```

### How the frontend works

One `AppLogic` object (`src/app/appLogic.js`) owns all state, exactly like the mockup's single component.
`useAppLogic()` creates it once and re-renders React whenever `setState()` is called. `renderVals()` builds the
view model `v` from each feature's `xxxVals()` function, and every view just renders `v`. To change a screen, edit
its view in `features/<name>/`; to change what it shows or does, edit that feature's `viewModel.js`.

The view-model files are still plain JavaScript (`allowJs`, not type-checked) because they came straight from the
mockup. Convert a feature to TypeScript when you start real work on it: rename `viewModel.js` to `.ts`, add types
for its state slice, and fix what `tsc` reports. Bookkeeping goes first, as it gets wired to the API.

### How a screen gets real data

Each view has `BACKEND` comments naming the API call that replaces its mock data (see `docs/backend-notes.md`).
Build that endpoint in `backend/cardlot/api.py` (or a router module), call it from the feature's view model, and
keep the field names the view already uses. Vite proxies `/api` to the backend on port 8000 in development.

## Running it

Frontend (Node 20+):

```
cd frontend
npm install
npm run dev          # http://localhost:5173
npm run build        # type-check and production build
npm run lint         # ESLint
npm run format       # Prettier
npm test             # Vitest
```

Backend:

```
cd backend
python3 -m venv .venv && . .venv/bin/activate
pip install -e '.[dev]'
uvicorn cardlot.api:app --reload    # http://localhost:8000/api/health
pytest
ruff check . && ruff format .
```

Backend settings come from environment variables: `CARDLOT_DATA_DIR` (database and uploads, default `./data`),
`CARDLOT_DB_URL`, `CARDLOT_SECRET_KEY` (must be set in production) and `CARDLOT_COMPANY`.

## Rules for this repo

- **No real data in git.** Never commit real account, card, payout, order or ID numbers, buyer names, bank lines
  or exports. Fixtures and mock data are synthetic (IDs start with `MOCK-` or `TEST-`). The `data/` folder is
  ignored because it holds the live database and uploads.
- **Money is integer cents** everywhere in the backend. Never use floats.
- **Roles are enforced on the server** (flowchart B0): only Jesse approves, reverses and locks the books.
- Business rules come from the flowcharts (CARDLOT Future App Blueprint v5, pages B0 to B11). Cite the page in a
  comment when code implements one.

## Next step

The bookkeeping engine: chart of accounts, double-entry ledger, eBay payout import with auto-COGS, bank CSV import
and reconcile, month-end lock, reports in Xero layout, year-end export, and the Xero history import. Plaid and the
eBay API stay behind stub interfaces until they are connected.
