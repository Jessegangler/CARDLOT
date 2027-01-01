# How code is written here

For everyone who writes code here: every Claude, Codex, and the human programmer who will review and finish the code
later. Write every change so that a person who has never seen this repo can read it, understand why it exists, and change
it safely.

How a change goes from a branch to a pull request is in [build-a-change](.claude/skills/build-a-change/SKILL.md). The rules
that always hold are on the start page, [AGENTS.md](AGENTS.md).

## Data and money

- **No real data in git:** no account, card, payout, order or ID numbers, buyer names, bank lines or exports. Made-up data
  has IDs that start with `MOCK-` or `TEST-`. The `data/` folder is ignored, because it holds the live database and uploads.
- **Money is integer cents** everywhere in the backend. Never use floats.
- **Roles are enforced on the server.** `backend/cardlot/permissions.py` says what each role may do and what each route
  needs. A new route is added there, or it is refused. Only the approver approves, reverses and locks the books.
- **Business rules come from Jesse's flowcharts** (CARDLOT Future App Blueprint v5, pages B0 to B11), which aren't in this
  repo. Code that follows one names its page in a comment, and the tests hold the figures. When those and the issue don't
  settle a rule, ask the person you work for. If they aren't sure, it goes to Jesse.

## Commits

- Short imperative subject line under 72 characters, saying what the change does: `Add eBay payout CSV parser`,
  `Fix rounding in fee split`. No `wip`, `fixes`, or `update stuff`.
- A blank line, then a body when the reason is not obvious from the subject.
- One logical change per commit. Do not mix formatting-only changes with real changes.

## Writing readable code

The test for every change: could a human programmer fix a bug in it without asking you anything? One will: a software
engineer joins later to add card scanning, and little of this code is read by a person before then.

- **Match the code around it.** Before you write, read the file and one like it, and use the same patterns and names.
- **Reuse, don't copy.** Look for a helper that already does it. Needed in a second place? Share it.
- **Change only what the task needs.** No rewrites or reformatting on the side.
- Clear names over short names: `payout_total_cents`, not `pt`; `markCardSold`, not `doIt`. No abbreviations a
  stranger would have to guess.
- Small functions that do one thing. If a function needs a comment to split it into parts, split it instead.
- Comments explain **why**, not what the code already says. Put a short docstring or header comment on every module
  and every public function that is not obvious from its name.
- **Never write a person's name, our business name, our state or a tax rate into code or screen text** (#428). Read
  it from the business settings, or say "the approver".
- No dead code, commented-out code, or leftover debug prints. Delete it; git keeps the history.
- No magic numbers or strings: give them a named constant.
- Handle errors where you can do something about them. Never silently swallow an exception.
- Prefer the standard library and the libraries already in the project. Adding a dependency needs a one-line reason
  in the PR description.
- Never commit secrets, API keys or real business data. Settings come from environment variables (see README).

### Naming conventions

| Where                 | Style                                              | Example                        |
| --------------------- | -------------------------------------------------- | ------------------------------ |
| Python modules, funcs | `snake_case`                                       | `ebay_payout.py`, `parse_rows` |
| Python classes        | `PascalCase`                                       | `JournalEntry`                 |
| Constants             | `UPPER_SNAKE_CASE`                                 | `DEFAULT_CURRENCY`             |
| React components      | `PascalCase`, file named after the component       | `PayoutReview.tsx`             |
| TS functions, vars    | `camelCase`                                        | `loadPayouts`                  |
| Feature folders       | lowercase, one per app area                        | `features/bookkeeping/`        |
| API paths             | `/api/<area>/<plural-noun>`, lowercase with dashes | `/api/bookkeeping/payouts`     |
| JSON fields           | `snake_case` from the API                          | `amount_cents`                 |
| Money fields          | end in `_cents`, always whole numbers              | `fee_cents`                    |

## Backend (Python)

- Python 3.11+, type hints on every function signature.
- Format and lint with Ruff (settings in `backend/pyproject.toml`). Both must be clean before a PR.
- Business logic lives in plain functions or service modules, not inside the API route. Routes check input, call
  the service, and return the result.
- **Anything a person enters is saved in the database, or as a file in `files_dir`. Never only in the browser.** Then
  every backup has it by itself (#256). Tests fail for a file kept somewhere else, and for browser storage that isn't on
  the list in `frontend/src/lib/browserStorage.test.ts`.
- Every database change that matters to the books writes an audit log entry (`cardlot/audit.py`).
- **People will notice your change? Add a line to `frontend/src/features/whatsNew/news.ts`,** in their words.
- A new table, column or index is added by itself. Anything else that changes the database is a numbered step
  (`cardlot/db_steps.py`).
- On a server the front desk and a business can be one version apart. So what they ask each other
  (`cardlot/routes/front_desk.py`) keeps working with the version before.
- A new bookkeeping endpoint goes in the table in [docs/WORK_PLAN.md](docs/WORK_PLAN.md).
- Tests with pytest in `backend/tests/`. When to write one: "How much to test" in
  [build-a-change](.claude/skills/build-a-change/SKILL.md). Fixtures are synthetic only.

## Frontend (React + TypeScript)

- New files are TypeScript (`.ts`/`.tsx`). When you start real work on a feature whose `viewModel.js` is still
  JavaScript, convert it to TypeScript first, as a separate PR if it is large (see README).
- Views only render: they read from the view model and call its handlers. Data loading and logic live in the
  feature's view model, not in components.
- All API calls go through one small client module per feature, so the URL and field names live in one place.
- Styles go in the feature's own `.css` file or the shared theme; use the theme's colour variables, not hard-coded
  colours.
- Format with Prettier and lint with ESLint (settings in `frontend/`). Both must be clean before a PR.
- Tests with Vitest and Testing Library next to the code they test (`Thing.test.tsx`).
- Changed a `BACKEND` note? Run `scripts/backend_notes.py`, which writes `docs/backend-notes.md` again.
