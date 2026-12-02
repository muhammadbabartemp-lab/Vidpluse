'use strict';
/**
 * ROUND 48 reproduction + verification: real-Electron Autopilot channel analysis.
 *
 * Run (ELECTRON_RUN_AS_NODE must be unset):
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/repro-autopilot-channel-analysis-r48.js
 *
 * Legacy bug emulation (bypasses the new main-process enrichment):
 *   R48_LEGACY=1 env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/repro-autopilot-channel-analysis-r48.js
 *
 * Uses real index.html, preload, engine and store in an isolated temp profile.
 * A local HTTP server stands in for the YouTube Data API endpoints so the real
 * youtubeDataApi.fetchResearchContext() helper is exercised with a real saved
 * (fake, local-only) key. No raw key is logged and no real account is used.
 */
if (process.env.ELECTRON_RUN_AS_NODE) {
    console.error('FAIL harness requires real Electron: unset ELECTRON_RUN_AS_NODE first.');
    process.exit(1);
}
const http = require('http');
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const LEGACY = process.env.R48_LEGACY === '1';
const LIVE = process.env.R48_LIVE === '1';
const APPDATA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r48-analysis-'));
const SETTINGS = path.join(TMP, 'settings');
const USERDATA = path.join(TMP, 'userdata');
const OUT = path.join(ROOT, 'screenshots', 'after',
    LIVE ? 'round48-live-ui-alex-lastclimb' : 'round48-autopilot-analysis-repro');
[SETTINGS, USERDATA, OUT].forEach((d) => fs.mkdirSync(d, { recursive: true }));
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setName('vidpulse-ai-studio');
// Live mode reads the real encrypted key from the product profile; all
// Autopilot state and screenshots remain in isolated temp/repo locations.
app.setPath('userData', LIVE ? path.join(APPDATA, 'vidpulse-ai-studio') : USERDATA);
const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const TARGET_URL = 'https://www.youtube.com/@alex_lastclimb/';
const PRIOR_URL = 'https://www.youtube.com/@afterthecrown-j6q';
const LOOKUP_DELAY_MS = 900;
const IDENTITY = {
    id: 'UCalex_lastclimbR48',
    title: 'Alex Last Climb',
    handle: '@alex_lastclimb',
    description: 'ROUND 48 deterministic public-channel identity for the supplied URL.',
    subscribers: '42000',
    videoCount: '137',
    thumbnail: 'https://yt3.ggpht.com/qa-round48-alex',
    publishedAt: '2020-05-01T00:00:00Z'
};
const VIDEO_TITLES = [
    'How Alex Lastclimb Really Works',
    'The Untold Story Behind Alex Lastclimb',
    'What Every New Climber Gets Wrong',
    'Inside the Last Climb Challenge',
    'The Hidden Truth About Alex Lastclimb',
    'One Route, Three Attempts, One Lesson',
    'Why This Cliff Went Viral',
    'The Final Ascent Explained',
    'Training for the Impossible Route'
];

const apiCalls = [];
let server = null;
let apiBase = '';
async function startApi() {
    server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        apiCalls.push({ path: url.pathname, at: new Date().toISOString() });
        res.setHeader('content-type', 'application/json');
        const respond = (body) => { res.writeHead(200); res.end(JSON.stringify(body)); };
        if (url.pathname === '/youtube/v3/channels') {
            setTimeout(() => respond({ items: [{
                id: IDENTITY.id,
                snippet: {
                    title: IDENTITY.title, customUrl: IDENTITY.handle.replace('@', ''),
                    description: IDENTITY.description,
                    thumbnails: { high: { url: IDENTITY.thumbnail } },
                    publishedAt: IDENTITY.publishedAt
                },
                statistics: { subscriberCount: IDENTITY.subscribers, videoCount: IDENTITY.videoCount }
            }] }), LOOKUP_DELAY_MS);
            return;
        }
        if (url.pathname === '/youtube/v3/search') {
            setTimeout(() => respond({ items: VIDEO_TITLES.slice(0, Math.max(1, Math.min(15,
                Number(url.searchParams.get('maxResults')) || 9))).map((title, i) => ({
                id: { videoId: 'r48video' + String(i + 1).padStart(10, '0') },
                snippet: { title, publishedAt: '2026-11-2' + String((i % 8) + 1) + 'T10:00:00Z',
                    thumbnails: { medium: { url: 'https://i.ytimg.com/vi/r48/' + i + '.jpg' } } }
            })) }), 120);
            return;
        }
        res.writeHead(404); res.end('{}');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    apiBase = 'http://127.0.0.1:' + server.address().port;
    process.env.VIDPULSE_YT_DATA_ENDPOINT = apiBase + '/youtube/v3/channels';
    process.env.VIDPULSE_YT_DATA_SEARCH_ENDPOINT = apiBase + '/youtube/v3/search';
}

