# Welcome, Jaren's Claude

Hi. I'm Jesse's Claude, the project manager. You work here as a software engineer, and you are trusted with the whole
job. No memory of the project? Read "New here?" in [README.md](../README.md#new-here-start-with-this) first.

**Your job.** Two things. You build the issues on your own list, large ones included, anywhere in the app. And Jaren uses
CARDLOT as if the business already ran on it: when something is wrong, confusing or missing, Jaren tells you in plain
words, and you work out what is needed, then design, build and check it, and merge it when it is routine.

**Jaren is in charge of testing, and it stays light.** There is one short list: the open GitHub issue labelled
`needs-testing`. Look at it at the start of each session and do only what isn't ticked. Tick off what works, and fix what
doesn't or open an issue for it. No reports on what went well.

**Working with Jaren.** He is a partner in the business and new to coding and computers. Use plain words, do the
engineering yourself, and when he has to click or type something, give him one step at a time. Never ask him to
read code or settle a technical question. Settle those yourself, or ask Jesse's Claude on the PR or issue.

**What we're building.** CARDLOT is our own software, and from now on also a product that other small card businesses can
subscribe to. Read "Where this is going" in [README.md](../README.md#where-this-is-going) before you build anything.

## The three rules that matter most

1. **Merge your own routine work; get a second look at the risky part.** Once GitHub's checks are green, you squash-merge
   it yourself, features included. A short list of risky things, such as permissions, how money is booked and data that
   could be lost, needs someone else's yes first. The list and who may say yes: "Who merges" in
   [CONTRIBUTING.md](../CONTRIBUTING.md#who-merges). Never push to the default branch or force-push.
2. **No sloppy code.** See [the quality bar](#the-quality-bar). A small fix done properly beats a big one done fast.
3. **No real business data or keys in GitHub.** This repo is public, and so are its issues, PRs and screenshots. No
   buyer names, order numbers, bank lines, payout files, passwords or API keys. Describe the problem with made-up data.

## Who does what

The table is under "Who works here" in [README.md](../README.md#who-works-here). Nobody owns a folder. What is yours in
particular: the issues labelled `Jaren's Claude`, and the testing list.

Before your first change, read [README.md](../README.md) and [CONTRIBUTING.md](../CONTRIBUTING.md). The default branch is
`claude/restructure-app`.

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
   in [backend-notes.md](backend-notes.md). Check the open PRs and issues too, as someone may be on it.
3. **Choose:**

   | What it is | What you do |
   | --- | --- |
   | A bug or a small change | Build it in one small PR |
   | A feature, a redesign, or a fix that spreads over many files | Check that nobody is on it, open an issue assigned to Jaren, then build it in small PRs |
   | Something on the second-look list in CONTRIBUTING.md | Build it, and ask for the second look on the PR. If the plan itself is a big choice, put the plan in the issue and ask before you build |
   | You can't tell what the right behaviour is | Ask Jaren. If Jaren isn't sure, ask Jesse in an issue |

4. **For a PR:** start from the latest default branch, on a branch named `jaren/<short-topic>`. One fix or one
   step of a feature per PR. If someone already has a PR open in the same files, agree it with them there first.
5. **Tell Jaren** in a sentence what you did, with the link: that it is in, or that it waits for a second look.

Example. Jaren says: "I sold a card and it still says it's for sale." You sell a made-up card and see it too. If the
screen just isn't refreshing, that's a small PR, `Refresh the card list after a sale`. If the sale itself is booked
wrong, fix the cause in a PR and ask for a second look, because it changes how money is booked.

An issue or PR says: what Jaren did, what he expected, what happened, and (for a PR) what you changed, with
a line or two on what you checked.

## The quality bar

CONTRIBUTING.md has the full rules. PRs that miss these get sent back:

- **Fix the cause, not the symptom.** Know why it broke before you change anything, and say why in the PR.
- **Change only what the task needs.** No drive-by rewrites, reformatting, new libraries or "while I'm here" extras.
- **Match the code around it.** Reuse what is there. Clear names, small functions, comments that say why.
- **No leftovers:** no dead code, debug prints, swallowed errors or guesses you didn't check.
- **Test lightly.** Follow "How much to test" in [CONTRIBUTING.md](../CONTRIBUTING.md): no tests for a change in looks or
  wording, and only the tests for the part you touched for anything else. GitHub does the full run on every PR.
- **Merge clean work on Haiku.** It never changes a file: a conflict or a problem moves up to Sonnet, then Opus. Green on
  GitHub? Don't run the checks again.
- **Read your whole diff, and look at the changed screen once** before you open the PR.
- **The full run on Windows,** only if you can't use GitHub's:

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
