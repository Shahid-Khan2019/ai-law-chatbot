@echo off
setlocal EnableExtensions
title Qanoon AI - local server
cd /d "%~dp0backend"
set PYTHONUTF8=1
set PORT=8000

echo.
echo  ============================================================
echo    Qanoon AI - Pakistani Law Chatbot  (running on this PC)
echo  ============================================================
echo.

where python >nul 2>nul
if errorlevel 1 (
  echo  Python was not found. Install Python 3.10 to 3.12 from python.org
  echo  and tick "Add python.exe to PATH" during setup. Then run this file again.
  echo.
  pause
  exit /b 1
)

if not exist ".venv\Scripts\python.exe" (
  echo  [1/4] Creating the Python environment...
  python -m venv .venv
  if errorlevel 1 goto :fail
)
call ".venv\Scripts\activate.bat"

fc /b requirements.txt ".venv\requirements.installed" >nul 2>nul
if errorlevel 1 (
  echo  [2/4] Installing packages - the first time takes a few minutes...
  python -m pip install --upgrade pip >nul 2>nul
  pip install -r requirements.txt
  if errorlevel 1 goto :fail
  copy /y requirements.txt ".venv\requirements.installed" >nul
) else (
  echo  [2/4] Packages are already installed.
)

if not exist ".env" (
  copy /y ".env.example" ".env" >nul
  echo.
  echo  A settings file was created: backend\.env
  echo  Notepad will open. Paste your Gemini key after GOOGLE_API_KEY= then save and close it.
  echo.
  pause
  notepad ".env"
)
findstr /r /c:"^GOOGLE_API_KEY=[^ ]" ".env" >nul
if errorlevel 1 (
  echo.
  echo  No Gemini key found in backend\.env - opening it. Paste the key after GOOGLE_API_KEY= , save, close.
  notepad ".env"
  findstr /r /c:"^GOOGLE_API_KEY=[^ ]" ".env" >nul
  if errorlevel 1 (
    echo  Still no key. Add it and run this file again.
    pause
    exit /b 1
  )
)

if not exist "index\chunks.json" (
  echo  [3/4] Building the search index from backend\data - one time only...
  python ingest.py
  if errorlevel 1 goto :fail
) else (
  echo  [3/4] Search index found.
)

netstat -ano | findstr /r /c:":%PORT% .*LISTENING" >nul
if not errorlevel 1 (
  echo.
  echo  Port %PORT% is already in use - probably an earlier copy of this server.
  echo  Close that window and run this file again.
  echo.
  pause
  exit /b 1
)

echo  [4/4] Starting the server...
echo.
echo  Opening  http://localhost:%PORT%  in your browser in a few seconds.
echo  Keep this window open while you use the chatbot. Press Ctrl+C to stop.
echo.
start "" "%ComSpec%" /c "timeout /t 7 /nobreak >nul & start http://localhost:%PORT%"
python -m uvicorn main:app --host 127.0.0.1 --port %PORT%
echo.
echo  Server stopped.
pause
exit /b 0

:fail
echo.
echo  Something went wrong - see the messages above. Copy them and send them to Claude.
pause
exit /b 1
