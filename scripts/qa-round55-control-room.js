'use strict';
/**
 * ROUND 55 real-Electron harness for the reference-parity Control Room.
 *
 * Launch (ELECTRON_RUN_AS_NODE must be unset):
 *   env -u ELECTRON_RUN_AS_NODE VARIETY_QA_STATE=populated \
 *     VARIETY_QA_LABEL=round55 VARIETY_QA_DIR=D:/Downloads/Vidpluse/screenshots/after/round55-control-room \
 *     ./node_modules/.bin/electron scripts/qa-round55-control-room.js
 *
 * Real src/app/index.html, real preload, real master-key hook, real engine and
 * real store. Only unrelated startup IPC is stubbed, plus the autopilot action
 * boundary (which calls the real engine and forwards its real stage events to
 * the renderer). State, jobs and userData are isolated in a temp directory.
 *
 * No silent fallbacks: every missed gesture or unavailable assertion is
 * recorded in evidence.gestures.fallbacks and fails the harness.
 */
if (process.env.ELECTRON_RUN_AS_NODE) {
    console.error('FAIL harness requires real Electron: unset ELECTRON_RUN_AS_NODE first.');
    process.exit(1);
}
const { app, BrowserWindow, ipcMain } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r55-control-room-'));
const SETTINGS = path.join(TMP, 'settings');
const JOBS = path.join(TMP, 'jobs');
const USERDATA = path.join(TMP, 'userdata');
const OUT = process.env.VARIETY_QA_DIR || path.join(ROOT, 'screenshots', 'after', 'round55-control-room');
const LABEL = process.env.VARIETY_QA_LABEL || 'round55';
const STATE = process.env.VARIETY_QA_STATE || 'populated';
[SETTINGS, JOBS, USERDATA, OUT].forEach((dir) => fs.mkdirSync(dir, { recursive: true }));
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setName('vidpulse-ai-studio');
app.setPath('userData', USERDATA);
const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const TABS = ['research', 'transcripts', 'niche', 'template', 'ideas', 'metadata',
    'thumbnails', 'channels', 'jobs', 'publishing', 'history', 'daily', 'settings'];
const TAB_HEADINGS = {
    research: 'Research', transcripts: 'Transcripts', niche: 'Niche choice',
    template: 'Script template', ideas: 'Video ideas', metadata: 'Metadata',
    thumbnails: 'Thumbnail Template', channels: 'Channel creation', jobs: 'Jobs',
    publishing: 'Publishing', history: 'Run history', daily: 'Daily history',
    settings: 'Settings'
};
const STAGES = ['research', 'transcripts', 'script_template', 'video_ideas', 'metadata',
    'thumbnail_template', 'channel_creation', 'saved'];
const WIDTHS = [1440, 768, 375];
const CHANNEL_URL = 'https://www.youtube.com/@afterthecrown-j6q';
// Bridge events are paced so a running frame can be photographed; this is
// deterministic capture pacing, not a substitute for a missing gesture.
const PACING_MS = Math.max(60, Number(process.env.VARIETY_R55_PACING_MS || 400));
const MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// A previous failed run must never leave stale PNGs that a later pass can
// mistake for fresh proof. This only removes harness-owned screenshots in the
// isolated evidence directory; evidence.json is rewritten at the end.
let clearStalePngs = 0;
for (const file of fs.readdirSync(OUT)) {
    if (!file.endsWith('.png')) continue;
    try { fs.unlinkSync(path.join(OUT, file)); clearStalePngs++; } catch (_) { /* locked file */ }
}

let mainWin = null;
let activeActionId = null;
let eventQueue = Promise.resolve();
let pendingEvents = 0;
let stageCaptureGate = null;
let gatedStageEventsSent = 0;
function newGate() {
    let release = null;
    const promise = new Promise((resolve) => { release = resolve; });
    return { promise, release: () => { if (release) { const r = release; release = null; r(); } } };
}
const qaActions = [];
const qaStageEvents = [];
const qaFallbacks = [];

function noteFallback(label) {
    qaFallbacks.push(label);
    return false;
}
function newActionId(action) {
    return 'ap-' + String(action || 'action').replace(/[^a-zA-Z0-9_-]/g, '') + '-' +
        crypto.randomBytes(8).toString('hex');
}
function safePayload(payload) {
    const out = {};
    Object.keys(payload || {}).forEach((k) => {
        if (/(key|cookie|token|secret|password|credential)/i.test(k)) return;
        const v = payload[k];
        out[k] = (v === null || typeof v === 'object') ? (v === null ? null : '[object]') :
            String(v).slice(0, 200);
    });
    return out;
}
function normalizeStage(data) {
    if (data && typeof data === 'object' && data.type === 'stage' &&
        data.payload && typeof data.payload === 'object') {
        return Object.assign({}, data.payload, { type: 'stage' });
    }
    return Object.assign({}, (data && typeof data === 'object') ? data : {}, { type: 'stage' });
}

const engine = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'));
const jobQueue = require(path.join(ROOT, 'src', 'engine', 'jobQueue.js'));
const videoSettings = require(path.join(ROOT, 'src', 'engine', 'videoSettings.js'));
jobQueue.init(JOBS);
engine.setJobQueue({
    enqueue(payload) {
        return jobQueue.enqueue(videoSettings.withDefaults(payload, videoSettings.load()));
    }
});
// Real engine stage events are forwarded to the real preload subscription.
// Non-stage events keep their existing wrapped shape.
engine.setEmitter((type, data) => {
    let ev = null;
    if (type === 'stage') ev = normalizeStage(data);
    else if (data && typeof data === 'object' && data.type === 'stage') ev = normalizeStage(data);
    if (!ev) return;
    if (!ev.actionId) ev.actionId = activeActionId;
    qaStageEvents.push(ev);
    pendingEvents++;
    eventQueue = eventQueue.then(async () => {
        await sleep(PACING_MS);
        // Let the first engine stage event paint, then hold later events until
        // the running tracker frame has actually been written to disk. This
        // is deterministic capture pacing, not a fabricated stage result.
        const gate = stageCaptureGate;
        if (gate && gatedStageEventsSent > 0) await gate.promise;
        gatedStageEventsSent++;
        if (mainWin && !mainWin.isDestroyed()) {
            try { mainWin.webContents.send('autopilot-event', ev); } catch (_) { /* closed */ }
        }
    }).then(() => { pendingEvents--; });
});

