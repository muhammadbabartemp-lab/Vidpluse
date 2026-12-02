'use strict';
/**
 * Real-Electron LOCAL-ONLY network verification harness.
 *
 * Launch (ELECTRON_RUN_AS_NODE must be unset so require('electron') returns APIs):
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/test-offline-network.js
 *
 * It uses the REAL index.html, REAL preload.js, REAL ota/master-keys.js hook and
 * the REAL renderer fetch shim (api.js). IPC is stubbed in the main process; the
 * three new local session handlers delegate to the REAL master-keys helpers.
 *
 * FAILS if any instrumented layer sees a request to the legacy site host or to
 * /api/app_patches.php, /api/app_updates.php, /api/app_stats.php.
 */
const { app, BrowserWindow, session, ipcMain, net } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-offline-net-'));
const LEGACY_RE = /vidpulseai\.site/i;
const FORBIDDEN = ['/api/app_patches.php', '/api/app_updates.php', '/api/app_stats.php'];

const violations = [];
const evidence = [];
const seenUrls = new Set();
const consoleMessages = [];
const counts = { localOfflineSession: 0, localLicenseCheck: 0, localLicenseActivate: 0, openExternal: [] };
const openWindows = [];

function log(msg) { console.log(msg); evidence.push(msg); }
function fail(msg) { violations.push(msg); console.log('FAIL ' + msg); }
function pass(msg) { log('PASS ' + msg); }

/** Hostname-based check so "vidpulseai.site@evil.invalid" is NOT treated as legacy. */
function isLegacyUrlStrict(s) {
    try { return /(^|\.)vidpulseai\.site$/i.test(new URL(String(s)).hostname); }
    catch (e) { return LEGACY_RE.test(String(s)); }
}

function classify(raw) {
    const s = String(raw == null ? '' : (raw && raw.url ? raw.url : raw));
    if (isLegacyUrlStrict(s)) return 'legacy host (' + s + ')';
    const lower = s.toLowerCase();
    for (const p of FORBIDDEN) if (lower.indexOf(p) !== -1) return 'forbidden endpoint (' + p + ') in ' + s;
    return null;
}

/** Record a URL at an instrumentation layer; returns true when it is a violation. */
function observe(where, raw) {
    const s = String(raw == null ? '' : (raw && raw.url ? raw.url : raw));
    if (s) seenUrls.add(s.slice(0, 300));
    const why = classify(s);
    if (why) fail(where + ' -> ' + why);
    return !!why;
}

function nodeUrl(args) {
    const a = args[0];
    if (a instanceof URL) return a.href;
    if (typeof a === 'string') return a;
    if (a && typeof a === 'object') {
        const proto = String(a.protocol || 'http:');
        const host = a.host || a.hostname || '';
        const p = a.path || a.pathname || '';
        return proto + '//' + host + p;
    }
    return '';
}

app.setPath('userData', path.join(TMP, 'userdata'));

// ---------------------------------------------------------------------------
// Capture the https protocol handler the real master-keys hook installs.
// session.defaultSession is only available after app is ready, so register this
// whenReady callback BEFORE mk.hook(app) installs its own whenReady callback.
// ---------------------------------------------------------------------------
let httpsHandler = null;
app.whenReady().then(() => {
    const proto = session.defaultSession.protocol;
    const origHandle = proto.handle.bind(proto);
    proto.handle = function (scheme, handler) {
        if (scheme === 'https') httpsHandler = handler;
        return origHandle(scheme, handler);
    };
});

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

// ---------------------------------------------------------------------------
// Instrument main-process network layers. Installed AFTER mk.hook() so these
// wrappers are outermost and see every call, including ones master-keys later
// answers locally.
// ---------------------------------------------------------------------------
for (const mod of [http, https]) {
    const label = mod === http ? 'http' : 'https';
    const origRequest = mod.request;
    mod.request = function () {
        observe('main ' + label + '.request', nodeUrl(arguments));
        return origRequest.apply(this, arguments);
    };
    const origGet = mod.get;
    mod.get = function () {
        observe('main ' + label + '.get', nodeUrl(arguments));
        return origGet.apply(this, arguments);
    };
}
const origNetFetch = net.fetch.bind(net);
net.fetch = function (input, init) {
    observe('main net.fetch', typeof input === 'string' ? input : (input && input.url) || String(input));
    return origNetFetch(input, init);
};