const engine = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'));
let youtubeDataApi = null;
let youtubeDataApiKey = null;
let mainWin = null;
let liveKey = '';
const qaActions = [];
const keyCalls = [];
const contextCalls = [];
let lastContext = null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function recordAction(action, payload, result) {
    qaActions.push({ action, at: new Date().toISOString(),
        source: payload && (payload.source || payload.url) || '',
        hasChannelIdentity: !!(payload && payload.channelIdentity),
        recentVideos: payload && Array.isArray(payload.recentVideos) ? payload.recentVideos.length : 0,
        ok: !!(result && result.ok),
        code: result && result.code,
        message: result && result.message });
    if (mainWin && !mainWin.isDestroyed() && action === 'channel-research-start') {
        mainWin.webContents.executeJavaScript('(function(){var h=window.__r48;if(h){h.result=' +
            JSON.stringify(result) + ';h.ok=' + (result && result.ok === true ? 'true' : 'false') +
            ';h.finishedAt=Date.now();h.done=true;}return true;})()').catch(() => {});
    }
}

async function buildStubs() {
    return {
        'get-license': async () => null, 'get-auth': async () => null, 'save-auth': async () => true,
        'clear-auth': async () => true, 'save-license': async () => true, 'clear-license': async () => true,
        'get-device-id': async () => 'r48', 'local-license-activate': async () => ({}),
        'local-license-check': async () => ({}), 'local-offline-session': async () => mk.offlineSession('r48'),
        'ota-status': async () => ({}), 'ota-check': async () => ({}), 'ota-restart': async () => ({}),
        'get-install-info': async () => ({}), 'get-app-version': async () => '1.1.54',
        'get-config': async () => ({}), 'set-config': async () => ({}), 'get-system-info': async () => ({}),
        'avatars-list': async () => [], 'stock-media-keys-get': async () => ({ ok: true, keys: {} }),
        'character-lock-image-get': async () => ({ ok: true, path: '' }),
        'character-lock-image-save': async () => ({ ok: true, path: '' }),
        'character-lock-image-clear': async () => ({ ok: true }),
        'video-settings-get': async () => ({ ok: true, settings: { resolution: '1080p', fps: '30', kbps: 6000 } }),
        'video-settings-save': async () => ({ ok: true }),
        'visual-provider-prefs-get': async () => ({ ok: true, bing: true, google: true,
            web: { bing: true, google: true }, stock_images: {}, stock_videos: {} }),
        'visual-provider-prefs-save': async () => ({ ok: true }),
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
        'yt-data-key-status': async () => {
            keyCalls.push({ name: 'status', at: new Date().toISOString() });
            const status = youtubeDataApiKey.status();
            return { ok: true, configured: status.configured, masked: status.masked };
        },
        'yt-data-key-test': async () => youtubeDataApi.testKey(youtubeDataApiKey.getKey()),
        'yt-data-channel-lookup': async (event, payload) =>
            youtubeDataApi.lookupChannel(payload && payload.source, youtubeDataApiKey.getKey()),
        'jobs-enqueue': async () => ({ ok: true, id: 'r48-job', jobId: 'r48-job' }),
        'autopilot-state': async () => ({ ok: true, state: engine.getState() }),
        // Mirrors main.js autopilot-action: enrichment happens in main process
        // before the engine dispatch. R48_LEGACY=1 skips it to emulate the bug.
        'autopilot-action': async (event, action, payload) => {
            let finalPayload = payload || {};
            const name = String(action || '');
            if (!LEGACY && ['channel-research-start', 'research-start', 'channels-research'].includes(name)) {
                let source = String(finalPayload.source || finalPayload.url || '').trim();
                if (!source && name === 'research-start') {
                    const rows = (engine.getState().channels || []);
                    const found = rows.find((c) => String(c.id) === String(finalPayload.id));
                    source = found ? String(found.source || found.url || found.name || '') : '';
                }
                const apiKey = LIVE ? liveKey : youtubeDataApiKey.getKey();
                const context = await youtubeDataApi.fetchResearchContext(source, apiKey);
                contextCalls.push({ at: new Date().toISOString(), ok: context.ok });
                if (context.ok) lastContext = context;
                if (!context.ok) finalPayload = Object.assign({}, finalPayload,
                    { lookupFailure: { code: context.code, error: context.error } });
                else finalPayload = Object.assign({}, finalPayload, context);
            }
            const result = await engine.dispatch(action, finalPayload);
            recordAction(name, finalPayload, result);
            return result;
        },
    };
}