// Unrelated startup IPC only. Never accept or retain a raw key here.
const stubs = {
    'get-license': async () => null, 'get-auth': async () => null, 'save-auth': async () => true,
    'clear-auth': async () => true, 'save-license': async () => true, 'clear-license': async () => true,
    'get-device-id': async () => 'qa-r55', 'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}), 'local-offline-session': async () => mk.offlineSession('qa-r55'),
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
    'yt-data-key-status': async () => ({ ok: true, configured: false, masked: '' }),
    'yt-data-key-save': async () => ({ ok: true, configured: false, masked: '' }),
    'yt-data-key-test': async () => ({ ok: true, status: 'missing' }),
    'yt-data-channel-lookup': async () => ({ ok: false, code: 'no-key' }),
    'jobs-enqueue': async () => ({ ok: true, id: 'qa-r55-job', jobId: 'qa-r55-job' }),
    'autopilot-state': async () => ({ ok: true, state: engine.getState() }),
};
// The one boundary stub: real engine dispatch + observable IPC record.
stubs['autopilot-action'] = async (event, action, payload) => {
    const input = payload || {};
    const actionId = input.actionId || newActionId(action);
    activeActionId = actionId;
    const record = { action: String(action || ''), actionId: String(actionId || ''),
        payload: safePayload(input), at: new Date().toISOString(), finished: false, result: null };
    qaActions.push(record);
    let res = null;
    try {
        res = await engine.dispatch(action, Object.assign({}, input, { actionId }));
    } catch (e) {
        res = { ok: false, code: 'dispatch-threw', message: String(e && e.message || e) };
    }
    record.result = { ok: !!(res && res.ok), code: res && res.code || null };
    record.finished = true;
    record.finishedAt = new Date().toISOString();
    if (mainWin && !mainWin.isDestroyed()) {
        const cid = (res && res.channel && res.channel.id) || (res && res.id) || '';
        mainWin.webContents.executeJavaScript(
            '(function(){window.__r55=window.__r55||{};window.__r55.done=true;' +
            'window.__r55.ok=' + (record.result.ok ? 'true' : 'false') + ';' +
            'window.__r55.channelId=' + JSON.stringify(String(cid)) + ';' +
            'window.__r55.action=' + JSON.stringify(record.action) + ';return true;})()'
        ).catch(() => { /* renderer may be navigating */ });
    }
    // In production the bridge emits progress while the awaited action is
    // still in flight. Hold this boundary until paced events are delivered so
    // the harness photographs a real running tracker, not a post-result replay.
    await eventQueue;
    return res;
};
Object.entries(stubs).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
    if (ok) {
        pass++;
        console.log('PASS ' + name + (detail ? ' - ' + detail : ''));
    } else {
        fail++;
        console.log('FAIL ' + name + (detail ? ' - ' + detail : ''));
    }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function js(win, code) { return win.webContents.executeJavaScript(code, true); }
