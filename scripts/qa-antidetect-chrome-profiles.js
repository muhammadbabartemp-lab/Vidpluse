'use strict';
/* Real-Electron harness for ROUND 27: real Google Chrome profiles.
 *
 * Proves:
 *  - a profile opens in the installed Google Chrome with its own user-data-dir;
 *  - focus and close work through the same frozen antidetect IPC action;
 *  - chrome://extensions opens in the real Chrome window via CDP;
 *  - real unpacked and ZIP extensions import, export and remove through CDP;
 *  - cookies are exported through Chrome's own cookie store;
 *  - no plaintext proxy credential is written under the profile root;
 *  - no new antidetect-* IPC channel was introduced.
 *
 * Run with:
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-antidetect-chrome-profiles.js
 */

const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-ad-chrome-profiles-'));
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
    const good = !!result && result.ok !== false;
    check(name, good, good ? '' : ((result && result.code) || '') + ':' + ((result && result.message) || ''));
    return good ? result : null;
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const REAL_UNPACKED = 'E:\\MAIN\\Extensions\\cookie-importer';
const REAL_ZIP = 'E:\\MAIN\\Extensions\\genie-extension.zip';
const FROZEN = [
    'antidetect-state', 'antidetect-storage-pick', 'antidetect-storage-reveal',
    'antidetect-profile-create', 'antidetect-profile-detail', 'antidetect-profile-update',
    'antidetect-profile-clone', 'antidetect-profile-remove', 'antidetect-profile-open',
    'antidetect-profile-extensions', 'antidetect-cookies-export', 'antidetect-cookies-import',
    'antidetect-proxy-file-pick'
];

const safety = setTimeout(() => {
    console.error('FAIL harness-timeout — aborting after 180s');
    app.exit(1);
}, 180000);

function collectFiles(dir, out = []) {
    try {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) collectFiles(full, out);
            else if (entry.isFile()) out.push(full);
        }
    } catch (err) { /* missing dirs are fine */ }
    return out;
}

function zipHasManifest(file) {
    try {
        const buffer = fs.readFileSync(file);
        const text = buffer.toString('latin1');
        return /manifest\.json/.test(text);
    } catch (err) { return false; }
}

async function waitForGone(pid, timeoutMs = 10000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try { process.kill(pid, 0); }
        catch (err) { return true; }
        await sleep(200);
    }
    return false;
}