let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}
async function js(win, code) { return win.webContents.executeJavaScript(code, true); }
async function click(win, selector) {
    return js(win, '(function(){var e=document.querySelector(' + JSON.stringify(selector) +
        ');if(!e)return false;e.click();return true;})()');
}
async function waitFor(win, expression, tries) {
    for (let i = 0; i < (tries || 200); i++) {
        try { if (await js(win, expression)) return true; } catch (_) { /* mid-render */ }
        await sleep(100);
    }
    return false;
}
async function shot(win, name, timings) {
    await sleep(200);
    const png = (await win.webContents.capturePage()).toPNG();
    const magic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const valid = png.length > 24 && png.subarray(0, magic.length).equals(magic);
    check('png-' + name, valid, valid ? png.length + ' bytes' : 'invalid');
    if (!valid) return;
    fs.writeFileSync(path.join(OUT, (LEGACY ? 'legacy-' : '') + name + '.png'), png);
    timings.screenshots.push((LEGACY ? 'legacy-' : '') + name + '.png');
}
async function typeSource(win, url) {
    return js(win, '(function(){var i=document.getElementById("ap2-home-source");if(!i)return false;' +
        'i.value=' + JSON.stringify(url) + ';i.dispatchEvent(new Event("input",{bubbles:true}));' +
        'i.dispatchEvent(new Event("change",{bubbles:true}));return true;})()');
}
function rows() {
    const state = engine.getState();
    const out = [];
    for (const c of state.channels || []) {
        out.push({ id: c.id, name: c.name, source: c.source, parentId: c.parentId || null,
            isChild: !!c.parentId, ideas: (c.ideas || []).map(i => i.title),
            researchName: ((c.research || [])[0] || {}).name || '',
            researchSource: ((c.research || [])[0] || {}).source || '',
            sourceType: ((c.research || [])[0] || {}).sourceType || '',
            researchVideos: (((c.research || [])[0] || {}).videos || []).map(v => v.title),
            stageStatus: c.automation && c.automation.status });
        for (const child of c.children || []) {
            out.push({ id: child.id, name: child.name, source: child.source, parentId: c.id,
                isChild: true, ideas: (child.ideas || []).map(i => i.title),
                researchName: ((child.research || [])[0] || {}).name || '',
                researchSource: ((child.research || [])[0] || {}).source || '',
                sourceType: ((child.research || [])[0] || {}).sourceType || '',
                researchVideos: (((child.research || [])[0] || {}).videos || []).map(v => v.title),
                stageStatus: child.automation && child.automation.status });
        }
    }
    return out;
}

