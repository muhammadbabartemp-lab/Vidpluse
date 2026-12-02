/**
 * VidPulse AI Desktop - stale managed-browser cleanup (BUG-023)
 *
 * Managed Chrome/Edge instances are spawned detached (proc.unref()) and therefore
 * survive an app restart. Every fresh app process starts with an empty `visible`
 * map, so it can spawn another browser on the same --user-data-dir while the old
 * one still holds the profile/cache files (Windows cache access-denied errors and
 * profile-open-failed). Run once at startup, before any browser is spawned.
 *
 * Safety: a process is a candidate ONLY if its command line carries an explicit
 * --user-data-dir=... that equals one of our roots or lives directly beneath it.
 * Chrome/Edge are never matched on process name alone, so a user's normal browser
 * window (which uses its own default profile directory) is never touched.
 */

'use strict';

const path = require('path');
const { execFile } = require('child_process');

const TIMEOUT_MS = 5000;
const EXEC_TIMEOUT_MS = 4500; // a little under the race guard, so the child is reaped
const PROFILE_DIRS = ['tiktok_profiles', 'gvids_profiles', 'google_profiles'];

// Root paths travel as environment variables, never interpolated into the script,
// so quotes/spaces in a path cannot change the command (no injection surface).
// Stop-Process uses -ErrorAction Stop inside try/catch: equivalent to SilentlyContinue
// from the app's point of view (no error escapes) but lets us count real kills.
// Avoid taskkill /T: it needs one extra process per PID and can exceed our 5s budget.
const PS_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
try {
    $roots = @($env:VP_ROOT_1, $env:VP_ROOT_2, $env:VP_ROOT_3) | Where-Object { $_ -and $_.Trim().Length -gt 0 }
    $killed = 0
    $procs = Get-CimInstance Win32_Process -Filter "Name='chrome.exe' OR Name='msedge.exe'"
    foreach ($p in $procs) {
        $cl = [string]$p.CommandLine
        if (-not $cl) { continue }
        if ($cl -match '--user-data-dir=(?:"([^"]+)"|([^\s"]+))') {
            $dir = if ($Matches[1]) { $Matches[1] } else { $Matches[2] }
        } else { continue }
        if (-not $dir) { continue }
        $dirNorm = $dir.TrimEnd([char[]]@('\','/'))
        $hit = $false
        foreach ($r in $roots) {
            $rr = $r.TrimEnd([char[]]@('\','/'))
            if ($dirNorm -ieq $rr) { $hit = $true; break }
            if ($dirNorm.Length -gt $rr.Length -and ($dirNorm.StartsWith($rr + '\', [StringComparison]::OrdinalIgnoreCase) -or $dirNorm.StartsWith($rr + '/', [StringComparison]::OrdinalIgnoreCase))) { $hit = $true; break }
        }
        if (-not $hit) { continue }
        $procId = [int]$p.ProcessId
        try {
            Stop-Process -Id $procId -Force -ErrorAction Stop
            $killed++
        } catch { }
    }
    Write-Output "KILLED=$killed"
} catch {
    Write-Output "KILLED=0"
}
`;

function getUserDataRoot() {
    try {
        const electron = require('electron');
        // In plain Node the npm "electron" package exports a path string, not an object.
        const app = electron && typeof electron === 'object' ? electron.app : null;
        if (app && typeof app.getPath === 'function') {
            const p = app.getPath('userData');
            if (p) return p;
        }
    } catch (_) {}
    // Same fallback the profile managers use when Electron's app is unavailable.
    const appData = process.env.APPDATA || (process.platform === 'darwin'
        ? path.join(process.env.HOME || '', 'Library', 'Application Support')
        : path.join(process.env.HOME || '', '.config'));
    return path.join(appData, 'vidpulse-ai-studio');
}

/**
 * Kill Chrome/Edge processes left over from a previous app run that were started
 * on one of our managed profile roots. Never throws, never blocks startup longer
 * than TIMEOUT_MS.
 * @returns {Promise<{ok: boolean, killed: number, error?: string}>}
 */
function killStaleProfileBrowsers() {
    if (process.platform !== 'win32') {
        return Promise.resolve({ ok: true, killed: 0 });
    }

    let roots;
    try {
        const userData = getUserDataRoot();
        roots = PROFILE_DIRS.map((dir) => path.join(userData, dir));
    } catch (err) {
        return Promise.resolve({ ok: false, error: `root path error: ${err && err.message ? err.message : err}` });
    }

    const task = new Promise((resolve) => {
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS_SCRIPT], {
            windowsHide: true,
            timeout: EXEC_TIMEOUT_MS,
            maxBuffer: 1024 * 1024,
            env: { ...process.env, VP_ROOT_1: roots[0], VP_ROOT_2: roots[1], VP_ROOT_3: roots[2] }
        }, (err, stdout, stderr) => {
            const m = /KILLED=(\d+)/.exec(String(stdout || ''));
            if (m) return resolve({ ok: true, killed: Number(m[1]) });
            const detail = String(stderr || '').trim().slice(0, 300)
                || (err && err.message) || 'no output from cleanup script';
            resolve({ ok: false, error: detail });
        });
    });

    let timer = null;
    const guard = new Promise((resolve) => {
        timer = setTimeout(() => resolve({ ok: false, error: `timed out after ${TIMEOUT_MS}ms` }), TIMEOUT_MS);
    });

    return Promise.race([task, guard]).then(
        (result) => { if (timer) clearTimeout(timer); return result; },
        (err) => { if (timer) clearTimeout(timer); return { ok: false, error: err && err.message ? err.message : String(err) }; }
    );
}

module.exports = { killStaleProfileBrowsers };
