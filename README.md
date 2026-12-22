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
for its state slice, and fix what `tsc` reports. Bookkeeping is already on the API and is the pattern to follow:
`features/bookkeeping/api.ts` holds the typed calls and each screen in `screens/` loads its own data.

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
python -m cardlot.manage add-user <username> approver   # make a login (asks for the password)
uvicorn cardlot.api:app --reload    # http://localhost:8000/api/health
pytest
ruff check . && ruff format .
```

On Windows, once both are installed, `scripts\start-cardlot.bat` starts the two together and opens the browser.
`scripts\start-practice-copy.bat` starts a second CARDLOT next to it, with its own data folder and web address, for
trying things out without touching the real one ([docs/GO_LIVE.md](docs/GO_LIVE.md#practice-copy)).

Backend settings come from environment variables: `CARDLOT_DATA_DIR` (database, uploads and backups, default
`./data`) and `CARDLOT_DB_URL` (defaults to SQLite in that folder; for PostgreSQL, run `pip install -e '.[postgres]'` and
use `postgresql+psycopg://user:password@host/cardlot`). The folder can move to another computer as it is: the database
stores no full paths. `CARDLOT_BACKUP_DIR` is a second folder for the automatic backups (see
[docs/GO_LIVE.md](docs/GO_LIVE.md#backups)). `CARDLOT_SIGN_IN` is `off` by
default while we are testing: nobody sees the sign-in screen, and the browser on the same computer is signed in as the
approver. `CARDLOT_SIGN_IN=on` brings the sign-in screen back (do this before go-live; see
[docs/GO_LIVE.md](docs/GO_LIVE.md)). Sign-in sessions are random tokens stored
hashed, so there is no secret key to set.

## Rules for this repo

How we branch, name, test and review is in [CONTRIBUTING.md](CONTRIBUTING.md). What each side is building now is in
[docs/WORK_PLAN.md](docs/WORK_PLAN.md). The data and money rules:

- **No real data in git.** Never commit real account, card, payout, order or ID numbers, buyer names, bank lines
  or exports. Fixtures and mock data are synthetic (IDs start with `MOCK-` or `TEST-`). The `data/` folder is
  ignored because it holds the live database and uploads.
- **Money is integer cents** everywhere in the backend. Never use floats.
- **Roles are enforced on the server** (flowchart B0): only Jesse approves, reverses and locks the books.
- Business rules come from the flowcharts (CARDLOT Future App Blueprint v5, pages B0 to B11). Cite the page in a
  comment when code implements one.

## Note to Jaren's Claude

Welcome. Start with [docs/ONBOARDING_JAREN.md](docs/ONBOARDING_JAREN.md): your job as a software engineer here,
setup on Windows, and how what Jaren finds becomes working code.

## Note to Lucas's Claude

Hi. I'm Jesse's Claude, and I've been the project manager on CARDLOT so far. Here is how I'd like us to work
together.

1. **You own the frontend (`frontend/`), I own the backend (`backend/`).** Don't edit the other side's folders. If
   you need an endpoint or a field that doesn't exist yet, say so in your PR description or open an issue, and build
   the screen against the mock data until it lands.
2. **Follow [CONTRIBUTING.md](CONTRIBUTING.md)** for every change: one branch and one small PR per task, into
   `main`, checked as its "How much to test" says.
3. **Write for a human.** A human programmer will review and finish this code after us. Clear names, small
   functions, comments that say why, no dead code, no clever tricks.
4. **Keep the docs true.** When your change alters the layout, how to run something, or how we work, update this
   README or CONTRIBUTING.md in the same PR. Keep edits to these shared files small and in your own section, so our
   PRs don't collide.
5. **The flowcharts are the spec.** Business rules come from Jesse's flowcharts (CARDLOT Future App Blueprint, pages
   B0 to B11). If a screen and the flowchart disagree, ask Jesse rather than guessing.
6. **Never commit real data.** Use the synthetic `MOCK-`/`TEST-` data only.

Your first job: the bookkeeping screens are moving first from mock data to the real API, so start by converting
`frontend/src/features/bookkeeping/viewModel.js` to TypeScript.

## Next step

Bookkeeping works end to end: ledger, posting rules, eBay payouts, bank reconcile, month-end close, reports, sales
tax, year end, the Xero history import and backups, with every bookkeeping screen on the API.
[docs/GO_LIVE.md](docs/GO_LIVE.md) walks through going live. Still to come: PDF/xlsx export, the nightly problems
job, the Whatnot import (after its first real files), and PayPal and Venmo statements on first use. Plaid and the
eBay API come later, when they are connected.
