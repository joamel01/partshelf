@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  python -m venv .venv || goto failed
)
".venv\Scripts\python.exe" -c "import flask, PIL, waitress" 2>nul || (
  ".venv\Scripts\python.exe" -m pip install -r requirements.txt || goto failed
)
".venv\Scripts\python.exe" app.py --open %*
if errorlevel 1 goto failed
exit /b 0
:failed
echo Could not launch PartShelf. Check the message above and see README.md.
pause
exit /b 1
