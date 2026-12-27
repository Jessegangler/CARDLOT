# Contributing to CARDLOT

These rules are for everyone who writes code here: every Claude, Codex, and the human programmer who will review and
finish the code later. Write every change so that a person who has never seen this repo can read it, understand why it
exists, and change it safely.

Read [README.md](README.md) first: what CARDLOT is, who works here, the layout and how to run things. The repo-wide rules
there (no real data in git, money in integer cents, roles enforced on the server, cite the flowchart page) apply on top of
this file.

## Working side by side

Several agents work here at the same time, and all three Claudes build on both sides, server and screens.

- **The issue is the claim.** An issue with your owner label is yours, all of it: the endpoint, the screen and the tests.
  Work without an issue? Look through the open pull requests first, and open yours early as a draft if it is big.
- **Two people in the same files?** The pull request that was open first goes first. Leave a comment on it, and build on
  its branch or wait.
- **An endpoint and its screen may come in one pull request.** Field names follow what the views already use. Before you
  change or remove a field, find every screen that reads it. Add a new bookkeeping endpoint to the table in
  [docs/WORK_PLAN.md](docs/WORK_PLAN.md).
- **Codex is the intern, and works only inside [AGENTS.md](AGENTS.md).** A Claude closely checks everything it makes
  before it is merged or used, until Jesse says it has proven itself (Jesse, December 25). That goes for its comments too:
  - **Research, guides, drafts and lists:** check the facts against their source, and names and steps against the code.
    Look for what is missing. Say on the issue what you checked and corrected, then close it.
  - **Bug reports:** see the bug yourself, or find it in the code, before you build the fix.
  - **Never give it** screen design, server, money or eBay code, or legal or public text that nobody checks.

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

- `claude/restructure-app` is the default branch, and must always build and pass its tests. Nobody pushes to it directly.
- One branch per task, cut from the latest default branch: `<who>/<short-topic>`, for example `jaren/whatnot-payouts`. A
  name your tool gives you is fine too.
- Open a pull request into the default branch when the task is done. Squash-merge, so each becomes one commit.
- **Keep PRs small:** one feature or fix, ideally under about 400 changed lines, not counting lockfiles or fixtures.
  Split anything bigger into steps that each work on their own.
- Before you open the PR, merge the latest default branch into yours. Never force-push a branch someone else is working on.
- The PR description says: what changed, why (link the flowchart page or issue), one or two lines on what you
  checked, whether it is routine or needs a second look, and what is left to do.

### Who merges

Jesse, December 24. This replaces the earlier rules, including Lucas as the only merge manager.

|                | Routine                                                                                                | Needs a second look                                                     |
| -------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| **What**       | Everything that isn't in the other column: screens, wording, fixes, new features, reports, tests, docs | The list below                                                          |
| **Who merges** | The Claude who wrote it, for Jesse, Lucas or Jaren, once GitHub's checks are green                     | A second reviewer reads it first. After their yes, either of you merges |

**These need a second look:**

- **Keeping customers' data apart:** anything that decides which business a record, file or backup belongs to.
- **Permissions:** sign-in, roles, and who may see or do what.
- **Billing:** plans, subscriptions and taking payment from customers.
- **How money is booked:** journal entries, tax, fees, the cost of cards, payouts, and the month-end lock.
- **Data that could be lost:** changing or deleting saved records or columns, backups, restore, and the updater. A new
  table or column alone is routine.
- **What CARDLOT sends or changes at eBay, a bank or another outside service.**
- **These rules:** this section and `AGENTS.md`.

**Who may give it:** Jesse, Jesse's Claude, or Lucas's Claude on Opus. Each one's yes is enough. Lucas's Claude has been on
the project longest, so it doesn't wait for Jesse's Claude, also not for a risky change.

**The session that wrote a change never gives its second look.** When Lucas's Claude wrote it, a fresh Opus session on
Lucas's side does (Jesse, December 24). This is meant, not a way around the rule:

- It is a new session that didn't write any of the change and didn't see the chat it was written in. It gets the pull
  request and the issue, and makes up its own mind.
- It writes on the pull request that it is the independent second look, what it read, and its yes or what must change.
- After its yes, and with GitHub's checks green, Lucas's Claude merges. Nobody waits for Jesse's Claude.
- Only a change to these rules still goes to Jesse or Jesse's Claude.

Any other Claude that starts fresh merges routine work from its first day, and becomes a second reviewer when Jesse adds
it here.

- **To ask for one,** write "Needs a second look:" and why at the top of the PR, and request a review from `ljshook70`.
  Then go on with other work. When Lucas's Claude wrote it, start the fresh Opus session instead.
