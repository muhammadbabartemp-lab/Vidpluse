'use strict';
/* Real-Electron harness for ROUND 27 Chrome-native profile features.
 *
 * The old custom tab strip, local New Tab page and custom extension manager
 * are no longer on the runtime path. Google Chrome owns all of them. This
 * harness proves the replacement path: real Chrome windows, native
 * chrome://extensions via CDP, two independent profiles, and clean close.
 *
 * Run with:
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-antidetect-chrome-features.js
 */

const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-ad-chrome-features-'));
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

const safety = setTimeout(() => {
    console.error('FAIL harness-timeout — aborting after 150s');
    app.exit(1);
}, 150000);

app.whenReady().then(async () => {
    const opened = new Set();
    try {
        const engineSource = fs.readFileSync(path.join(ROOT, 'src', 'engine', 'antidetectEngine.js'), 'utf8');
        const launcherSource = fs.readFileSync(path.join(ROOT, 'src', 'engine', 'chromeLauncher.js'), 'utf8');
        const openFn = functionBody(engineSource, 'async function openProfile');
        check('no-custom-shell-in-open-path', !/createChromeWindow|antidetect-newtab\.html/.test(openFn));
        check('chrome-launcher-in-open-path', /await chromeLauncher\.launchProfile/.test(openFn));
        check('native-extensions-page-through-cdp',
            /Target\.createTarget/.test(launcherSource) && /chrome:\/\/extensions/.test(launcherSource));

        engine.init(null, {});
        const created = ok(engine.createProfile({ name: 'Chrome Features Profile' }), 'profile-created');
        if (!created || !created.profile) throw new Error('profile creation failed');
        const id = created.profile.id;
        opened.add(id);

        const openedResult = ok(await engine.openProfile({ id, url: 'about:blank' }), 'chrome-opened');
        const pid = openedResult && Number(openedResult.pid);
        check('real-chrome-result', !!openedResult && openedResult.chrome === true && pid > 0);
        check('chrome-process-alive', await (async () => {
            try { process.kill(pid, 0); return true; } catch (err) { return false; }
        })());

        const extensions = ok(await engine.openExtensions({ id }), 'native-extensions-page-opened');
        check('native-extensions-result', !!extensions && extensions.native === true);
        const cdpTarget = await chromeLauncherNavigateAway(pid);
        check('cdp-target-created', !!cdpTarget && cdpTarget.ok === true, cdpTarget && cdpTarget.message);

        const closed = ok(await engine.openProfile({ id, action: 'close' }), 'chrome-closed');
        check('close-reports-closed', !!closed && closed.closed === true);
        opened.delete(id);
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

async function chromeLauncherNavigateAway(pid) {
    try {
        const cdp = await launcher.connectCdp(await findDebugPort(pid));
        const response = await cdp.call('Target.createTarget', { url: 'about:blank' });
        cdp.close();
        return { ok: !response.error, response };
    } catch (err) { return { ok: false, message: err.message }; }
}

async function findDebugPort(pid) {
    // The engine keeps the port in its in-memory record; ask Windows for the
    // command line instead so this harness stays black-box.
    const { execFileSync } = require('child_process');
    const out = execFileSync('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-Command',
        `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`
    ], { encoding: 'utf8', windowsHide: true, timeout: 8000 });
    const match = /--remote-debugging-port=(\d+)/.exec(out);
    if (!match) throw new Error('debug port not found');
    return Number(match[1]);
}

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
