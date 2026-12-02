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
const OUT = path.join(ROOT, 'screenshots', 'after', 'youtube-network-actions-r35');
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
    // ROUND 66 read paths: the channels view calls these on load. Stub every
    // channel with the frozen CONTRACT.md response shape, using an isolated
    // temp storagePath (same pattern as scripts/qa-youtube-channels.js).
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
        return { ok: true, accounts: [{ id: 'gmail-1', name: 'Gmail 1', email: 'actions@gmail.com', connected: true, channelCount: 1, sessionConnected: true, authMode: 'network' }] };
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
    check('sidebar-gmail-count', await js(win, `document.getElementById('sidebar-ytchannels-badge') && document.getElementById('sidebar-ytchannels-badge').textContent === '1'`));
    check('tabs-three', await js(win, `document.querySelectorAll('#ytc-root [data-ytc-tab]').length === 3`));
    check('account-selected', await js(win, `!!(document.getElementById('ytc-account-select') && document.getElementById('ytc-account-select').value === 'gmail-1')`));
    check('no-oauth-json-prompt', await js(win, `!/paste|save an installed-app|needs an installed-app/i.test(document.getElementById('ytc-root').innerText)`),
        await js(win, `document.getElementById('ytc-root').innerText.slice(0, 400)`));

    await click(win, '[data-ytc-action="info-fetch"]');
    const infoReady = await waitFor(win, `!!document.querySelector('#ytc-root .ytc-stats strong')`);
    check('network-info-fetched', infoReady);
    check('network-info-copy', await js(win, `document.body.innerText.includes('Channel info — network only')`));
    check('network-info-stats', await js(win, `Array.from(document.querySelectorAll('.ytc-stats strong')).map(e=>e.textContent).join(',') === '1,234,56,789,42'`));
    check('network-info-videos', await js(win, `document.body.innerText.includes('QA video') && document.body.innerText.includes('Videos on this channel')`));
    check('info-ipc-account-scoped', payloads.ytcInfo && payloads.ytcInfo.destinationId === 'gmail-1', JSON.stringify(payloads.ytcInfo));
    await shot(win, 'info-desktop-1440');

    await click(win, '[data-ytc-tab="upload"]');
    await sleep(200);
    check('network-upload-panel', await js(win, `!!document.getElementById('ytc-network-video') && !!document.getElementById('ytc-network-upload-channel')`));
    check('no-render-job-upload', await js(win, `!document.getElementById('ytc-job')`));
    await click(win, '[data-ytc-action="network-video-pick"]');
    await sleep(150);
    check('video-picked', await js(win, `document.getElementById('ytc-network-video').value.includes('qa video.mp4')`));
    await js(win, `(function(){var t=document.getElementById('ytc-network-upload-title');t.value='QA network title';t.dispatchEvent(new Event('input',{bubbles:true}));var p=document.getElementById('ytc-network-upload-privacy');p.value='unlisted';p.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
    await click(win, '[data-ytc-action="network-upload"]');
    await sleep(300);
    check('network-upload-called', calls.ytcNetworkUpload === 1, 'calls=' + calls.ytcNetworkUpload);
    check('network-upload-payload', !!payloads.ytcNetworkUpload && payloads.ytcNetworkUpload.destinationId === 'gmail-1' &&
        payloads.ytcNetworkUpload.videoPath.includes('qa video.mp4') && payloads.ytcNetworkUpload.privacy === 'unlisted' &&
        payloads.ytcNetworkUpload.title === 'QA network title', JSON.stringify(payloads.ytcNetworkUpload));
    await shot(win, 'upload-desktop-1440');

    await click(win, '[data-ytc-tab="create"]');
    await sleep(200);
    check('network-create-panel', await js(win, `document.body.innerText.includes('Create channel — network only') && !!document.getElementById('ytc-row-name-0')`));
    check('no-second-signin', await js(win, `!document.querySelector('[data-ytc-action="session-connect"]')`));
    await js(win, `(function(){var n=document.getElementById('ytc-row-name-0'),h=document.getElementById('ytc-row-handle-0');n.value='First QA Channel';n.dispatchEvent(new Event('input',{bubbles:true}));h.value='first-qa';h.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
    await click(win, '[data-ytc-action="network-row-add"]');
    await sleep(150);
    check('two-create-rows', await js(win, `!!document.getElementById('ytc-row-name-1')`));
    await js(win, `(function(){var n=document.getElementById('ytc-row-name-1');n.value='Second QA Channel';n.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);

    check('bundled-name-pool', await js(win, `Array.isArray(window.AMERICAN_NAMES) && window.AMERICAN_NAMES.length >= 200 && window.AMERICAN_NAMES.length <= 300`),
        await js(win, `String(window.AMERICAN_NAMES && window.AMERICAN_NAMES.length)`));
    await click(win, '[data-ytc-action="network-name-random"][data-index="1"]');
    await sleep(150);
    check('random-name-from-bundled-pool', await js(win, `window.AMERICAN_NAMES.indexOf(document.getElementById('ytc-row-name-1').value) >= 0`),
        await js(win, `document.getElementById('ytc-row-name-1').value`));
    await click(win, '[data-ytc-action="network-handle-check"][data-index="1"]');
    await sleep(300);
    check('network-handle-check-called', calls.ytcValidateHandle === 1, 'calls=' + calls.ytcValidateHandle);
    check('suggested-handle-filled', await js(win, `document.getElementById('ytc-row-handle-1').value === 'suggested-handle'`),
        await js(win, `document.getElementById('ytc-row-handle-1').value`));
    check('handle-check-over-network-session', !!payloads.ytcValidateHandle && payloads.ytcValidateHandle.email === 'actions@gmail.com' && !!payloads.ytcValidateHandle.entityKey,
        JSON.stringify(payloads.ytcValidateHandle));
    await click(win, '[data-ytc-action="network-names-random"]');
    await sleep(150);
    check('randomize-all-from-pool', await js(win, `[0,1].every(function(i){return window.AMERICAN_NAMES.indexOf(document.getElementById('ytc-row-name-'+i).value) >= 0;})`));

    await click(win, '[data-ytc-action="network-create"]');
    await sleep(350);
    check('network-create-called', calls.ytcNetworkCreateChannels === 1, 'calls=' + calls.ytcNetworkCreateChannels);
    const createdNamesInPool = await js(win, `window.AMERICAN_NAMES.indexOf(${JSON.stringify(payloads.ytcNetworkCreateChannels.items[0].name)}) >= 0 && window.AMERICAN_NAMES.indexOf(${JSON.stringify(payloads.ytcNetworkCreateChannels.items[1].name)}) >= 0`);
    check('network-create-two-items', !!payloads.ytcNetworkCreateChannels && payloads.ytcNetworkCreateChannels.items.length === 2 &&
        payloads.ytcNetworkCreateChannels.items[0].email === 'actions@gmail.com' && createdNamesInPool,
        JSON.stringify(payloads.ytcNetworkCreateChannels));
    await shot(win, 'create-desktop-1440');

    try { win.setBounds({ width: 768, height: 1000 }); } catch (e) { /* ignore */ }
    await js(win, `window.showView('ytchannels'); true`);
    await sleep(300);
    await shot(win, 'create-tablet-768');
    check('tablet-no-horizontal-overflow', await js(win, `document.body.scrollWidth <= document.body.clientWidth + 2`),
        await js(win, `document.body.scrollWidth + '/' + document.body.clientWidth`));

    try { win.setBounds({ width: 375, height: 900 }); } catch (e) { /* ignore */ }
    await js(win, `window.showView('ytchannels'); true`);
    await sleep(300);
    await shot(win, 'create-mobile-375');
    check('mobile-no-horizontal-overflow', await js(win, `document.body.scrollWidth <= document.body.clientWidth + 2`),
        await js(win, `document.body.scrollWidth + '/' + document.body.clientWidth`));

    check('no-console-errors', consoleErrors.length === 0, consoleErrors.join(' | '));

    const evidence = { round: 35, pass, fail, screenshots: [], calls, payloadSummary: {
        networkCreateItems: payloads.ytcNetworkCreateChannels && payloads.ytcNetworkCreateChannels.items.length,
        networkUploadDestination: payloads.ytcNetworkUpload && payloads.ytcNetworkUpload.destinationId,
        infoDestination: payloads.ytcInfo && payloads.ytcInfo.destinationId
    } };
    fs.readdirSync(OUT).filter((f) => f.endsWith('.png')).sort().forEach((f) => {
        const file = path.join(OUT, f);
        const magic = fs.readFileSync(file).subarray(0, 8).toString('hex');
        evidence.screenshots.push({ file: f, png: magic === '89504e470d0a1a0a' });
    });
    fs.writeFileSync(path.join(OUT, 'evidence.json'), JSON.stringify(evidence, null, 2) + '\n');
    console.log('---');
    console.log(`PASS ${pass} / FAIL ${fail}`);
    app.exit(fail ? 1 : 0);
}).catch((e) => { console.error('QA ERROR ' + (e && e.stack || e)); app.exit(1); });
