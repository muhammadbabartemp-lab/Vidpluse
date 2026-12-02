@echo off
cd /d "%~dp0"
setlocal
set "ELECTRON_RUN_AS_NODE="

rem ============================================================
rem  VidPulse AI Studio - ONE-CLICK VERSION BUMP + WINDOWS BUILD
rem  Verifies source, bumps patch version, builds Setup + Portable
rem  exes into dist\. No online publishing is performed.
rem ============================================================

echo.
echo [STEP] Checking Node.js and npm availability...
node --version >nul 2>nul
if errorlevel 1 (
    echo [FAIL] Node.js not found or not runnable. Install it from https://nodejs.org
    exit /b 1
)
where npm >nul 2>nul
if errorlevel 1 (
    echo [FAIL] npm not found in PATH. Install Node.js/npm from https://nodejs.org
    exit /b 1
)
echo [OK] Node.js and npm are available.

if not exist "node_modules" (
    echo [STEP] node_modules not found. Running npm install...
    call npm install
    if errorlevel 1 (
        echo [FAIL] npm install failed. Check your connection and try again.
        exit /b 1
    )
    echo [OK] Dependencies installed.
)

echo.
echo [STEP] Preflight: syntax-checking core JS files...
for %%f in (main.js preload.js config.js bootstrap.js) do (
    node --check "%%f" >nul
    if errorlevel 1 (
        echo [FAIL] Syntax check failed: %%f
        exit /b 1
    )
)

echo [STEP] Preflight: syntax-checking every .js under src\...
for /r src %%f in (*.js) do (
    node --check "%%f" >nul
    if errorlevel 1 (
        echo [FAIL] Syntax check failed: %%f
        exit /b 1
    )
)

echo [STEP] Preflight: syntax-checking every .js under scripts\...
for /r scripts %%f in (*.js) do (
    node --check "%%f" >nul
    if errorlevel 1 (
        echo [FAIL] Syntax check failed: %%f
        exit /b 1
    )
)
echo [OK] All JavaScript files passed syntax check.

echo.
echo [STEP] Preflight: running test harnesses...
node scripts/test-video-settings.js
if errorlevel 1 (
    echo [FAIL] Harness failed: scripts/test-video-settings.js
    exit /b 1
)
node scripts/test-runner-lifecycle.js
if errorlevel 1 (
    echo [FAIL] Harness failed: scripts/test-runner-lifecycle.js
    exit /b 1
)
node scripts/test-voice-batch-parallel.js
if errorlevel 1 (
    echo [FAIL] Harness failed: scripts/test-voice-batch-parallel.js
    exit /b 1
)
node scripts/test-antigravity-fallback.js
if errorlevel 1 (
    echo [FAIL] Harness failed: scripts/test-antigravity-fallback.js
    exit /b 1
)
node scripts/test-local-only.js
if errorlevel 1 (
    echo [FAIL] Harness failed: scripts/test-local-only.js
    exit /b 1
)
echo [OK] All test harnesses passed.

echo.
echo [STEP] Bumping patch version via scripts/bump-version.js...
echo [STEP] Backing up version files before bump...
copy /y "package.json" "package.json.vp-bak" >nul
if errorlevel 1 (
    echo [FAIL] Could not back up package.json. Aborting before bump.
    exit /b 1
)
copy /y "package-lock.json" "package-lock.json.vp-bak" >nul
if errorlevel 1 (
    echo [FAIL] Could not back up package-lock.json. Aborting before bump.
    exit /b 1
)
echo [OK] Version files backed up to .vp-bak files.
set "NEW_VER="
for /f %%v in ('node scripts/bump-version.js') do set "NEW_VER=%%v"
if not defined NEW_VER (
    echo [FAIL] Could not capture the new version from scripts/bump-version.js.
    echo [ROLLBACK] Restoring package.json and package-lock.json from backups.
    copy /y "package.json.vp-bak" "package.json" >nul
    copy /y "package-lock.json.vp-bak" "package-lock.json" >nul
    del "package.json.vp-bak" >nul 2>nul
    del "package-lock.json.vp-bak" >nul 2>nul
    exit /b 1
)
echo [OK] New version: %NEW_VER%

echo.
echo [STEP] Building Windows exes with npm run build...
call npm run build
if errorlevel 1 (
    echo [FAIL] npm run build failed. Rolling back version bump.
    echo [ROLLBACK] Restoring package.json and package-lock.json from backups.
    copy /y "package.json.vp-bak" "package.json" >nul
    copy /y "package-lock.json.vp-bak" "package-lock.json" >nul
    del "package.json.vp-bak" >nul 2>nul
    del "package-lock.json.vp-bak" >nul 2>nul
    exit /b 1
)
echo [OK] Build command completed.

echo.
echo [STEP] Verifying build outputs...
set "SETUP_EXE=dist\VidPulse-AI-Setup-%NEW_VER%.exe"
set "PORTABLE_EXE=dist\VidPulse-AI-Portable-%NEW_VER%.exe"
if not exist "%SETUP_EXE%" (
    echo [FAIL] Missing expected file: %CD%\dist\VidPulse-AI-Setup-%NEW_VER%.exe
    echo [ROLLBACK] Restoring package.json and package-lock.json from backups.
    copy /y "package.json.vp-bak" "package.json" >nul
    copy /y "package-lock.json.vp-bak" "package-lock.json" >nul
    del "package.json.vp-bak" >nul 2>nul
    del "package-lock.json.vp-bak" >nul 2>nul
    exit /b 1
)
if not exist "%PORTABLE_EXE%" (
    echo [FAIL] Missing expected file: %CD%\dist\VidPulse-AI-Portable-%NEW_VER%.exe
    echo [ROLLBACK] Restoring package.json and package-lock.json from backups.
    copy /y "package.json.vp-bak" "package.json" >nul
    copy /y "package-lock.json.vp-bak" "package-lock.json" >nul
    del "package.json.vp-bak" >nul 2>nul
    del "package-lock.json.vp-bak" >nul 2>nul
    exit /b 1
)
echo [OK] Both expected artifacts exist.
echo [STEP] Removing version-file backups after successful build.
del "package.json.vp-bak" >nul 2>nul
del "package-lock.json.vp-bak" >nul 2>nul
echo [OK] Backups removed.

echo.
echo ============================================================
echo  BUILD SUCCESS
echo ============================================================
echo  New version : %NEW_VER%
echo  Setup exe   : %CD%\dist\VidPulse-AI-Setup-%NEW_VER%.exe
echo  Portable exe: %CD%\dist\VidPulse-AI-Portable-%NEW_VER%.exe
echo.
echo  Install the Setup exe, or run the Portable exe. No online publishing is done (local-only app).
echo ============================================================
echo.
endlocal
exit /b 0
