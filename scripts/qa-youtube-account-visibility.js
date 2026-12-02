'use strict';
/* Real-Electron interaction harness for the multi-Gmail YouTube Channels view. */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-ytc-'));
const SETTINGS = path.join(TMP, 'settings');
const OUT = path.join(ROOT, 'screenshots', 'after', 'youtube-account-visibility-r38');
fs.mkdirSync(SETTINGS, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setPath('userData', path.join(TMP, 'userdata'));
const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const state = { accounts: [] };
const calls = {};
const payloads = {};
function record(name, payload) {
    calls[name] = (calls[name] || 0) + 1;
    if (payload !== undefined) payloads[name] = payload;
    return true;
}
const CHANNEL = {
    id: 'UCabcdefghijklmnopqrstuv', name: 'Northstar Studio', handle: '@northstar', source: 'network'
};
const VIDEO_PATH = path.join(TMP, 'qa video.mp4');
fs.writeFileSync(VIDEO_PATH, Buffer.from('QA VIDEO', 'utf8'));
const stubs = {
    'get-license': async () => null, 'get-auth': async () => null, 'save-auth': async () => true,
    'clear-auth': async () => true, 'save-license': async () => true, 'clear-license': async () => true,
    'get-device-id': async () => 'qa', 'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}), 'local-offline-session': async () => mk.offlineSession('qa'),
    'ota-status': async () => ({}), 'ota-check': async () => ({}), 'ota-restart': async () => ({}),
    'get-install-info': async () => ({}), 'get-app-version': async () => '1.1.54',
    'get-config': async () => ({}), 'set-config': async () => ({}), 'get-system-info': async () => ({}),
    'avatars-list': async () => [], 'stock-media-keys-get': async () => ({ ok: true, keys: {} }),
    // Shared Create Video bootstrap reads these even on the channels screen.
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
    'jobs-list': async () => [
        { id: 'vp_done', title: 'Finished video', status: 'completed', videoPath: 'C:/tmp/video.mp4' },
        { id: 'vp_done_2', title: 'Second render', status: 'done', videoPath: 'C:/tmp/second.mp4' }
    ],
    'youtube-status': async () => ({ ok: true, destinations: [] }), 'youtube-queue': async () => ({ ok: true, items: [] }),
    'autopilot-state': async () => ({ ok: true, state: { channels: [], jobs: [], history: [], daily: [] } }),
    'autopilot-action': async () => ({ ok: true }),
    'ytc-accounts-get': async () => {
        record('ytcAccounts');
        return { ok: true, accounts: state.accounts };
    },
    'ytc-network-recover': async () => {
        record('ytc-network-recover');
        state.accounts = [{ id: 'gmail-1', name: 'Recovered QA', email: 'recovered@gmail.com', connected: true, channelCount: 0, sessionConnected: true, authMode: 'network' }];
        return { ok: true, email: 'recovered@gmail.com', name: 'Recovered QA', destinationId: 'gmail-1', connected: true };
    },
    'ytc-rename-account': async (e, p) => {
        record('ytc-rename-account', p);
        state.accounts = state.accounts.map((a) => a.id === p.destinationId ? Object.assign({}, a, { name: p.name }) : a);
        return { ok: true, destinationId: p.destinationId, name: p.name, email: 'recovered@gmail.com' };
    },
    'ytc-identity-refresh': async (e, p) => { record('ytcIdentityRefresh', p); return { ok: true }; },
    'ytc-info-get': async (e, p) => {
        record('ytcInfo', p);
        return {
            ok: true, destinationId: p.destinationId,
            channel: { id: CHANNEL.id, title: 'Northstar Studio', name: 'Northstar Studio', handle: '@northstar', subscribers: 1234, views: 56789, videoCount: 42, thumbnail: null, description: 'QA channel description' },
            channels: [CHANNEL],
            videos: [{ id: 'WdIL5qwaqjY', title: 'QA video', visibility: 'PUBLIC', lengthSeconds: 90, url: 'https://www.youtube.com/watch?v=WdIL5qwaqjY' }],
            settings: { description: 'QA channel description' },
            analytics: null,
            warning: 'Network-only read from YouTube.'
        };
    },
    'ytc-channels-get': async (e, p) => { record('ytcChannels', p); return { ok: true, destinationId: p.destinationId, channels: [CHANNEL], info: null }; },
    'ytc-uploads-get': async (e, p) => { record('ytcUploads', p); return { ok: true, uploads: [{ title: 'Earlier upload', channelId: CHANNEL.id, state: 'done', url: 'https://youtu.be/x' }] }; },
    'ytc-upload': async (e, p) => { record('ytcUpload', p); return { ok: true, queueItem: { id: 'ytq_1', state: 'queued' } }; },
    'ytc-channel-forget': async () => { record('ytcChannelForget'); return { ok: true, removed: true }; },
    'ytc-session-status': async (e, p) => { record('ytcSessionStatus', p); return { ok: true, email: p.email, authMode: 'network', connected: true, connectedAt: '2026-11-29T00:00:00.000Z' }; },
    'select-video-file': async () => { record('selectVideoFile'); return VIDEO_PATH; },
    'ytc-network-create-channels': async (e, p) => { record('ytcNetworkCreateChannels', p); return { ok: true, created: p.items.length, failed: 0, results: p.items.map((i) => ({ ok: true, name: i.name, handle: i.handle, channel: { name: i.name } })) }; },
    'ytc-network-upload': async (e, p) => { record('ytcNetworkUpload', p); return { ok: true, videoId: 'WdIL5qwaqjY', upload: { url: 'https://www.youtube.com/watch?v=WdIL5qwaqjY', privacy: p.privacy.toUpperCase() } }; },
    'ytc-session-connect': async (e, p) => { record('ytcSessionConnect', p); return { ok: true, email: p.email, connected: true }; },
    'ytc-session-disconnect': async (e, p) => { record('ytcSessionDisconnect', p); return { ok: true, connected: false }; },
    'ytc-creation-form': async (e, p) => { record('ytcCreationForm', p); return { ok: true, email: p.email, token: 'token-1', entityKey: 'entity-1', defaultName: 'New Channel', defaultHandle: 'newchannel' }; },
    'ytc-handle-validate': async (e, p) => { record('ytcValidateHandle', p); return { ok: true, handle: 'suggested-handle', result: 'CHANNEL_HANDLE_VALIDATION_RESULT_UNAVAILABLE', variations: ['suggested-handle'], message: 'Handle unavailable; YouTube suggested an alternative.' }; },
    'ytc-channel-create': async (e, p) => { record('ytcCreateChannel', p); return { ok: true, channel: { id: 'UCzzzzzzzzzzzzzzzzzzzzzz', name: p.name, handle: '@' + p.handle }, destinationId: 'gmail-1' }; }
};
Object.entries(stubs).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}
async function js(win, code) { return win.webContents.executeJavaScript(code, true); }
async function shot(win, name) {
    await sleep(350);
    const file = path.join(OUT, `${name}.png`);
    fs.writeFileSync(file, (await win.webContents.capturePage()).toPNG());
    console.log('SHOT ' + file);
}
async function click(win, selector) {
    return js(win, `(function(){var e=document.querySelector(${JSON.stringify(selector)});if(!e)return false;e.click();return true;})()`);
}
async function waitFor(win, expression, tries = 40) {
    for (let i = 0; i < tries; i++) {
        if (await js(win, expression)) return true;
        await sleep(150);
    }
    return false;
}

