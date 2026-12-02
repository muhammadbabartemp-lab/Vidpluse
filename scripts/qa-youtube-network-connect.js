'use strict';
/* Real-Electron harness for ROUND 33 one-click network-only Connect Gmail. */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-ytc-network-ui-'));
const SETTINGS = path.join(TMP, 'settings');
const OUT = path.join(ROOT, 'screenshots', 'after', 'youtube-network-connect-r33');
fs.mkdirSync(SETTINGS, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setName('vidpulse-ai-studio');
app.setPath('userData', path.join(TMP, 'userdata'));
const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const EMAIL = 'qa-network@gmail.com';
const NAME = 'QA Network';
const DEST_ID = 'gmail-qa-network';
let connected = false;
const calls = {};
const consoleMessages = [];
function record(name, payload) {
    calls[name] = (calls[name] || 0) + 1;
    if (payload !== undefined) payloads[name] = payload;
    return true;
}
const payloads = {};

const stubs = {
    'get-license': async () => null, 'get-auth': async () => null, 'save-auth': async () => true,
    'clear-auth': async () => true, 'save-license': async () => true, 'clear-license': async () => true,
    'get-device-id': async () => 'qa-r33', 'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}), 'local-offline-session': async () => mk.offlineSession('qa-r33'),
    'ota-status': async () => ({}), 'ota-check': async () => ({}), 'ota-restart': async () => ({}),
    'get-install-info': async () => ({}), 'get-app-version': async () => '1.1.54',
    'get-config': async () => ({}), 'set-config': async () => ({}), 'get-system-info': async () => ({}),
    'avatars-list': async () => [], 'stock-media-keys-get': async () => ({ ok: true, keys: {} }),
    'character-lock-image-get': async () => ({ ok: true, path: '' }),
    'character-lock-image-save': async () => ({ ok: true, path: '' }),
    'character-lock-image-clear': async () => ({ ok: true }),
    'video-settings-get': async () => ({ ok: true, settings: { resolution: '1080p', fps: '30', kbps: 6000 } }),
    'video-settings-save': async () => ({ ok: true }),
    'visual-provider-prefs-get': async () => ({ ok: true,
        bing: true, google: true, web: { bing: true, google: true },
        stock_images: { gvids: true, commons: true, nasa: true },
        stock_videos: { gvids: true, commons: true, archive: true } }),
    'visual-provider-prefs-save': async (event, prefs) => Object.assign({ ok: true }, prefs || {}),
    'groq-key-status': async () => ({ ok: true, configured: false, masked: '' }),
    'edge-voices': async () => ({}), 'tiktok-voices': async () => ({}), 'gvids-voices': async () => ({}),
    'flow-status': async () => ({ connected: false }), 'flow-accounts-list': async () => [],
    'antigravity-status': async () => ({ online: false, accounts: [], models: [], settings: {} }),
    'antigravity-accounts': async () => [], 'tiktok-accounts-list': async () => ({ accounts: [] }),
    'gvids-accounts-list': async () => ({ accounts: [] }),
    'image-presets-list': async () => ({ ok: true, presets: [] }), 'caption-style-previews': async () => [],
    'niches-list': async () => [], 'media-search': async () => ({ results: [] }),
    'jobs-list': async () => [], 'open-external': async () => true,
    'youtube-status': async () => ({ ok: true, destinations: [], enabled: false }),
    'youtube-queue': async () => ({ ok: true, items: [] }),
    'ytc-accounts-get': async () => {
        record('ytcAccounts');
        return { ok: true, accounts: connected ? [{
            id: DEST_ID, name: NAME, email: EMAIL, connected: true, channelCount: 0,
            sessionConnected: true, authMode: 'network'
        }] : [] };
    },
    'ytc-network-connect': async () => {
        record('ytcNetworkConnect');
        connected = true;
        return { ok: true, email: EMAIL, name: NAME, destinationId: DEST_ID, connected: true };
    },
    'ytc-network-disconnect': async (event, payload) => {
        record('ytcNetworkDisconnect', payload);
        connected = false;
        return { ok: true, destinationId: DEST_ID, email: EMAIL, connected: false };
    },
    'youtube-disconnect': async () => ({ ok: true })
};
Object.entries(stubs).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0;
let fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name); }
    else { fail++; console.log(`FAIL ${name}${detail ? ' — ' + detail : ''}`); }
}
async function js(win, code) { return win.webContents.executeJavaScript(code, true); }
async function click(win, selector) {
    return js(win, `(function(){var e=document.querySelector(${JSON.stringify(selector)});if(!e)return false;e.click();return true;})()`);
}
async function waitFor(win, expression, tries = 50) {
    for (let i = 0; i < tries; i++) {
        if (await js(win, expression)) return true;
        await sleep(150);
    }
    return false;
}
async function shot(win, name) {
    await sleep(800);
    const file = path.join(OUT, `${name}.png`);
    const png = (await win.webContents.capturePage()).toPNG();
    const magic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (png.length < magic.length || !png.subarray(0, magic.length).equals(magic)) throw new Error('Invalid PNG ' + name);
    fs.writeFileSync(file, png);
    console.log('SHOT ' + file + ' (' + png.length + ' bytes)');
}

