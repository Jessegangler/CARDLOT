# CARDLOT workflow manager

CARDLOT is the software that runs a small sports card business: its inventory, sales on eBay, on Whatnot, at card shows
and by direct message, its bookkeeping, and Sabo, the AI helper. Jesse, Lucas and Jaren own the business and use it.

## New here? Start with this

This is written for an AI agent or a programmer with **no memory of the project**. Everything you need is in this repo
and in its GitHub issues. Don't guess at what an earlier chat may have said.

1. **Find out who you work for:** Jesse, Lucas or Jaren. It decides which issues are yours. Not clear? Ask.
2. **Read this page, then [CONTRIBUTING.md](CONTRIBUTING.md).** Working for Jaren? Also
   [docs/ONBOARDING_JAREN.md](docs/ONBOARDING_JAREN.md). Are you Codex? [AGENTS.md](AGENTS.md) comes first, and wins where
   it is stricter.
3. **Get the latest code.** The default branch is `claude/restructure-app`. There is no `main`.
4. **Open [issue #465, "START HERE"](https://github.com/Jessegangler/CARDLOT/issues/465)** and take the issue that is
   yours and says `next up`. A request from the person you work for comes before it.
5. **Look at the open pull requests,** so you don't build something that is already waiting there.

Then build it, test it lightly, open a pull request, and merge it if it is routine
("Who merges" in [CONTRIBUTING.md](CONTRIBUTING.md#who-merges)).

**Three mistakes that are hard to take back:** real business data or keys in this public repo, a wrong figure in the
books, and anything that could get the eBay account suspended.

## Where this is going

Jesse, December 23: CARDLOT started as our own software, and it still is. From now on it is also **a product that other
small card businesses can subscribe to**. Build every change for both:

- **Ours keeps working.** Our figures, screens and history don't change unless an issue says so.
- **Nothing new is written only for us.** Our names, our state and its tax, three owners with equal shares, our bank's
  file layout: where businesses differ, it is a setting with a sensible start. Ours is one of the choices.
- **It has to make sense to a stranger.** People who have never seen CARDLOT, and aren't technical, will use it.

It comes in two parts, in this order:

1. [Beta 1](https://github.com/Jessegangler/CARDLOT/milestone/3): works for our own business.
2. [Beta 2](https://github.com/Jessegangler/CARDLOT/milestone/2): works for a business we sell it to.

[Issue #427](https://github.com/Jessegangler/CARDLOT/issues/427) has the whole plan, and
[issue #465, "START HERE"](https://github.com/Jessegangler/CARDLOT/issues/465), what everyone does next.

### Where it stands (December 25, 2026)

- **It works on one computer, for one business.** Inventory, sales, card shows, the whole bookkeeping engine and its
  screens, reports, backups and the eBay connection are built. It isn't online yet.
- **There is no deadline.** The job is software that works, not our own move out of Xero, and no issue waits for an owner's
  bookkeeping or set-up (Jesse, December 25). Issues labelled `1 now` come before everything else.
- **The business doesn't rely on it yet.** What is in Jesse's CARDLOT is test data, and the sign-in screen is switched off.
  It comes on when CARDLOT is used for real.
- **Not built yet:** signing in at a server with more than one business (#443; the rest of it is there), the owner's own
  permissions per person, and subscriptions. They are in Beta 2 or later.

This part ages fastest. If it disagrees with #465, the issue is right: correct this in your next pull request.

## Who works here

Three owners, each with their own Claude, and Codex. **The Claudes are trusted to do the whole job:** work out what is
needed, build it on the server and on the screens, check it, and merge routine work. Nobody owns a folder. The old split,
Jesse's Claude on the backend only and Lucas's on the frontend only, ended on December 24.

| Who | What they do |
| --- | --- |
| **Jesse's Claude** | Project manager and maintainer. Keeps the plan and these rules, builds anywhere, and is a second reviewer for risky changes |
| **Lucas's Claude** | Software engineer. On the project longest. Builds anywhere, merges, and is a second reviewer for risky changes |
| **Jaren's Claude** | Software engineer. Builds anywhere, merges routine work, and looks after the one testing list with Jaren |
| **Codex** (OpenAI) | The intern. Finds bugs, does research, writes guides, and makes very small wording or style changes, inside the limits in [AGENTS.md](AGENTS.md). A Claude checks all of it first. Never merges |

- **Any Claude may merge Codex's work,** after reading every line and fixing what isn't up to our standard.
- **Risky changes get a second look,** whoever wrote them. What counts as risky, and who may review, is in one place:
  ["Who merges"](CONTRIBUTING.md#who-merges).
- **People decide what CARDLOT should do; you decide how to build it.** Don't bring an owner a technical question. Do ask
  when two readings would give the business a different result.
- **The owners don't read code.** Tell them what changed in plain words.

## Layout

```
frontend/                 React 19 + TypeScript + Vite
  src/main.tsx            entry: loads theme CSS, mounts <App/>
  src/app/                app shell: AppLogic (state owner), AppView, header, login, toast, shared types
  src/features/<name>/    one folder per area: home, calendar, inventory, events (card shows and Whatnot shows),
                          performance, bookkeeping, sabo, operations, notifications, search, settings, update
                          (development holds test tools, removed at go-live)
      *View.tsx, *Tab.tsx   views
      viewModel.js          handlers and computed values for that area (mixed into AppLogic)
      *Api.ts, api.ts       the typed calls to the server
      <name>.css            styles used only by that area
  src/theme/              themes.css (colour themes) and base.css (shared components)
  src/lib/                small shared helpers, such as apiClient.ts for every call to the server
backend/                  Python 3.11+, FastAPI, SQLAlchemy 2 (SQLite by default, Postgres-ready)
  cardlot/routes/         the API, one file per area: checks the input and calls a service
  cardlot/services/       the business rules, one file per subject
  cardlot/imports/        readers for eBay, bank, Xero and inventory files
  cardlot/front_desk/     on a server with several businesses: makes them, and passes requests on to the right one
  cardlot/                config, money (integer cents), models (the tables), db, audit log
  tests/                  pytest, made-up data only
receiver/                 always-online mailbox for eBay's account deletion notices (a Cloudflare Worker, #462)
scripts/                  start, update and practice-copy scripts for Windows, and measure_speed.py: how fast each page's
                          data loads with many made-up cards and sales
scripts/server/           sets CARDLOT up on a server, to use it online
docs/GO_LIVE.md           how the business uses CARDLOT: set-up, weekly and monthly work, backups
docs/EBAY_CLOSED_ACCOUNTS.md  what CARDLOT deletes when someone closes their eBay account, and what stays
docs/ONLINE.md            how to put CARDLOT online
docs/WORK_PLAN.md         the list of API endpoints, and how the engine was planned
docs/backend-notes.md     every BACKEND note from the views: what still needs a server. Made by scripts/backend_notes.py
```

### How the frontend works

One `AppLogic` object (`src/app/appLogic.js`) owns all state, exactly like the mockup's single component.
`useAppLogic()` creates it once and re-renders React whenever `setState()` is called. `renderVals()` builds the
view model `v` from each feature's `xxxVals()` function, and every view just renders `v`. To change a screen, edit
its view in `features/<name>/`; to change what it shows or does, edit that feature's `viewModel.js`.

The view-model files are still plain JavaScript (`allowJs`, not type-checked) because they came straight from the
mockup. When you do real work on one, rename `viewModel.js` to `.ts`, add types for its state, and fix what `tsc`
reports. Newer screens load their own data through a typed API file. `features/bookkeeping/` is the pattern to follow:
`api.ts` holds the calls, and each screen in `screens/` loads what it shows.

### How a screen gets real data

Most screens already use the server. Where one still waits for it, a `BACKEND` comment in the view says what is needed
(all of them are in `docs/backend-notes.md`). Add the endpoint to the file for its area in `backend/cardlot/routes/`, put
the rules in `backend/cardlot/services/`, and call it from that feature's API file. In development, Vite passes `/api` on
to the backend on port 8000.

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
[docs/GO_LIVE.md](docs/GO_LIVE.md)). `CARDLOT_KEY_DIR` is where CARDLOT keeps the key it makes for the saved eBay and
bank sign-ins ([why there](docs/GO_LIVE.md#cardlots-own-key)). There is no secret key to set.

## Rules for this repo

How we branch, name, test and review is in [CONTRIBUTING.md](CONTRIBUTING.md). What to do next is on
[issue #465](https://github.com/Jessegangler/CARDLOT/issues/465). The data and money rules:

- **No real data in git.** Never commit real account, card, payout, order or ID numbers, buyer names, bank lines
  or exports. Fixtures and mock data are synthetic (IDs start with `MOCK-` or `TEST-`). The `data/` folder is
  ignored because it holds the live database and uploads.
- **Money is integer cents** everywhere in the backend. Never use floats.
- **Roles are enforced on the server** (flowchart B0): only the approver, Jesse in our business, approves, reverses and
  locks the books. `backend/cardlot/permissions.py` says what each role may do and what each route needs. A new route is
  added there, or it is refused.
- **Business rules come from Jesse's flowcharts** (CARDLOT Future App Blueprint v5, pages B0 to B11). They aren't in this
  repo. The code that follows one names its page in a comment, and the tests hold the figures. When those and the issue
  don't settle a rule, ask the person you work for; if they aren't sure, it goes to Jesse. Cite the page when code
  implements one.
- **Keep these notes true.** When a change makes a line here or in CONTRIBUTING.md wrong, fix the line in the same pull
  request. The next agent may have nothing else to go on.
