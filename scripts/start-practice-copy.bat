@echo off
rem Starts the PRACTICE COPY of CARDLOT on Windows: a second CARDLOT for trying a month out (issue #140).
rem The real one can stay open. This one has its own data folder, its own backend port (8100) and its own web address
rem (port 5273). The browser keeps mileage legs, open shows and goals per address, so those stay apart too.
rem CARDLOT_PRACTICE_COPY also turns off the bank, eBay, Whatnot and YouTube connections (backend\cardlot\config.py).
set "CARDLOT_PRACTICE_COPY=on"
set "CARDLOT_DATA_DIR=%USERPROFILE%\CARDLOT-practice-data"
set "CARDLOT_BACKUP_DIR="
set "CARDLOT_SIGN_IN=off"
set "CARDLOT_API_PORT=8100"
set "ROOT=%~dp0..\"

start "CARDLOT PRACTICE backend" cmd /k "cd /d "%ROOT%backend" && .venv\Scripts\python -m uvicorn cardlot.api:app --port %CARDLOT_API_PORT%"
start "CARDLOT PRACTICE frontend" cmd /k "cd /d "%ROOT%frontend" && npm run dev -- --port 5273 --strictPort"

rem Give the servers a few seconds to start
timeout /t 6 /nobreak >nul
start "" http://localhost:5273
