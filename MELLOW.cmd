@echo off
if "%~1"=="" goto web
if not exist "%~dp0.venv-agent\Scripts\python.exe" (
  echo Install requirements-agent.txt in .venv-agent first. 1>&2
  exit /b 1
)
"%~dp0.venv-agent\Scripts\python.exe" -B -X utf8 "%~dp0mellow.py" %*
exit /b %errorlevel%
:web
cd /d "%~dp0"
python launch.py
if errorlevel 1 pause