app.whenReady().then(async () => {
    const win = new BrowserWindow({ width: 1440, height: 1000, show: true, webPreferences: {
        preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true
    }});
    win.webContents.on('console-message', (event, level, msg) => consoleMessages.push(String(msg)));
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'antigravity' });
    await sleep(400);
    await js(win, `window.showView('antigravity'); true`);
    const cardReady = await waitFor(win, `(function(){var v=document.getElementById('view-antigravity');return !!v && getComputedStyle(v).display !== 'none' && /Gmail \\/ YouTube accounts/i.test(v.innerText);})()`);
    check('connect-accounts-card', cardReady);
    check('empty-state-before-connect', await js(win, `document.getElementById('antigravity-panel-container').innerText.includes('No Gmail connected')`));
    await js(win, `(function(){var s=document.createElement('style');s.id='qa-no-fade';s.textContent='*{animation:none!important;transition:none!important;opacity:1!important}';document.head.appendChild(s);return true;})()`);

    const opened = await click(win, '#antigravity-panel-container button[onclick*="connectYouTubeAccount"]');
    check('connect-gmail-clicked', opened);
    const listed = await waitFor(win, `document.getElementById('antigravity-panel-container').innerText.includes(${JSON.stringify(EMAIL)})`);
    check('gmail-appeared-without-client-json', listed);
    check('bridge-called-once', calls.ytcNetworkConnect === 1, 'calls=' + calls.ytcNetworkConnect);
    check('no-client-json-modal', await js(win, `!document.getElementById('ag-ytc-client-modal') && !document.getElementById('ag-ytc-code')`));
    const panelText = await js(win, `document.getElementById('antigravity-panel-container').innerText`);
    check('no-oauth-json-copy-in-panel', !/OAuth client JSON|Installed-app OAuth/i.test(panelText), panelText.slice(0, 240));
    check('account-count-is-one', await js(win, `/Gmail \\/ YouTube accounts\\s*1/.test(document.getElementById('antigravity-panel-container').innerText)`));

    check('desktop-no-overflow', await js(win, `document.body.scrollWidth <= document.body.clientWidth + 2`));
    await shot(win, 'connected-desktop-1440');
    await win.setBounds({ width: 768, height: 1000 });
    check('tablet-no-overflow', await js(win, `document.body.scrollWidth <= document.body.clientWidth + 2`));
    await shot(win, 'connected-tablet-768');
    await win.setBounds({ width: 375, height: 900 });
    check('mobile-no-overflow', await js(win, `document.body.scrollWidth <= document.body.clientWidth + 2`));
    await shot(win, 'connected-mobile-375');

    await js(win, `window.confirm = function(){ return true; }; true`);
    const disconnected = await click(win, '[onclick*="disconnectYouTubeAccount"]');
    check('disconnect-clicked', disconnected);
    const removed = await waitFor(win, `!document.getElementById('antigravity-panel-container').innerText.includes(${JSON.stringify(EMAIL)})`);
    check('network-disconnect-removes-row', removed);
    check('network-disconnect-called', calls.ytcNetworkDisconnect === 1, 'calls=' + calls.ytcNetworkDisconnect);

    const consoleText = consoleMessages.join('\n');
    check('no-handler-registration-errors', !/No handler registered/i.test(consoleText), consoleText.slice(0, 300));
    check('no-secret-in-console', !/client_secret/i.test(consoleText));

    const evidence = {
        round: 33,
        feature: 'one-click network-only Connect Gmail',
        pass, fail,
        email: EMAIL,
        screenshots: ['connected-desktop-1440.png', 'connected-tablet-768.png', 'connected-mobile-375.png'],
        checks: {
            ytcNetworkConnect: calls.ytcNetworkConnect || 0,
            ytcNetworkDisconnect: calls.ytcNetworkDisconnect || 0,
            ytcAccounts: calls.ytcAccounts || 0
        },
        consoleErrors: consoleMessages.filter((line) => /error|No handler registered/i.test(line))
    };
    fs.writeFileSync(path.join(OUT, 'evidence.json'), JSON.stringify(evidence, null, 2));
    try { fs.rmSync(TMP, { recursive: true, force: true }); }
    catch (e) { console.log('CLEANUP_SKIPPED ' + String(e && e.code ? e.code : e)); }
    console.log('---');
    console.log(`PASS ${pass} / FAIL ${fail}`);
    app.exit(fail ? 1 : 0);
}).catch((e) => { console.error('QA ERROR ' + (e && e.stack || e)); app.exit(1); });
