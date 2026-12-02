@echo off
rem ============================================================
rem  VidPulse Master Key Generator - double-click or run in cmd
rem  No args            -> 1 ADMIN key (never expires)
rem  keygen unlimited   -> unlimited key (no admin panel)
rem  keygen lifetime    -> lifetime key
rem  keygen admin --days 30 -> admin key expiring in 30 days
rem  keygen --count 5   -> 5 keys at once
rem  keygen --verify VP-ADMIN-... -> verify a key
rem ============================================================
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
    echo [!] Node.js not found in PATH. Install it from https://nodejs.org
    pause
    exit /b 1
)
node "%~dp0scripts\keygen.js" %*
if "%~1"=="" pause
endlocal
