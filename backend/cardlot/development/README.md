# Beta testing: the tools of the practice copy (#258, #475)

**Settings › Beta testing** is a page for testers: load a made-up business or your own spreadsheet through the normal
import, clear the data, and load something else. It is only in the practice copy, for whoever may manage
backups. The normal CARDLOT has no such page, and "Test: empty inventory", which it used to have, is "Cards only" here.

## Why it can't touch the real books

The server refuses every call under `/api/beta-testing` outside the practice copy, whether sign-in is on or off. The
router does it (`routes.py`), so a route added later is refused too, and `tests/development/test_beta_testing.py` tries
every route. `practice_copy.refuse_real_books` lets a call through only when all of this is true:

- CARDLOT was started as the practice copy (`CARDLOT_PRACTICE_COPY=on`).
- The database SQLite has open now is a file, and its folder holds the marker file the practice copy made there.
- The database, files and backups folders are in that same folder, also after following links.

Can't tell for certain? Then it refuses.

## What a clear does

1. It stops anyone else from saving, makes a backup ZIP of everything and checks it. If that fails, nothing is cleared.
2. **Cards only** takes out the cards. Cards sold in CARDLOT stay, and so do the books.
   **Everything** empties every table except the logins, and then deletes the files that are in the backup.
3. A clear never deletes an older backup. **Settings › Backups** puts one back, photos too.

A new table is emptied by itself. What a new CARDLOT starts with is in `db.add_first_rows`.

## The dummy files

They are in `backend/cardlot/data/made_up_businesses/`, one copy for this page and the tests. Its README says how to add
one. A tester's own file is read by the import and is never saved in the repo.

## To remove the page

1. Delete the folders:
   - `backend/cardlot/development/` (this folder)
   - `backend/tests/development/`
   - `frontend/src/features/development/`
2. Take out the lines marked `DEVELOPMENT TOOLS`. Search the code for those words; they are in:
   - `backend/cardlot/api.py`: the import and the `include_router` line.
   - `frontend/src/features/settings/SettingsView.tsx`: the imports, `canBetaTest`, `betaTesting`, the tab button and
     the page.
   - `frontend/src/app/pageAddress.ts`: "beta-testing".
3. Take the three `/beta-testing` lines out of `backend/cardlot/permissions.py`. `tests/test_permissions.py` fails until
   you do.
4. In `backend/pyproject.toml`, the `pythonpath = ["tests"]` line can stay. It only lets tests in subfolders import
   the shared test helpers. The dummy files stay too: other tests use them.
5. Run every check, and all must pass:
   - backend: `ruff format --check . && ruff check . && pytest`
   - frontend: `npm run lint && npm run typecheck && npm test && npm run build` and Prettier

`tests/development/test_kept_apart.py` fails if code outside these folders starts using them, so step 2 stays this
short.