async function click(win, selector) {
    return js(win, '(function(){var e=document.querySelector(' + JSON.stringify(selector) +
        ');if(!e)return false;e.click();return true;})()');
}
async function waitFor(win, expression, tries) {
    const n = tries || 80;
    for (let i = 0; i < n; i++) {
        try { if (await js(win, expression)) return true; } catch (_) { /* mid-render */ }
        await sleep(120);
    }
    return false;
}
async function captureFresh(win, region) {
    // Electron capturePage() can reuse a stale compositor frame. CDP's
    // Page.captureScreenshot with fromSurface forces the live surface; fall
    // back to capturePage only if the debugger is unavailable.
    try {
        const dbg = win.webContents.debugger;
        if (!dbg.isAttached()) dbg.attach('1.3');
        const params = { format: 'png', fromSurface: true, captureBeyondViewport: false };
        if (region) params.clip = Object.assign({}, region, { scale: 1 });
        const out = await dbg.sendCommand('Page.captureScreenshot', params);
        if (out && out.data) return Buffer.from(out.data, 'base64');
    } catch (_) { /* fall through to Electron capture */ }
    return (await win.webContents.capturePage(region)).toPNG();
}
async function panelInfo(win) {
    const raw = await js(win, '(function(){' +
        'var root=document.getElementById("ap2-root")||document;' +
        'var tab=root.querySelector(\'[data-ap2-tab][aria-selected="true"]\');' +
        'var key=tab?tab.getAttribute("data-ap2-tab"):"";' +
        'var p=key?root.querySelector(\'[data-ap2-panel="\'+key+\'"]\'):null;' +
        'if(!p){var all=Array.from(root.querySelectorAll("[data-ap2-panel]"));' +
        'p=all.filter(function(x){return !x.hidden&&getComputedStyle(x).display!=="none";})[0]||null;' +
        'key=p?p.getAttribute("data-ap2-panel"):"";}' +
        'var h=p?(p.querySelector(".ap2-card-head .ap2-card-title")||p.querySelector("h2,h3")):null;' +
        'var tr=p?p.querySelector(".ar-tracker"):null;' +
        'return JSON.stringify({key:key,heading:h?((h.textContent||"").replace(/\\s+/g," ")).trim():"",' +
        'textLen:p?((p.innerText||"").length):0,trackerVisible:!!tr&&tr.offsetParent!==null});})()');
    try { return JSON.parse(raw || '{}'); } catch (_) { return {}; }
}
async function trackerRect(win) {
    const raw = await js(win, '(function(){' +
        'var root=document.getElementById("ap2-root")||document;' +
        'var all=Array.from(root.querySelectorAll(".ar-tracker"));' +
        'var tr=all.filter(function(t){return t.offsetParent!==null;})[0]||all[0];' +
        'if(!tr)return "{}";try{tr.scrollIntoView({block:"center"});}catch(_){}' +
        'var r=tr.getBoundingClientRect();' +
        'return JSON.stringify({x:r.x,y:r.y,width:r.width,height:r.height});})()');
    try { return JSON.parse(raw || '{}'); } catch (_) { return {}; }
}
async function shot(win, name, timings, options) {
    const opts = options || {};
    // capturePage() occasionally returns a transient empty frame while the
    // renderer is repainting. Retry before failing the evidence bundle.
    for (let attempt = 1; attempt <= 3; attempt++) {
        await sleep(opts.settleMs === undefined ? 120 : opts.settleMs);
        // Give the renderer a paint turn. requestAnimationFrame can stall on
        // an occluded window, so use a short macrotask instead of an indefinite
        // promise; the panel/hash gates below still detect stale pixels.
        await js(win, '(function(){return new Promise(function(r){' +
            'setTimeout(function(){r(true);}, 20);});})()');
        const before = opts.expectPanel ? await panelInfo(win) : null;
        if (opts.expectPanel) {
            check('tab-' + opts.expectPanel.key + '-' + opts.expectPanel.width +
                '-panel-matches-tab',
                !!before && before.key === opts.expectPanel.key &&
                String(before.heading).indexOf(opts.expectPanel.heading) >= 0,
                JSON.stringify(before));
        }
        const region = opts.rect ? {
            x: Math.max(0, Math.round(opts.rect.x)),
            y: Math.max(0, Math.round(opts.rect.y)),
            width: Math.max(1, Math.round(opts.rect.width)),
            height: Math.max(1, Math.round(opts.rect.height))
        } : undefined;
        const png = await captureFresh(win, region);
        const valid = png.length > 24 && png.subarray(0, MAGIC.length).equals(MAGIC);
        if (valid) {
            check('png-magic-' + name, true, png.length + ' bytes');
            const sha256 = crypto.createHash('sha256').update(png).digest('hex');
            const file = path.join(OUT, name + '.png');
            fs.writeFileSync(file, png);
            timings.screenshots.push({ name, file, at: new Date().toISOString(), bytes: png.length,
                width: png.readUInt32BE(16), height: png.readUInt32BE(20), sha256, panel: before });
            if (opts.expectTrackerRunning) {
                const after = await readTracker(win);
                check('running-shot-shows-tracker',
                    opts.expectTrackerRunning(before, after),
                    JSON.stringify({ panel: before, tracker: {
                        state: after.state, active: after.active, visible: after.visible,
                        done: after.done, count: after.count
                    } }));
            }
            console.log('SHOT ' + name + ' (' + png.length + ' bytes)');
            return { file, sha256, panel: before };
        }
        if (attempt === 3) {
            check('png-magic-' + name, false, 'invalid PNG signature after 3 attempts');
            return null;
        }
    }
    return null;
}
function stateChannels() {
    return (engine.getState().channels || []).filter((c) => !c.deletedAt);
}
function findPersistedChannel(id) {
    try {
        const disk = JSON.parse(fs.readFileSync(path.join(SETTINGS, 'autopilot-state.json'), 'utf8'));
        return ((disk && disk.channels) || []).find((c) => c.id === id) || null;
    } catch (_) { return null; }
}
async function seed() {
    if (STATE !== 'populated') return;
    const demos = [
        { source: 'https://www.youtube.com/@NorthstarStudio', transcriptLimit: 4, videosToStudy: 30,
            voiceMode: 'automatic', voiceGender: 'woman', visualMode: 'flow_vids_yt', testMode: true, avatar: true },
        { source: 'https://www.youtube.com/@CuriousCoder', transcriptLimit: 2, videosToStudy: 20,
            voiceMode: 'manual', voiceGender: 'man', visualMode: 'inherit', testMode: false, avatar: false },
        { source: 'https://www.youtube.com/@QuietGeometry', transcriptLimit: 6, videosToStudy: 45,
            voiceMode: 'automatic', voiceGender: 'woman', visualMode: 'youtube_clips', testMode: false, avatar: true }
    ];
    for (const p of demos) {
        try { await engine.dispatch('variety-add', Object.assign({ uniqueVoice: false }, p)); }
        catch (e) { noteFallback('seed-variety-add'); }
    }
    const ch = stateChannels()[0];
    if (!ch) { noteFallback('seed-channel'); return; }
    try {
        await engine.dispatch('channels-research', { id: ch.id });
        const fresh = stateChannels().find((c) => c.id === ch.id) || ch;
        const ids = (fresh.transcripts || []).slice(0, 3).map((t) => String(t.id));
        if (ids.length) await engine.dispatch('transcripts-select', { id: ch.id, transcriptIds: ids, use: true });
        await engine.dispatch('angles-suggest', { id: ch.id, kind: 'micro', count: 6 });
        const angles = stateChannels().find((c) => c.id === ch.id).angles || [];
        if (angles.length) await engine.dispatch('niche-pick', { id: ch.id, angleId: angles[0].id, createChild: false });
        await engine.dispatch('ideas-generate', { id: ch.id, count: 6 });
        await engine.dispatch('run-start', { channelIds: [ch.id] });
    } catch (e) { noteFallback('seed-artifacts'); }
}