app.whenReady().then(async () => {
    const win = new BrowserWindow({ width: 1440, height: 1000, show: true, webPreferences: {
        preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true
    }});
    win.webContents.on('console-message', (e, level, msg) => {
        if (level === 3) console.log('CONSOLE_ERROR ' + msg.slice(0, 240));
    });
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'antigravity' });
    const ready = await waitFor(win, `!!document.querySelector('#antigravity-panel-container')`);
    check('connect-accounts-rendered', ready);
    await waitFor(win, `!!document.querySelector('#antigravity-panel-container') && /No Gmail connected/.test(document.getElementById('antigravity-panel-container').innerText)`);
    check('empty-card-has-recover', await js(win, `Array.from(document.querySelectorAll('#antigravity-panel-container button')).some(b=>/Recover saved sign-in/.test(b.textContent))`));
    check('empty-card-has-no-global-open-gmail', await js(win, `!Array.from(document.querySelectorAll('#antigravity-panel-container button')).some(b=>/^\\s*Open Gmail\\s*$/.test(b.textContent))`));
    check('ai-card-copy-explicit', await js(win, `document.getElementById('antigravity-panel-container').innerText.includes('does not add a Gmail to YouTube Channels')`));

    const recoverClicked = await js(win, `(function(){var b=Array.from(document.querySelectorAll('#antigravity-panel-container button')).find(b=>/Recover saved sign-in/.test(b.textContent));if(!b)return false;b.click();return true;})()`);
    check('recover-button-clicked', recoverClicked);
    await sleep(400);
    check('recover-ipc-called', calls['ytc-network-recover'] === 1, 'calls=' + calls['ytc-network-recover']);
    check('recovered-account-listed', await js(win, `document.getElementById('antigravity-panel-container').innerText.includes('recovered@gmail.com')`),
        await js(win, `document.getElementById('antigravity-panel-container').innerText.slice(0,600)`));
    check('custom-name-visible', await js(win, `document.getElementById('antigravity-panel-container').innerText.includes('Recovered QA')`));
    check('network-session-label', await js(win, `document.getElementById('antigravity-panel-container').innerText.includes('Network session ready')`));
    check('gmail-card-has-per-account-open-youtube', await js(win, `(function(){
        var rows=Array.from(document.querySelectorAll('#antigravity-panel-container .sa-row'));
        return rows.length === 1 && rows[0].querySelector('button.sa-open-youtube') &&
            /Open YouTube/.test(rows[0].querySelector('button.sa-open-youtube').textContent);
    })()`));
    check('gmail-card-shows-exact-address', await js(win, `!!document.querySelector('#antigravity-panel-container .sa-row-email') &&
        document.querySelector('#antigravity-panel-container .sa-row-email').textContent.includes('recovered@gmail.com')`));
    await shot(win, 'connect-accounts-recovered-1440');

    await js(win, `(function(){window.prompt=(msg,val)=>{window.__renamePrompt=[msg,val];return 'My Main Gmail';};return true;})()`);
    const renameClicked = await js(win, `(function(){var b=Array.from(document.querySelectorAll('#antigravity-panel-container button[title="Name this Gmail"]'))[0];if(!b)return false;b.click();return true;})()`);
    check('rename-button-clicked', renameClicked);
    await sleep(400);
    check('rename-ipc-called', calls['ytc-rename-account'] === 1, 'calls=' + calls['ytc-rename-account']);
    check('rename-payload', !!payloads['ytc-rename-account'] && payloads['ytc-rename-account'].name === 'My Main Gmail', JSON.stringify(payloads['ytc-rename-account']));
    check('rename-prompt-prefilled', await js(win, `Array.isArray(window.__renamePrompt) && window.__renamePrompt[1] === 'Recovered QA'`));
    check('renamed-name-visible', await js(win, `document.getElementById('antigravity-panel-container').innerText.includes('My Main Gmail')`));
    await shot(win, 'connect-accounts-renamed-1440');

    // Account events must refresh both views without a manual navigation.
    const accountsBeforeEvent = calls.ytcAccounts || 0;
    win.webContents.send('ytc-event', { type: 'account' });
    await sleep(350);
    check('account-event-refreshes-connect-accounts', (calls.ytcAccounts || 0) > accountsBeforeEvent,
        'accounts calls ' + accountsBeforeEvent + ' -> ' + (calls.ytcAccounts || 0));

    await js(win, `window.showView('ytchannels'); true`);
    const ytcReady = await waitFor(win, `!!document.getElementById('ytc-account-select')`);
    check('ytchannels-rendered', ytcReady);
    check('ytchannels-selector-shows-name-and-email', await js(win, `document.getElementById('ytc-account-select').textContent.includes('My Main Gmail') && document.getElementById('ytc-account-select').textContent.includes('recovered@gmail.com')`),
        await js(win, `document.getElementById('ytc-account-select').textContent`));
    check('sidebar-badge-saved-count', await js(win, `document.getElementById('sidebar-ytchannels-badge').textContent === '1'`));
    check('no-oauth-json-prompt', await js(win, `!/paste|save an installed-app|needs an installed-app/i.test(document.getElementById('ytc-root').innerText)`));
    await shot(win, 'ytchannels-account-visibility-1440');
    const channelsBeforeEvent = calls.ytcAccounts || 0;
    win.webContents.send('ytc-event', { type: 'account' });
    await sleep(350);
    check('account-event-refreshes-youtube-channels', (calls.ytcAccounts || 0) > channelsBeforeEvent,
        'accounts calls ' + channelsBeforeEvent + ' -> ' + (calls.ytcAccounts || 0));

    try { win.setBounds({ width: 375, height: 900 }); } catch (e) {}
    await js(win, `window.showView('antigravity'); true`);
    await sleep(250);
    check('settings-mobile-no-overflow', await js(win, `document.body.scrollWidth <= document.body.clientWidth + 2`),
        await js(win, `document.body.scrollWidth + '/' + document.body.clientWidth`));
    await shot(win, 'connect-accounts-mobile-375');

    const evidence = { round: 38, pass, fail, screenshots: [], calls, payloadSummary: {
        recover: calls['ytc-network-recover'] || 0, rename: calls['ytc-rename-account'] || 0
    } };
    fs.readdirSync(OUT).filter((f) => f.endsWith('.png')).sort().forEach((f) => {
        const magic = fs.readFileSync(path.join(OUT, f)).subarray(0, 8).toString('hex');
        evidence.screenshots.push({ file: f, png: magic === '89504e470d0a1a0a' });
    });
    fs.writeFileSync(path.join(OUT, 'evidence.json'), JSON.stringify(evidence, null, 2) + '\n');
    console.log('---');
    console.log('PASS ' + pass + ' / FAIL ' + fail);
    app.exit(fail ? 1 : 0);
}).catch((e) => { console.error('QA ERROR ' + (e && e.stack || e)); app.exit(1); });
