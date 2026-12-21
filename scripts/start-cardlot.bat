@echo off
rem Starts the CARDLOT app on Windows: backend API (port 8000) and frontend (port 5173), then opens the browser.
rem Data goes to CARDLOT_DATA_DIR if it is set, otherwise to a test folder outside the repo.
if not defined CARDLOT_DATA_DIR set "CARDLOT_DATA_DIR=%USERPROFILE%\CARDLOT-test-data"
set "ROOT=%~dp0..\"

start "CARDLOT backend" cmd /k "cd /d "%ROOT%backend" && .venv\Scripts\python -m uvicorn cardlot.api:app --port 8000"
start "CARDLOT frontend" cmd /k "cd /d "%ROOT%frontend" && npm run dev"

rem Give the servers a few seconds to start
timeout /t 6 /nobreak >nul
start "" http://localhost:5173
