@echo off
rem Updates CARDLOT to the newest version with one double-click (issue #257). It checks first, asks once, saves a
rem backup, closes CARDLOT, updates it and opens it again. If anything fails, the version you had comes back.
rem The steps are in backend\cardlot\updater.py. Use the same CARDLOT_DATA_DIR as start-cardlot.bat.
rem Everything is in one block: cmd reads a .bat file while it runs, and the update may change this very file.
(
  title CARDLOT update
  if not defined CARDLOT_DATA_DIR set "CARDLOT_DATA_DIR=%USERPROFILE%\CARDLOT-test-data"
  cd /d "%~dp0..\backend"
  .venv\Scripts\python -m cardlot.updater
  echo.
  pause
  exit /b
)
