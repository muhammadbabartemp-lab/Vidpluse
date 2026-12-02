'use strict';
/* Real-Electron reproduction for channel-side Open vs Connect Accounts Open Gmail. */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-repro-open-'));
process.env.VIDPULSE_SETTINGS_DIR = path.join(TMP, 'settings');
app.setPath('userData', path.join(TMP, 'userdata'));
const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const calls = {};
const payloads = {};
function record(name, payload) {
    calls[name] = (calls[name] || 0) + 1;
    if (payload !== undefined) payloads[name] = payload;
    return true;
}
const ACCOUNT = {
    id: 'gmail-4070b0e8ee3c3f477010',
    name: 'Muhammad Babar 150',
    email: 'moneymatrix2004@gmail.com',
    connected: true,
    channelCount: 1,
    sessionConnected: true,
    authMode: 'network'
};
const CHANNEL = {
    id: 'UCbtBmFxtcWGXM5zYM1EecKQ',
    name: 'Keith Allen',
    title: 'Keith Allen',
    handle: '@keithallen-n6m',
    source: 'network'
};
ACCOUNT.channels = [CHANNEL];

const stubs = {
    'get-license': async () => null, 'get-auth': async () => null, 'save-auth': async () => true,
    'clear-auth': async () => true, 'save-license': async () => true, 'clear-license': async () => true,
    'get-device-id': async () => 'repro', 'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}), 'local-offline-session': async () => mk.offlineSession('repro'),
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
    'visual-provider-prefs-get': async () => ({ ok: true, bing: true, google: true,
        web: { bing: true, google: true },
        stock_images: { gvids: true, commons: true, nasa: true },
        stock_videos: { gvids: true, commons: true, archive: true } }),
    'visual-provider-prefs-save': async () => ({ ok: true }),
    'groq-key-status': async () => ({ ok: true, configured: false, masked: '' }),
    'edge-voices': async () => ({}), 'tiktok-voices': async () => ({}), 'gvids-voices': async () => ({}),
    'flow-status': async () => ({ connected: true }),
    'flow-accounts-list': async () => ({ accounts: [{ id: 'flow-1', email: ACCOUNT.email, active: true, profileDir: 'C:/tmp/flow-profile' }] }),
    'flow-open-browser': async (e, id) => { record('flow-open-browser', id); return { ok: true, message: 'Opened live browser' }; },
    'antigravity-status': async () => ({ online: false, accounts: [], models: [], settings: {} }),
    'antigravity-accounts': async () => [],
    'tiktok-accounts-list': async () => ({ accounts: [] }),
    'gvids-accounts-list': async () => ({ accounts: [] }),
    'image-presets-list': async () => ({ ok: true, presets: [] }), 'caption-style-previews': async () => [],
    'niches-list': async () => [], 'media-search': async () => ({ results: [] }),
    'jobs-list': async () => ({ ok: true, items: [] }),
    'youtube-status': async () => ({ ok: true, destinations: [] }), 'youtube-queue': async () => ({ ok: true, items: [] }),
    'autopilot-state': async () => ({ ok: true, state: { channels: [], jobs: [], history: [], daily: [] } }),
    'autopilot-action': async () => ({ ok: true }),
    'ytc-accounts-get': async () => { record('ytcAccounts'); return { ok: true, accounts: [ACCOUNT] }; },
    'ytc-network-open-gmail': async (e, p) => {
        record('ytc-network-open-gmail', p || {});
        return { ok: true, email: ACCOUNT.email, url: 'https://gmail.com/' };
    },
    'ytc-network-open-youtube': async (e, p) => {
        record('ytc-network-open-youtube', p || {});
        return { ok: true, email: ACCOUNT.email, destinationId: ACCOUNT.id, url: 'https://www.youtube.com/' };
    },
    'ytc-network-open-channel': async (e, p) => {
        record('ytc-network-open-channel', p || {});
        return { ok: true, email: ACCOUNT.email, channelId: (p || {}).channelId || CHANNEL.id,
            channelName: CHANNEL.name, url: `https://studio.youtube.com/channel/${CHANNEL.id}/videos` };
    },
    'ytc-network-recover': async () => ({ ok: true }),
    'ytc-rename-account': async () => ({ ok: true }),
    'ytc-identity-refresh': async () => ({ ok: true }),
    'ytc-info-get': async () => ({ ok: true, channel: CHANNEL, channels: [CHANNEL], videos: [] }),
    'ytc-channels-get': async () => ({ ok: true, destinationId: ACCOUNT.id, channels: [CHANNEL],
        info: { channel: CHANNEL, channels: [CHANNEL], videos: [] } }),
    'ytc-uploads-get': async () => ({ ok: true, uploads: [] }),
    'ytc-upload': async () => ({ ok: true }),
    'ytc-channel-forget': async () => ({ ok: true }),
    'ytc-session-status': async () => ({ ok: true, connected: true, authMode: 'network' }),
    'ytc-session-connect': async () => ({ ok: true }),
    'ytc-session-disconnect': async () => ({ ok: true }),
    'ytc-creation-form': async () => ({ ok: true, token: 't', entityKey: 'e' }),
    'ytc-handle-validate': async () => ({ ok: true, result: 'CHANNEL_HANDLE_VALIDATION_RESULT_OK', handle: 'keithallen-n6m' }),
    'ytc-channel-create': async () => ({ ok: true }),
    'ytc-network-create-channels': async () => ({ ok: true, created: 0, failed: 0, results: [] }),
    'ytc-network-upload': async () => ({ ok: true, videoId: 'repro' }),
    'select-video-file': async () => 'C:/tmp/video.mp4'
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
    for (let i = 0; i < tries; i++) {
        if (await js(win, expression)) return true;
        await sleep(120);
    }
    return false;
}

