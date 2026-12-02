@echo off
rem ============================================================
rem  VidPulse AI Studio - DEV RUNNER (no build, no exe)
rem  Runs the app straight from source with Electron.
rem  First run: installs electron + dev deps (one time, needs internet).
rem  Usage: double-click run.cmd  -or-  run.cmd in cmd
rem ============================================================
setlocal
title VidPulse AI Studio - DEV
cd /d "%~dp0"

rem Clear stale env vars that make electron.exe run as plain Node (crashes the app)
set ELECTRON_RUN_AS_NODE=

where node >nul 2>nul
if errorlevel 1 (
    echo [!] Node.js not found in PATH. Install it from https://nodejs.org
    pause
    exit /b 1
)

if not exist "node_modules\electron\dist\electron.exe" (
    echo [*] First run: installing dependencies + Electron ^(one time^)...
    call npm install --no-audit --no-fund
    if errorlevel 1 (
        echo [!] npm install failed. Check your internet connection and try again.
        pause
        exit /b 1
    )
)

echo [*] Starting VidPulse AI Studio in DEV mode ^(Ctrl+C to stop^)...
call npx electron . --dev
endlocal
