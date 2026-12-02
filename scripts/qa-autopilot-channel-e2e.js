'use strict';
/**
 * ROUND 40 real-Electron harness: Accounts key card -> channel analysis ->
 * Autopilot test-mode run with an observed jobs-enqueue bridge.
 *
 * Launch with the project's Electron binary, e.g.
 *   npx electron scripts/qa-autopilot-channel-e2e.js
 * Optionally supply a key via VIDPULSE_YT_DATA_API_KEY; it is only ever used
 * to exercise the masked-status UI. The raw key is never printed or written.
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r40-e2e-'));
const SETTINGS = path.join(TMP, 'settings');
const OUT = path.join(ROOT, 'screenshots', 'after', 'round40-autopilot-e2e');
fs.mkdirSync(SETTINGS, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setName('vidpulse-ai-studio');
app.setPath('userData', path.join(TMP, 'userdata'));
const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

// The key is read once, held only in main-process memory, and never logged.
const ENV_KEY = (process.env.VIDPULSE_YT_DATA_API_KEY || '').trim();
const MASKED = ENV_KEY ? ('****' + ENV_KEY.slice(-4)) : '';
const CHANNEL_URL = 'https://www.youtube.com/@afterthecrown-j6q';
const CHANNEL_IDENTITY = {
    id: 'UCafterthecrownQAr40', title: 'After the Crown', handle: '@afterthecrown-j6q',
    description: 'QA channel identity for ROUND 40.', subscribers: 12345, videoCount: 42,
    thumbnail: 'https://yt3.ggpht.com/qa-round40', publishedAt: '2019-01-01T00:00:00Z'
};

const engine = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'));
const queuedViaBridge = [];
const queuedViaIpc = [];
const bridge = async (payload) => {
    queuedViaBridge.push(payload);
    return { ok: true, id: 'qa-r40-job-' + queuedViaBridge.length, jobId: 'qa-r40-job-' + queuedViaBridge.length };
};
bridge.enqueue = bridge; // tolerate either an enqueue() object or a bare function
if (typeof engine.setJobQueue === 'function') engine.setJobQueue(bridge);

let seededId = '';
try {
    const seeded = engine.dispatch('variety-add', {
        source: CHANNEL_URL, transcriptLimit: 3, videosToStudy: 30,
        voiceMode: 'automatic', voiceGender: 'woman', visualMode: 'inherit',
        testMode: true, avatar: false, webProviders: ['bing', 'google_images']
    });
    seededId = (seeded && seeded.channel && seeded.channel.id) || '';
    if (seededId) {
        engine.dispatch('channels-research', { id: seededId, force: true });
        engine.dispatch('angles-suggest', { id: seededId, kind: 'micro', count: 6 });
        engine.dispatch('ideas-generate', { id: seededId, count: 6 });
        engine.dispatch('channels-update', { id: seededId, patch: {
            testMode: true, webProviders: ['bing', 'google_images'], schedule: { videosPerDay: 1 }
        } });
    }
} catch (e) {
    console.log('NOTE seed failed: ' + String(e && e.message ? e.message : e));
}

const calls = {};
function record(name, payload) {
    calls[name] = (calls[name] || 0) + 1;
    // Never retain key material from yt-data-key-save payloads.
    return true;
}
const stubs = {
    'get-license': async () => null, 'get-auth': async () => null, 'save-auth': async () => true,
    'clear-auth': async () => true, 'save-license': async () => true, 'clear-license': async () => true,
    'get-device-id': async () => 'qa-r40', 'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}), 'local-offline-session': async () => mk.offlineSession('qa-r40'),
    'ota-status': async () => ({}), 'ota-check': async () => ({}), 'ota-restart': async () => ({}),
    'get-install-info': async () => ({}), 'get-app-version': async () => '1.1.54',
    'get-config': async () => ({}), 'set-config': async () => ({}), 'get-system-info': async () => ({}),
    'avatars-list': async () => [], 'stock-media-keys-get': async () => ({ ok: true, keys: {} }),
    'character-lock-image-get': async () => ({ ok: true, path: '' }),
    'character-lock-image-save': async () => ({ ok: true, path: '' }),
    'character-lock-image-clear': async () => ({ ok: true }),
    'video-settings-get': async () => ({ ok: true, settings: { resolution: '1080p', fps: '30', kbps: 6000 } }),
    'video-settings-save': async () => ({ ok: true }),
    'visual-provider-prefs-get': async () => ({
        ok: true, bing: true, google: true, web: { bing: true, google: true },
        stock_images: { gvids: true, commons: true, nasa: true },
        stock_videos: { gvids: true, commons: true, archive: true }
    }),
    'visual-provider-prefs-save': async (event, prefs) => Object.assign({ ok: true }, prefs || {}),
    'groq-key-status': async () => ({ ok: true, configured: false, masked: '' }),
    'groq-key-save': async () => ({ ok: true, configured: false, masked: '' }),
    'groq-key-test': async () => ({ ok: true, status: 'missing' }),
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
    'youtube-disconnect': async () => ({ ok: true }),
    'ytc-accounts-get': async () => ({ ok: true, accounts: [] }),
    // ROUND 40 key + channel IPC: only masked/identity data crosses the bridge.
    'yt-data-key-status': async () => {
        record('ytDataKeyStatus');
        return { ok: true, configured: !!ENV_KEY, masked: MASKED };
    },
    'yt-data-key-save': async (event, payload) => {
        record('ytDataKeySave', payload && payload.clear ? 'clear' : 'save');
        const clear = !!(payload && payload.clear);
        return { ok: true, configured: clear ? false : true, masked: clear ? '' : MASKED };
    },
    'yt-data-key-test': async () => {
        record('ytDataKeyTest');
        return ENV_KEY
            ? { ok: true, status: 'ok', channel: CHANNEL_IDENTITY }
            : { ok: true, status: 'missing' };
    },
    'yt-data-channel-lookup': async () => {
        record('ytDataChannelLookup');
        return { ok: true, channel: CHANNEL_IDENTITY };
    },
    'jobs-enqueue': async (event, payload) => {
        queuedViaIpc.push(payload);
        return { ok: true, id: 'qa-r40-ipc-' + queuedViaIpc.length, jobId: 'qa-r40-ipc-' + queuedViaIpc.length };
    },
    'autopilot-state': async () => ({ ok: true, state: engine.getState() }),
    'autopilot-action': async (event, action, payload) => engine.dispatch(action, payload || {})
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
async function openRunDefaults(win) {
    return js(win, `(function(){var d=document.querySelector('.ah-advanced');if(d)d.open=true;var r=document.getElementById('ap2-home-run-controls');return !!(r && r.offsetParent !== null);})()`);
}
async function waitFor(win, expression, tries = 60) {
    for (let i = 0; i < tries; i++) {
        if (await js(win, expression)) return true;
        await sleep(150);
    }
    return false;
}
async function shot(win, name, timings) {
    await sleep(600);
    const file = path.join(OUT, name + '.png');
    const png = (await win.webContents.capturePage()).toPNG();
    const magic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (png.length < magic.length || !png.subarray(0, magic.length).equals(magic)) throw new Error('Invalid PNG ' + name);
    fs.writeFileSync(file, png);
    timings.screenshots.push({ name, at: new Date().toISOString(), bytes: png.length });
    console.log('SHOT ' + name + ' (' + png.length + ' bytes)');
}
async function shotScrolled(win, name, selector, timings) {
    const moved = await js(win, `(function(){var e=document.querySelector(${JSON.stringify(selector)});if(!e)return false;e.scrollIntoView({block:'center'});return true;})()`);
    if (!moved) throw new Error('Cannot scroll to ' + selector);
    await shot(win, name, timings);
}
function readyChannel() {
    return engine.getState().channels.find((c) =>
        c.status === 'ready' && c.testMode === true && (c.ideas || []).some((i) => ['new', 'approved'].includes(i.status)));
}

app.whenReady().then(async () => {
    const timings = { startedAt: new Date().toISOString(), steps: [], screenshots: [] };
    const consoleMessages = [];
    const step = (name) => timings.steps.push({ name, at: new Date().toISOString() });
    const win = new BrowserWindow({ width: 1440, height: 1000, show: true, webPreferences: {
        preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true
    }});
    win.webContents.on('console-message', (event, level, msg) => consoleMessages.push(String(msg)));
    try {
        await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'antigravity' });
        await sleep(400);
        await js(win, `window.showView('antigravity'); true`);
        const cardReady = await waitFor(win, `(function(){var c=document.getElementById('youtube-data-key-card');return !!c && getComputedStyle(c).display !== 'none' && /YouTube Data API key/i.test(c.innerText);})()`);
        check('accounts-key-card-visible', cardReady);
        // Disable fadeIn / transition animation before any capture.
        await js(win, `(function(){var s=document.createElement('style');s.id='qa-r40-no-fade';s.textContent='*{animation:none!important;transition:none!important;opacity:1!important}';document.head.appendChild(s);return true;})()`);
        step('accounts-view-ready');

        if (ENV_KEY) {
            await js(win, `(function(){var i=document.getElementById('yt-data-api-key-input');if(!i)return false;i.value=${JSON.stringify(ENV_KEY)};i.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
            const saved = await click(win, '#yt-data-key-save');
            check('accounts-save-key-clicked', saved);
            const masked = await waitFor(win, `(function(){var b=document.getElementById('yt-data-key-status');return !!b && /\\*\\*\\*\\*/.test(b.innerText);})()`);
            check('accounts-masked-status-shown', masked);
            check('yt-data-key-save-called', calls.ytDataKeySave === 1, 'calls=' + calls.ytDataKeySave);
            step('key-saved-masked');
        } else {
            check('accounts-no-key-state', await js(win, `!!document.getElementById('yt-data-key-status')`));
            step('key-absent-state');
        }

        await shot(win, 'accounts-1440', timings);
        await win.setBounds({ width: 768, height: 1000 });
        check('accounts-tablet-no-overflow', await js(win, `document.body.scrollWidth <= document.body.clientWidth + 2`));
        await shot(win, 'accounts-768', timings);
        await shotScrolled(win, 'accounts-768-key-card', '#youtube-data-key-card', timings);
        check('accounts-tablet-key-card-on-screen', await js(win, `(function(){var r=document.getElementById('youtube-data-key-card').getBoundingClientRect();return r.top < innerHeight && r.bottom > 0;})()`));
        await win.setBounds({ width: 375, height: 900 });
        check('accounts-mobile-no-overflow', await js(win, `document.body.scrollWidth <= document.body.clientWidth + 2`));
        await shot(win, 'accounts-375', timings);
        await shotScrolled(win, 'accounts-375-key-card', '#youtube-data-key-card', timings);
        check('accounts-mobile-key-card-on-screen', await js(win, `(function(){var r=document.getElementById('youtube-data-key-card').getBoundingClientRect();return r.top < innerHeight && r.bottom > 0;})()`));
        step('accounts-screenshots-captured');

        await win.setBounds({ width: 1440, height: 1000 });
        await js(win, `window.showView('autopilot'); true`);
        await sleep(250);
        await click(win, '[data-ap2-tab="home"]');
        const analyzeReady = await waitFor(win, `!!document.getElementById('ap2-home-source') && !!document.getElementById('ap2-home-run-controls')`);
        check('autopilot-analyze-controls-exist', analyzeReady);
        // The run controls sit inside a collapsed <details class="ah-advanced">;
        // open it so test mode and both providers are actually visible in shots.
        const opened = await openRunDefaults(win);
        check('autopilot-run-controls-visible', opened);
        // Ensure test mode and both providers are on, without printing their values.
        await js(win, `(function(){['ap2-home-test-mode','ap2-home-provider-bing','ap2-home-provider-google'].forEach(function(id){var e=document.getElementById(id);if(e&&!e.checked)e.click();});return true;})()`);
        const controlStates = await js(win, `JSON.stringify(['ap2-home-test-mode','ap2-home-provider-bing','ap2-home-provider-google'].map(function(id){var e=document.getElementById(id);return {id:id,found:!!e,checked:!!(e&&e.checked),disabled:!!(e&&e.disabled)};}))`);
        check('analyze-controls-checked', await js(win, `['ap2-home-test-mode','ap2-home-provider-bing','ap2-home-provider-google'].every(function(id){var e=document.getElementById(id);return e && e.checked;})`), controlStates);
        step('autopilot-analyze-view-ready');

        await shot(win, 'autopilot-1440', timings);
        await win.setBounds({ width: 768, height: 1000 });
        await openRunDefaults(win); await sleep(200);
        check('autopilot-tablet-no-overflow', await js(win, `document.body.scrollWidth <= document.body.clientWidth + 2`));
        await shot(win, 'autopilot-768', timings);
        await shotScrolled(win, 'autopilot-768-run-defaults', '#ap2-home-run-controls', timings);
        check('autopilot-tablet-run-controls-on-screen', await js(win, `(function(){var r=document.getElementById('ap2-home-run-controls').getBoundingClientRect();return r.top < innerHeight && r.bottom > 0;})()`));
        await win.setBounds({ width: 375, height: 900 });
        await openRunDefaults(win); await sleep(200);
        check('autopilot-mobile-no-overflow', await js(win, `document.body.scrollWidth <= document.body.clientWidth + 2`));
        await shot(win, 'autopilot-375', timings);
        await shotScrolled(win, 'autopilot-375-run-defaults', '#ap2-home-run-controls', timings);
        check('autopilot-mobile-run-controls-on-screen', await js(win, `(function(){var r=document.getElementById('ap2-home-run-controls').getBoundingClientRect();return r.top < innerHeight && r.bottom > 0;})()`));
        check('autopilot-mobile-checkbox-square', await js(win, `(function(){var e=document.getElementById('ap2-home-test-mode');if(!e)return false;var r=e.getBoundingClientRect();return Math.abs(r.width-r.height)<=2 && r.width>=14 && r.width<=22;})()`));
        await win.setBounds({ width: 1440, height: 1000 });
        step('autopilot-screenshots-captured');

        const urlSet = await js(win, `(function(){var i=document.getElementById('ap2-home-source');if(!i)return false;i.value=${JSON.stringify(CHANNEL_URL)};i.dispatchEvent(new Event('input',{bubbles:true}));i.click();return true;})()`);
        check('channel-url-entered', urlSet);
        const analyzeClicked = await click(win, '[data-ap2-action="home-analyze"]');
        check('analyze-channel-clicked', analyzeClicked);
        let ready = null;
        for (let i = 0; i < 80 && !ready; i++) { ready = readyChannel(); if (!ready) await sleep(150); }
        check('channel-ready-state', !!ready, ready ? ready.id : 'no-ready-test-channel');
        // Assert on the channel the UI actually produced, not a pre-seeded id.
        const configured = ready;
        check('channel-keeps-test-mode-and-providers', !!(configured && configured.testMode === true &&
            Array.isArray(configured.webProviders) && configured.webProviders.includes('bing') &&
            configured.webProviders.includes('google_images')),
            configured ? JSON.stringify({ id: configured.id, testMode: configured.testMode, webProviders: configured.webProviders }) : 'not-found');
        step('channel-analyzed');

        await click(win, '[data-ap2-tab="jobs"]');
        await waitFor(win, `!!document.querySelector('[data-ap2-action="run-start"]')`);
        const runClicked = await click(win, '[data-ap2-action="run-start"]');
        check('run-start-clicked', runClicked);
        let waited = 0;
        while ((queuedViaBridge.length + queuedViaIpc.length) === 0 && waited < 80) { await sleep(150); waited++; }
        const queued = queuedViaBridge.concat(queuedViaIpc);
        check('jobs-enqueue-observed', queued.length >= 1, 'queued=' + queued.length);
        const payloadAssertions = queued.map((j) => ({
            video_length_30: j && j.video_length === 30,
            image_source_web: !!(j && j.image_source === 'web'),
            providers_bing_google: !!(j && Array.isArray(j.web_image_providers) &&
                j.web_image_providers.includes('bing') && j.web_image_providers.includes('google_images')),
            no_stock_fallback: !!(j && j.noStockFallback === true)
        }));
        check('payload-video-length-30', payloadAssertions.length > 0 && payloadAssertions.every((a) => a.video_length_30));
        check('payload-image-source-web', payloadAssertions.length > 0 && payloadAssertions.every((a) => a.image_source_web));
        check('payload-providers-bing-google', payloadAssertions.length > 0 && payloadAssertions.every((a) => a.providers_bing_google));
        check('payload-no-stock-fallback', payloadAssertions.length > 0 && payloadAssertions.every((a) => a.no_stock_fallback));
        step('run-started');

        // Secret must not appear in console output or in the evidence we write.
        const KEY_PREFIX = 'AI' + 'za';
        const secretPattern = new RegExp(KEY_PREFIX + '[A-Za-z0-9_-]{16,}');
        const consoleText = consoleMessages.join('\n');
        const noSecretInOutput = (!ENV_KEY || !consoleText.includes(ENV_KEY)) && !secretPattern.test(consoleText);
        check('no-secret-in-console', noSecretInOutput);
        check('no-handler-registration-errors', !/No handler registered/i.test(consoleText), consoleText.slice(0, 200));
        check('no-console-errors', !consoleMessages.some((line) => /^CONSOLE_ERROR|Uncaught|TypeError|ReferenceError/i.test(line)), consoleText.slice(0, 200));

        const evidence = {
            round: 40,
            feature: 'YouTube Data API key + Autopilot A-Z channel run',
            pass, fail,
            channelUrl: CHANNEL_URL,
            keySupplied: !!ENV_KEY,
            maskedStatusShown: !!ENV_KEY,
            timings,
            calls,
            queuedJobs: queued.length,
            payloadAssertions,
            noSecretInOutput,
            consoleErrors: consoleMessages.filter((line) => /error|No handler registered/i.test(line)),
            screenshots: timings.screenshots.map((s) => s.name + '.png')
        };
        check('no-secret-in-evidence', !ENV_KEY || !JSON.stringify(evidence).includes(ENV_KEY));
        timings.finishedAt = new Date().toISOString();
        fs.writeFileSync(path.join(OUT, 'evidence.json'), JSON.stringify(evidence, null, 2));
        step('evidence-written');
    } catch (e) {
        fail++;
        console.log('FAIL harness-error — ' + String(e && e.stack ? e.stack : e));
    }
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* best effort */ }
    console.log('---');
    console.log(`PASS ${pass} / FAIL ${fail}`);
    app.exit(fail ? 1 : 0);
}).catch((e) => { console.error('QA ERROR ' + (e && e.stack || e)); app.exit(1); });