// ---------------------------------------------------------------------------
// Stub the main.js IPC used at startup. The three local-license channels call
// the REAL master-keys helpers, exactly like main.js:1043-1048.
// ---------------------------------------------------------------------------
const stubs = {
    'get-license': async () => null,                       // fresh install: no saved key
    'get-auth': async () => null,                          // fresh install: no saved session
    'save-auth': async () => true,
    'clear-auth': async () => true,
    'save-license': async () => true,
    'clear-license': async () => true,
    'get-device-id': async () => 'harness-device-id',
    'local-license-activate': async (e, key, dev) => {
        counts.localLicenseActivate++;
        return mk.localActivate(key, dev || 'harness-device-id');
    },
    'local-license-check': async (e, lease, dev) => {
        counts.localLicenseCheck++;
        return mk.localCheck(lease, dev || 'harness-device-id');
    },
    'local-offline-session': async (e, dev) => {
        counts.localOfflineSession++;
        return mk.offlineSession(dev || 'harness-device-id');
    },
    'ota-status': async () => ({ base: '1.1.52', running: '1.1.52', pending: null, ready: null, bad: [], localOnly: true }),
    'ota-check': async () => ({ status: 'local-only' }),
    'ota-restart': async () => ({ ok: false, localOnly: true }),
    'get-install-info': async () => ({}),
    'get-app-version': async () => '1.1.52',
    'get-config': async () => ({}),
    'set-config': async () => ({}),
    'get-system-info': async () => ({}),
    'list-edge-voices': async () => ({ voices: [] }),
    'edge-voices': async () => [],
    'tiktok-voices': async () => ({ voices: [] }),
    'gvids-voices': async () => ({ voices: [] }),
    'image-presets-list': async () => {
        try {
            const r = await require(path.join(ROOT, 'src', 'engine', 'imagePresets.js')).getPresets();
            return { ok: true, presets: (r.presets || []).map(p => ({ id: p.id, name: p.name, instruction: p.prompt_instruction, own: !!p.is_own, thumbnail_path: p.thumbnail_path || '' })) };
        } catch (e) { return { ok: true, presets: [] }; }
    },
    'caption-style': async () => null,
    'caption-style-previews': async () => [],
    'character-lock-image-get': async () => ({ ok: true, path: '' }),
    'character-lock-image-save': async () => ({ ok: true, path: '' }),
    'character-lock-image-clear': async () => ({ ok: true }),
    'video-settings-get': async () => ({ ok: true, settings: {} }),
    'visual-provider-prefs-get': async () => ({ ok: true, schemaVersion: 2, web: { bing: true, google: true }, stock_images: { gvids: true, commons: true, nasa: true }, stock_videos: { gvids: true, commons: true, archive: true } }),
    'flow-status': async () => ({ connected: false, message: 'harness' }),
    'flow-accounts-list': async () => [],
    'antigravity-status': async () => ({ accounts: [] }),
    'antigravity-accounts': async () => [],
    'tiktok-accounts-list': async () => [],
    'gvids-accounts-list': async () => [],
    'jobs-list': async () => [],
    'avatars-list': async () => [],
    'niches-list': async () => [],
    'media-search': async () => ({ results: [] }),
    'open-external': async (e, url) => {
        counts.openExternal.push(String(url));
        observe('open-external', url);
        return isLegacyUrlStrict(url) ? false : true;
    },
};
for (const [ch, fn] of Object.entries(stubs)) ipcMain.handle(ch, fn);