app.whenReady().then(async () => {
    const win = new BrowserWindow({ width: 1440, height: 1000, show: true, webPreferences: {
        preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true
    }});
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'antigravity' });
    await waitFor(win, `!!document.querySelector('#antigravity-panel-container')`);
    await waitFor(win, `!!document.querySelector('#antigravity-panel-container button.sa-open-youtube')`);

    const openYouTubeClicked = await js(win, `(function(){
        var b=document.querySelector('#antigravity-panel-container button.sa-open-youtube');
        if(!b)return false; b.click(); return true;
    })()`);
    check('connect-accounts-open-youtube-clicked', openYouTubeClicked);
    await sleep(350);
    check('connect-accounts-open-youtube-is-account-scoped',
        calls['ytc-network-open-youtube'] === 1 && !calls['ytc-network-open-gmail'] &&
        payloads['ytc-network-open-youtube'] && payloads['ytc-network-open-youtube'].destinationId === ACCOUNT.id,
        'calls=' + JSON.stringify(calls) + ' payload=' + JSON.stringify(payloads['ytc-network-open-youtube']));

    const seeLiveClicked = await js(win, `(function(){
        var b=document.querySelector('#antigravity-panel-container button[title="See Live Browser"]');
        if(!b)return false; b.click(); return true;
    })()`);
    check('see-live-browser-clicked', seeLiveClicked);
    await sleep(350);
    check('see-live-browser-uses-network-channel-path', calls['ytc-network-open-channel'] === 1 && !calls['flow-open-browser'],
        'calls=' + JSON.stringify(calls));

    await js(win, `window.showView('ytchannels'); true`);
    await waitFor(win, `!!document.getElementById('ytc-account-select')`);
    await waitFor(win, `document.getElementById('ytc-root').innerText.includes('Keith Allen')`);

    const channelButtons = await js(win, `Array.from(document.querySelectorAll('#ytc-root button')).map(b=>({
        text:(b.textContent||'').trim(), title:b.getAttribute('title')||'', action:b.getAttribute('data-ytc-action')||''
    })).filter(b=>/open|live|browser/i.test(b.text+' '+b.title+' '+b.action))`);
    console.log('CHANNEL_OPEN_BUTTONS ' + JSON.stringify(channelButtons));
    check('channel-level-open-button-exists', channelButtons.length > 0, JSON.stringify(channelButtons));

    if (channelButtons.length) {
        const clicked = await js(win, `(function(){
            var b=Array.from(document.querySelectorAll('#ytc-root button')).find(b=>/open|live|browser/i.test((b.textContent||'')+' '+(b.getAttribute('title')||'')+' '+(b.getAttribute('data-ytc-action')||'')));
            if(!b)return false; b.click(); return true;
        })()`);
        check('channel-level-open-clicked', clicked);
        await sleep(350);
        check('channel-level-open-uses-network-channel', calls['ytc-network-open-channel'] >= 2,
            'calls=' + JSON.stringify(calls));
        check('channel-level-open-does-not-use-flow-profile', !calls['flow-open-browser'],
            'calls=' + JSON.stringify(calls));
    }

    console.log('RESULT pass=' + pass + ' fail=' + fail);
    app.exit(fail === 0 ? 0 : 1);
}).catch((e) => { console.error('REPRO_ERROR ' + (e && e.stack || e)); app.exit(2); });
