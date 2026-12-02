'use strict';
/* Real-Electron after-fix UI proof for per-Gmail Open YouTube. */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-multi-gmail-ui-after-'));
const SETTINGS = path.join(TMP, 'settings');
const OUT = path.join(ROOT, 'screenshots', 'after', 'account-open-after-r47');
fs.mkdirSync(SETTINGS, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setPath('userData', path.join(TMP, 'userdata'));
const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const A = 'account-a@gmail.com';
const B = 'account-b@gmail.com';
const accounts = [
    { id: 'gmail-a', name: 'Account A', email: A, connected: true, channelCount: 1, sessionConnected: true, authMode: 'network' },
    { id: 'gmail-b', name: 'Account B', email: B, connected: true, channelCount: 1, sessionConnected: true, authMode: 'network' }
];
const calls = {};
const payloads = {};
const toasts = [];
function record(name, payload) {
    calls[name] = (calls[name] || 0) + 1;
    payloads[name] = payload === undefined ? null : payload;
    return true;
}
const stubs = {
    'get-license': async () => null, 'get-auth': async () => null, 'save-auth': async () => true,
    'clear-auth': async () => true, 'save-license': async () => true, 'clear-license': async () => true,
    'get-device-id': async () => 'qa-r47-after', 'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}), 'local-offline-session': async () => mk.offlineSession('qa-r47-after'),
    'ota-status': async () => ({}), 'ota-check': async () => ({}), 'ota-restart': async () => ({}),
    'get-install-info': async () => ({}), 'get-app-version': async () => '1.1.54',
    'get-config': async () => ({}), 'set-config': async () => ({}), 'get-system-info': async () => ({}),
    'yt-data-key-status': async () => ({ ok: true, configured: false }),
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
    'visual-provider-prefs-save': async () => Object.assign({ ok: true }),
    'groq-key-status': async () => ({ ok: true, configured: false, masked: '' }),
    'edge-voices': async () => ({}), 'tiktok-voices': async () => ({}), 'gvids-voices': async () => ({}),
    'flow-status': async () => ({ connected: false }), 'flow-accounts-list': async () => [],
    'antigravity-status': async () => ({ online: false, accounts: [], models: [], settings: {} }),
    'antigravity-accounts': async () => [], 'tiktok-accounts-list': async () => ({ accounts: [] }),
    'gvids-accounts-list': async () => ({ accounts: [] }),
    'image-presets-list': async () => ({ ok: true, presets: [] }), 'caption-style-previews': async () => [],
    'niches-list': async () => [], 'media-search': async () => ({ results: [] }), 'jobs-list': async () => [],
    'youtube-status': async () => ({ ok: true, destinations: [] }), 'youtube-queue': async () => ({ ok: true, items: [] }),
    'autopilot-state': async () => ({ ok: true, state: { channels: [], jobs: [], history: [], daily: [] } }),
    'autopilot-action': async () => ({ ok: true }),
    'ytc-accounts-get': async () => { record('ytcAccounts'); return { ok: true, accounts }; },
    'ytc-network-open-gmail': async (event, payload) => { record('ytcNetworkOpenGmail', payload); return { ok: false, error: 'unused' }; },
    'ytc-network-open-youtube': async (event, payload) => {
        record('ytcNetworkOpenYouTube', payload);
        return { ok: true, email: payload && payload.email, destinationId: payload && payload.destinationId, url: 'https://www.youtube.com/' };
    },
    'ytc-network-open-channel': async (event, payload) => { record('ytcNetworkOpenChannel', payload); return { ok: true }; },
    'ytc-network-recover': async () => ({ ok: true }),
    'ytc-rename-account': async () => ({ ok: true }),
    'ytc-network-disconnect': async () => ({ ok: true }),
    'open-external': async () => true
};
Object.entries(stubs).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}
async function js(win, code) { return win.webContents.executeJavaScript(code, true); }
async function waitFor(win, expression, tries = 50) {
    for (let i = 0; i < tries; i++) { if (await js(win, expression)) return true; await sleep(120); }
    return false;
}
async function shot(win, name) {
    await sleep(300);
    const file = path.join(OUT, name + '.png');
    fs.writeFileSync(file, (await win.webContents.capturePage()).toPNG());
    console.log('SHOT ' + file);
}

