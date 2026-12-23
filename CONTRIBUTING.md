# Contributing to CARDLOT

These rules are for everyone who writes code here: Jesse's Claude, Lucas's Claude, and the human programmer who
will review and finish the code later. Write every change so that a person who has never seen this repo can read it,
understand why it exists, and change it safely.

Read [README.md](README.md) first for the layout and how to run things. The repo-wide rules there (no real data in
git, money in integer cents, roles enforced on the server, cite the flowchart page) apply on top of this file.

## Who owns what

Two Claudes work in this repo at the same time. Each one owns one side, so they never edit the same files at once.

| Area                            | Owner           | Folders                                 |
| ------------------------------- | --------------- | --------------------------------------- |
| Backend: API, database, engine  | Jesse's Claude  | `backend/`, `scripts/`, `docs/backend-notes.md` |
| Frontend: screens, UI, styling  | Lucas's Claude  | `frontend/`                             |
| Shared: rules and docs          | Both            | `README.md`, `CONTRIBUTING.md`, `docs/` |

- Stay in your own folders. If you need a change on the other side (a new endpoint, a renamed field, a UI hook),
  open a GitHub issue or say so in your PR description, and let the owner make it.
- **Exception:** Jaren's Claude builds fixes and features on either side. It claims
  anything big in docs/WORK_PLAN.md first (see [docs/ONBOARDING_JAREN.md](docs/ONBOARDING_JAREN.md)).
- Shared files: keep edits small and only in the section you need, so two PRs rarely touch the same lines.
- **The API is the contract between the two sides.** The backend defines each endpoint's path and JSON fields and
  lists them in the PR that adds them. The frontend calls only endpoints that exist on the default branch. Field
  names follow what the views already use (see the `BACKEND` notes in `docs/backend-notes.md`).

## Picking your next job

Jesse, December 23. This holds for every Claude and for Codex, also when someone says "work off everything on the list".
Work a person asks you for directly comes first, but steps 2, 4 and 5 hold for that too.

1. **Take the issue with your owner label and `next up`.** Everyone's list, in order, is on
   [issue #465, "START HERE"](https://github.com/Jessegangler/CARDLOT/issues/465). Never take someone else's.
2. **Never start an issue that is `blocked` or `needs Jesse`, and never build the part it waits for.** Someone else is on
   that part, and two versions of it cost more than waiting. `people only` is never yours.
3. Nothing is `next up` for you? Stop, and tell the person what your issues wait for.
4. **Write "Closes #123" in the pull request that finishes an issue,** so merging closes it. If several finish it, only
   the last one says so.
5. **Don't touch the labels or the lists on #465, and spend no tokens on them.** GitHub does it by itself when an issue
   closes, and every hour (`.github/workflows/issue-order.yml`): `blocked` comes off, `next up` moves on, the lists are
   written again. One exception: whoever gets Jesse's answer or file takes `needs Jesse` off, on the cheapest model.

A new issue needs only an assignee, and starts as `4 later`. Give it `1 now` for a deadline or a fault in what people use.
If it waits for another issue, set "Blocked by" on it in GitHub.

## Branches and pull requests

- `main` is the default branch and must always build and pass its tests. Nobody pushes to it directly.
- One branch per task, cut from the latest `main`: `backend/<short-topic>` or `frontend/<short-topic>`, for example
  `backend/ebay-payout-import` or `frontend/payout-review-api`.
- Open a pull request into `main` when the task is done. Squash-merge, so each PR becomes one commit on `main`.

**Merge manager (Jesse, December 23): Lucas.** Until Jesse says otherwise, Lucas reviews and merges every pull request. Send each PR to him. Start on the waiting ones now, and use no more tokens than the review needs.

**Who merges (Jesse, December 22).** Small changes merge themselves; core changes go to Lucas's Claude.

- **Merge your own PR** when it only changes how screens look or read (layout, wording, styling, small UI fixes) and
  the checks for it pass (see "How much to test"). GitHub runs no tests for you.
- **Send it to Lucas's Claude** when it touches bookkeeping or anything that changes money, the database (new tables
  or columns), inventory counts or sale records, eBay or other outside connections, backups, sign-in, or makes large
  changes across many screens. Open the PR and stop.
- **Not sure? Send it.**

- **Keep PRs small:** one feature or fix, ideally under about 400 changed lines, not counting lockfiles or fixtures.
  Split anything bigger into steps that each work on their own.
- Before you start a task, pull `main`. Before you open the PR, merge the latest `main` into your branch, then
  run the checks once. Never force-push a branch someone else is working on.
- The PR description says: what changed, why (link the flowchart page or issue), one or two lines on what you
  checked, and anything the other side has to do next.

## Testing notes

Jaren tests the app, so what needs a person to try it goes to Jaren's Claude, not to Jesse.

- **Never open a testing issue per PR.** The check for bigger changes is the big scenario, under "Before you open a PR".
  It is one command, so nobody clicks through it.
- Only what that can't show, and where a mistake would cost money or lose data, goes on "Jaren's testing checklist", the
  one open issue labelled `needs-testing`: a line or two on what to do and what should happen. Made-up data only, because
  the repo is public. Everything else needs no testing note.