// ---------------------------------------------------------------------------
// Unit check: the master-keys protocol handler must call net.fetch for an
// unrelated https host (stubbed, no real internet) and must NOT call it for
// the legacy host.
// ---------------------------------------------------------------------------
async function testProtocolPassthrough() {
    if (!httpsHandler) { fail('https protocol handler was not captured'); return; }
    const saved = net.fetch;
    const calls = [];
    net.fetch = function (request, opts) {
        calls.push({ url: typeof request === 'string' ? request : (request && request.url), opts });
        return Promise.resolve(new Response('passthrough-stub', { status: 200 }));
    };
    try {
        const req = { url: 'https://example.invalid/resource?x=1', text: async () => '' };
        const res = await httpsHandler(req);
        const body = await res.text();
        if (calls.length !== 1 || calls[0].url !== req.url || !calls[0].opts || calls[0].opts.bypassCustomProtocolHandlers !== true || body !== 'passthrough-stub') {
            fail('protocol passthrough: expected net.fetch(unrelated URL, bypassCustomProtocolHandlers), got ' + JSON.stringify(calls));
        } else {
            pass('master-keys protocol passthrough (unrelated https URL -> net.fetch, no real internet call)');
        }

        const before = calls.length;
        const blocked = await httpsHandler({ url: 'https://vidpulseai.site/api/app_stats.php', text: async () => '' });
        let payload = null;
        try { payload = await blocked.json(); } catch (e) {}
        if (calls.length !== before || blocked.status !== 503 || !payload || payload.success !== false || !/Local-only/i.test(payload.error || '')) {
            fail('protocol legacy block: expected local 503 and zero net.fetch, status=' + blocked.status + ' calls=' + calls.length + ' body=' + JSON.stringify(payload));
        } else {
            pass('master-keys protocol legacy block (503 locally, net.fetch NOT called)');
        }
    } finally {
        net.fetch = saved;
    }
}

// ---------------------------------------------------------------------------
// Unit check: real renderer fetch shim (api.js) answers preferences/history
// from localStorage without ever invoking the native fetch it captured.
// ---------------------------------------------------------------------------
async function testFetchShimPersistence() {
    const shimHtml = path.join(TMP, 'shim-test.html');
    fs.copyFileSync(path.join(ROOT, 'src', 'app', 'assets', 'js', 'api.js'), path.join(TMP, 'api.js'));
    fs.writeFileSync(shimHtml, [
        '<!doctype html><html><body><script>',
        'window.__nativeCalls = [];',
        'window.fetch = function (u, o) { window.__nativeCalls.push(String(u && u.url ? u.url : u)); return Promise.resolve(new Response("native-fetch-called", { status: 200 })); };',
        '</script><script src="api.js"></script></body></html>'
    ].join('\n'));

    const win = new BrowserWindow({
        width: 400, height: 300, show:false,
        webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true }
    });
    openWindows.push(win);
    try {
        await win.loadFile(shimHtml);
        const out = await win.webContents.executeJavaScript(`(async () => {
            const o = {};
            o.shim = window.fetch && window.fetch.__vpLocalOnly === true;
            o.flag = window.__VP_LOCAL_ONLY__ === true;
            const post = await window.fetch('api/preferences.php', { method: 'POST', body: JSON.stringify({ channel_style: 'unit-style', name: 'unit-preset' }) });
            o.postStatus = post.status;
            o.postJson = await post.json();
            const get = await window.fetch('api/preferences.php');
            o.getJson = await get.json();
            const hist = await window.fetch('api/history.php?action=folders');
            o.histJson = await hist.json();
            o.nativeCallsBeforeExternal = window.__nativeCalls.slice();
            o.prefsStorage = JSON.parse(localStorage.getItem('vidpulse_local_preferences') || '{}');
            const ext = await window.fetch('https://example.invalid/ping');
            o.externalBody = await ext.text();
            o.nativeCallsAfterExternal = window.__nativeCalls.slice();
            const legacy = await window.fetch('https://www.vidpulseai.site/api/app_stats.php');
            o.legacyStatus = legacy.status;
            o.legacyJson = await legacy.json();
            const sub = await window.fetch('https://cdn.vidpulseai.site/api/app_updates.php');
            o.subStatus = sub.status;
            const userInfo = await window.fetch('https://user:pass@vidpulseai.site/api/app_patches.php');
            o.userInfoStatus = userInfo.status;
            const fakeLegacy = await window.fetch('https://vidpulseai.site@evil.invalid/ping');
            o.fakeLegacyBody = await fakeLegacy.text();
            o.nativeCallsFinal = window.__nativeCalls.slice();
            return o;
        })()`, true);

        if (!out.shim || !out.flag) fail('fetch shim not installed (__vpLocalOnly/__VP_LOCAL_ONLY__ missing)');
        else pass('renderer fetch shim installed (real api.js)');

        const localCalls = (out.nativeCallsBeforeExternal || []).filter(u => /preferences\.php|history\.php/.test(u));
        if (localCalls.length) fail('fetch shim called native fetch for local API: ' + JSON.stringify(localCalls));
        else if (out.postStatus !== 200 || !out.postJson.success || out.getJson.channel_style !== 'unit-style' ||
                 !out.histJson.success || !Array.isArray(out.histJson.folders) || out.prefsStorage.channel_style !== 'unit-style') {
            fail('local persistence wrong: ' + JSON.stringify(out).slice(0, 700));
        } else {
            pass('local persistence (preferences GET/POST + history from localStorage, zero native fetch)');
        }

        if (out.externalBody !== 'native-fetch-called' || (out.nativeCallsAfterExternal || []).indexOf('https://example.invalid/ping') === -1) {
            fail('unrelated host did NOT pass through native fetch: ' + JSON.stringify(out.nativeCallsAfterExternal));
        } else {
            pass('renderer third-party passthrough (unrelated https URL reaches native fetch)');
        }

        if (out.legacyStatus !== 503 || !out.legacyJson || out.legacyJson.success !== false ||
            (out.nativeCallsFinal || []).some(u => isLegacyUrlStrict(u))) {
            fail('renderer legacy block failed: ' + JSON.stringify(out).slice(0, 700));
        } else {
            pass('renderer legacy host blocked locally (503, zero native fetch)');
        }

        if (out.subStatus !== 503) fail('subdomain of legacy host not blocked: ' + out.subStatus);
        else pass('renderer subdomain block (cdn.vidpulseai.site -> 503)');

        if (out.userInfoStatus !== 503) fail('userinfo URL with legacy hostname not blocked: ' + out.userInfoStatus);
        else pass('renderer userinfo URL block (user:pass@vidpulseai.site -> 503)');

        if (out.fakeLegacyBody !== 'native-fetch-called') fail('unrelated host with legacy text in userinfo was wrongly blocked: ' + out.fakeLegacyBody);
        else pass('renderer hostname detection precise (vidpulseai.site@evil.invalid passes through)');
    } catch (e) {
        fail('fetch shim persistence harness error: ' + (e && e.stack ? e.stack : e));
    }
}