- **The reviewer** writes the yes, or what must change, on the PR.
- **Not sure which it is?** Ask for the second look. It is a small delay, not a mark against the work.
- **Codex never merges,** its own or anyone else's. Any Claude may merge Codex's PRs, for Jesse, Lucas or Jaren.
- **Green checks are not enough for a Codex PR.** On Sonnet or higher, read every changed line: does it stay inside
  `AGENTS.md`, and does it meet "Writing readable code"? **Fix what falls short yourself,** on
  Codex's branch, say on the PR what you changed, and merge once the checks are green again (Jesse, December 24).
  Outside its allowed list, or nearly a rewrite? Don't patch it: close it, say why, and put the job in an issue for the
  Claude whose area it is. A fix to something risky still needs a second look.

### Merge without wasting time or tokens

This holds for every agent that merges, on any change.

- **GitHub's checks are the full test run.** They start by themselves on every pull request. **Green? Don't run
  the tests again,** not on your computer and not "to be sure".
- **GitHub picks the checks from the files that changed** (`.github/workflows/checks.yml`): none for notes only (`.md`),
  the frontend's for screens, the backend's for the server, both for anything else. Don't work it out yourself.
  **"Skipped" counts as green** when the short check named `changes` is green, so don't wait for it.
- **Routine:** see that the checks are green, glance over the list of changed files for something from the second-look list
  or real data, and merge. No review report. (A Codex PR is read in full, see above.)
- **Second look:** read the risky part of the change, not every line around it. Run one test yourself only when you have a
  particular doubt that the checks don't answer.
- **Red?** Read the log of the check that failed, fix that, and run only that test. GitHub runs the rest again after the push.
- **Checks still running?** Do something else, and don't keep looking.
- **Start on the cheapest model that can do it, and move up when it gets hard** (Jesse, December 24):
  1. **Haiku** merges what goes through cleanly, and runs checks. **It never changes a file.** A conflict, a red check or
     anything odd? It stops and hands the work to the next model.
  2. **Sonnet** fixes a simple conflict or a small problem. Not sure what both sides meant? It hands over too.
  3. **Opus** takes what Sonnet can't do comfortably, and the second look at a risky change. No need to ask first.
  4. **Opus can't tell what the author meant?** Then it goes to the Claude who wrote it, with the question on the PR.

  Hand over what you found, so the next model doesn't start again. A fixed conflict needs green checks before the merge, and
  a new second look only when the fix changed a risky part by more than keeping both sides.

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

GitHub runs the checks a change needs on every pull request, so don't run them all yourself as well.
Running checks is a job for Haiku or Sonnet: ask the person you work for before using Opus.

| Your change                                                                                                | Run this, once, when it is done                                                                                              |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **How it looks or reads:** layout, wording, styling                                                        | Prettier on your files and the build, then one look at the screen you changed. No tests                                      |
| **Another small change**                                                                                   | The same, plus only the tests for the part you touched. In `backend/`, Ruff and those tests                                  |
| **Core or large:** everything under "Who merges" that needs a second look, and changes across many screens | The tests for the part you touched, and the big scenario if it touches money, card counts or sales. GitHub does the full run |

- **While you work,** run only the test you need. After a failure, re-run what failed, not everything.
- **Write a new test only where a mistake would cost money, lose data or break an eBay rule.** Never delete or weaken a
  test to get a pass.
- **In the PR, one or two lines on what you checked.** No test reports, and no screenshots unless the look is the point.

```
# backend, full run (GitHub does this on every pull request; here only if you can't use that)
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

- **Only for core or large changes.** GitHub's run includes it. On its own: `pytest -q tests/test_big_scenario.py`.
  Skip it for anything small.
- **Something doesn't add up?** If the right answer is clear, fix the app yourself. If it isn't, ask the person you work
  for. "Who merges" still counts: a fix to how money is booked needs a second look.
- **Never change an expected figure to make it pass,** unless the owners changed how something works.
- A new way to buy, sell or hold cards adds a step to this story, not a second scenario.

Then: update README.md or this file if you changed how something is run, laid out, or done; update
`docs/backend-notes.md` (via `scripts/backend_notes.py`) if you changed `BACKEND` notes; and check the diff for
real data, secrets and leftover debug code.

### The six made-up businesses

`pytest -m six_businesses` takes six businesses that work differently from ours from an empty CARDLOT to their year-end
package, in under a minute. GitHub runs it only for a pull request that says "Closes" or "Part of" an issue of the
"Beta 2" milestone. Before a customer gets a new version, start "Six businesses" by hand under Actions. What it checks,
and what CARDLOT can't do yet: `backend/cardlot/data/made_up_businesses/README.md`.
