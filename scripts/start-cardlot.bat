@echo off
rem Starts the CARDLOT app on Windows: backend API (port 8000) and frontend (port 5173), then opens the browser.
rem Data goes to CARDLOT_DATA_DIR if it is set, otherwise to a test folder outside the repo.
rem First, if an update was cut off (the PC switched off halfway), it goes back to the version from before (#257).
rem Everything is in one block: cmd reads a .bat file while it runs, and going back may change this very file.
(
  if not defined CARDLOT_DATA_DIR set "CARDLOT_DATA_DIR=%USERPROFILE%\CARDLOT-test-data"
  pushd "%~dp0..\backend"
  .venv\Scripts\python -m cardlot.updater --finish-or-go-back
  popd

  start "CARDLOT backend" cmd /k "cd /d "%~dp0..\backend" && .venv\Scripts\python -m uvicorn cardlot.api:app --port 8000"
  start "CARDLOT frontend" cmd /k "cd /d "%~dp0..\frontend" && npm run dev"

  rem Give the servers a few seconds to start
  timeout /t 6 /nobreak >nul
  rem After "Update CARDLOT" the page that asked for it is still open, and loads again by itself.
  if not defined CARDLOT_UPDATE_FROM_PAGE start "" http://localhost:5173
  exit /b
)