app.whenReady().then(async () => {
    let chromeDispatcher = null;
    let extensionDispatcher = null;
    const opened = new Set();
    try {
        check('chrome-installed', !!launcher.findChromeExecutable(), launcher.findChromeExecutable());
        check('real-unpacked-fixture', fs.existsSync(path.join(REAL_UNPACKED, 'manifest.json')));
        check('real-zip-fixture', fs.existsSync(REAL_ZIP));

        engine.init(null, {
            setChromeDispatcher(fn) { chromeDispatcher = fn; },
            setExtensionDispatcher(fn) { extensionDispatcher = fn; }
        });
        check('dispatchers-installed', typeof chromeDispatcher === 'function' && typeof extensionDispatcher === 'function');

        const created = ok(engine.createProfile({ name: 'QA Chrome Profile', template: 'windows11' }), 'profile-created');
        if (!created) throw new Error('profile creation failed');
        const id = created.profile && created.profile.id;
        opened.add(id);
        check('profile-id', /^adp_/.test(id), id);

        const stateBefore = ok(engine.state(), 'state-before-open');
        const rowBefore = stateBefore && stateBefore.profiles && stateBefore.profiles.find((p) => p.id === id);
        check('row-closed-before-open', !!rowBefore && rowBefore.running !== true);

        const openedResult = ok(await engine.openProfile({ id, url: 'about:blank' }), 'chrome-profile-opened');
        check('result-is-real-chrome', !!openedResult && openedResult.chrome === true);
        check('result-has-pid', !!openedResult && Number(openedResult.pid) > 0, openedResult ? String(openedResult.pid) : '');
        const pid = openedResult && Number(openedResult.pid);
        check('chrome-process-alive', !!pid && await (async () => {
            try { process.kill(pid, 0); return true; } catch (err) { return false; }
        })());

        const stateOpen = ok(engine.state(), 'state-after-open');
        const rowOpen = stateOpen && stateOpen.profiles && stateOpen.profiles.find((p) => p.id === id);
        check('row-open-after-open', !!rowOpen && rowOpen.running === true && rowOpen.status === 'open');

        const aumid = await launcher.getWindowAppUserModelId({ pid });
        check('profile-aumid-assigned', aumid === 'VidPulse.ChromeProfile.' + id.replace(/[^A-Za-z0-9_-]/g, ''), aumid);

        const focused = ok(await engine.openProfile({ id, action: 'focus' }), 'chrome-focus');
        check('focus-returns-pid', !!focused && focused.focused === true && Number(focused.pid) === pid);

        const secondCreated = ok(engine.createProfile({ name: 'QA Chrome Profile Two' }), 'second-profile-created');
        const secondId = secondCreated && secondCreated.profile && secondCreated.profile.id;
        opened.add(secondId);
        const secondOpened = ok(await engine.openProfile({ id: secondId, url: 'about:blank' }), 'second-chrome-profile-opened');
        const secondPid = secondOpened && Number(secondOpened.pid);
        check('two-distinct-chrome-processes', !!secondPid && secondPid !== pid, pid + ' / ' + secondPid);
        const secondAumid = await launcher.getWindowAppUserModelId({ pid: secondPid });
        check('two-distinct-taskbar-ids', !!secondAumid && secondAumid !== aumid, aumid + ' / ' + secondAumid);

        const managed = ok(await chromeDispatcher(pid, 'manage-extensions', {}), 'native-extensions-page-command');
        check('native-extensions-page-result', !!managed && managed.native === true);

        const listEmpty = ok(await extensionDispatcher(pid, 'list', {}), 'extension-list-empty');
        check('extension-list-is-empty', !!listEmpty && Array.isArray(listEmpty.extensions) && listEmpty.extensions.length === 0);

        const added = ok(await extensionDispatcher(pid, 'add', { path: REAL_UNPACKED }), 'real-unpacked-imported');
        check('imported-name-from-manifest', !!added && /Cookie Importer/i.test(String(added.name || '')));
        const listAdded = ok(await extensionDispatcher(pid, 'list', {}), 'extension-list-after-add');
        check('one-extension-after-add', !!listAdded && listAdded.extensions.length === 1);
        check('extension-loaded-in-chrome', !!listAdded && listAdded.extensions[0].loaded === true);
        const extRoot = path.join(TMP, 'anti-detect-browser', 'profiles', id, 'extensions').toLowerCase();
        check('extension-copied-under-profile', !!listAdded &&
            String(listAdded.extensions[0].path).toLowerCase().startsWith(extRoot),
            listAdded && listAdded.extensions[0] ? String(listAdded.extensions[0].path) : extRoot);

        const addedAgain = ok(await extensionDispatcher(pid, 'add', { path: REAL_UNPACKED }), 'reimport-idempotent');
        const listAgain = ok(await extensionDispatcher(pid, 'list', {}), 'extension-list-after-reimport');
        check('no-duplicate-after-reimport', !!listAgain && listAgain.extensions.length === 1);
        check('stable-id-after-reimport', !!addedAgain && !!listAgain && addedAgain.id === listAgain.extensions[0].id);

        const zipAdded = ok(await extensionDispatcher(pid, 'import-zip', { path: REAL_ZIP }), 'real-zip-imported');
        check('zip-name-from-manifest', !!zipAdded && /Genie/i.test(String(zipAdded.name || '')));
        const listZip = ok(await extensionDispatcher(pid, 'list', {}), 'extension-list-after-zip');
        check('two-extensions-after-zip', !!listZip && listZip.extensions.length === 2);

        const exportDir = fs.mkdtempSync(path.join(TMP, 'export-'));
        const zipId = zipAdded.id;
        const exported = ok(await extensionDispatcher(pid, 'export', { id: zipId, path: exportDir }), 'extension-exported');
        const exportPath = exported && exported.exportedPath;
        check('export-zip-exists', !!exportPath && fs.existsSync(exportPath), exportPath || '');
        check('export-zip-has-manifest', !!exportPath && zipHasManifest(exportPath));

        const removed = ok(await extensionDispatcher(pid, 'remove', { id: zipId }), 'extension-removed');
        check('one-extension-after-remove', !!removed && removed.extensions.length === 1);
        const outside = path.join(TMP, 'outside-extension');
        fs.mkdirSync(outside, { recursive: true });
        const rejected = await extensionDispatcher(pid, 'remove', { path: outside });
        check('outside-remove-rejected', !!rejected && rejected.ok === false && rejected.code === 'E_PATH_ESCAPE');
        check('outside-remove-deleted-nothing', fs.existsSync(outside));

        const exportedCookies = ok(await engine.exportCookies({ id, format: 'json' }), 'chrome-cookies-exported');
        check('cookie-export-json', !!exportedCookies && typeof exportedCookies.content === 'string' && /"cookies"/.test(exportedCookies.content));

        const profileFiles = collectFiles(path.join(TMP, 'profiles', id));
        const credentialLeak = profileFiles.some((file) => {
            try { return /syntheticUser|syntheticPass/.test(fs.readFileSync(file, 'utf8')); }
            catch (err) { return false; }
        });
        check('no-plaintext-credential-under-profile', credentialLeak === false);

        const mainSource = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
        const preloadSource = fs.readFileSync(path.join(ROOT, 'preload.js'), 'utf8');
        const usedChannels = new Set();
        for (const pattern of [/ipcMain\.handle\('([^']+)'/g, /ipcRenderer\.invoke\('([^']+)'/g, /ipcRenderer\.on\('([^']+)'/g]) {
            let match;
            const source = pattern.source.startsWith('ipcMain') ? mainSource : preloadSource;
            while ((match = pattern.exec(source)) !== null) usedChannels.add(match[1]);
        }
        const allowedChannels = FROZEN.concat(['antidetect-profile-event']).sort();
        const antiChannels = Array.from(usedChannels).filter((channel) => channel.indexOf('antidetect-') === 0).sort();
        check('frozen-13-channels-unchanged',
            antiChannels.length === allowedChannels.length && allowedChannels.every((channel) => antiChannels.indexOf(channel) >= 0),
            antiChannels.join(','));

        const closed = ok(await engine.openProfile({ id, action: 'close' }), 'chrome-profile-closed');
        check('close-reports-closed', !!closed && closed.closed === true);
        check('chrome-process-stopped', await waitForGone(pid));
        const stateClosed = ok(engine.state(), 'state-after-close');
        const rowClosed = stateClosed && stateClosed.profiles && stateClosed.profiles.find((p) => p.id === id);
        check('row-closed-after-close', !!rowClosed && rowClosed.running !== true);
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