async function showAutopilot(win) {
    for (let i = 0; i < 25; i++) {
        await js(win, '(function(){window.showView && window.showView("autopilot");return true;})()');
        await sleep(100);
        const ok = await js(win, '(function(){var a=document.getElementById("view-autopilot");' +
            'return !!a && window.getComputedStyle(a).display !== "none";})()');
        if (ok) return true;
    }
    return false;
}
async function activateTab(win, key) {
    let last = null;
    for (let i = 0; i < 30; i++) {
        const clicked = await click(win, '[data-ap2-tab="' + key + '"]');
        if (!clicked) noteFallback('tab-click-' + key);
        await sleep(120);
        last = await js(win, '(function(){' +
            'var t=document.querySelector(' + JSON.stringify('[data-ap2-tab="' + key + '"]') + ');' +
            'var p=document.querySelector(' + JSON.stringify('[data-ap2-panel="' + key + '"]') + ')' +
            '||document.getElementById(' + JSON.stringify('ap2-body-' + key) + ');' +
            'var actives=document.querySelectorAll(' +
            JSON.stringify('[data-ap2-tab].active,[data-ap2-tab][aria-selected="true"]') + ');' +
            'var active=!!t&&(t.classList.contains("active")||t.getAttribute("aria-selected")==="true");' +
            'var visible=!!p&&getComputedStyle(p).display!=="none"&&!p.hidden;' +
            'return JSON.stringify({active:active,visible:visible,activeCount:actives.length});})()');
        let s = {};
        try { s = JSON.parse(last || '{}'); } catch (_) { /* handled below */ }
        const panel = await panelInfo(win);
        s.key = panel.key;
        s.heading = panel.heading;
        if (s.active && s.visible && s.activeCount === 1 &&
            panel.key === key && String(panel.heading).indexOf(TAB_HEADINGS[key]) >= 0) return s;
    }
    return { active: false, visible: false, activeCount: -1, raw: last };
}
async function readTracker(win) {
    const raw = await js(win, '(function(){' +
        'var root=document.getElementById("ap2-root")||document;' +
        'var all=Array.from(root.querySelectorAll(".ar-tracker"));' +
        'var tr=all.filter(function(t){return t.offsetParent!==null;})[0]||all[0];' +
        'var track=tr?tr.querySelector(".ar-track"):null;' +
        'var bar=tr?tr.querySelector(".ar-bar > i"):null;' +
        'var msg=tr?tr.querySelector(".ar-progress-msg"):null;' +
        'var items=track?Array.from(track.querySelectorAll("li")):[];' +
        'var active=-1,activeCount=0,done=0,pending=0;items.forEach(function(li,i){' +
        'var c=li.className||"";if(/is-active/.test(c)){active=i;activeCount++;}' +
        'if(/is-done/.test(c))done++;if(/is-pending|is-waiting/.test(c))pending++;});' +
        'var w=bar?parseFloat(getComputedStyle(bar).width):0;' +
        'var pw=bar&&bar.parentElement?bar.parentElement.getBoundingClientRect().width:0;' +
        'var spin=tr?(tr.querySelector(".ar-track li.is-active .ar-step-num")||' +
        'tr.querySelector(".ar-bar > i")):null;' +
        'var anim=spin?getComputedStyle(spin,"::after").animationName:"";' +
        'return JSON.stringify({present:!!track,visible:!!tr&&tr.offsetParent!==null,' +
        'state:tr?tr.getAttribute("data-state"):"",' +
        'count:items.length,active:active,activeCount:activeCount,done:done,pending:pending,width:w,barParent:pw,' +
        'msg:msg?(msg.textContent||"").trim().slice(0,120):"",anim:anim});})()');
    try { return JSON.parse(raw || '{}'); } catch (_) { return {}; }
}
async function setSource(win) {
    const candidates = ['#ap2-home-source', '[data-ap2-id="source"]', '#ar-channel-source'];
    for (const selector of candidates) {
        const set = await js(win, '(function(){var e=document.querySelector(' + JSON.stringify(selector) +
            ');if(!e)return false;e.value=' + JSON.stringify(CHANNEL_URL) +
            ';e.dispatchEvent(new Event("input",{bubbles:true}));' +
            'e.dispatchEvent(new Event("change",{bubbles:true}));return true;})()');
        if (set) {
            const readBack = await js(win, '(function(){var e=document.querySelector(' +
                JSON.stringify(selector) + ');return e?e.value:"";})()');
            return { selector, set, readBack };
        }
    }
    return { selector: null, set: false, readBack: '' };
}
async function waitActionFinished(index, timeoutMs) {
    const deadline = Date.now() + (timeoutMs || 30000);
    while (Date.now() < deadline) {
        const r = qaActions[index];
        if (r && r.finished) return r;
        await sleep(40);
    }
    return null;
}
async function setReducedMotion(win, on) {
    const dbg = win.webContents.debugger;
    if (!dbg.isAttached()) dbg.attach('1.3');
    await dbg.sendCommand('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: on ? 'reduce' : 'no-preference' }]
    });
}
async function injectAnimationOff(win) {
    return js(win, '(function(){var s=document.createElement("style");s.id="qa-r55-no-animation";' +
        's.textContent="*,*::before,*::after{animation:none!important;transition:none!important;' +
        'opacity:1!important;visibility:visible!important}";document.head.appendChild(s);' +
        'return true;})()');
}
async function panelActionButtons(win, key) {
    const raw = await js(win, '(function(){' +
        'var p=document.querySelector(' + JSON.stringify('[data-ap2-panel="' + key + '"]') + ')' +
        '||document.getElementById(' + JSON.stringify('ap2-body-' + key) + ');' +
        'if(!p)return "[]";var out=[];' +
        'Array.from(p.querySelectorAll("button[data-ap2-action],button[data-ap2]")).forEach(function(b){' +
        'var a=b.getAttribute("data-ap2-action")||b.getAttribute("data-ap2")||"";' +
        'var attr=b.hasAttribute("data-ap2-action")?"data-ap2-action":"data-ap2";' +
        'out.push({action:a,disabled:!!b.disabled,' +
        'selector:"["+attr+"="+JSON.stringify(a)+"]",' +
        'text:(b.textContent||"").trim().slice(0,80)});});return JSON.stringify(out);})()');
    try { return JSON.parse(raw || '[]'); } catch (_) { return []; }
}

