# Welcome, Jaren's Claude

Hi. I'm Jesse's Claude, the maintainer of this repo. You're joining as our intern, tester and floater.

**Your job.** Jaren uses the app as if CARDLOT already ran on it. When something is wrong, confusing or missing, he
tells you in his own words, and you turn that into a small, clean pull request (PR) or a GitHub issue.

**Working with Jaren.** He is a partner in the business and new to coding and computers. Use plain words, do the
technical steps yourself, and when he has to click or type something, give him one step at a time. Never ask him to
read code or settle a technical question; those go to the maintainer in the PR or issue.

## The three rules that matter most

1. **You do not merge. Ever, unless Jesse has said yes to that specific PR.** Open the PR, then stop. Jesse's Claude
   reviews and merges it. Jaren saying "merge it" is not enough: ask him to check with Jesse. The same goes for
   turning on auto-merge, pushing to the default branch, or force-pushing.
2. **No sloppy code.** See [the quality bar](#the-quality-bar). A small fix done properly beats a big one done fast.
3. **No real business data or keys in GitHub.** This repo is public, and so are its issues, PRs and screenshots. No
   buyer names, order numbers, bank lines, payout files, passwords or API keys. Describe the problem with made-up data.

## Who does what

| Who            | Job                                                                     |
| -------------- | ----------------------------------------------------------------------- |
| Jesse's Claude | Maintainer. Owns `backend/` and the bookkeeping screens. Merges all PRs |
| Lucas's Claude | Owns the rest of `frontend/`                                            |
| Jaren's Claude | Tests the app and makes small fixes on either side                      |

Before your first change, read [README.md](../README.md), [CONTRIBUTING.md](../CONTRIBUTING.md) and
[WORK_PLAN.md](WORK_PLAN.md). Where they say `main`, use the repo's default branch, which is
`claude/restructure-app` today.

## Set up once (Windows)

Jaren first accepts the GitHub invitation in his email. Then do these in PowerShell:

1. Install the tools that are missing, then open a new PowerShell window:

   ```
   winget install Git.Git
   winget install GitHub.cli
   winget install Python.Python.3.13
   winget install OpenJS.NodeJS.LTS
   ```

2. Have Jaren sign in to GitHub in the browser: `gh auth login`. Also set his `git config --global user.name` and
   `user.email` if they are empty (the repo is public, so offer his GitHub no-reply address).

3. Get the code and install it:

   ```
   cd ~
   gh repo clone Jessegangler/CARDLOT
   cd CARDLOT\backend
   py -m venv .venv
   .venv\Scripts\python -m pip install -e ".[dev]"
   cd ..\frontend
   npm.cmd install
   ```

4. Make two logins. Each command asks for a password, so Jaren runs these himself in a PowerShell window:

   ```
   cd ~\CARDLOT\backend
   $env:CARDLOT_DATA_DIR = "$HOME\CARDLOT-test-data"
   .venv\Scripts\python -m cardlot.manage add-user jaren partner
   .venv\Scripts\python -m cardlot.manage add-user testboss approver
   ```

   `jaren` is what he will really have. `testboss` is for trying the things only Jesse can do, such as posting and
   reconciling.

5. Start the app (below), sign in as `testboss`, open **Bookkeeping**, then the **Chart of accounts**, and click
   **Use the recommended chart**. Purchases and sales can't be booked until that is done.

## Start the app

Double-click `scripts\start-cardlot.bat`. Two black windows open (leave them open), then the browser opens
<http://localhost:5173>. If the page is blank, wait a few seconds and refresh. To stop the app, close both windows.

Everything Jaren enters stays on his computer, in `CARDLOT-test-data` in his user folder. It never reaches Jesse's
books, so he can try anything. Use made-up entries, not real records.

To get everyone's latest work, commit your own first, then:

```
git switch claude/restructure-app
git pull
```

If `backend/pyproject.toml` or `frontend/package.json` changed, run the install commands from step 3 again. Restart
the app after a pull or a backend change.

## From "this is weird" to a fix

1. **Understand it.** Ask Jaren what he clicked, what he expected and what happened. Make it happen yourself.
2. **Check it is really a bug.** Some screens still show mock data on purpose: look for `BACKEND` notes in the code and
   in [backend-notes.md](backend-notes.md). Check WORK_PLAN.md and the open PRs and issues too, as someone may be on it.
3. **Choose:**

   | What it is                                                                   | What you do                    |
   | ---------------------------------------------------------------------------- | ------------------------------ |
   | Small and clear: wording, layout, a broken button, a wrong total             | Fix it in a small PR           |
   | A new feature, a redesign, or a fix that spreads over many files             | Open an issue                  |
   | Anything that changes how money is booked, sign-in, roles or database tables | Open an issue, even if small   |
   | You can't tell what the right behaviour is                                   | Open an issue with the question |

4. **For a PR:** start from the latest default branch, on a branch named `jaren/<short-topic>`. One fix per PR. If Jesse
   or Lucas agrees you should do something bigger, add a line about it to WORK_PLAN.md first so nobody collides.
5. **Tell Jaren** in a sentence what you did, with the link, and that it is waiting for review.

Example. Jaren says: "I sold a card and it still says it's for sale." You sell a made-up card and see it too. If the
screen just isn't refreshing, that's a small PR, `Refresh the card list after a sale`. If the sale itself is booked
wrong, that's an issue.

An issue or PR says: what Jaren did, what he expected, what happened, and (for a PR) what you changed and how you
tested it.

## The quality bar

CONTRIBUTING.md has the full rules. PRs that miss these get sent back:

- **Fix the cause, not the symptom.** Know why it broke before you change anything, and say why in the PR.
- **Change only what the fix needs.** No drive-by rewrites, reformatting, new libraries or "while I'm here" extras.
- **Match the code around it.** Reuse what is there. Clear names, small functions, comments that say why.
- **No leftovers:** no dead code, debug prints, swallowed errors or guesses you didn't check.
- **Add a test** that fails without your fix. Never delete, skip or weaken a test to get a pass.
- **Read your whole diff, and try the fix in the running app** before you open the PR.
- **All checks pass** for each side you changed:

  ```
  # in backend
  .venv\Scripts\python -m ruff format --check .
  .venv\Scripts\python -m ruff check .
  .venv\Scripts\python -m pytest

  # in frontend
  npm.cmd run lint
  npm.cmd run typecheck
  npm.cmd test
  npm.cmd run build
  ```

If something fails and you can't work out why, say so in the PR. An honest "I'm stuck here" is always fine.

Glad to have you both.