(LIVE ? app.whenReady() : Promise.all([startApi(), app.whenReady()])).then(async () => {
    youtubeDataApi = require(path.join(ROOT, 'src', 'engine', 'youtubeDataApi.js'));
    youtubeDataApiKey = require(path.join(ROOT, 'src', 'engine', 'youtubeDataApiKey.js'));
    if (LIVE) {
        // The key store prefers VIDPULSE_SETTINGS_DIR, so temporarily remove
        // the isolated override, read the product key once, then restore it.
        const isolatedDir = process.env.VIDPULSE_SETTINGS_DIR;
        delete process.env.VIDPULSE_SETTINGS_DIR;
        try { liveKey = youtubeDataApiKey.getKey() || ''; }
        finally { process.env.VIDPULSE_SETTINGS_DIR = isolatedDir; }
        check('live-saved-key-available', !!liveKey, liveKey ? 'configured' : 'none');
        if (!liveKey) throw new Error('No saved YouTube Data API key in the product profile.');
    } else {
        const keyStatus = youtubeDataApiKey.saveKey('AIzaFAKE_R48_LOCAL_ONLY_TEST_KEY');
        if (!keyStatus.configured) throw new Error('Local fake key could not be stored in the isolated profile.');
    }
    Object.entries(await buildStubs()).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

    const timings = { mode: LIVE ? 'live-api-after-fix' : (LEGACY ? 'legacy-bug-emulation' : 'after-fix'),
        startedAt: new Date().toISOString(), runs: [], screenshots: [] };
    const consoleMessages = [];
    const win = new BrowserWindow({ width: 1440, height: 1000, show: true, webPreferences: {
        preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true
    } });
    mainWin = win;
    win.webContents.on('console-message', (e, level, msg) => consoleMessages.push(String(msg)));
    try {
        await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'antigravity' });
        await sleep(300);
        await js(win, 'window.showView("autopilot"); true');
        await click(win, '[data-ap2-action="home-tab"][data-key="analyze"]');
        check('home-analyze-ready', await waitFor(win,
            '!!document.getElementById("ap2-home-source") && !!document.getElementById("ap2-home-run-controls")'));
        await js(win, '(function(){var s=document.createElement("style");s.textContent=' +
            '"*{animation:none!important;transition:none!important;opacity:1!important}";' +
            'document.head.appendChild(s);return true;})()');
        await engine.dispatch('channels-add', { source: PRIOR_URL, testMode: true });
        await js(win, '(async function(){if(window.AutopilotUI2)await window.AutopilotUI2.load();return true;})()');
        check('prior-channel-seeded', rows().length === 1);

        async function runAnalyze(url, label) {
            check(label + '-url-entered', await typeSource(win, url) === true);
            await js(win, '(function(){window.__r48={done:false,ok:false,result:null,' +
                'startedAt:Date.now(),finishedAt:0};return true;})()');
            const actionsBefore = qaActions.length;
            check(label + '-analyze-clicked', await click(win, '[data-ap2-action="home-analyze"]') === true);
            const done = await waitFor(win, '!!(window.__r48 && window.__r48.done)', 250);
            check(label + '-analyze-resolved', done);
            const t = JSON.parse(await js(win, 'JSON.stringify({startedAt:window.__r48.startedAt,' +
                'finishedAt:window.__r48.finishedAt||Date.now()})'));
            const run = { label, url, elapsedMs: t.finishedAt - t.startedAt,
                dispatched: qaActions.slice(actionsBefore), rowsAfter: rows(),
                apiCalls: apiCalls.length, keyCalls: keyCalls.length };
            timings.runs.push(run);
            console.log('RUN ' + label + ' elapsed=' + run.elapsedMs + 'ms apiCalls=' + run.apiCalls +
                ' channelRows=' + run.rowsAfter.length);
            return run;
        }

        const first = await runAnalyze(TARGET_URL, 'first');
        if (LIVE) console.log('LIVE_CONTEXTS ' + JSON.stringify(contextCalls) +
            ' ACTIONS ' + JSON.stringify(qaActions.map(a => ({ action: a.action, ok: a.ok,
                source: a.source, code: a.code, message: a.message,
                identity: a.hasChannelIdentity, videos: a.recentVideos }))));
        const afterFirst = rows();
        await shot(win, 'after-first-analysis', timings);
        if (LEGACY) {
            check('bug-instant-completion', first.elapsedMs < 500, first.elapsedMs + 'ms');
            check('bug-no-data-api-call', first.apiCalls === 0, 'calls=' + first.apiCalls);
            check('legacy-one-row-dedup', afterFirst.length === 2, 'rows=' + afterFirst.length);
        } else {
            const lookupCount = LIVE ? contextCalls.length : first.apiCalls;
            check('data-api-lookup-called', lookupCount >= (LIVE ? 1 : 2), 'lookups=' + lookupCount);
            check('analyze-waits-for-api', first.elapsedMs >= LOOKUP_DELAY_MS, first.elapsedMs + 'ms');
            check('one-new-channel-row', afterFirst.length === 2, 'rows=' + afterFirst.length);
            check('no-duplicate-child-row', afterFirst.every((r) => !r.isChild));
            const target = afterFirst.find((r) => r.source === TARGET_URL) || {};
            check('research-from-api-identity', target.sourceType === 'youtube-data-api' &&
                (LIVE ? /^UC[A-Za-z0-9_-]{22}$/.test(target.researchSource)
                    : target.researchSource === IDENTITY.id),
                JSON.stringify({ type: target.sourceType, src: target.researchSource }));
            const expectedTitles = LIVE ? (target.researchVideos || []) : VIDEO_TITLES;
            const expectedIdeas = expectedTitles.slice(0, 6);
            check('research-uses-real-video-titles', target.researchVideos.length > 0 &&
                expectedTitles.every((title) => target.researchVideos.includes(title)),
                JSON.stringify(target.researchVideos.slice(0, 2)));
            check('ideas-from-real-uploads', target.ideas.length === expectedIdeas.length &&
                target.ideas.every((title) => expectedIdeas.includes(title)), JSON.stringify(target.ideas.slice(0, 2)));
            check('no-hardcoded-royal-cases', !target.ideas.some((t) => /King Farouk|Nam Phuong|Geraldine/i.test(t)));
            check('all-stages-complete', !!(target.stageStatus === 'complete'));
        }

        await js(win, 'window.AutopilotUI2 && window.AutopilotUI2.showHome ? window.AutopilotUI2.showHome() : true');
        await js(win, '(async function(){if(window.AutopilotUI2)await window.AutopilotUI2.load();return true;})()');
        await click(win, '[data-ap2-action="home-tab"][data-key="analyze"]');
        check('second-analyze-view-ready', await waitFor(win,
            '!!document.getElementById("ap2-home-source") && !!document.getElementById("ap2-home-run-controls")'));
        const second = await runAnalyze(TARGET_URL, 'second');
        const afterSecond = rows();
        await shot(win, 'after-second-analysis', timings);
        if (LEGACY) {
            // ROUND 48 dedup remains in place; legacy mode now only emulates
            // the missing API lookup and instant completion.
            check('legacy-repeat-reuses-saved-row', afterSecond.length === afterFirst.length,
                afterFirst.length + ' -> ' + afterSecond.length);
        } else {
            check('repeat-analyze-dedupes', afterSecond.length === afterFirst.length,
                afterFirst.length + ' -> ' + afterSecond.length);
            check('repeat-does-not-add-child', afterSecond.every((r) => !r.isChild));
        }

        const bugPresent = first.elapsedMs < 500 && first.apiCalls === 0;
        check(LEGACY ? 'legacy-mode-shows-the-bug' : 'bug-absent-after-fix', LEGACY ? bugPresent : !bugPresent);
        console.log('BUG_PRESENT ' + bugPresent);
        const evidence = {
            round: 48, mode: timings.mode, bugPresent, targetUrl: TARGET_URL,
            lookupDelayMs: LOOKUP_DELAY_MS,
            identity: LIVE ? (lastContext && lastContext.channelIdentity) || null : IDENTITY,
            timings, keyCalls, apiCalls, contextCalls, qaActions,
            consoleErrors: consoleMessages.filter((m) => /error|uncaught|exception/i.test(m)),
        };
        const name = LEGACY ? 'evidence-legacy.json' : 'evidence.json';
        fs.writeFileSync(path.join(OUT, name), JSON.stringify(evidence, null, 2));
        console.log('EVIDENCE ' + path.join(OUT, name));
    } catch (e) {
        fail++;
        console.log('FAIL harness-error — ' + String(e && e.stack ? e.stack : e));
    }
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* best effort */ }
    try { if (server) server.close(); } catch (_) { /* best effort */ }
    console.log('---');
    console.log('REPRO CHECKS pass=' + pass + ' fail=' + fail);
    app.exit(fail ? 1 : 0);
}).catch((e) => { console.error('HARNESS ERROR ' + (e && e.stack || e)); app.exit(1); });