app.whenReady().then(async () => {
    const win = new BrowserWindow({ width: 1440, height: 1000, show: true, webPreferences: {
        preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true
    }});
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'antigravity' });
    await waitFor(win, `!!document.querySelector('#antigravity-panel-container')`);
    await js(win, `(function(){
        var s=document.createElement('style');s.textContent='*{animation:none!important;transition:none!important;opacity:1!important}';document.head.appendChild(s);
        window.Toast={info:function(m){window.__toasts=(window.__toasts||[]).concat([['info',m]])},success:function(m){window.__toasts=(window.__toasts||[]).concat([['success',m]])},error:function(m){window.__toasts=(window.__toasts||[]).concat([['error',m]])}};
        return true;})()`);
    const text = () => js(win, `document.getElementById('antigravity-panel-container').innerText`);
    check('two-accounts-rendered', (await text()).includes(A) && (await text()).includes(B));
    check('account-badge-is-two', /Gmail \/ YouTube accounts\s*2/.test(await text()));
    const globalCount = await js(win, `Array.from(document.querySelectorAll('#antigravity-panel-container button')).filter(b=>/^\\s*Open Gmail\\s*$/.test(b.textContent)).length`);
    check('global-open-gmail-removed', globalCount === 0, 'count=' + globalCount);
    const buttons = await js(win, `Array.from(document.querySelectorAll('#antigravity-panel-container button.sa-open-youtube')).map(b=>({text:b.textContent.trim(),id:b.getAttribute('data-account-id')}))`);
    check('two-labeled-account-buttons', buttons.length === 2 && buttons.every((b) => /Open YouTube/.test(b.text)), JSON.stringify(buttons));
    check('exact-addresses-visible', await js(win, `(function(){
        var lines=Array.from(document.querySelectorAll('#antigravity-panel-container .sa-row-email')).map(e=>e.textContent);
        return lines.includes(${JSON.stringify(A)}) && lines.includes(${JSON.stringify(B)});
    })()`));

    const clickAccount = (index) => js(win, `(function(){
        var b=document.querySelectorAll('#antigravity-panel-container button.sa-open-youtube')[${index}];
        if(!b)return false;b.click();return true;})()`);
    check('first-open-youtube-clicked', await clickAccount(0));
    await sleep(350);
    check('first-open-youtube-targets-account-a', calls.ytcNetworkOpenYouTube === 1 &&
        payloads.ytcNetworkOpenYouTube.destinationId === 'gmail-a' &&
        payloads.ytcNetworkOpenYouTube.email === A, JSON.stringify(payloads.ytcNetworkOpenYouTube));
    check('second-open-youtube-clicked', await clickAccount(1));
    await sleep(350);
    check('second-open-youtube-targets-account-b', calls.ytcNetworkOpenYouTube === 2 &&
        payloads.ytcNetworkOpenYouTube.destinationId === 'gmail-b' &&
        payloads.ytcNetworkOpenYouTube.email === B, JSON.stringify(payloads.ytcNetworkOpenYouTube));
    check('global-open-gmail-never-called', !calls.ytcNetworkOpenGmail, JSON.stringify(calls));
    toasts.push(...(await js(win, `window.__toasts || []`)));
    check('success-toasts-name-each-gmail', toasts.filter((t) => t[0] === 'success' && String(t[1]).includes('YouTube for')).length === 2, JSON.stringify(toasts));
    await shot(win, '01-connect-accounts-after-fix');

    const evidence = { round: 47, stage: 'after-fix', pass, fail, accounts, calls, payloads, toasts, screenshot: '01-connect-accounts-after-fix.png' };
    fs.writeFileSync(path.join(OUT, 'evidence.json'), JSON.stringify(evidence, null, 2) + '\n');
    console.log('---');
    console.log('PASS ' + pass + ' / FAIL ' + fail);
    app.exit(fail ? 1 : 0);
}).catch((e) => { console.error('QA ERROR ' + (e && e.stack || e)); app.exit(1); });