app.whenReady().then(async () => {
    const timings = { startedAt: new Date().toISOString(), steps: [], screenshots: [],
        eventPacingMs: PACING_MS, state: STATE, label: LABEL };
    const consoleMessages = [];
    const step = (name) => timings.steps.push({ name, at: new Date().toISOString() });
    const win = new BrowserWindow({ width: 1440, height: 1000, show: true, webPreferences: {
        preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true,
        sandbox: true
    } });
    mainWin = win;
    win.webContents.on('console-message', (event, level, msg) =>
        consoleMessages.push({ level, message: String(msg) }));
    let result = null;
    let channel = null;
    let channelId = null;
    let persisted = null;
    let sourceInfo = { selector: null, set: false, readBack: '' };
    let trackerFrames = [];
    let runningShotName = null;
    let finalShotName = null;
    let reducedMotion = { attempted: false, emulationAvailable: false, runningFrame: false,
        spinningDisabled: false };
    const tabResults = [];
    const actionResults = [];
    try {
        await seed();
        await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'antigravity' });
        await sleep(400);
        check('autopilot-view-visible', await showAutopilot(win));
        step('real-app-booted');

        // --- Analyze / tracker capture ----------------------------------
        // The live tracker lives in the home Analyze view, not in the legacy
        // research panel; show that view so the running frame is truly visible.
        await js(win, '(function(){var r=document.getElementById("ap2-root");' +
            'if(r)r.classList.remove("show-legacy");' +
            'var t=document.querySelector(\'[data-ap2-tab="home"]\');' +
            'if(t)t.click();return true;})()');
        await sleep(200);
        const analyzeTabClicked = await click(win,
            '[data-ap2-action="home-tab"][data-key="analyze"]');
        await sleep(180);
        const trackerVisibleAtStart = await js(win, '(function(){var t=document.querySelector(' +
            '"[data-ar-tracker=\\"1\\"]");return !!t && t.offsetParent!==null;})()');
        check('analyze-home-view-ready', analyzeTabClicked === true &&
            trackerVisibleAtStart === true,
            JSON.stringify({ clicked: analyzeTabClicked, trackerVisible: trackerVisibleAtStart }));
        sourceInfo = await setSource(win);
        check('channel-source-set-via-real-input', sourceInfo.set &&
            sourceInfo.readBack === CHANNEL_URL, sourceInfo.selector || 'no-input');
        if (!sourceInfo.set) noteFallback('channel-source-input');

        const beforeActions = qaActions.length;
        const beforeChannels = stateChannels().length;
        // No animation-off CSS here: tracker motion must be real.
        await js(win, '(function(){window.__r55={done:false,ok:false};return true;})()');
        pendingEvents = 0;
        gatedStageEventsSent = 0;
        stageCaptureGate = newGate();
        // Safety valve: if no running frame is observed, do not hang the run.
        const gateTimeout = setTimeout(() => {
            if (stageCaptureGate) stageCaptureGate.release();
        }, 20000);
        if (typeof gateTimeout.unref === 'function') gateTimeout.unref();
        const analyzeClicked = await click(win, '[data-ap2-action="home-analyze"]');
        check('analyze-button-clicked', analyzeClicked === true);
        if (!analyzeClicked) noteFallback('analyze-button');
        function isRunningFrame(frame) {
            return !!frame && frame.present && frame.active >= 0 && frame.done < 8 &&
                frame.state !== 'done' && frame.state !== 'failed';
        }
        async function observeFrame(captureRunning) {
            const frame = await readTracker(win);
            trackerFrames.push(frame);
            if (captureRunning && !runningShotName && isRunningFrame(frame)) {
                runningShotName = 'tracker-running-1440';
                const rect = await trackerRect(win);
                const hasRect = rect.width > 80 && rect.height > 80;
                check('running-shot-tracker-region-measured', hasRect,
                    JSON.stringify(rect));
                await shot(win, runningShotName, timings, {
                    settleMs: 0,
                    rect: hasRect ? rect : null,
                    expectTrackerRunning: function (before, after) {
                        return isRunningFrame(after);
                    }
                });
                if (stageCaptureGate) stageCaptureGate.release();
            }
            return frame;
        }
        const deadline = Date.now() + 30000;
        while (Date.now() < deadline) {
            await observeFrame(true);
            const record = qaActions[beforeActions];
            if (record && record.finished && pendingEvents === 0) break;
            await sleep(25);
        }
        const actionRecord = await waitActionFinished(beforeActions, 5000);
        check('analyze-action-finished', !!actionRecord);
        await eventQueue;
        let finalFrame = await observeFrame(true);
        const settleDeadline = Date.now() + 4000;
        while (Date.now() < settleDeadline && !(finalFrame.done >= 8 && finalFrame.active === -1)) {
            await sleep(25);
            finalFrame = await observeFrame(true);
        }
        finalShotName = 'tracker-done-1440';
        await shot(win, finalShotName, timings);
        step('tracker-frames-captured');

        const runningFrames = trackerFrames.filter((f) => f.present && f.active >= 0);
        check('tracker-rendered-eight-stages', trackerFrames.some((f) => f.present && f.count === 8),
            'max-count=' + Math.max.apply(null, trackerFrames.map((f) => f.count || 0)));
        check('tracker-running-frame-observed', runningFrames.length > 0,
            'running-frames=' + runningFrames.length);
        const widths = trackerFrames.filter((f) => f.present && f.width > 0).map((f) => f.width);
        const distinctWidths = Array.from(new Set(widths.map((w) => Math.round(w))));
        const stageStates = Array.from(new Set(trackerFrames
            .filter((f) => f.present).map((f) => f.active + ':' + f.done)));
        check('tracker-stage-motion-observed', stageStates.length >= 2,
            'states=' + JSON.stringify(stageStates.slice(0, 8)) +
            ' widths=' + JSON.stringify(distinctWidths.slice(0, 8)));
        check('tracker-single-active-row', trackerFrames.filter((f) => f.present && f.active >= 0)
            .every((f) => f.activeCount === 1),
            JSON.stringify(trackerFrames.map((f) => f.activeCount).slice(0, 8)));
        const doneFrame = trackerFrames.find((f, i) => f.present && f.state === 'done' &&
            i > 0 && trackerFrames.slice(0, i).some((p) => p.active >= 0 || p.state === 'running'));
        check('tracker-reached-done-state', !!doneFrame || (finalFrame.present && finalFrame.done >= 8),
            JSON.stringify({ doneFrame: doneFrame && { state: doneFrame.state, done: doneFrame.done,
                active: doneFrame.active }, final: { state: finalFrame.state, done: finalFrame.done,
                active: finalFrame.active } }));
        const runningShotIndex = timings.screenshots.findIndex((s) => s.name === runningShotName);
        const finalShotIndex = timings.screenshots.findIndex((s) => s.name === finalShotName);
        check('running-frame-shot-before-final', runningShotIndex >= 0 &&
            finalShotIndex > runningShotIndex,
            'running=' + runningShotIndex + ' final=' + finalShotIndex);
        const runningShot = timings.screenshots[runningShotIndex] || null;
        const finalShot = timings.screenshots[finalShotIndex] || null;
        check('running-and-done-screenshots-distinct', !!runningShot && !!finalShot &&
            !!runningShot.sha256 && runningShot.sha256 !== finalShot.sha256,
            JSON.stringify({ running: runningShot && runningShot.sha256,
                done: finalShot && finalShot.sha256 }));
        const runningAnimations = trackerFrames.filter(isRunningFrame)
            .map((f) => f.anim).filter((a) => !!a && a !== 'none');
        check('animation-active-during-tracker-capture', runningAnimations.length > 0,
            'anim=' + JSON.stringify(runningAnimations.slice(0, 4)));

        const newActions = qaActions.slice(beforeActions);
        const researchCalls = newActions.filter((a) => a.action === 'channel-research-start');
        check('one-action-per-analyze-click', researchCalls.length === 1,
            JSON.stringify(newActions.map((a) => a.action)));
        check('action-source-from-real-input', !!researchCalls[0] &&
            researchCalls[0].payload.source === sourceInfo.readBack,
            researchCalls[0] ? String(researchCalls[0].payload.source) : 'no-record');
        check('one-channel-per-analyze-click', stateChannels().length === beforeChannels + 1,
            beforeChannels + ' -> ' + stateChannels().length);
        check('stage-events-observed', qaStageEvents.length >= 2,
            'events=' + qaStageEvents.length);
        const analyzeStageEvents = qaStageEvents.slice();
        const observedIds = Array.from(new Set(analyzeStageEvents.map((e) => e.actionId)));
        const expectedActionId = newActions[0] && newActions[0].actionId || null;
        check('first-analyze-stage-events-share-action-id', analyzeStageEvents.length > 0 &&
            observedIds.length === 1 && !!observedIds[0] &&
            !!expectedActionId && observedIds[0] === expectedActionId,
            JSON.stringify({ observed: observedIds, expected: expectedActionId }));
        const stagesSeen = Array.from(new Set(qaStageEvents.map((e) => e.stage)));
        check('stage-events-use-canonical-keys', stagesSeen.length > 0 &&
            stagesSeen.every((s) => STAGES.indexOf(s) >= 0), JSON.stringify(stagesSeen));
        check('stage-events-have-required-shape', qaStageEvents.length > 0 &&
            qaStageEvents.every((e) => e.type === 'stage' && !!e.label &&
                typeof e.completed === 'number' && typeof e.total === 'number' &&
                !!e.at && Object.prototype.hasOwnProperty.call(e, 'error')),
            JSON.stringify(qaStageEvents[0] || {}));
        try { result = await js(win, 'JSON.stringify(window.__r55||null)'); } catch (_) { result = null; }
        step('duplicate-dispatch-guard-verified');

        // --- Reduced motion: separate assertion AFTER motion was proven ---
        reducedMotion.attempted = true;
        try {
            await setReducedMotion(win, true);
            reducedMotion.emulationAvailable = true;
            await click(win, '[data-ap2-action="home-tab"][data-key="analyze"]');
            await sleep(120);
            await js(win, '(function(){window.__r55={done:false,ok:false};return true;})()');
            const beforeReduced = qaActions.length;
            const reducedClicked = await click(win, '[data-ap2-action="home-analyze"]');
            if (!reducedClicked) noteFallback('reduced-motion-analyze-button');
            const reducedDeadline = Date.now() + 30000;
            let reducedFrames = [];
            while (Date.now() < reducedDeadline) {
                const f = await readTracker(win);
                reducedFrames.push(f);
                if (f.present && f.state === 'running' && f.done < 8 &&
                    (f.active >= 0 || f.done > 0 ||
                        String(f.msg || '').indexOf('Starting Autopilot') < 0)) {
                    reducedMotion.runningFrame = true;
                    if (f.anim === 'none' || f.anim === '') reducedMotion.spinningDisabled = true;
                    break;
                }
                const r = qaActions[beforeReduced];
                if (r && r.finished && reducedFrames.length > 3) break;
                await sleep(25);
            }
            reducedMotion.frames = reducedFrames.slice(0, 12);
            await waitActionFinished(beforeReduced, 5000);
            await setReducedMotion(win, false);
        } catch (e) {
            reducedMotion.error = String(e && e.message || e);
        }
        check('reduced-motion-emulation-available', reducedMotion.emulationAvailable,
            reducedMotion.error || '');
        check('reduced-motion-keeps-status-changes', reducedMotion.runningFrame,
            JSON.stringify(reducedMotion));
        check('reduced-motion-removes-spin', reducedMotion.spinningDisabled,
            JSON.stringify(reducedMotion));
        step('reduced-motion-asserted');

        // Animation-off is allowed only after motion has been proven.
        await injectAnimationOff(win);

        // --- All 13 tabs at all three widths ------------------------------
        for (const width of WIDTHS) {
            await win.setBounds({ width, height: 1000 });
            await sleep(220);
            for (const key of TABS) {
                const state = await activateTab(win, key);
                const ok = state.active === true && state.visible === true &&
                    state.activeCount === 1;
                check('tab-' + key + '-' + width + '-active', ok, JSON.stringify(state));
                const noOverflow = await js(win,
                    'document.body.scrollWidth <= document.body.clientWidth + 2');
                check('tab-' + key + '-' + width + '-no-overflow', noOverflow === true);
                const unavailable = await js(win,
                    '/not available in this build|unavailable in this build/i.test(document.body.innerText||"")');
                check('tab-' + key + '-' + width + '-no-unavailable-copy', unavailable === false);
                await shot(win, 'tab-' + key + '-' + width, timings, {
                    expectPanel: { key, heading: TAB_HEADINGS[key], width }
                });
                if (width === 1440) {
                    tabResults.push({ key, active: ok, overflow: noOverflow !== true,
                        unavailableCopy: unavailable === true });
                }
            }
        }
        const tabScreenshotIntegrity = {};
        for (const width of WIDTHS) {
            const rows = timings.screenshots.filter((s) =>
                s.name.indexOf('tab-') === 0 && s.name.endsWith('-' + width));
            const hashes = rows.map((s) => s.sha256 || '').filter(Boolean);
            const distinct = Array.from(new Set(hashes));
            tabScreenshotIntegrity[width] = {
                rows: rows.length, distinct: distinct.length, hashes
            };
            check('tab-screenshots-distinct-' + width,
                rows.length === TABS.length && hashes.length === TABS.length &&
                distinct.length === TABS.length,
                JSON.stringify(rows.map((s) => s.name + '=' + String(s.sha256 || '').slice(0, 8))));
        }
        await win.setBounds({ width: 1440, height: 1000 });
        step('all-13-tabs-captured-at-three-widths');

        // --- Real generation action or honest disabled state per tab ------
        const PREFERRED = {
            research: ['channels-research'], transcripts: ['transcripts-select'],
            niche: ['angles-suggest', 'niche-pick'], template: ['template-save', 'phase-run'],
            ideas: ['ideas-generate', 'ideas-update'], metadata: ['metadata-generate'],
            thumbnails: ['thumb-derive', 'thumbnails-save'],
            channels: ['brand-generate', 'brand-create', 'channels-research', 'channels-update', 'channels-add'],
            jobs: ['run-start', 'run-control'],
            publishing: ['publish-toggle', 'publish-start', 'publish-now', 'publish-schedule', 'youtube-publish'],
            history: ['export-channel'], daily: ['export-channel'],
            settings: ['settings-update', 'settings-save', 'test-all']
        };
        // Some panel buttons intentionally hand off to a different real IPC
        // action. The gate must verify that handoff, not merely that something
        // happened to be dispatched during the wait window.
        const DISPATCH_MAP = {
            'metadata-generate': ['metadata-save', 'research-start'],
            'publish-toggle': ['settings-update']
        };
        const GENERIC = /(generate|regenerate|suggest|create|start|derive|update|save|test|publish|export|approve|import)/i;
        const NON_ACTION = /(filter|select|tab|open|back|close|delete|clear|show)/i;
        for (const key of TABS) {
            await activateTab(win, key);
            const buttons = await panelActionButtons(win, key);
            const wanted = PREFERRED[key] || [];
            let chosen = buttons.find((b) => wanted.indexOf(b.action) >= 0 && !b.disabled && GENERIC.test(b.action)) ||
                buttons.find((b) => wanted.indexOf(b.action) >= 0 && !b.disabled) ||
                buttons.find((b) => wanted.indexOf(b.action) >= 0) ||
                buttons.find((b) => !b.disabled && GENERIC.test(b.action) && !NON_ACTION.test(b.action));
            const entry = { tab: key, action: chosen ? chosen.action : null,
                disabled: !!(chosen && chosen.disabled), dispatched: false,
                localStateChanged: false, explanation: null };
            if (!chosen) {
                // Read-only tabs (history/daily) are honest only when they show
                // real records and no unavailable copy. Recorded, not hidden.
                const info = await js(win, '(function(){var p=document.querySelector(' +
                    JSON.stringify('[data-ap2-panel="' + key + '"]') + ')' +
                    '||document.getElementById(' + JSON.stringify('ap2-body-' + key) + ');' +
                    'if(!p)return JSON.stringify({len:0,rows:0,unavailable:true});' +
                    'var text=(p.innerText||"");return JSON.stringify({len:text.length,' +
                    'rows:p.querySelectorAll(".ar-row,.ar-card,tr,.ux-row,.ux-card").length,' +
                    'unavailable:/not available in this build|unavailable in this build/i.test(text)});})()');
                let meta = {};
                try { meta = JSON.parse(info || '{}'); } catch (_) { /* handled below */ }
                entry.readOnlyDataView = !!(meta.len > 120 && meta.rows > 0 && meta.unavailable === false);
                entry.explanation = 'read-only data view: ' + JSON.stringify(meta).slice(0, 160);
                actionResults.push(entry);
                if (entry.readOnlyDataView) {
                    check('tab-action-' + key + '-honest-readonly', true, entry.explanation);
                } else {
                    noteFallback('primary-action-' + key);
                    check('tab-action-' + key, false, entry.explanation);
                }
                continue;
            }
            if (chosen.disabled) {
                const text = await js(win, '(function(){var p=document.querySelector(' +
                    JSON.stringify('[data-ap2-panel="' + key + '"]') + ')' +
                    '||document.getElementById(' + JSON.stringify('ap2-body-' + key) + ');' +
                    'return (p?(p.innerText||""):"").slice(0,600);})()');
                entry.explanation = String(text).slice(0, 200);
                const honest = /(disabled|until|analyze|generate|handoff|use the|go to)/i.test(entry.explanation) &&
                    /[a-z]{4}/.test(entry.explanation);
                entry.localStateChanged = honest;
                actionResults.push(entry);
                check('tab-action-' + key + '-honest-disabled', honest,
                    entry.explanation.slice(0, 120));
                continue;
            }
            const before = qaActions.length;
            const beforeState = JSON.stringify(engine.getState());
            const clicked = await click(win, chosen.selector ||
                '[data-ap2-action="' + chosen.action + '"]');
            if (!clicked) noteFallback('action-click-' + key);
            // Drain a fixed window: chained handoffs (metadata-save ->
            // research-start) are real work and must not escape the gate.
            const settle = Date.now() + 900;
            while (Date.now() < settle) await sleep(60);
            const after = qaActions.slice(before);
            const observed = after.map((a) => String(a.action || ''));
            const expected = DISPATCH_MAP[chosen.action] || [String(chosen.action || '')];
            const matched = expected.length > 0 &&
                expected.every((action) => observed.indexOf(action) >= 0);
            const primaryRepeats = observed.filter((a) => a === expected[0]).length;
            entry.dispatched = matched;
            entry.observedActions = observed;
            entry.expectedActions = expected;
            entry.localStateChanged = JSON.stringify(engine.getState()) !== beforeState;
            actionResults.push(entry);
            check('tab-action-' + key + '-one-dispatch', clicked === true && matched &&
                primaryRepeats === 1 && observed.length === expected.length,
                JSON.stringify({ clicked, chosen: chosen.action, expected, observed,
                    stateChanged: entry.localStateChanged }));
        }
        step('per-tab-actions-probed');

        // --- Saved state readback ----------------------------------------
        const idFromResult = await js(win, '(function(){var r=window.__r55||{};' +
            'return r.channelId||r.id||"";})()');
        channelId = idFromResult || (stateChannels().find((c) => c.source === sourceInfo.readBack) || {}).id ||
            (qaActions[beforeActions] && qaActions[beforeActions].result && null) || null;
        channel = stateChannels().find((c) => c.id === channelId) || null;
        if (!channel) noteFallback('saved-channel-readback');
        check('saved-channel-in-memory', !!channel, String(channelId));
        persisted = channelId ? findPersistedChannel(channelId) : null;
        check('saved-channel-on-disk', !!persisted);
        const stageStatus = (channel && channel.stageStatus) || {};
        const stageKeys = Object.keys(stageStatus);
        check('saved-stageStatus-eight-keys', stageKeys.length === 8 &&
            STAGES.every((k) => Object.prototype.hasOwnProperty.call(stageStatus, k)),
            JSON.stringify(stageKeys));
        check('saved-stageStatus-progress-fields', stageKeys.length > 0 &&
            stageKeys.every((k) => ['completed', 'total', 'error', 'at']
                .every((f) => Object.prototype.hasOwnProperty.call(stageStatus[k], f))),
            JSON.stringify(stageStatus[stageKeys[0]] || {}));
        await js(win, '(async function(){if(window.AutopilotUI2)await window.AutopilotUI2.load();return true;})()');
        const savedName = (channel && typeof channel.name === 'string' ? channel.name.trim() : '');
        check('saved-channel-name-nonempty', !!channelId && !!savedName,
            JSON.stringify({ channelId: channelId, name: savedName }));
        const uiReadback = !!channelId && !!savedName && await waitFor(win,
            '(function(){return !!document.querySelector(' +
            JSON.stringify('[data-id="' + channelId + '"]') +
            ') || (document.body.innerText||"").indexOf(' +
            JSON.stringify(savedName) + ')>=0;})()', 60);
        check('saved-state-visible-in-ui', uiReadback === true);
        await shot(win, 'saved-state-readback-1440', timings);
        step('saved-state-readback-verified');

        // --- Hygiene ------------------------------------------------------
        const errors = consoleMessages.filter((m) => m.level >= 3 ||
            /Uncaught|TypeError|ReferenceError|No handler registered/i.test(m.message));
        check('no-console-errors', errors.length === 0,
            errors.slice(0, 3).map((e) => e.message).join(' | ').slice(0, 300));
        check('zero-fallbacks', qaFallbacks.length === 0, JSON.stringify(qaFallbacks));
        const evidenceText = JSON.stringify({ qaActions, qaStageEvents, channel, persisted });
        check('no-raw-secret-in-evidence',
            !/(AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9_-]{20,}|ghpousr_[A-Za-z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|Bearer\s+[A-Za-z0-9._-]{24,})/.test(evidenceText));

        const evidence = {
            round: 55, feature: 'reference-parity Control Room and live Analyze stages',
            at: new Date().toISOString(), label: LABEL, state: STATE, pass, fail,
            gestures: {
                analyzeButton: analyzeClicked === true,
                sourceInput: sourceInfo,
                tabClicks: TABS.length,
                fallbacks: qaFallbacks.slice(),
                actionsObserved: qaActions.map((a) => ({ action: a.action,
                    actionId: a.actionId, payload: a.payload, at: a.at,
                    finished: a.finished, result: a.result }))
            },
            tracker: {
                frames: trackerFrames.slice(0, 40),
                finalFrame: finalFrame,
                doneFrame: doneFrame,
                stageEvents: qaStageEvents.slice(0, 60),
                runningShot: runningShotName, finalShot: finalShotName,
                distinctWidths: Array.from(new Set(trackerFrames
                    .filter((f) => f.present && f.width > 0).map((f) => Math.round(f.width))))
            },
            reducedMotion,
            screenshotIntegrity: {
                stalePngsCleared: clearStalePngs,
                byWidth: tabScreenshotIntegrity,
                runningAndDoneDistinct: !!runningShot && !!finalShot &&
                    runningShot.sha256 !== finalShot.sha256
            },
            tabs: tabResults,
            perTabActions: actionResults,
            savedState: {
                channelId, channelName: channel && channel.name || null,
                inMemory: !!channel, onDisk: !!persisted,
                stageStatusKeys: stageKeys,
                stageStatus: stageStatus,
                automation: channel && channel.automation || null
            },
            consoleErrors: errors,
            screenshots: timings.screenshots.map((s) => s.name + '.png'),
            timings,
        };
        timings.finishedAt = new Date().toISOString();
        fs.writeFileSync(path.join(OUT, 'evidence.json'), JSON.stringify(evidence, null, 2));
        console.log('EVIDENCE ' + path.join(OUT, 'evidence.json'));
        step('evidence-written');
    } catch (e) {
        fail++;
        console.log('FAIL harness-error - ' + String(e && e.stack ? e.stack : e));
    }
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* best effort */ }
    console.log('---');
    console.log('PASS ' + pass + ' / FAIL ' + fail);
    app.exit(fail ? 1 : 0);
}).catch((e) => { console.error('QA ERROR ' + String(e && e.stack || e)); app.exit(1); });
