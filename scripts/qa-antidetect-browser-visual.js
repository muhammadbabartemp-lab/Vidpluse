'use strict';
/* Real-Electron screenshot harness for ROUND 17 — Anti-detect browser.
 * Phases: VP_UI_PHASE=before|after, VP_UI_STATE=empty|populated.
 * Includes stale-frame protection: no PNG is written unless it is >10KB and
 * its MD5 differs from the previous capture in this run.
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-antidetect-visual-'));
const SETTINGS = path.join(TMP, 'settings');
const OUT = path.join(ROOT, 'screenshots');
const BEFORE = path.join(OUT, 'before');
const AFTER = path.join(OUT, 'after');
fs.mkdirSync(SETTINGS, { recursive: true });
fs.mkdirSync(BEFORE, { recursive: true });
fs.mkdirSync(AFTER, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setPath('userData', path.join(TMP, 'userdata'));

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const PHASE = process.env.VP_UI_PHASE === 'before' ? 'before' : 'after';
const STATE = process.env.VP_UI_STATE === 'empty' ? 'empty' : 'populated';
const DIR = PHASE === 'after' ? AFTER : BEFORE;
const suffix = PHASE + '_' + STATE;

const ROOT_PATH = 'C:\\VidPulse Profiles';
const DEFAULT_ROOT = 'C:\\Users\\QA\\AppData\\Roaming\\VidPulse\\anti-detect-browser';
const profiles = STATE === 'populated' ? [
    {
        id: 'adp_1764384000000_a1b2c3', name: 'Amazon Store A', note: 'US storefront',
        template: 'windows11', locale: 'en-US', timezone: 'America/New_York',
        identitySeed: 101001, country: 'US', city: 'New York',
        languageMode: 'manual', timezoneMode: 'manual',
        proxyEnabled: false, proxyHost: '', proxyPort: 0, status: 'running', extensionCount: 1,
        createdAt: '2026-11-20T10:12:00.000Z', lastUsedAt: '2026-11-28T18:40:00.000Z'
    },
    {
        id: 'adp_1764470400000_d4e5f6', name: 'EU Research', note: 'Mozilla test account',
        template: 'windows10', locale: 'de-DE', timezone: 'Europe/Berlin',
        identitySeed: 202002, country: 'DE', city: 'Berlin',
        languageMode: 'manual', timezoneMode: 'manual',
        proxyEnabled: true, proxyHost: 'proxy.example.com', proxyPort: 8080,
        status: 'closed', extensionCount: 0,
        createdAt: '2026-11-22T09:00:00.000Z', lastUsedAt: null
    }
] : [];

// Mutable state so regression scenarios can swap in a running profile without
// re-registering an ipcMain handler (Electron rejects a second handler).
let stateProfiles = profiles;
const qaFailures = [];
function assertQA(name, ok, detail) {
    if (ok) console.log('ASSERT_PASS ' + name + (detail ? ' ' + detail : ''));
    else { qaFailures.push(name); console.log('ASSERT_FAIL ' + name + (detail ? ' ' + detail : '')); }
}

const stubs = {
    // ---- pre-existing shell channels (mirrors qa-settings-accounts-visual.js)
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
    'get-system-info': async () => ({}),
    'avatars-list': async () => [],
    'character-lock-image-get': async () => ({ ok: true, path: '' }),
    'visual-provider-prefs-get': async () => ({ ok: true, bing: true, google: STATE === 'populated',
        web: { bing: true, google: STATE === 'populated' },
        stock_images: { gvids: true, commons: true, nasa: true },
        stock_videos: { gvids: true, commons: true, archive: true } }),
    'stock-media-keys-get': async () => ({ ok: true, pexels: STATE === 'populated', pixabay: STATE === 'populated' }),
    'stock-media-keys-save': async () => ({ ok: true }),
    'video-settings-get': async () => ({ ok: true, settings: { resolution: '1080p', fps: '30', kbps: 6000 } }),
    'video-settings-save': async () => ({ ok: true }),
    'edge-voices': async () => ({}),
    'tiktok-voices': async () => ({}),
    'gvids-voices': async () => ({}),
    'image-presets-list': async () => ({ ok: true, presets: [] }),
    'caption-style-previews': async () => [],
    'niches-list': async () => [],
    'media-search': async () => ({ results: [] }),
    'jobs-list': async () => [],
    'youtube-status': async () => ({ ok: true, destinations: [] }),
    'youtube-queue': async () => ({ ok: true, items: [] }),
    'autopilot-state': async () => ({ ok: true, state: { channels: [], jobs: [], history: [], daily: [] } }),
    'autopilot-action': async () => ({ ok: true }),
    'flow-status': async () => ({ connected: STATE === 'populated' }),
    'flow-accounts-list': async () => ({ accounts: STATE === 'populated'
        ? [{ id: 'flow-1', email: 'studio@gmail.com', active: true }] : [] }),
    'antigravity-status': async () => ({
        online: STATE === 'populated', port: 8765,
        reason: STATE === 'populated' ? '' : 'Local engine executable was not found.',
        settings: { enabled: STATE === 'populated', primaryModel: 'gemini-3-flash',
            imagePromptModel: 'claude-sonnet-4-6', fallbackModel: 'gemini-3.5-flash-lite' },
        models: STATE === 'populated'
            ? ['gemini-3-flash', 'claude-sonnet-4-6', 'gemini-3.5-flash-lite'] : [],
        accounts: STATE === 'populated'
            ? [{ file: 'ag-1.json', email: 'studio@gmail.com', type: 'antigravity', active: true }] : []
    }),
    'antigravity-accounts': async () => ({ accounts: [] }),
    'tiktok-accounts-list': async () => ({ accounts: STATE === 'populated'
        ? [{ id: 'tt-1', name: 'TikTok Studio', file: 'tt-1.json', active: true }] : [] }),
    'gvids-accounts-list': async () => ({ accounts: STATE === 'populated'
        ? [{ id: 'gv-1', name: 'Google Vids', file: 'gv-1.json', active: true }] : [] }),
    'ytc-accounts-get': async () => ({ ok: true, accounts: STATE === 'populated'
        ? [{ id: 'gmail-1', email: 'creator@gmail.com', connected: true, channelCount: 2, sessionConnected: true }] : [] }),

    // ---- ROUND 17 anti-detect channels
    'antidetect-state': async () => ({
        ok: true, root: ROOT_PATH, defaultRoot: DEFAULT_ROOT, profiles: stateProfiles,
        trash: STATE === 'populated' ? [{
            name: 'Old Amazon',
            trashedTo: 'C:\\VidPulse Profiles\\_trash\\Old Amazon',
            createdAt: '2026-11-29T06:00:00Z'
        }] : []
    }),
    'antidetect-storage-pick': async () => ({ ok: true, root: 'D:\\VidPulse Profiles Alt', copied: true }),
    'antidetect-storage-reveal': async () => ({ ok: true }),
    'antidetect-profile-create': async () => ({
        ok: true,
        profile: { id: 'adp_1764556800000_b7c8d9', name: 'New profile', note: '', template: 'windows11',
            locale: 'en-US', timezone: 'America/New_York', identitySeed: 303003,
            proxyEnabled: false, status: 'closed', extensionCount: 0,
            createdAt: new Date().toISOString(), lastUsedAt: null }
    }),
    'antidetect-profile-detail': async (event, payload) => {
        const id = String((payload && payload.id) || '');
        const p = stateProfiles.find((x) => String(x.id) === id) || stateProfiles[0] || {};
        return {
            ok: true, root: ROOT_PATH, profileDir: ROOT_PATH + '\\profiles\\' + id,
            profile: {
                id: id || 'adp_qa', name: p.name || 'QA Profile', note: p.note || '',
                status: 'closed', template: p.template || 'windows11',
                locale: p.locale || 'en-US', timezone: p.timezone || 'UTC',
                identitySeed: p.identitySeed || 101001, country: p.country || 'US',
                city: p.city || 'New York', languageMode: p.languageMode || 'manual',
                timezoneMode: p.timezoneMode || 'manual', countryMode: p.countryMode || 'manual',
                createdAt: p.createdAt || new Date().toISOString(), lastUsedAt: null
            },
            fingerprint: {
                seed: p.identitySeed || 101001, template: p.template || 'windows11',
                cpuThreads: 8, ramGb: 16,
                gpuVendor: 'NVIDIA',
                gpuRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)',
                screenWidth: 1920, screenHeight: 1080,
                cameraNoiseSeed: 111111, audioNoiseSeed: 222222,
                clientRectsSeed: 333333, webglNoiseSeed: 444444,
                cameraCount: 1, micCount: 1, speakerCount: 2,
                fonts: ['Arial', 'Segoe UI'], country: p.country || 'US', city: p.city || 'New York',
                timezone: p.timezone || 'UTC', language: p.locale || 'en-US',
                webrtcMode: 'protected', geolocation: { latitude: null, longitude: null }, dnt: false
            },
            proxy: { enabled: !!p.proxyEnabled, type: 'http', host: p.proxyHost || '',
                port: p.proxyPort || 0, hasCredentials: false, usernameMasked: '', check: null }
        };
    },
    'antidetect-profile-update': async () => ({ ok: true, profile: (stateProfiles[0] || { id: 'adp_qa' }) }),
    'antidetect-profile-clone': async () => ({
        ok: true,
        profile: { id: 'adp_1764556800000_clone', name: 'QA Profile copy', note: '', template: 'windows11',
            locale: 'en-US', timezone: 'UTC', identitySeed: 404004, proxyEnabled: false,
            status: 'closed', extensionCount: 0, createdAt: new Date().toISOString(), lastUsedAt: null }
    }),
    'antidetect-proxy-file-pick': async () => ({
        ok: true, token: 'qa-token', entries: [
            { index: 0, type: 'http', host: 'proxy-one.example', port: 8080, usernameMasked: 'p***' },
            { index: 1, type: 'socks5', host: 'proxy-two.example', port: 1080, usernameMasked: 'p***' }
        ]
    }),
    'antidetect-profile-remove': async () => ({ ok: true, trashedTo: ROOT_PATH + '\\_trash\\adp_removed-20261129' }),
    'antidetect-profile-open': async () => ({ ok: true, windowId: 42 }),
    'antidetect-profile-extensions': async () => ({ ok: true, path: ROOT_PATH + '\\profiles\\adp_1764384000000_a1b2c3\\extensions' }),
    'antidetect-cookies-export': async () => ({ ok: true, content: '# Netscape HTTP Cookie File\n', filename: 'cookies.txt' }),
    'antidetect-cookies-import': async () => ({ ok: true, imported: 3, skipped: 0 }),
    // Generic proxy test: stubbed so no live network call is made. The payload
    // is captured below and asserted to contain only the five proxy fields.
    'proxy-test': async () => ({ ok: true, status: 200, message: 'Proxy reachable.' }),
    // Generic clipboard bridge: returns a synthetic credential-bearing feed.
    'clipboard-read-text': async () => '198.51.100.10:5803:syntheticUser:syntheticPass'
};

// Interaction evidence: record that harness-stubbed IPC methods were invoked.
// Only names/counts are captured; cookie values are never read or logged.
const calls = { create: [], storagePick: [], export: [], import: [], open: [], createPayload: [],
    detail: [], update: [], clone: [], proxyFile: [], updatePayload: [], proxyTest: [],
    clipboardRead: [] };
function trackCall(channel, bucket, pick) {
    const original = stubs[channel];
    stubs[channel] = async function () {
        const args = Array.prototype.slice.call(arguments, 1);
        calls[bucket].push(pick ? pick(args) : true);
        return original.apply(null, arguments);
    };
}
trackCall('antidetect-profile-create', 'create', (a) => {
    const payload = a[0] && typeof a[0] === 'object' ? a[0] : {};
    return String(payload.name || '');
});
trackCall('antidetect-storage-pick', 'storagePick', (a) => (a[0] && a[0].mode) || 'root');
trackCall('antidetect-profile-open', 'open', (a) => a[0] || {});
trackCall('antidetect-profile-create', 'createPayload', (a) =>
    a[0] && typeof a[0] === 'object' ? a[0] : null);
trackCall('antidetect-cookies-export', 'export', () => true);
trackCall('antidetect-cookies-import', 'import', () => true);
trackCall('antidetect-profile-detail', 'detail', (a) => String((a[0] && a[0].id) || a[0] || ''));
trackCall('antidetect-profile-update', 'update', () => true);
trackCall('antidetect-profile-update', 'updatePayload', (a) =>
    a[0] && typeof a[0] === 'object' ? a[0] : null);
trackCall('antidetect-profile-clone', 'clone', (a) => String((a[0] && a[0].id) || a[0] || ''));
trackCall('antidetect-proxy-file-pick', 'proxyFile', () => true);
trackCall('proxy-test', 'proxyTest', (a) => a[0]);
trackCall('clipboard-read-text', 'clipboardRead', () => true);
Object.entries(stubs).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

const moduleErrors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Electron 33's second executeJavaScript arg is `userGesture`, NOT `awaitPromise`.
async function js(win, code) { return win.webContents.executeJavaScript(code, true); }

async function waitFor(win, expr, tries = 60) {
    for (let i = 0; i < tries; i++) {
        try { if (await js(win, expr)) return true; } catch (_) {}
        await sleep(100);
    }
    return false;
}

// Wait for a Node-side stub call counter to become non-zero.
async function waitCalls(getCount, tries = 40) {
    for (let i = 0; i < tries; i++) {
        if (getCount() > 0) return true;
        await sleep(100);
    }
    return false;
}

async function waitPaint(win) {
    await js(win, `window.__qaPainted=false; requestAnimationFrame(()=>requestAnimationFrame(()=>{window.__qaPainted=true})); true`);
    if (!await waitFor(win, `window.__qaPainted===true`, 20)) console.log('PAINT_WAIT_FAILED');
}

async function runLoad(win, expression) {
    await js(win, `window.__qaLoadDone=false; Promise.all(${expression}).then(function(){window.__qaLoadDone=true;}).catch(function(){window.__qaLoadDone=true;}); true`);
    if (!await waitFor(win, `window.__qaLoadDone===true`, 80)) console.log('LOAD_WAIT_FAILED');
}

// State-specific sentinel: empty-state visible vs >=2 profile cards.
function sentinelExpr() {
    if (STATE === 'empty') {
        return `(function(){var e=document.getElementById('ad-empty-state');` +
            `return !!e && !e.hidden && getComputedStyle(e).display!=='none';})()`;
    }
    return `(function(){var l=document.getElementById('ad-profile-list'); if(!l) return false;` +
        `var c=l.querySelectorAll('[data-profile-id], .ad-profile-card').length;` +
        `if(c>=2) return true; return l.children.length>=2;})()`;
}

async function loadView(win) {
    await js(win, `window.showView('antidetect'); true`);
    if (!await waitFor(win, `!!window.AntiDetectUI && !!document.getElementById('ad-profile-list')`, 80)) {
        throw new Error('READY_TIMEOUT antidetect UI/list never appeared');
    }
    await runLoad(win, `[window.AntiDetectUI.load()]`);
    if (!await waitFor(win, sentinelExpr(), 80)) {
        throw new Error('SENTINEL_TIMEOUT antidetect/' + STATE);
    }
    // Pin the intended view so a late async re-render cannot switch it back.
    await js(win, `document.getElementById('view-antidetect').style.display='block'; ` +
        `document.documentElement.scrollTop=0; window.scrollTo(0,0); true`);
    const visible = await js(win, `getComputedStyle(document.getElementById('view-antidetect')).display!=='none'`);
    if (!visible) throw new Error('WRONG_VIEW antidetect');
}

async function loadShell(win, mobile) {
    await js(win, `window.showView('generate'); true`);
    if (!await waitFor(win, `!!document.getElementById('sidebar') && !!document.getElementById('view-generate')`)) {
        throw new Error('READY_TIMEOUT shell');
    }
    if (mobile) await js(win, `!!window.Dashboard && window.Dashboard.toggleMobileSidebar(true); true`);
    await js(win, `document.documentElement.scrollTop=0; window.scrollTo(0,0); true`);
}

// Stale-frame protection: retry until a fresh, non-trivial PNG is obtained.
let lastCaptureHash = '';
async function shot(win, name, viewportWidth, viewportHeight) {
    await waitPaint(win);
    const scrollHeight = Number(await js(win, 'document.documentElement.scrollHeight')) || viewportHeight;
    const captureHeight = Math.min(4200, Math.max(viewportHeight, scrollHeight));
    const grew = captureHeight > viewportHeight;
    if (grew) {
        win.setContentSize(viewportWidth, captureHeight);
        if (!await waitFor(win, `Math.abs(window.innerHeight - ${captureHeight}) <= 1`, 30)) {
            console.log('CAPTURE_RESIZE_FAILED ' + name);
        }
        await waitPaint(win);
    }
    const file = path.join(DIR, `${name}_${suffix}.png`);
    let png = null;
    for (let i = 0; i < 5; i++) {
        try {
            const image = await win.webContents.capturePage({ x: 0, y: 0, width: viewportWidth, height: captureHeight });
            const candidate = image.toPNG();
            const md5 = crypto.createHash('md5').update(candidate).digest('hex');
            if (candidate && candidate.length > 10000 && md5 !== lastCaptureHash) {
                png = candidate;
                lastCaptureHash = md5;
                break;
            }
        } catch (e) { console.log('CAPTURE_RETRY ' + name + ' ' + String(e).slice(0, 120)); }
        await sleep(250);
        await waitPaint(win);
    }
    if (!png) throw new Error('STALE_FRAME ' + name + ' — capturePage did not produce a fresh >10KB PNG after 5 tries');
    fs.writeFileSync(file, png);
    console.log('SHOT ' + file + ' bytes=' + png.length + ' md5=' + lastCaptureHash.slice(0, 8) +
        ' ' + viewportWidth + 'x' + captureHeight);
    if (grew) {
        win.setContentSize(viewportWidth, viewportHeight);
        await waitFor(win, `Math.abs(window.innerHeight - ${viewportHeight}) <= 1`, 30);
    }
}

async function interactions(win) {
    // --- Create dialog: fill the name, submit, and verify the stubbed IPC payload ---
    const opened = await js(win, `(function(){var b=document.getElementById('ad-new-profile'); if(!b) return false; b.click(); return true;})()`);
    if (!opened) { console.log('INTERACTION_NEW_PROFILE_MISSING'); return; }
    if (!await waitFor(win, `(function(){var m=document.getElementById('ad-create-modal'); return !!m && !m.hidden && getComputedStyle(m).display!=='none';})()`, 30)) {
        console.log('INTERACTION_CREATE_MODAL_NOT_VISIBLE');
    } else {
        console.log('INTERACTION_OK create-modal-visible');
    }

    // --- New profile: a pasted host:port:user:pass feed populates all proxy fields.
    // Synthetic values only; the real credential is never used or logged.
    const proxyControls = await js(win, `(function(){var ids=['ad-create-proxy-toggle',` +
        `'ad-create-proxy-paste','ad-create-proxy-test','ad-create-proxy-status',` +
        `'ad-create-proxy-host','ad-create-proxy-port','ad-create-proxy-type',` +
        `'ad-create-proxy-username','ad-create-proxy-password'];` +
        `return ids.every(function(id){return !!document.getElementById(id);});})()`);
    assertQA('newproxy-controls-present', proxyControls === true);

    const beforeClipboard = calls.clipboardRead.length;
    // The 'clipboard-read-text' IPC stub supplies the synthetic feed; no page
    // navigator.clipboard override is needed for the bridge-first path.
    const pasteClicked = await js(win, `(function(){` +
        `var t=document.getElementById('ad-create-proxy-toggle'); if(!t) return false;` +
        `if(!t.checked) t.click();` +
        `var p=document.getElementById('ad-create-proxy-paste'); if(!p || p.disabled) return false;` +
        `p.click(); return true;})()`);
    const pasteReady = await waitFor(win, `(function(){` +
        `var h=document.getElementById('ad-create-proxy-host');` +
        `var p=document.getElementById('ad-create-proxy-port');` +
        `var u=document.getElementById('ad-create-proxy-username');` +
        `var w=document.getElementById('ad-create-proxy-password');` +
        `return !!h && !!p && !!u && !!w && h.value==='198.51.100.10' &&` +
        `String(p.value)==='5803' && u.value==='syntheticUser' && w.value==='syntheticPass';})()`, 30);
    const pasted = await js(win, `(function(){var h=document.getElementById('ad-create-proxy-host');` +
        `var p=document.getElementById('ad-create-proxy-port');` +
        `var t=document.getElementById('ad-create-proxy-type');` +
        `var u=document.getElementById('ad-create-proxy-username');` +
        `var w=document.getElementById('ad-create-proxy-password');` +
        `return {host:h&&h.value,port:p&&p.value,type:t&&t.value,` +
        `user:!!(u&&u.value),pass:!!(w&&w.value)};})()`);
    assertQA('newproxy-paste-fills-all-proxy-fields', pasteClicked === true && pasteReady === true &&
        pasted.host === '198.51.100.10' && String(pasted.port) === '5803' &&
        pasted.user === true && pasted.pass === true,
        'host=' + String(pasted.host) + ' port=' + String(pasted.port) +
        ' credentialsCaptured=' + (pasted.user && pasted.pass));

    assertQA('newproxy-paste-uses-clipboard-bridge',
        calls.clipboardRead.length - beforeClipboard > 0,
        'clipboardReadText calls=' + (calls.clipboardRead.length - beforeClipboard));

    const leaked = await js(win, `(function(){var s=document.getElementById('ad-create-proxy-status');` +
        `var text=String((s&&s.textContent)||'')+' '+(document.body.innerText||'');` +
        `return {creds:/syntheticUser|syntheticPass/.test(text),ip:/203\\.0\\.113\\.7/.test(text)};})()`);
    assertQA('newproxy-status-no-credential-leak', !!leaked && leaked.creds === false,
        leaked && leaked.creds === true ? 'credential token found in status/toast' : 'clean');
    assertQA('newproxy-status-no-exit-ip', !!leaked && leaked.ip === false,
        leaked && leaked.ip === true ? 'exit IP echoed in status/toast' : 'clean');

    const beforeProxyTest = calls.proxyTest.length;
    const testClicked = await js(win, `(function(){var b=document.getElementById('ad-create-proxy-test');` +
        `if(!b || b.disabled) return false; b.click(); return true;})()`);
    const testCalled = await waitCalls(() => calls.proxyTest.length - beforeProxyTest);
    const proxyTestPayload = calls.proxyTest.length
        ? calls.proxyTest[calls.proxyTest.length - 1] : null;
    const payloadKeys = proxyTestPayload && typeof proxyTestPayload === 'object'
        ? Object.keys(proxyTestPayload).sort().join(',') : '';
    assertQA('newproxy-test-payload-includes-credentials',
        testClicked === true && testCalled === true &&
        payloadKeys === 'host,password,port,type,username' &&
        proxyTestPayload.host === '198.51.100.10' &&
        Number(proxyTestPayload.port) === 5803 &&
        proxyTestPayload.username === 'syntheticUser' &&
        proxyTestPayload.password === 'syntheticPass',
        'keys=' + payloadKeys + ' host=' + String(proxyTestPayload && proxyTestPayload.host) +
        ' port=' + String(proxyTestPayload && proxyTestPayload.port));
    const testStatus = await js(win, `(function(){var s=document.getElementById('ad-create-proxy-status');` +
        `var text=String((s&&s.textContent)||'');` +
        `return {text:text,ip:/\\d{1,3}(?:\\.\\d{1,3}){3}/.test(text),` +
        `ok:/^Proxy reachable(?: — HTTP \\d{3})?\\.?$/.test(text)};})()`);
    assertQA('newproxy-test-status-connectivity-only',
        !!testStatus && testStatus.ok === true && testStatus.ip === false,
        testStatus ? testStatus.text : '(no status)');

    const submitted = await js(win, `(function(){var n=document.getElementById('ad-create-name');` +
        `var f=document.getElementById('ad-create-form'); if(!n || !f) return false;` +
        `n.value='QA Import Store';` +
        `f.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})); return true;})()`);
    if (!submitted) console.log('INTERACTION_CREATE_SUBMIT_FAILED');
    const createOk = await waitCalls(() => calls.create.length) &&
        calls.create.some((name) => name === 'QA Import Store');
    assertQA('create-name-QA Import Store', createOk, 'received=' + JSON.stringify(calls.create));
    const createPayload = calls.createPayload.length
        ? calls.createPayload[calls.createPayload.length - 1] : null;
    assertQA('create-payload-real-fields',
        !!createPayload &&
        typeof createPayload.name === 'string' && createPayload.name.trim().length > 0 &&
        ['windows11', 'windows10'].indexOf(createPayload.template) >= 0 &&
        typeof createPayload.locale === 'string' && /^[a-z]{2,3}-[A-Za-z]{2,4}$/.test(createPayload.locale) &&
        typeof createPayload.timezone === 'string' && createPayload.timezone.trim().length > 0,
        createPayload ? 'name=' + String(createPayload.name) + ' template=' + String(createPayload.template) : '(no payload)');
    const cpProxy = createPayload && createPayload.proxy;
    const cpProxyKeys = cpProxy && typeof cpProxy === 'object'
        ? Object.keys(cpProxy).sort().join(',') : '';
    assertQA('newproxy-create-payload-carries-credentials',
        !!cpProxy && cpProxyKeys === 'enabled,host,password,port,type,username' &&
        cpProxy.host === '198.51.100.10' && Number(cpProxy.port) === 5803 &&
        cpProxy.username === 'syntheticUser' && cpProxy.password === 'syntheticPass',
        cpProxy ? 'keys=' + cpProxyKeys + ' host=' + String(cpProxy.host) +
        ' port=' + String(cpProxy.port) : '(no proxy in create payload)');

    // --- Change location must reach the storage-pick stub (confirm is stubbed true) ---
    // Wait for the create action's reload to finish: all controls are disabled while busy.
    await waitFor(win, `(function(){var b=document.getElementById('ad-change-folder'); return !!b && b.disabled !== true;})()`, 40);
    const changed = await js(win, `(function(){var b=document.getElementById('ad-change-folder'); if(!b || b.disabled) return false; b.click(); return true;})()`);
    if (!changed) console.log('INTERACTION_CHANGE_LOCATION_MISSING');
    assertQA('storage-pick-called', await waitCalls(() => calls.storagePick.length));
    await waitFor(win, sentinelExpr(), 40);

    // --- Import profile reuses the same frozen IPC channel with import mode ---
    await waitFor(win, `(function(){var b=document.getElementById('ad-import-profile'); return !!b && b.disabled !== true;})()`, 40);
    const beforeImport = calls.storagePick.length;
    const importClicked = await js(win, `(function(){var b=document.getElementById('ad-import-profile');` +
        `if(!b || b.disabled) return false; b.click(); return true;})()`);
    const importCalled = await waitCalls(() => calls.storagePick.length - beforeImport);
    assertQA('import-profile-called', importClicked === true && importCalled === true &&
        calls.storagePick[calls.storagePick.length - 1] === 'import-profile',
        'clicked=' + importClicked + ' called=' + importCalled +
        ' last=' + String(calls.storagePick[calls.storagePick.length - 1]) +
        ' total=' + calls.storagePick.length);
    await waitFor(win, sentinelExpr(), 40);

    // --- Run opens only https://browserleaks.com/ip, no prompt ---
    const beforeOpen = calls.open.length;
    const openedBrowser = await js(win, `(function(){var b=document.querySelector('[data-ad-action="open"]');` +
        `if(!b || b.disabled) return false; b.click(); return true;})()`);
    const openCalled = await waitCalls(() => calls.open.length - beforeOpen);
    const openPayload = calls.open[calls.open.length - 1];
    const noPrompt = await js(win, `!document.getElementById('ad-open-modal') && !document.getElementById('ad-open-url')`);
    assertQA('run-opens-default-browserleaks-ip', openedBrowser === true && openCalled === true &&
        !!openPayload && openPayload.url === undefined && noPrompt === true,
        openPayload ? JSON.stringify(openPayload) : 'no open payload');

    // --- Cookies button on a running profile must be disabled ---
    const cookieState = await js(win, `(function(){var l=document.getElementById('ad-profile-list'); if(!l) return null;` +
        `var bs=Array.prototype.slice.call(l.querySelectorAll('[data-ad-action="cookies"]'));` +
        `var running=bs.filter(function(b){var c=b.closest('.ad-profile-card');` +
        `return !!(c && (c.querySelector('[data-status="running"]') || c.querySelector('.is-running')));` +
        `});` +
        `return {running:running.length, disabled:running.filter(function(b){return b.disabled===true;}).length};})()`);
    assertQA('running-cookies-disabled', !!cookieState && cookieState.running > 0 &&
        cookieState.disabled === cookieState.running,
        cookieState ? 'running=' + cookieState.running + ' disabled=' + cookieState.disabled : 'no list');

    // A disabled Cookies control must not reach the import/export IPC stubs.
    const beforeCookieIpc = { export: calls.export.length, import: calls.import.length };
    await js(win, `(function(){var l=document.getElementById('ad-profile-list'); if(!l) return true;` +
        `var b=Array.prototype.slice.call(l.querySelectorAll('[data-ad-action="cookies"]'))` +
        `.find(function(x){var c=x.closest('.ad-profile-card');` +
        `return !!(c && (c.querySelector('[data-status="running"]')||c.querySelector('.is-running')));` +
        `}); if(b) b.click(); return true;})()`);
    await sleep(250);
    const modalHidden = await js(win, `(function(){var m=document.getElementById('ad-cookies-modal');` +
        `return !m || m.hidden || m.classList.contains('hidden');})()`);
    assertQA('running-cookie-ipc-blocked',
        calls.export.length === beforeCookieIpc.export &&
        calls.import.length === beforeCookieIpc.import && modalHidden === true,
        'exportDelta=' + (calls.export.length - beforeCookieIpc.export) +
        ' importDelta=' + (calls.import.length - beforeCookieIpc.import) +
        ' modalHidden=' + modalHidden);

    // --- 13-channel contract: no in-app Restore control may be exposed. ---
    const noRestoreControl = await js(win, `(function(){var root=document.getElementById('antidetect-root'); if(!root) return false;` +
        `return !root.querySelector('[data-ad-action="restore"]') && !/\\bRestore\\b/i.test(root.textContent||'');})()`);
    assertQA('no-restore-control', noRestoreControl === true,
        noRestoreControl === true ? 'none' : 'restore control still present');

    // --- Per-profile overflow menu, Edit dialog and full settings payload ---
    const menuOpened = await js(win, `(function(){var l=document.getElementById('ad-profile-list'); if(!l) return false;` +
        `var cards=Array.prototype.slice.call(l.querySelectorAll('.ad-profile-card[data-profile-id]'));` +
        `var card=cards.find(function(c){return c.querySelector('[data-status="closed"]');}) || cards[0];` +
        `if(!card) return false; var b=card.querySelector('[data-ad-action="menu-toggle"]'); if(!b) return false; b.click(); return true;})()`);
    const menuVisible = await waitFor(win, `(function(){var m=document.querySelector('[data-ad-menu]:not([hidden])');` +
        `return !!m && getComputedStyle(m).display!=='none';})()`, 30);
    assertQA('profile-menu-opens', menuOpened === true && menuVisible,
        menuOpened ? 'clicked' : 'no trigger');

    const editClicked = await js(win, `(function(){var m=document.querySelector('[data-ad-menu]:not([hidden])');` +
        `if(!m) return false; var b=m.querySelector('[data-ad-action="edit"]'); if(!b) return false; b.click(); return true;})()`);
    const editVisible = await waitFor(win, `(function(){var m=document.getElementById('ad-edit-modal');` +
        `return !!m && !m.hidden && getComputedStyle(m).display!=='none';})()`, 30);
    assertQA('edit-dialog-opens', editClicked === true && editVisible,
        editClicked ? 'clicked' : 'no edit item');
    assertQA('detail-channel-called', await waitCalls(() => calls.detail.length),
        'detailCalls=' + calls.detail.length);

    const fieldCheck = await js(win, `(function(){var ids=['ad-edit-identity-seed','ad-edit-cpu','ad-edit-ram',` +
        `'ad-edit-gpu','ad-edit-camera-noise','ad-edit-audio-noise','ad-edit-client-rects','ad-edit-webgl-noise',` +
        `'ad-edit-proxy-mode','ad-edit-country','ad-edit-city','ad-edit-timezone','ad-edit-language'];` +
        `return ids.every(function(id){var n=document.getElementById(id); return !!n && n.value!=='';});})()`);
    assertQA('edit-fields-populated', fieldCheck === true);

    const proxyPicked = await js(win, `(function(){var b=document.getElementById('ad-edit-proxy-file');` +
        `if(!b || b.disabled) return false; b.click(); return true;})()`);
    const proxyReady = await waitFor(win, `(function(){var s=document.getElementById('ad-edit-proxy-entries');` +
        `return !!s && s.options.length>1;})()`, 30);
    assertQA('proxy-file-import', proxyPicked === true && proxyReady &&
        await waitCalls(() => calls.proxyFile.length));

    await js(win, `(function(){var s=document.getElementById('ad-edit-proxy-entries');` +
        `if(s){s.value='0'; s.dispatchEvent(new Event('change',{bubbles:true}));} return true;})()`);
    // An empty fonts textarea means "keep the generated font set": the save
    // payload must omit the `fonts` key entirely.
    await js(win, `(function(){var t=document.getElementById('ad-edit-fonts');` +
        `if(t){t.value='';} return true;})()`);
    const saved = await js(win, `(function(){var f=document.getElementById('ad-edit-form');` +
        `var n=document.getElementById('ad-edit-name'); if(!f||!n) return false;` +
        `n.value='EU Research Edited'; f.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})); return true;})()`);
    const updateOk = await waitCalls(() => calls.update.length);
    const updatePayload = calls.updatePayload.length
        ? calls.updatePayload[calls.updatePayload.length - 1] : null;
    assertQA('edit-saves-full-settings', saved === true && updateOk &&
        !!updatePayload &&
        Number.isFinite(Number(updatePayload.identitySeed)) &&
        Number.isFinite(Number(updatePayload.cpuThreads)) &&
        Number.isFinite(Number(updatePayload.ramGb)) &&
        typeof updatePayload.gpuVendor === 'string' &&
        typeof updatePayload.gpuRenderer === 'string' &&
        Number.isFinite(Number(updatePayload.cameraNoiseSeed)) &&
        Number.isFinite(Number(updatePayload.audioNoiseSeed)) &&
        Number.isFinite(Number(updatePayload.clientRectsSeed)) &&
        Number.isFinite(Number(updatePayload.webglNoiseSeed)) &&
        !!updatePayload.proxyFileToken &&
        updatePayload.proxyFileIndex === 0,
        updatePayload ? 'name=' + updatePayload.name + ' gpu=' + updatePayload.gpuVendor : '(no payload)');
    const gpuVendorCompany = String((updatePayload && updatePayload.gpuVendor) || '')
        .match(/^(NVIDIA|AMD|Intel)/);
    const gpuRendererCompany = String((updatePayload && updatePayload.gpuRenderer) || '')
        .match(/^ANGLE \((NVIDIA|AMD|Intel)/);
    assertQA('edit-gpu-vendor-renderer-same-company',
        !!gpuVendorCompany && !!gpuRendererCompany &&
        gpuVendorCompany[1] === gpuRendererCompany[1],
        'vendor=' + String(updatePayload && updatePayload.gpuVendor) +
        ' renderer=' + String(updatePayload && updatePayload.gpuRenderer));
    assertQA('edit-geolocation-null-when-empty',
        !!updatePayload && !!updatePayload.geolocation &&
        updatePayload.geolocation.latitude === null &&
        updatePayload.geolocation.longitude === null,
        updatePayload && updatePayload.geolocation
            ? JSON.stringify(updatePayload.geolocation) : '(no geolocation)');
    assertQA('edit-empty-fonts-key-omitted',
        !!updatePayload && !Object.prototype.hasOwnProperty.call(updatePayload, 'fonts'),
        updatePayload
            ? (Object.keys(updatePayload).filter(function (k) { return /font/i.test(k); }).join(',') ||
                'no fonts key')
            : '(no payload)');
    assertQA('edit-countryMode-manual-in-payload',
        !!updatePayload && updatePayload.countryMode === 'manual',
        updatePayload ? String(updatePayload.countryMode) : '(no payload)');
    await waitFor(win, `!document.getElementById('ad-edit-modal') || document.getElementById('ad-edit-modal').hidden`, 40);

    const cloneMenu = await js(win, `(function(){var l=document.getElementById('ad-profile-list'); if(!l) return false;` +
        `var b=l.querySelector('[data-ad-action="menu-toggle"]'); if(!b) return false; b.click(); return true;})()`);
    const cloneClicked = await js(win, `(function(){var m=document.querySelector('[data-ad-menu]:not([hidden])');` +
        `if(!m) return false; var b=m.querySelector('[data-ad-action="clone"]'); if(!b) return false; b.click(); return true;})()`);
    assertQA('clone-profile-called', cloneMenu === true && cloneClicked === true &&
        await waitCalls(() => calls.clone.length), 'cloneCalls=' + calls.clone.length);
    await waitFor(win, sentinelExpr(), 40);

    // --- Export profile ZIP uses the same frozen storage-pick channel ---
    const beforeExport = calls.storagePick.length;
    const exportMenu = await js(win, `(function(){var l=document.getElementById('ad-profile-list'); if(!l) return false;` +
        `var b=l.querySelector('[data-ad-action="menu-toggle"]'); if(!b) return false; b.click(); return true;})()`);
    const exportClicked = await js(win, `(function(){var m=document.querySelector('[data-ad-menu]:not([hidden])');` +
        `if(!m) return false; var b=m.querySelector('[data-ad-action="export-profile"]'); if(!b) return false; b.click(); return true;})()`);
    const exportCalled = await waitCalls(() => calls.storagePick.length - beforeExport);
    assertQA('export-profile-called', exportMenu === true && exportClicked === true && exportCalled === true &&
        calls.storagePick[calls.storagePick.length - 1] === 'export-profile',
        String(calls.storagePick[calls.storagePick.length - 1]));
    await waitFor(win, sentinelExpr(), 40);

    // --- Cookies modal on a closed profile (IPC is stubbed; no values are logged) ---
    const clicked = await js(win, `(function(){var l=document.getElementById('ad-profile-list'); if(!l) return false;` +
        `var b=Array.prototype.slice.call(l.querySelectorAll('[data-ad-action="cookies"]'))` +
        `.find(function(x){return x.disabled!==true;}); if(!b) return false; b.click(); return true;})()`);
    if (!clicked) { console.log('INTERACTION_COOKIES_BUTTON_MISSING'); return; }
    if (!await waitFor(win, `(function(){var m=document.getElementById('ad-cookies-modal'); return !!m && !m.hidden && getComputedStyle(m).display!=='none';})()`, 30)) {
        console.log('INTERACTION_COOKIES_MODAL_NOT_VISIBLE');
    } else {
        console.log('INTERACTION_OK cookies-modal-visible');
        // Non-destructive: the export IPC channel is stubbed; cookie content is never read or logged.
        await js(win, `(function(){var m=document.getElementById('ad-cookies-modal'); if(!m) return true;` +
            `var b=Array.prototype.slice.call(m.querySelectorAll('button')).find(function(x){return /export/i.test(x.textContent||'')});` +
            `if(b) b.click(); return true;})()`);
        await sleep(300);
    }
    await js(win, `(function(){var m=document.getElementById('ad-cookies-modal'); if(!m) return true;` +
        `var b=m.querySelector('[data-ad-close], .ad-modal-close, button'); if(b) b.click(); return true;})()`);
}

app.whenReady().then(async () => {
    const win = new BrowserWindow({
        width: 1440, height: 1000, show: true,
        webPreferences: {
            preload: path.join(ROOT, 'preload.js'),
            nodeIntegration: false, contextIsolation: true, sandbox: true
        }
    });
    win.webContents.on('console-message', (e, level, msg) => {
        if (level === 3) {
            const text = String(msg).slice(0, 240);
            console.log('CONSOLE_ERROR ' + text);
            if (/antidetect|anti-detect|AntiDetectUI|\bad-/i.test(text)) moduleErrors.push(text);
        }
    });
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'antidetect' });
    await waitFor(win, `!!window.AntiDetectUI || !!document.getElementById('view-antidetect')`, 80);
    await js(win, `(function(){var s=document.createElement('style');s.id='vp-qa-static';` +
        `s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;' +` +
        `'opacity:1!important;visibility:visible!important}';` +
        `document.head.appendChild(s);window.confirm=function(){return true};return true;})()`);

    const viewports = [
        ['desktop', 1440, 1000],
        ['tablet', 768, 1024],
        ['mobile', 375, 812]
    ];
    const viewExists = await js(win, `!!document.getElementById('view-antidetect')`);
    for (const [label, width, height] of viewports) {
        win.setContentSize(width, height);
        if (!await waitFor(win, `Math.abs(window.innerWidth - ${width}) <= 1`, 30)) {
            console.log('RESIZE_WAIT_FAILED ' + label);
        }
        if (PHASE === 'after' || viewExists) {
            await loadView(win);
        } else {
            await loadShell(win, label !== 'desktop');
        }
        await shot(win, `antidetect_${label}`, width, height);
    }
    if (PHASE === 'after' && viewExists && STATE === 'populated') {
        await interactions(win);
        // Key-state evidence: reload first so interaction toasts do not cover
        // the dialogs, then open the menu on a closed profile (Edit is allowed).
        await loadView(win);
        await js(win, `(function(){Array.prototype.slice.call(document.querySelectorAll('[class*=toast]'))` +
            `.forEach(function(n){n.remove();}); return true;})()`);
        const menuShot = await js(win, `(function(){var l=document.getElementById('ad-profile-list'); if(!l) return false;` +
            `var cards=Array.prototype.slice.call(l.querySelectorAll('.ad-profile-card[data-profile-id]'));` +
            `var card=cards.find(function(c){return c.querySelector('[data-status="closed"]');}) || cards[0];` +
            `var b=card && card.querySelector('[data-ad-action="menu-toggle"]'); if(!b) return false; b.click(); return true;})()`);
        if (menuShot && await waitFor(win, `!!document.querySelector('[data-ad-menu]:not([hidden])')`, 30)) {
            await shot(win, 'antidetect_profile-menu', 1440, 1000);
            await js(win, `(function(){var m=document.querySelector('[data-ad-menu]:not([hidden])');` +
                `var b=m && m.querySelector('[data-ad-action="edit"]'); if(b) b.click(); return true;})()`);
            if (!await waitFor(win, `!!document.getElementById('ad-edit-modal') && !document.getElementById('ad-edit-modal').hidden`, 40)) {
                console.log('INTERACTION_EDIT_MODAL_NOT_VISIBLE_FOR_SHOT');
            }
            await shot(win, 'antidetect_edit-modal', 1440, 1000);
            await js(win, `(function(){var m=document.querySelector('#ad-edit-modal .ad-modal');` +
                `if(m){m.scrollTop=m.scrollHeight;} return true;})()`);
            await sleep(150);
            await shot(win, 'antidetect_edit-modal-lower', 1440, 1000);
            await js(win, `(function(){var m=document.getElementById('ad-edit-modal');` +
                `var b=m && m.querySelector('[data-ad-action="close-edit"]'); if(b) b.click(); return true;})()`);
        }
        await js(win, `(function(){var b=document.getElementById('ad-new-profile'); if(b) b.click(); return true;})()`);
        await waitFor(win, `!!document.getElementById('ad-create-modal') && !document.getElementById('ad-create-modal').hidden`, 30);
        await shot(win, 'antidetect_create-modal', 1440, 1000);
        await js(win, `(function(){var m=document.getElementById('ad-create-modal'); if(!m) return true;` +
            `var b=m.querySelector('[data-ad-close], .ad-modal-close, button'); if(b) b.click(); return true;})()`);
        await waitFor(win, `!document.getElementById('ad-create-modal') || document.getElementById('ad-create-modal').hidden`, 30);
        const opened = await js(win, `(function(){var l=document.getElementById('ad-profile-list'); if(!l) return false;` +
            `var b=Array.prototype.slice.call(l.querySelectorAll('[data-ad-action="cookies"]'))` +
            `.find(function(x){return x.disabled!==true;}); if(!b) return false; b.click(); return true;})()`);
        if (opened) {
            await waitFor(win, `!!document.getElementById('ad-cookies-modal') && !document.getElementById('ad-cookies-modal').hidden`, 30);
            await shot(win, 'antidetect_cookies-modal', 1440, 1000);
        }
    }

    console.log('QA VISUAL ' + PHASE + '/' + STATE + ' out=' + DIR);
    app.exit(moduleErrors.length || qaFailures.length ? 1 : 0);
}).catch((e) => {
    console.error(e && e.stack ? e.stack : String(e));
    app.exit(1);
});
