'use strict';
/** ROUND 50 real-Electron UI proof: clicking Test on an Antigravity account. */
if (process.env.ELECTRON_RUN_AS_NODE) {
    console.error('FAIL harness requires real Electron: unset ELECTRON_RUN_AS_NODE first.');
    process.exit(1);
}
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-ag-test-button-'));
const OUT = path.join(ROOT, 'screenshots', 'after', 'antigravity-test-button-r50');
fs.mkdirSync(path.join(TMP, 'settings'), { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = path.join(TMP, 'settings');
app.setPath('userData', path.join(TMP, 'userdata'));
const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { fail++; console.error('FAIL ' + name + (detail ? ': ' + detail : '')); }
}
async function js(win, code) { return win.webContents.executeJavaScript(code, true); }
async function waitFor(win, expr, tries = 600) {
    for (let i = 0; i < tries; i++) {
        try { if (await js(win, expr)) return true; } catch (_) {}
        await sleep(100);
    }
    return false;
}

app.whenReady().then(async () => {
    const AG = require(path.join(ROOT, 'src', 'engine', 'antigravityManager.js'));
    const CATALOG = require(path.join(ROOT, 'src', 'engine', 'antigravityModelCatalog.js'));
    const stubs = {
        'get-license': async () => null,
        'get-auth': async () => null,
        'save-auth': async () => true,
        'clear-auth': async () => true,
        'save-license': async () => true,
        'clear-license': async () => true,
        'get-device-id': async () => 'qa-device',
        'local-license-activate': async () => ({}),
        'local-license-check': async () => ({}),
        'local-offline-session': async () => mk.offlineSession('qa-device'),
        'ota-status': async () => ({}),
        'ota-check': async () => ({}),
        'ota-restart': async () => ({}),
        'get-install-info': async () => ({}),
        'get-app-version': async () => '1.1.54',
        'get-config': async () => ({}),
        'set-config': async () => ({}),
        'get-system-info': async () => ({ availableEncoders: ['libx264'], cpuCores: 8 }),
        'groq-key-status': async () => ({ ok: true, configured: false, masked: null }),
        'avatars-list': async () => [],
        'visual-provider-prefs-get': async () => ({ ok: true, bing: true, google: false,
            web: { bing: true, google: false }, stock_images: {}, stock_videos: {} }),
        'video-settings-get': async () => ({ ok: true, settings: { resolution: '1080p', fps: '30', kbps: 6000, gpuEnabled: true } }),
        'edge-voices': async () => ({}),
        'tiktok-voices': async () => ({}),
        'gvids-voices': async () => ({}),
        'image-presets-list': async () => ({ ok: true, presets: [] }),
        'character-lock-image-get': async () => ({ ok: true, path: '' }),
        'character-lock-image-save': async () => ({ ok: true, path: 'qa-portrait.png' }),
        'character-lock-image-clear': async () => ({ ok: true }),
        'yt-data-key-status': async () => ({ ok: true, configured: false, masked: null }),
        'caption-style-previews': async () => [],
        'niches-list': async () => [],
        'media-search': async () => ({ results: [] }),
        'jobs-list': async () => [],
        'youtube-status': async () => ({ ok: true, destinations: [] }),
        'autopilot-state': async () => ({ ok: true, state: { channels: [], jobs: [], history: [], daily: [] } }),
        'autopilot-action': async () => ({ ok: true }),
        'flow-status': async () => ({ connected: false }),
        'flow-accounts-list': async () => ({ accounts: [] }),
        'tiktok-accounts-list': async () => ({ accounts: [] }),
        'gvids-accounts-list': async () => ({ accounts: [] }),
        'ytc-accounts-get': async () => ({ ok: true, accounts: [] }),
        'antigravity-status': async () => AG.checkProxyStatus(),
        'antigravity-accounts': async () => ({ accounts: AG.listAccounts() }),
        'antigravity-settings-get': async () => AG.getSettings(),
        'antigravity-settings-save': async (event, settings) => AG.saveSettings(settings),
        'antigravity-test-account': async (event, payload) => AG.testAccount(payload)
    };
    Object.entries(stubs).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

    // Let the proxy refresh its model catalog before the UI test runs.
    await AG.ensureProxyRunning();
    const deadline = Date.now() + 45000;
    let models = [];
    while (Date.now() < deadline) {
        models = await AG.fetchModelIds().catch(() => []);
        if (models.length) break;
        await sleep(500);
    }
    check('live-model-catalog', models.length > 0, models.slice(0, 5).join(','));

    const win = new BrowserWindow({ width: 1440, height: 1100, show: true, webPreferences: {
        preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true
    } });
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'antigravity' });
    await js(win, '(function(){var s=document.createElement("style");s.id="qa-no-anim";s.textContent="*{animation:none!important;transition:none!important}";document.head.appendChild(s);return true;})()');
    check('test-button-rendered', await waitFor(win, '!!document.querySelector(".sa-ag-test-btn")'));
    const email = await js(win, '(function(){var r=document.querySelector(".sa-ag-row");return r?r.getAttribute("data-ag-file")||"":""})()');
    check('test-button-has-account', !!email, email);

    const modelOptions = JSON.parse(await js(win,
        'JSON.stringify(Array.from(document.querySelectorAll("#ag-model-primary option")).map(function(o){return o.value}))'));
    check('model-dropdown-has-all-working-models',
        CATALOG.WORKING_MODELS.every(m => modelOptions.indexOf(m) >= 0),
        'options=' + modelOptions.length);
    check('model-dropdown-has-no-unavailable-models',
        CATALOG.UNAVAILABLE_MODELS.every(m => modelOptions.indexOf(m) < 0),
        'unavailable=' + CATALOG.UNAVAILABLE_MODELS.filter(m => modelOptions.indexOf(m) >= 0).join(','));

    await js(win, '(function(){document.querySelector(".sa-ag-test-btn").click();return true;})()');
    const connected = await waitFor(win, '(function(){var n=document.getElementById("ag-test-status-0");return !!n && /Connected/.test(n.textContent||"")})()', 600);
    const statusText = await js(win, '(function(){var n=document.getElementById("ag-test-status-0");return n?n.textContent:""})()');
    check('test-button-live-connected', connected, statusText.slice(0, 180));
    check('test-button-no-secret', !/token|Bearer|AIza|sk-/i.test(statusText));

    await js(win, '(function(){window.scrollTo(0,0);return true;})()');
    const png = path.join(OUT, '01-connected.png');
    fs.writeFileSync(png, (await win.capturePage()).toPNG());
    check('screenshot-saved', fs.existsSync(png) && fs.statSync(png).size > 10000, fs.statSync(png).size + ' bytes');
    fs.writeFileSync(path.join(OUT, 'evidence.json'), JSON.stringify({
        at: new Date().toISOString(), modelCount: models.length,
        modelOptions, accountFile: email, statusText: statusText.slice(0, 300), screenshot: '01-connected.png',
        pass, fail
    }, null, 2));

    console.log('---');
    console.log('AG TEST BUTTON pass=' + pass + ' fail=' + fail);
    app.exit(fail ? 1 : 0);
}).catch((err) => {
    console.error('FAIL harness ' + (err && err.stack ? err.stack : String(err)));
    app.exit(1);
});
