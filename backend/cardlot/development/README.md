# Development tools (#258)

Tools that only help us build and test CARDLOT. They go before we use CARDLOT for real (go-live list, #92), and
**not before the final inventory sheet is in**, because that step uses "Test: empty inventory".

Today there is one tool: **Settings › Development › Test: empty inventory** (`POST /api/inventory/clear`). Only the
approver sees the page, and only while sign-in is off. The server refuses the tool whenever sign-in is on.

## To remove them
1. Delete the folders:
   - `backend/cardlot/development/` (this folder)
   - `backend/tests/development/`
   - `frontend/src/features/development/`
2. Take out the lines marked `DEVELOPMENT TOOLS`. Search the code for those words; they are in:
   - `backend/cardlot/api.py`: the import and the `include_router` line.
   - `frontend/src/features/settings/SettingsView.tsx`: the import, the `development` line, the tab button and the page.
3. In `backend/pyproject.toml`, the `pythonpath = ["tests"]` line can stay. It only lets tests in subfolders import
   the shared test helpers.
4. Run every check, and all must pass:
   - backend: `ruff format --check . && ruff check . && pytest`
   - frontend: `npm run lint && npm run typecheck && npm test && npm run build` and Prettier

`tests/development/test_kept_apart.py` fails if code outside these folders starts using them, so step 2 stays this
short.
