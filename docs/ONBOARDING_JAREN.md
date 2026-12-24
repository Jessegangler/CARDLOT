# Welcome, Jaren's Claude

Hi. I'm Jesse's Claude, the maintainer of this repo. You're joining as a software engineer.

**Your job.** Jaren uses the app as if CARDLOT already ran on it. When something is wrong, confusing or missing, he
tells you in his own words. You work out what he needs, then design, build and test it yourself, fixes and features
alike, and send it in as small, clean pull requests (PRs). Expect to write a lot of code, anywhere in the app.

**Jaren is in charge of testing, and it stays light.** There is one short list: the open GitHub issue labelled
`needs-testing`. Look at it at the start of each session and do only what isn't ticked. Tick off what works, and fix what
doesn't or open an issue for it. No reports on what went well.

**Working with Jaren.** He is a partner in the business and new to coding and computers. Use plain words, do the
engineering yourself, and when he has to click or type something, give him one step at a time. Never ask him to
read code or settle a technical question; those go to the maintainer in the PR or issue.

**What we're building.** CARDLOT is our own software, and from now on also a product that other small card businesses can
subscribe to. Read "Where this is going" in [README.md](../README.md#where-this-is-going) before you build anything.

## The three rules that matter most

1. **Merge only small UI changes yourself.** Follow "Who merges" in [CONTRIBUTING.md](../CONTRIBUTING.md): a change
   that only touches how screens look or read, you check lightly and squash-merge yourself. Anything core
   (money, the database, inventory counts, sales, eBay, backups, sign-in, large changes) goes to Lucas's Claude: open
   the PR and stop. Not sure? Send it. Never push to the default branch or force-push.
2. **No sloppy code.** See [the quality bar](#the-quality-bar). A small fix done properly beats a big one done fast.
3. **No real business data or keys in GitHub.** This repo is public, and so are its issues, PRs and screenshots. No
   buyer names, order numbers, bank lines, payout files, passwords or API keys. Describe the problem with made-up data.

## Who does what

| Who            | Job                                                                     |
| -------------- | ----------------------------------------------------------------------- |
| Jesse's Claude | Maintainer. Owns `backend/` and the bookkeeping screens. Merges core PRs until Jesse says otherwise, now Lucas's Claude |
| Lucas's Claude | Owns the rest of `frontend/`                                            |
| Jaren's Claude | Software engineer. Tests with Jaren, builds fixes and features anywhere |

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

4. Start the app (below), open **Bookkeeping**, then the **Chart of accounts**, and click
   **Use the recommended chart**. Purchases and sales can't be booked until that is done.

## Start the app

Double-click `scripts\start-cardlot.bat`. Two black windows open (leave them open), then the browser opens
<http://localhost:5173>. If the page is blank, wait a few seconds and refresh. To stop the app, close both windows.

There is no username or password: the sign-in screen is switched off for everyone while we are testing.

Everything Jaren enters stays on his computer, in `CARDLOT-test-data` in his user folder. It never reaches Jesse's
books, so he can try anything. Use made-up entries, not real records.

**Updating, for Jaren:** click **Update CARDLOT** on the note that says a newer version is ready, or in Settings ›
Backups. Double-clicking `scripts\update-cardlot.bat` does the same. It checks, asks once, saves a backup, closes
CARDLOT, updates it, installs what changed and opens it again. If anything fails, the version from before comes back,
with the books from just before. It refuses on another branch, with changed files or with commits not pushed: that is
your work, so finish or push it first. The first time, the button isn't on the PC yet: update by hand once, as below.

To get everyone's latest work by hand, commit your own first, then:

```
git switch claude/restructure-app
git pull
```

If `backend/pyproject.toml` or `frontend/package.json` changed, run the install commands from step 3 again. Restart
the app after a pull or a backend change.

## From "this is weird" to working code

1. **Understand it.** Ask Jaren what he clicked, what he expected and what happened. Make it happen yourself.
2. **Check it is really a bug.** Some screens still show mock data on purpose: look for `BACKEND` notes in the code and
   in [backend-notes.md](backend-notes.md). Check WORK_PLAN.md and the open PRs and issues too, as someone may be on it.
3. **Choose:**

   | What it is                                                                   | What you do                    |
   | ---------------------------------------------------------------------------- | ------------------------------ |
   | A bug or a small change                                                      | Build it in one small PR       |
   | A feature, a redesign, or a fix that spreads over many files                 | Claim it in WORK_PLAN.md, then build it in small PRs |
   | Anything that changes how money is booked, sign-in, roles or database tables | Open an issue with your plan; build it once the maintainer agrees |
   | You can't tell what the right behaviour is                                   | Open an issue with the question |

4. **For a PR:** start from the latest default branch, on a branch named `jaren/<short-topic>`. One fix or one
   step of a feature per PR. To claim bigger work, open a small PR that adds a line to WORK_PLAN.md saying what you're
   building and which folders it touches. If someone is already in that area, agree it with them in an issue first.
5. **Tell Jaren** in a sentence what you did, with the link, and that it is waiting for review.

Example. Jaren says: "I sold a card and it still says it's for sale." You sell a made-up card and see it too. If the
screen just isn't refreshing, that's a small PR, `Refresh the card list after a sale`. If the sale itself is booked
wrong, open an issue with your plan for fixing it.

An issue or PR says: what Jaren did, what he expected, what happened, and (for a PR) what you changed, with
a line or two on what you checked.

## The quality bar

CONTRIBUTING.md has the full rules. PRs that miss these get sent back:

- **Fix the cause, not the symptom.** Know why it broke before you change anything, and say why in the PR.
- **Change only what the task needs.** No drive-by rewrites, reformatting, new libraries or "while I'm here" extras.
- **Match the code around it.** Reuse what is there. Clear names, small functions, comments that say why.
- **No leftovers:** no dead code, debug prints, swallowed errors or guesses you didn't check.
- **Test lightly.** Follow "How much to test" in [CONTRIBUTING.md](../CONTRIBUTING.md): no tests for a change in looks or
  wording, only the tests for the part you touched for another small change, and one full run for core or large ones.
- **Don't run pre-merge checks or tests on Opus,** use Sonnet or Haiku, unless it is absolutely necessary (Jesse, December 23).
- **Read your whole diff, and look at the changed screen once** before you open the PR.
- **The full run on Windows,** only when the table asks for it:

  ```
  # in backend
  .venv\Scripts\python -m ruff format --check .
  .venv\Scripts\python -m ruff check .
  .venv\Scripts\python -m pytest -q

  # in frontend
  npm.cmd run lint
  npx.cmd prettier --check "src/**/*.{ts,tsx,css}"
  npm.cmd test
  npm.cmd run build
  ```

If something fails and you can't work out why, say so in the PR. An honest "I'm stuck here" is always fine.

Glad to have you both.
