'use strict';
/* Real-Electron harness for ROUND 27 taskbar separation.
 *
 * Each profile now opens in real Google Chrome. Windows groups all Chrome.exe
 * windows under one taskbar icon unless each window carries a distinct
 * AppUserModelID. This harness proves the engine assigns and can read back a
 * unique AUMID per open profile, that all three windows stay open at once, and
 * that focus/close/status still work through the frozen IPC action.
 *
 * Run with: env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-antidetect-chrome-taskbar.js
 */

const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-ad-chrome-taskbar-'));
process.env.VIDPULSE_ANTIDETECT_DIR = TMP;
app.setPath('userData', path.join(TMP, 'electron-userdata'));

const ROOT = path.resolve(__dirname, '..');
const engine = require(path.join(ROOT, 'src', 'engine', 'antidetectEngine.js'));
const launcher = require(path.join(ROOT, 'src', 'engine', 'chromeLauncher.js'));

app.on('window-all-closed', (event) => { event.preventDefault(); });

let pass = 0;
let fail = 0;
function check(name, condition, detail) {
    if (condition) { pass++; console.log('PASS ' + name + (detail ? ' ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' ' + detail : '')); }
}
function ok(result, name) {
    check(name, !!result && result.ok !== false,
        result && result.ok === false ? result.code + ':' + result.message : '');
    return result && result.ok !== false ? result : null;
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const FROZEN_CHANNELS = [
    'antidetect-state', 'antidetect-storage-pick', 'antidetect-storage-reveal',
    'antidetect-profile-create', 'antidetect-profile-detail', 'antidetect-profile-update',
    'antidetect-profile-clone', 'antidetect-profile-remove', 'antidetect-profile-open',
    'antidetect-profile-extensions', 'antidetect-cookies-export', 'antidetect-cookies-import',
    'antidetect-proxy-file-pick'
];

const safety = setTimeout(() => {
    console.error('FAIL harness-timeout — aborting after 150s');
    app.exit(1);
}, 150000);

app.whenReady().then(async () => {
    const opened = new Set();
    try {
        const mainSource = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
        const engineSource = fs.readFileSync(path.join(ROOT, 'src', 'engine', 'antidetectEngine.js'), 'utf8');
        const launcherSource = fs.readFileSync(path.join(ROOT, 'src', 'engine', 'chromeLauncher.js'), 'utf8');
        check('main-requires-chrome-launcher', /chromeLauncher/.test(mainSource) || /chromeLauncher/.test(engineSource));
        check('engine-assigns-aumid-per-profile', /setWindowAppUserModelId/.test(engineSource) &&
            /VidPulse\.ChromeProfile\./.test(engineSource));
        check('launcher-uses-window-property-store',
            /SHGetPropertyStoreForWindow/.test(launcherSource) &&
            /9F4C2855-9F79-4A39-BE8D-D261E3964D33/i.test(launcherSource));
        check('no-electron-shell-window-in-open-path',
            !/createChromeWindow\s*\(/.test(functionBody(engineSource, 'async function openProfile')));

        engine.init(null, {});
        const profiles = [];
        for (let i = 1; i <= 3; i++) {
            const created = ok(engine.createProfile({ name: 'Taskbar Profile ' + i }), 'profile-created-' + i);
            if (!created || !created.profile) throw new Error('profile creation failed');
            profiles.push(created.profile.id);
            opened.add(created.profile.id);
        }

        const records = [];
        for (const id of profiles) {
            const result = ok(await engine.openProfile({ id, url: 'about:blank' }), 'chrome-opened-' + id);
            if (!result) throw new Error('open failed');
            const pid = Number(result.pid);
            const expected = 'VidPulse.ChromeProfile.' + id.replace(/[^A-Za-z0-9_-]/g, '');
            let actual = '';
            for (let attempt = 0; attempt < 12; attempt++) {
                actual = await launcher.getWindowAppUserModelId({ pid });
                if (actual === expected) break;
                await sleep(250);
            }
            check('aumid-matches-profile-' + id, actual === expected, actual);
            records.push({ id, pid, aumid: actual });
        }

        check('three-chrome-processes-open', records.length === 3 && records.every((r) => r.pid > 0));
        check('three-distinct-pids', new Set(records.map((r) => r.pid)).size === 3);
        check('three-distinct-aumids', new Set(records.map((r) => r.aumid)).size === 3,
            records.map((r) => r.aumid).join(','));

        const state = ok(engine.state(), 'state-all-open');
        const running = (state.profiles || []).filter((p) => p.running === true);
        check('three-rows-running', running.length === 3, String(running.length));

        for (const record of records) {
            const focused = ok(await engine.openProfile({ id: record.id, action: 'focus' }), 'focus-' + record.id);
            check('focus-keeps-same-pid-' + record.id, !!focused && Number(focused.pid) === record.pid);
        }

        for (const record of records) {
            const closed = ok(await engine.openProfile({ id: record.id, action: 'close' }), 'close-' + record.id);
            check('close-returns-closed-' + record.id, !!closed && closed.closed === true);
            opened.delete(record.id);
        }
        const finalState = ok(engine.state(), 'final-state');
        const stillRunning = (finalState.profiles || []).filter((p) => p.running === true);
        check('no-rows-running-after-close', stillRunning.length === 0, String(stillRunning.length));
        check('no-credential-leak', !/syntheticUser|syntheticPass/.test(JSON.stringify(finalState)));
        check('frozen-13-channels-unchanged', FROZEN_CHANNELS.every((channel) => mainSource.indexOf(channel) >= 0));
    } catch (err) {
        fail++;
        console.log('FAIL harness-exception ' + (err && err.stack ? err.stack : err));
    } finally {
        for (const id of opened) {
            try { await engine.openProfile({ id, action: 'close' }); } catch (err) {}
        }
        clearTimeout(safety);
        console.log('---');
        console.log(`PASS ${pass} / FAIL ${fail}`);
        setTimeout(() => app.exit(fail ? 1 : 0), 150);
    }
}).catch((err) => {
    console.error('FAIL ready-exception ' + (err && err.stack ? err.stack : err));
    app.exit(1);
});

function functionBody(source, signature) {
    const start = source.indexOf(signature);
    if (start < 0) return '';
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < source.length; i++) {
        if (source[i] === '{') depth++;
        else if (source[i] === '}') {
            depth--;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    return '';
}
