@echo off
setlocal
if /i "%~1"=="--check" goto web
if /i "%~1"=="--no-browser" goto web
if "%~1"=="" goto web
if not exist "%~dp0.venv-agent\Scripts\python.exe" (
  echo Install requirements-agent.txt in .venv-agent first. 1>&2
  exit /b 1
)
"%~dp0.venv-agent\Scripts\python.exe" -B -X utf8 "%~dp0mellow.py" %*
exit /b %errorlevel%
:web
cd /d "%~dp0"
set "PYEXE=%MELLOW_PYTHON%"
if not defined PYEXE if exist ".venv-agent\Scripts\python.exe" set "PYEXE=%~dp0.venv-agent\Scripts\python.exe"
if not defined PYEXE set "PYEXE=%OPC_STUDIO_PYTHON%"
if not defined PYEXE if exist "%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" set "PYEXE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
if defined PYEXE goto ready
py -3 -V >nul 2>&1
if not errorlevel 1 (
  py -3 -B -X utf8 launch.py %*
  goto finish
)
set "PYEXE=python"
:ready
"%PYEXE%" -B -X utf8 launch.py %*
:finish
set "CODE=%ERRORLEVEL%"
if not "%CODE%"=="0" if "%~1"=="" (
  echo MELLOW needs Python 3.10 or newer. Set MELLOW_PYTHON to your python.exe path.
  pause
)
exit /b %CODE%