// ---------------------------------------------------------------------------
// Real app boot: real index.html + real preload.js.
// ---------------------------------------------------------------------------
async function testRealAppBoot() {
    // webRequest observers. No presetRedirect here: Electron allows only one
    // onBeforeRequest listener per session and this harness needs its own.
    const WR_FILTER = { urls: ['http://*/*', 'https://*/*'] };
    session.defaultSession.webRequest.onBeforeRequest(WR_FILTER, (details, callback) => {
        observe('webRequest.onBeforeRequest', details.url);
        if (typeof callback === 'function') callback({ cancel: false });
    });
    session.defaultSession.webRequest.onCompleted(WR_FILTER, (d) => { observe('webRequest.onCompleted', d.url); });
    session.defaultSession.webRequest.onErrorOccurred(WR_FILTER, (d) => { observe('webRequest.onErrorOccurred', d.url); });

    const win = new BrowserWindow({
        width: 1440, height: 920, show: false,
        webPreferences: { preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true }
    });
    openWindows.push(win);
    const wc = win.webContents;
    wc.on('console-message', (e, level, message, line, sourceId) => {
        const msg = String(message || '');
        consoleMessages.push('[' + level + '] ' + msg.slice(0, 400));
        const why = classify(msg);
        if (why) fail('renderer console -> ' + why + ': ' + msg.slice(0, 240));
        if (level >= 2) log('CONSOLE[' + level + '] ' + msg.slice(0, 240) + ' (' + path.basename(String(sourceId || '')) + ':' + line + ')');
    });
    wc.on('did-fail-load', (e, code, desc, url) => {
        observe('did-fail-load', url);
        if (code !== -3) log('LOADFAIL ' + desc + ' (' + code + ') ' + String(url).slice(0, 200));
    });
    wc.on('dom-ready', () => {
        wc.executeJavaScript(`window.__vpAlerts=[];window.alert=function(m){window.__vpAlerts.push(String(m));};window.confirm=function(m){window.__vpAlerts.push(String(m));return true;};window.prompt=function(m){window.__vpAlerts.push(String(m));return '';};true;`).catch(() => {});
    });

    try {
        await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'));
    } catch (e) {
        fail('loadFile(index.html) failed: ' + e.message);
        return;
    }
    await wc.executeJavaScript(`window.__vpAlerts=window.__vpAlerts||[];window.alert=function(m){window.__vpAlerts.push(String(m));};window.confirm=function(m){window.__vpAlerts.push(String(m));return true;};window.prompt=function(m){window.__vpAlerts.push(String(m));return '';};true;`).catch(() => {});

    // Let the async local session flow settle.
    let state = null;
    for (let i = 0; i < 30; i++) {
        await new Promise(r => setTimeout(r, 400));
        state = await wc.executeJavaScript(`({
            authScreen: (()=>{const e=document.getElementById('desktop-auth-screen');return e?getComputedStyle(e).display:'missing';})(),
            bodyAuth: document.body.classList.contains('authenticated'),
            view: (()=>{const e=document.getElementById('view-generate');return e?getComputedStyle(e).display:'missing';})(),
            dashboard: !!(window.Dashboard && window.Dashboard._initialized),
            loggedIn: !!(window.Auth && window.Auth.isLoggedIn && window.Auth.isLoggedIn()),
            unlimited: !!(window.activeLicense && window.activeLicense.is_unlimited),
            alerts: (window.__vpAlerts||[]).slice()
        })`, true);
        if (state.dashboard && state.authScreen === 'none') break;
    }
    log('BOOT STATE ' + JSON.stringify(state));

    if (!state || state.authScreen !== 'none' || !state.bodyAuth || !state.loggedIn || !state.dashboard || state.view === 'none') {
        fail('app did NOT open straight into the Studio: ' + JSON.stringify(state));
    } else {
        pass('real app opens straight into Studio (auth/license screen hidden, Dashboard initialized)');
    }
    if (!state.unlimited) fail('no unlimited local offline license active: ' + JSON.stringify(state));

    if (counts.localOfflineSession < 1) fail('local-offline-session IPC never invoked (startup path not exercised)');
    else pass('local-offline-session IPC exercised (' + counts.localOfflineSession + ' call)');

    if (counts.openExternal.some(u => isLegacyUrlStrict(u))) {
        fail('open-external attempted legacy host: ' + JSON.stringify(counts.openExternal));
    } else {
        pass('open-external never targeted legacy host (' + counts.openExternal.length + ' call(s))');
    }

    if ((state.alerts || []).length) fail('blocking alert/confirm/prompt appeared: ' + JSON.stringify(state.alerts));
    else pass('no blocking alert/confirm/prompt appeared');

    // Hidden windows freeze CSS fadeIn (panes stuck at opacity 0). Neutralise
    // animations before inspecting/screenshotting.
    await wc.executeJavaScript(`(function(){var s=document.createElement('style');s.id='vp-harness-noanim';s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;opacity:1!important;visibility:visible!important}';document.head.appendChild(s);return true;})()`, true);
    await new Promise(r => setTimeout(r, 400));
    const pane = await wc.executeJavaScript(`({
        generate: (()=>{const e=document.getElementById('wizard-step-1')||document.getElementById('view-generate');return e?getComputedStyle(e).display:'n/a';})(),
        visiblePanes: [...document.querySelectorAll('.wizard-step-pane')].filter(e=>getComputedStyle(e).display!=='none').length
    })`, true).catch(() => ({}));
    log('PANES ' + JSON.stringify(pane));

    const shot = path.join(TMP, 'studio-offline.png');
    try { fs.writeFileSync(shot, (await wc.capturePage()).toPNG()); log('SCREENSHOT ' + shot); }
    catch (e) { log('SCREENSHOT skipped: ' + e.message); }

    log('OBSERVED URLS (' + seenUrls.size + '): ' + JSON.stringify([...seenUrls].sort().slice(0, 60)));
    log('CONSOLE MESSAGES (' + consoleMessages.length + '): ' + JSON.stringify(consoleMessages.slice(0, 30)));
}

// ---------------------------------------------------------------------------
app.whenReady().then(async () => {
    await testRealAppBoot();
    await testProtocolPassthrough();
    await testFetchShimPersistence();
    if (violations.length === 0) pass('ALL OFFLINE-NETWORK CHECKS PASSED');
    else { log('SUMMARY: ' + violations.length + ' VIOLATION(S)'); for (const v of violations) log('  - ' + v); }
    fs.writeFileSync(path.join(TMP, 'report.json'), JSON.stringify({ violations, evidence, urlCount: seenUrls.size, counts }, null, 2));
    log('REPORT ' + path.join(TMP, 'report.json'));
    app.exit(violations.length ? 1 : 0);
}).catch((err) => {
    fail('harness error: ' + (err && err.stack ? err.stack : err));
    app.exit(1);
});
