'use strict';
/* Real-Electron interaction harness for the multi-Gmail YouTube Channels view. */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-ytc-'));
const SETTINGS = path.join(TMP, 'settings');
const CLIP_STORE = path.join(TMP, 'clip-store');
const OUT = path.join(ROOT, 'screenshots', 'after');
fs.mkdirSync(SETTINGS, { recursive: true });
fs.mkdirSync(CLIP_STORE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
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
const CHANNEL = {
    id: 'UCabcdefghijklmnopqrstuv', name: 'Northstar Studio', handle: '@northstar', source: 'oauth'
};
const stubs = {
    'get-license': async () => null, 'get-auth': async () => null, 'save-auth': async () => true,
    'clear-auth': async () => true, 'save-license': async () => true, 'clear-license': async () => true,
    'get-device-id': async () => 'qa', 'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}), 'local-offline-session': async () => mk.offlineSession('qa'),
    'ota-status': async () => ({}), 'ota-check': async () => ({}), 'ota-restart': async () => ({}),
    'get-install-info': async () => ({}), 'get-app-version': async () => '1.1.54',
    'get-config': async () => ({}), 'set-config': async () => ({}), 'get-system-info': async () => ({}),
    'avatars-list': async () => ({ ok: true, avatars: [] }), 'stock-media-keys-get': async () => ({ ok: true, keys: {} }),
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
    // ROUND 66 read paths: Connect Accounts and the channels view call these on
    // load. Stub every channel with the frozen CONTRACT.md response shape.
    'yt-data-key-status': async () => { record('ytDataKeyStatus'); return { ok: true, configured: false, masked: '' }; },
    'ytc-clips-state': async () => {
        record('ytcClipsState');
        return { ok: true, sourceUrl: '', storagePath: CLIP_STORE, remaining: 0, total: 0,
            currentVideo: null, privacy: 'public', lastError: null };
    },
    'ytc-clips-source-save': async (e, p) => {
        record('ytcClipsSourceSave', p);
        return { ok: true, sourceUrl: (p && p.url) || '', storagePath: CLIP_STORE };
    },
    'ytc-clips-pick': async () => {
        record('ytcClipsPick');
        return { ok: true, clipId: 'clip-qa-001', videoPath: path.join(CLIP_STORE, 'clip-qa-001.mp4'),
            duration: 210, sourceVideoId: 'vid-qa', sourceTitle: 'QA source video',
            title: 'QA clip title', description: 'QA clip description', remaining: 0 };
    },
    'ytc-clips-prefs-save': async (e, p) => {
        record('ytcClipsPrefsSave', p);
        return { ok: true, privacy: (p && p.privacy) || 'public' };
    },
    'edge-voices': async () => [], 'tiktok-voices': async () => ({ ok: true, voices: [] }),
    'gvids-voices': async () => ({ ok: true, voices: [] }),
    'flow-status': async () => ({ connected: false }), 'flow-accounts-list': async () => ({ ok: true, accounts: [] }),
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
        return { ok: true, accounts: [{ id: 'gmail-1', name: 'Gmail 1', email: 'creator@gmail.com', connected: true, channelCount: 1, sessionConnected: true }] };
    },
    'ytc-identity-refresh': async (e, p) => { record('ytcIdentityRefresh', p); return { ok: true }; },
    'ytc-info-get': async (e, p) => {
        record('ytcInfo', p);
        return {
            ok: true, destinationId: p.destinationId,
            channel: { id: CHANNEL.id, title: 'Northstar Studio', handle: '@northstar', subscribers: 1234, views: 56789, videoCount: 42, thumbnail: null },
            analytics: { start: '2026-11-01', end: '2026-11-28', rows: [['2026-11-28', '120', '45', '3', '1']] },
            warning: null
        };
    },
    'ytc-channels-get': async (e, p) => { record('ytcChannels', p); return { ok: true, destinationId: p.destinationId, channels: [CHANNEL], info: null }; },
    'ytc-uploads-get': async (e, p) => { record('ytcUploads', p); return { ok: true, uploads: [{ title: 'Earlier upload', channelId: CHANNEL.id, state: 'done', youtubeUrl: 'https://youtu.be/x' }] }; },
    'ytc-upload': async (e, p) => { record('ytcUpload', p); return { ok: true, queueItem: { id: 'ytq_1', state: 'queued' } }; },
    'ytc-channel-forget': async () => { record('ytcChannelForget'); return { ok: true, removed: true }; },
    'ytc-session-status': async (e, p) => { record('ytcSessionStatus', p); return { ok: true, email: p.email, connected: true, connectedAt: '2026-11-29T00:00:00.000Z' }; },
    'ytc-session-connect': async (e, p) => { record('ytcSessionConnect', p); return { ok: true, email: p.email, connected: true }; },
    'ytc-session-disconnect': async (e, p) => { record('ytcSessionDisconnect', p); return { ok: true, connected: false }; },
    'ytc-creation-form': async (e, p) => { record('ytcCreationForm', p); return { ok: true, email: p.email, token: 'token-1', entityKey: 'entity-1', defaultName: 'New Channel', defaultHandle: 'newchannel' }; },
    'ytc-handle-validate': async (e, p) => { record('ytcValidateHandle', p); return { ok: true, handle: p.handle, result: 'OK', variations: [], message: 'Handle available.' }; },
    'ytc-channel-create': async (e, p) => { record('ytcCreateChannel', p); return { ok: true, channel: { id: 'UCzzzzzzzzzzzzzzzzzzzzzz', name: p.name, handle: '@' + p.handle }, destinationId: 'gmail-1' }; }
};
Object.entries(stubs).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const consoleErrors = [];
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
        if (level === 3) {
            const text = String(msg).slice(0, 240);
            consoleErrors.push(text);
            console.log('CONSOLE_ERROR ' + text);
        }
    });
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'ytchannels' });
    const ready = await waitFor(win, `!!(window.YouTubeChannelsUI && document.querySelector('#ytc-root .ytc-tabs'))`);
    check('ui-rendered', ready);
    check('sidebar-active', await js(win, `!!document.querySelector('.sidebar-item.active[onclick*="ytchannels"]')`));
    check('tabs-three', await js(win, `document.querySelectorAll('#ytc-root [data-ytc-tab]').length === 3`));
    check('account-selected', await js(win, `!!(document.getElementById('ytc-account-select') && document.getElementById('ytc-account-select').value === 'gmail-1')`));

    await click(win, '[data-ytc-action="info-fetch"]');
    const infoReady = await waitFor(win, `!!document.querySelector('#ytc-root .ytc-stats strong')`);
    check('info-fetched', infoReady);
    check('info-stats', await js(win, `Array.from(document.querySelectorAll('.ytc-stats strong')).map(e=>e.textContent).join(',') === '1,234,56,789,42'`));
    check('info-ipc-account-scoped', payloads.ytcInfo && payloads.ytcInfo.destinationId === 'gmail-1', JSON.stringify(payloads.ytcInfo));
    await shot(win, 'youtube-channels-info-desktop-r13');

    await click(win, '[data-ytc-tab="upload"]');
    await sleep(200);
    check('upload-tab', await js(win, `!!document.getElementById('ytc-job') && !!document.getElementById('ytc-upload-channel')`));
    check('upload-title-default', await js(win,
        `document.getElementById('ytc-job').value === 'vp_done' && document.getElementById('ytc-upload-title').value === 'Finished video'`));
    const chooseJob = (id) => js(win, `(function(){var s=document.getElementById('ytc-job');if(!s)return false;s.value=${JSON.stringify(id)};s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
    await chooseJob('vp_done_2');
    await sleep(120);
    check('upload-title-follows-selected-job', await js(win,
        `document.getElementById('ytc-job').value === 'vp_done_2' && document.getElementById('ytc-upload-title').value === 'Second render'`),
        await js(win, `document.getElementById('ytc-upload-title').value`));
    await js(win, `(function(){var t=document.getElementById('ytc-upload-title');t.value='QA custom title';t.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
    await chooseJob('vp_done');
    await sleep(120);
    check('upload-title-other-job-unchanged', await js(win, `document.getElementById('ytc-upload-title').value === 'Finished video'`));
    await chooseJob('vp_done_2');
    await sleep(120);
    check('upload-title-manual-edit-preserved', await js(win, `document.getElementById('ytc-upload-title').value === 'QA custom title'`));
    await click(win, '[data-ytc-action="upload-queue"]');
    await sleep(250);
    check('upload-queued', calls.ytcUpload === 1, 'calls=' + calls.ytcUpload);
    check('upload-account-scoped', payloads.ytcUpload && payloads.ytcUpload.destinationId === 'gmail-1', JSON.stringify(payloads.ytcUpload));
    check('upload-uses-selected-job-and-title', !!payloads.ytcUpload && payloads.ytcUpload.jobId === 'vp_done_2' &&
        payloads.ytcUpload.metadata.title === 'QA custom title', JSON.stringify(payloads.ytcUpload && payloads.ytcUpload.metadata));

    await click(win, '[data-ytc-tab="create"]');
    await sleep(200);
    check('create-session-ready', await js(win, `document.body.innerText.includes('Creator session ready')`));
    await click(win, '[data-ytc-action="form-open"]');
    const formReady = await waitFor(win, `!!document.getElementById('ytc-new-name')`);
    check('creation-form-opened', formReady);
    await js(win, `(function(){var n=document.getElementById('ytc-new-name'),h=document.getElementById('ytc-new-handle');if(n)n.value='QA Channel';if(h)h.value='qa-channel';return true;})()`);
    await click(win, '[data-ytc-action="handle-validate"]');
    await sleep(250);
    check('handle-validated', calls.ytcValidateHandle === 1 && payloads.ytcValidateHandle.handle === 'qa-channel', JSON.stringify(payloads.ytcValidateHandle));
    check('edited-handle-stays-visible-after-validate', await js(win,
        `document.getElementById('ytc-new-name').value === 'QA Channel' && document.getElementById('ytc-new-handle').value === 'qa-channel'`),
        await js(win, `document.getElementById('ytc-new-name').value + '/' + document.getElementById('ytc-new-handle').value`));
    await js(win, `(function(){var h=document.getElementById('ytc-new-handle');h.value='qa-final-handle';h.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
    await click(win, '[data-ytc-action="channel-create"]');
    await sleep(300);
    check('channel-created', calls.ytcCreateChannel === 1, 'calls=' + calls.ytcCreateChannel);
    check('create-email-scoped', payloads.ytcCreateChannel && payloads.ytcCreateChannel.email === 'creator@gmail.com', JSON.stringify(payloads.ytcCreateChannel));
    check('create-submits-edited-name-and-handle', !!payloads.ytcCreateChannel &&
        payloads.ytcCreateChannel.name === 'QA Channel' && payloads.ytcCreateChannel.handle === 'qa-final-handle',
        JSON.stringify(payloads.ytcCreateChannel && { name: payloads.ytcCreateChannel.name, handle: payloads.ytcCreateChannel.handle }));
    await shot(win, 'youtube-channels-create-desktop-r13');

    await js(win, `window.showView('antigravity'); true`);
    // The card heading is now "Gmail / YouTube" followed by its own count
    // badge; assert a visible heading with the badge, not the old full phrase.
    const accountsReady = await waitFor(win, `Array.from(document.querySelectorAll('.sa-card-title')).some(function(h){
        return /Gmail\\s*\\/\\s*YouTube/i.test(h.textContent) && !!h.querySelector('.sa-badge');
    })`);
    check('connect-accounts-card', accountsReady);
    check('connect-accounts-email', await js(win, `document.body.innerText.includes('creator@gmail.com')`));
    await shot(win, 'connect-accounts-gmail-desktop-r13');

    try { win.setBounds({ width: 375, height: 900 }); } catch (e) { /* ignore */ }
    await js(win, `window.showView('ytchannels'); true`);
    await sleep(200);
    await click(win, '[data-ytc-tab="info"]');
    await sleep(400);
    await shot(win, 'youtube-channels-info-mobile-r13');
    check('mobile-no-horizontal-overflow', await js(win, `document.body.scrollWidth <= document.body.clientWidth + 2`),
        await js(win, `document.body.scrollWidth + '/' + document.body.clientWidth`));
    check('no-console-errors', consoleErrors.length === 0, consoleErrors.join(' | '));

    console.log('---');
    console.log(`PASS ${pass} / FAIL ${fail}`);
    app.exit(fail ? 1 : 0);
}).catch((e) => { console.error('QA ERROR ' + (e && e.stack || e)); app.exit(1); });
