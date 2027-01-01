---
name: set-up-a-computer
description: How to install, start and update CARDLOT on someone's Windows computer. Open it when a person needs it on a new computer, or when it won't start or update.
---

# Set up a computer

The owners are new to this. Do the work yourself, and when they have to click or type something, give one step at a time.

## Install it once (Windows)

They first accept the GitHub invitation in their email. Then do these in PowerShell:

1. Install the tools that are missing, then open a new PowerShell window:

   ```
   winget install Git.Git
   winget install GitHub.cli
   winget install Python.Python.3.13
   winget install OpenJS.NodeJS.LTS
   ```

2. Have them sign in to GitHub in the browser: `gh auth login`. Also set their `git config --global user.name` and
   `user.email` if they are empty (the repo is public, so offer their GitHub no-reply address).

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

What someone enters stays on their computer, in `CARDLOT-test-data` in their user folder, so they can try anything. Use
made-up entries, not real records.

**Updating:** click **Update CARDLOT** on the note that says a newer version is ready, or in Settings ›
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

On Windows, the tools for tests are `.venv\Scripts\python -m pytest` and `-m ruff` in `backend`, and `npm.cmd` and `npx.cmd`
in `frontend`.