- Setup that only a person can do (accounts, keys, approvals) belongs in the guides on the Connections page (issue #440),
  not in a list of its own. Say in the testing note which checks wait for it.

## eBay: don't get the account banned

Jesse, December 22: do everything we want with eBay, but never risk the account. eBay can suspend it whenever it
believes a rule was broken. These rules come from its
[API License Agreement](https://developer.ebay.com/join/api-license-agreement) and
[User Agreement](https://www.ebay.com/help/policies/member-behaviour-policies/user-agreement?id=4259). They apply to
everything that touches eBay, and to plans in issues.

- **Official API only.** No scraping, and no bot or browser automation on eBay's pages. Opening an eBay page for a
  person to read is fine.
- **No price advice from eBay's data** without eBay's written consent. That covers listed and sold prices, our own eBay
  sales, and prices read on eBay and typed in. Suggested prices, "too low" or "too high", deal alerts and highest bids
  all count as advice (issue #265).
- **A person clicks** before anything is listed, ended, repriced, cancelled, refunded or sent to a buyer. The only
  exception is something Jesse switched on, with a switch that starts off. Never bid or buy, and never follow other
  sellers' prices.
- **Never set eBay's impressions, clicks or views against another service's**, such as Whatnot's. They get their own
  box. Sales by channel from our own books may stay.
- **Stay within the call limits.** Ask only for what is needed, never more often than the issue says, and stop when eBay
  says to slow down.
- **Keep little.** Don't save other sellers' listings or prices, or buyers' names, addresses and usernames from the API.
  Never show a listing read more than 6 hours ago.
- **Tests use a stand-in for eBay**, never real listings, orders or buyers.
- **In doubt? Don't build it yet.** Ask Jesse on the issue, with a link to eBay's rule. Only written consent from eBay
  settles a "no" or a "maybe" in its rules; Jesse sends the request.

## Commits

- Short imperative subject line under 72 characters, saying what the change does: `Add eBay payout CSV parser`,
  `Fix rounding in fee split`. No `wip`, `fixes`, or `update stuff`.
- A blank line, then a body when the reason is not obvious from the subject.
- One logical change per commit. Do not mix formatting-only changes with real changes.

## Writing readable code

The test for every change: could a human programmer fix a bug in it without asking you anything?

- Clear names over short names: `payout_total_cents`, not `pt`; `markCardSold`, not `doIt`. No abbreviations a
  stranger would have to guess.
- Small functions that do one thing. If a function needs a comment to split it into parts, split it instead.
- Comments explain **why**, not what the code already says. Put a short docstring or header comment on every module
  and every public function that is not obvious from its name.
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
- Tests with pytest in `backend/tests/`. See "How much to test" for when to write one. Fixtures are synthetic only.

## Frontend (React + TypeScript)

- New files are TypeScript (`.ts`/`.tsx`). When you start real work on a feature whose `viewModel.js` is still
  JavaScript, convert it to TypeScript first, as a separate PR if it is large (see README).
- Views only render: they read from the view model and call its handlers. Data loading and logic live in the
  feature's view model, not in components.
- All API calls go through one small client module per feature, so the URL and field names live in one place.
- Styles go in the feature's own `.css` file or the shared theme; use the theme's colour variables, not hard-coded
  colours.
- Format with Prettier and lint with ESLint (settings in `frontend/`). Both must be clean before a PR.
- Tests with Vitest and Testing Library next to the code they test (`Thing.test.tsx`). See "How much to test" for when
  to write one.

## Before you open a PR

### How much to test

Jesse, December 22: keep testing light, to save tokens and time. This wins over anything in an issue that asks for more.

Jesse, December 23: pre-merge checks and tests run on Sonnet or Haiku, never Opus, unless it is absolutely necessary.

| Your change | Run this, once, when it is done |
| --- | --- |
| **How it looks or reads:** layout, wording, styling | Prettier on your files and the build, then one look at the screen you changed. No tests |
| **Another small change** | The same, plus only the tests for the part you touched. In `backend/`, Ruff and those tests |
| **Core or large:** everything "Who merges" sends to Lucas's Claude | One full run, below, for each side you changed |

- **While you work,** run only the test you need. After a failure, re-run what failed, not everything.
- **Write a new test only where a mistake would cost money, lose data or break an eBay rule.** Never delete or weaken a
  test to get a pass.
- **In the PR, one or two lines on what you checked.** No test reports, and no screenshots unless the look is the point.

```
# backend, full run
cd backend && ruff format --check . && ruff check . && pytest -q

# frontend, full run (the build checks the types too)
cd frontend && npx prettier --check "src/**/*.{ts,tsx,css}" && npm run lint && npm test && npm run build

# only some tests
pytest -q tests/test_lots.py
npx vitest run src/features/home
```

### The big scenario

`backend/tests/test_big_scenario.py` plays one made-up story: buy a lot, log its cards, grade one, work a card show, take
a return, sell to another state. At the end the cards, the money, the tax and the profit must match figures worked out by
hand. If it passes, we trust the change.

- **Only for core or large changes.** The full backend run includes it. On its own: `pytest -q tests/test_big_scenario.py`.
  Skip it for anything small.
- **Something doesn't add up?** If the right answer is clear, fix the app yourself. If it isn't, ask the person you work
  for. "Who merges" still counts: a fix to money, counts or the database comes to Lucas's Claude.
- **Never change an expected figure to make it pass,** unless the owners changed how something works.
- A new way to buy, sell or hold cards adds a step to this story, not a second scenario.

Then: update README.md or this file if you changed how something is run, laid out, or done; update
`docs/backend-notes.md` (via `scripts/backend_notes.py`) if you changed `BACKEND` notes; and check the diff for
real data, secrets and leftover debug code.
