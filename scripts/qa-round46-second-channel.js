'use strict';
/**
 * ROUND 46 real-Electron harness: TRUE second-channel run in one profile.
 *
 * Launch (ELECTRON_RUN_AS_NODE must be unset):
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-round46-second-channel.js
 *
 * Real index.html, real preload, real engine and real store. Only unrelated
 * startup IPC is stubbed; autopilot IPC is backed by the real engine. State,
 * jobs and userData are isolated in a temp dir and screenshots/evidence are
 * written under screenshots/after/round46-second-channel/. No key, no .exe.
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
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r46-second-channel-'));
const SETTINGS = path.join(TMP, 'settings');
const JOBS = path.join(TMP, 'jobs');
const USERDATA = path.join(TMP, 'userdata');
const OUT = path.join(ROOT, 'screenshots', 'after', 'round46-second-channel');
[SETTINGS, JOBS, USERDATA, OUT].forEach((dir) => fs.mkdirSync(dir, { recursive: true }));
// Never let stale PNGs from a prior run stand in for fresh evidence.
for (const file of fs.readdirSync(OUT)) {
    if (!file.endsWith('.png')) continue;
    try { fs.unlinkSync(path.join(OUT, file)); } catch (_) { /* locked file */ }
}
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setName('vidpulse-ai-studio');
app.setPath('userData', USERDATA);
const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const URL1 = 'https://www.youtube.com/@afterthecrown-j6q';
const URL2 = 'https://www.youtube.com/@alex_lastclimb/';
const STAGES = [
    'research', 'transcripts', 'script_template', 'video_ideas', 'metadata',
    'thumbnail_template', 'channel_creation', 'saved',
];
const PLACEHOLDERS = ['topic', 'audience', 'hook', 'cta'];
const WIDTHS = [1440, 768, 375];
let mainWin = null;
const qaActions = [];
const qaFallbacks = [];
// Any missed gesture is recorded explicitly so zero-fallbacks cannot pass vacuously.
function noteFallback(label) {
    qaFallbacks.push(label);
    return false;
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

// Unrelated startup IPC only. Never accept or retain a raw key here.
const stubs = {
    'get-license': async () => null, 'get-auth': async () => null, 'save-auth': async () => true,
    'clear-auth': async () => true, 'save-license': async () => true, 'clear-license': async () => true,
    'get-device-id': async () => 'qa-r46', 'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}), 'local-offline-session': async () => mk.offlineSession('qa-r46'),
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
    'jobs-enqueue': async () => ({ ok: true, id: 'qa-r46-job', jobId: 'qa-r46-job' }),
    'autopilot-state': async () => ({ ok: true, state: engine.getState() }),
    'autopilot-action': async (event, action, payload) => {
        const res = await engine.dispatch(action, payload || {});
        qaActions.push({ action, payload: payload || {}, result: res, at: new Date().toISOString() });
        const hook = action === 'channel-research-start' ? '__r45'
            : (action === 'research-start' ? '__r45b' : '');
        if (hook && mainWin && !mainWin.isDestroyed()) {
            mainWin.webContents.executeJavaScript(
                '(function(){var h=window.' + hook + ';if(h){h.result=' + JSON.stringify(res) +
                ';h.ok=' + (res && res.ok === true ? 'true' : 'false') +
                ';h.action=' + JSON.stringify(action) + ';h.done=true;}return true;})()'
            ).catch(() => { /* renderer may be navigating */ });
        }
        return res;
    },
};
Object.entries(stubs).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
    if (ok) {
        pass++;
        console.log('PASS ' + name + (detail ? ' — ' + detail : ''));
    } else {
        fail++;
        console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
    }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function js(win, code) { return win.webContents.executeJavaScript(code, true); }
async function click(win, selector) {
    return js(win, '(function(){var e=document.querySelector(' + JSON.stringify(selector) +
        ');if(!e)return false;e.click();return true;})()');
}
async function waitFor(win, expression, tries = 100) {
    for (let i = 0; i < tries; i++) {
        try { if (await js(win, expression)) return true; } catch (_) { /* mid-render */ }
        await sleep(150);
    }
    return false;
}
async function captureFresh(win) {
    try {
        const dbg = win.webContents.debugger;
        if (!dbg.isAttached()) dbg.attach('1.3');
        const out = await dbg.sendCommand('Page.captureScreenshot', {
            format: 'png', fromSurface: true, captureBeyondViewport: false
        });
        if (out && out.data) return Buffer.from(out.data, 'base64');
    } catch (_) { /* fall back to Electron capture */ }
    return (await win.webContents.capturePage()).toPNG();
}
async function shot(win, name, timings) {
    // capturePage() can return a transient empty frame while Electron
    // repaints; retry before declaring the evidence screenshot invalid.
    const magic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (let attempt = 1; attempt <= 3; attempt++) {
        await sleep(350 * attempt);
        // Commit the current view before capture; use a macrotask because
        // requestAnimationFrame can stall on an occluded window.
        await js(win, '(function(){return new Promise(function(r){' +
            'setTimeout(function(){r(true);}, 20);});})()');
        const png = await captureFresh(win);
        const valid = png.length > 24 && png.subarray(0, magic.length).equals(magic);
        if (valid) {
            check('png-magic-' + name, true, png.length + ' bytes');
            const sha256 = crypto.createHash('sha256').update(png).digest('hex');
            const file = path.join(OUT, name + '.png');
            fs.writeFileSync(file, png);
            timings.screenshots.push({
                name, file, at: new Date().toISOString(), bytes: png.length,
                width: png.readUInt32BE(16), height: png.readUInt32BE(20), sha256
            });
            console.log('SHOT ' + name + ' (' + png.length + ' bytes)');
            return sha256;
        }
        if (attempt === 3) check('png-magic-' + name, false, 'invalid signature after 3 attempts');
    }
}
async function openRunDefaults(win) {
    return js(win, '(function(){var d=document.querySelector(".ah-advanced");if(d)d.open=true;' +
        'return !!document.getElementById("ap2-home-run-controls");})()');
}
async function prepareRunDefaults(win) {
    await openRunDefaults(win);
    return js(win, '(function(){["ap2-home-test-mode","ap2-home-provider-bing","ap2-home-provider-google"]' +
        '.forEach(function(id){var e=document.getElementById(id);if(e&&!e.checked)e.click();});return true;})()');
}
async function refreshUI(win) {
    return js(win, '(async function(){if(window.AutopilotUI2)await window.AutopilotUI2.load();return true;})()');
}
async function typeSource(win, url) {
    const set = await js(win, '(function(){var i=document.getElementById("ap2-home-source");' +
        'if(!i)return false;i.value=' + JSON.stringify(url) +
        ';i.dispatchEvent(new Event("input",{bubbles:true}));' +
        'i.dispatchEvent(new Event("change",{bubbles:true}));return true;})()');
    const readBack = await js(win,
        '(function(){var i=document.getElementById("ap2-home-source");return i?i.value:"";})()');
    return { set, readBack };
}
async function savedCardVisible(win, id, name) {
    return waitFor(win, '(function(){var id=' + JSON.stringify(id) +
        ';var name=' + JSON.stringify(name) + ';return Array.from(document.querySelectorAll(".ah-channel-card"))' +
        '.some(function(card){var heading=(card.querySelector(".ah-channel-name")||{}).textContent||"";' +
        'var hasId=Array.from(card.querySelectorAll("[data-id]")).some(function(e){' +
        'return e.getAttribute("data-id")===id;});' +
        'return (!!name && heading.indexOf(name)>=0) || hasId;});})()', 60);
}
function snapshotOf(channel) {
    if (!channel) return null;
    return JSON.stringify({
        ideas: channel.ideas,
        template: channel.template,
        metadata: channel.metadata,
        thumbnails: channel.thumbnails,
        thumbnailTemplate: channel.thumbnailTemplate,
        thumbnailPrompt: channel.thumbnailPrompt,
        thumbnailReference: channel.thumbnailReference,
        automation: channel.automation,
        stageStatus: channel.stageStatus,
    });
}
function findChannel(id) {
    return (engine.getState().channels || []).find((c) => c.id === id) || null;
}
function hasValue(v) {
    return v !== undefined && v !== null &&
        (Array.isArray(v) ? v.length > 0 : String(v).trim().length > 0);
}

app.whenReady().then(async () => {
    const timings = { startedAt: new Date().toISOString(), steps: [], screenshots: [] };
    const consoleMessages = [];
    const step = (name) => timings.steps.push({ name, at: new Date().toISOString() });
    const win = new BrowserWindow({ width: 1440, height: 1000, show: true, webPreferences: {
        preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true
    } });
    mainWin = win;
    win.webContents.on('console-message', (event, level, msg) =>
        consoleMessages.push({ level, message: String(msg) }));
    let result1 = null;
    let result2 = null;
    let startResult = null;
    let channel1 = null;
    let channel2 = null;
    let persisted1 = null;
    let persisted2 = null;
    let firstSnapshot = null;
    let enteredUrl1 = '';
    let enteredUrl2 = '';
    let analyzeClicked1 = false;
    let analyzeClicked2 = false;
    let addClicked = false;
    let startClicked = false;
    try {
        await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'antigravity' });
        await sleep(400);
        await js(win, 'window.showView("autopilot"); true');
        await click(win, '[data-ap2-action="home-tab"][data-key="analyze"]');
        const controlsReady = await waitFor(win,
            '!!document.getElementById("ap2-home-source") && !!document.getElementById("ap2-home-run-controls")', 80);
        check('autopilot-home-controls-ready', controlsReady);
        await js(win, '(function(){var s=document.createElement("style");s.id="qa-r46-no-fade";' +
            's.textContent="*{animation:none!important;transition:none!important;opacity:1!important}";' +
            'document.head.appendChild(s);return true;})()');

        // --- URL 1: entered through the real input -------------------------
        const typed1 = await typeSource(win, URL1);
        enteredUrl1 = typed1.readBack;
        check('channel-1-url-entered', typed1.set && enteredUrl1 === URL1, enteredUrl1);
        await prepareRunDefaults(win);
        step('before-view-ready');

        // --- BEFORE screenshots at all three widths ------------------------
        for (const width of WIDTHS) {
            await win.setBounds({ width, height: 1000 });
            await openRunDefaults(win);
            await sleep(180);
            check('before-' + width + '-no-overflow',
                await js(win, 'document.body.scrollWidth <= document.body.clientWidth + 2'));
            await shot(win, 'before-' + width, timings);
        }
        await win.setBounds({ width: 1440, height: 1000 });
        step('before-screenshots-captured');

        // --- Analyze URL 1 via the real Analyze button ---------------------
        await js(win, '(function(){window.__r45={done:false,ok:false,result:null,error:"",action:""};return true;})()');
        const actionsBefore1 = qaActions.length;
        analyzeClicked1 = await click(win, '[data-ap2-action="home-analyze"]');
        if (!analyzeClicked1) noteFallback('analyze-button-1');
        check('analyze-button-1-clicked', analyzeClicked1 === true);
        await sleep(80);
        await shot(win, 'post-action-1440', timings);
        let completed1 = await waitFor(win, '!!(window.__r45 && window.__r45.done)', 200);
        check('autopilot-action-1-resolved', completed1);
        const record1 = qaActions.slice(actionsBefore1).find((a) => a.action === 'channel-research-start');
        const action1ViaGesture = !!(record1 && record1.payload.source === enteredUrl1);
        if (!action1ViaGesture) noteFallback('channel-research-start-1');
        check('action-1-source-from-ui-input', action1ViaGesture,
            record1 ? String(record1.payload.source) : 'no-record');
        check('action-1-via-ui-gesture', analyzeClicked1 === true && action1ViaGesture);
        let raw1 = await js(win, 'JSON.stringify(window.__r45.result||null)');
        let error1 = await js(win, 'window.__r45.error||""');
        check('autopilot-action-1-no-error', !error1, error1);
        try { result1 = raw1 ? JSON.parse(raw1) : null; } catch (_) { result1 = null; }
        check('action-1-ok', !!(result1 && result1.ok === true));
        check('action-1-created', !!(result1 && result1.created === true));
        const id1 = result1 && result1.channel && result1.channel.id;
        channel1 = findChannel(id1);
        check('channel-1-saved-in-state', !!channel1, id1 || 'no-id');
        check('eight-stages-1', Array.isArray(result1 && result1.stages) && result1.stages.length === 8,
            'count=' + ((result1 && result1.stages || []).length));
        const stages1 = (result1 && result1.stages) || [];
        check('stage-order-1', stages1.length === 8 && stages1.every((s, i) => s.key === STAGES[i]),
            JSON.stringify(stages1.map((s) => s.key)));
        check('stage-complete-1', stages1.length === 8 &&
            stages1.every((s) => /^(complete|done|ok)$/i.test(String(s.status))) && !!stages1.every((s) => s.label),
            JSON.stringify(stages1.map((s) => s.status)));

        let diskState = null;
        try {
            diskState = JSON.parse(fs.readFileSync(path.join(SETTINGS, 'autopilot-state.json'), 'utf8'));
        } catch (_) { /* checked below */ }
        persisted1 = diskState && (diskState.channels || []).find((c) => c.id === id1) || null;
        check('channel-1-persisted-to-disk', !!persisted1);
        const ideas1 = (channel1 && channel1.ideas) || [];
        check('channel-1-six-ideas', ideas1.length === 6, 'count=' + ideas1.length);
        check('channel-1-ideas-score-100', ideas1.length === 6 && ideas1.every((i) => Number(i.score) === 100));
        check('channel-1-idea-shape', ideas1.length === 6 && ideas1.every((i) =>
            i.id && i.channelId === id1 && i.title && i.summary && i.status && i.source));
        const research1 = (channel1 && channel1.research && channel1.research[0]) || {};
        const researchRows1 = (research1.videos || []).length + (research1.topics || []).length;
        check('channel-1-research-titles-topics', researchRows1 > 0,
            'videos=' + ((research1.videos || []).length) + ' topics=' + ((research1.topics || []).length));
        const meta1 = (channel1 && channel1.metadata) || {};
        check('channel-1-metadata-fields',
            ['title', 'description', 'tags', 'audience', 'quality'].every((k) => hasValue(meta1[k])),
            JSON.stringify(Object.keys(meta1)));
        const prompt1 = (channel1 && channel1.template && channel1.template.prompt) || '';
        check('channel-1-four-placeholders',
            PLACEHOLDERS.every((p) => prompt1.indexOf('{' + p + '}') >= 0),
            [...new Set(prompt1.match(/\{[A-Za-z_][A-Za-z0-9_]*\}/g) || [])].join(','));
        const thumbs1 = (channel1 && channel1.thumbnails) || {};
        check('channel-1-thumbnail-fields',
            ['promptInstructions', 'headline', 'subline', 'style', 'referencePath', 'quality']
                .every((k) => thumbs1[k] !== undefined && thumbs1[k] !== null));
        check('channel-1-automation-stageStatus', !!(channel1 && channel1.automation &&
            /^(complete|done|ok)$/i.test(String(channel1.automation.status)) &&
            Array.isArray(channel1.automation.stages) && channel1.automation.stages.length === 8 &&
            channel1.stageStatus && Object.keys(channel1.stageStatus).length === 8));

        // Deep snapshot of channel 1 BEFORE the second run.
        firstSnapshot = snapshotOf(channel1);
        check('channel-1-snapshot-captured', !!firstSnapshot && firstSnapshot.length > 200);
        step('channel-1-verified-and-snapshotted');

        // --- BUG-782: Add channel clears the Analyze form ------------------
        await refreshUI(win);
        await click(win, '[data-ap2-action="home-tab"][data-key="saved"]');
        addClicked = await click(win, '[data-ap2-action="home-analyze-open"]');
        if (!addClicked) noteFallback('add-channel-button');
        check('add-channel-button-clicked', addClicked === true);
        const formCleared = await js(win, '(function(){var i=document.getElementById("ap2-home-source");' +
            'var value=i?i.value:"__missing__";var success=document.querySelectorAll(".ah-alert-success").length;' +
            'var stale=/Autopilot finished/.test(document.body.innerText||"");' +
            'var hits=Array.from(document.querySelectorAll("span,p,div,li")).filter(function(e){' +
            'return e.children.length===0&&/Autopilot finished/.test(e.textContent||"")&&e.offsetParent!==null;' +
            '}).slice(0,3).map(function(e){return (e.className||e.tagName)+":"+' +
            '((e.textContent||"").trim().slice(0,90));});' +
            'return JSON.stringify({value:value,success:success,stale:stale,hits:hits});})()');
        let cleared = {};
        try { cleared = JSON.parse(formCleared || '{}'); } catch (_) { /* handled below */ }
        check('bug-782-source-cleared', cleared.value === '', String(cleared.value));
        check('bug-782-success-cleared', cleared.success === 0 && cleared.stale === false,
            JSON.stringify(cleared));

        // --- URL 2: typed into the cleared input, both events dispatched ---
        const typed2 = await typeSource(win, URL2);
        enteredUrl2 = typed2.readBack;
        check('channel-2-url-entered', typed2.set && enteredUrl2 === URL2, enteredUrl2);
        await prepareRunDefaults(win);
        step('channel-2-url-entered');

        // --- Analyze URL 2 via the real Analyze button ---------------------
        await js(win, '(function(){window.__r45={done:false,ok:false,result:null,error:"",action:""};return true;})()');
        const actionsBefore2 = qaActions.length;
        analyzeClicked2 = await click(win, '[data-ap2-action="home-analyze"]');
        if (!analyzeClicked2) noteFallback('analyze-button-2');
        check('analyze-button-2-clicked', analyzeClicked2 === true);
        let completed2 = await waitFor(win, '!!(window.__r45 && window.__r45.done)', 200);
        check('autopilot-action-2-resolved', completed2);
        const record2 = qaActions.slice(actionsBefore2).find((a) => a.action === 'channel-research-start');
        const action2ViaGesture = !!(record2 && record2.payload.source === enteredUrl2);
        if (!action2ViaGesture) noteFallback('channel-research-start-2');
        check('action-2-source-from-ui-input', action2ViaGesture,
            record2 ? String(record2.payload.source) : 'no-record');
        check('action-2-via-ui-gesture', analyzeClicked2 === true && action2ViaGesture);
        const raw2 = await js(win, 'JSON.stringify(window.__r45.result||null)');
        const error2 = await js(win, 'window.__r45.error||""');
        check('autopilot-action-2-no-error', !error2, error2);
        try { result2 = raw2 ? JSON.parse(raw2) : null; } catch (_) { result2 = null; }
        check('action-2-ok', !!(result2 && result2.ok === true));
        check('action-2-created', !!(result2 && result2.created === true));
        const id2 = result2 && result2.channel && result2.channel.id;
        check('different-channel-id', !!id2 && id2 !== id1, id1 + ' vs ' + id2);
        channel2 = findChannel(id2);
        check('channel-2-saved-in-state', !!channel2, id2 || 'no-id');
        const stages2 = (result2 && result2.stages) || [];
        check('eight-stages-2-complete', stages2.length === 8 &&
            stages2.every((s, i) => s.key === STAGES[i]) &&
            stages2.every((s) => /^(complete|done|ok)$/i.test(String(s.status))),
            JSON.stringify(stages2.map((s) => s.key + ':' + s.status)));
        const ideas2 = (channel2 && channel2.ideas) || [];
        check('channel-2-six-ideas', ideas2.length === 6, 'count=' + ideas2.length);
        check('channel-2-ideas-score-100', ideas2.length === 6 && ideas2.every((i) =>
            Number(i.score) === 100 && i.channelId === id2));

        // --- 12 global ideas with composite ownership, no duplicates -------
        const globalIdeas = (engine.getState().ideas || []);
        const firstOwned = globalIdeas.filter((i) => i.channelId === id1);
        const secondOwned = globalIdeas.filter((i) => i.channelId === id2);
        const pairs = globalIdeas.map((i) => String(i.channelId) + '|' + String(i.id));
        const duplicates = pairs.filter((k, i) => pairs.indexOf(k) !== i);
        check('global-ideas-12', globalIdeas.length === 12, 'count=' + globalIdeas.length);
        check('global-ideas-six-per-channel',
            firstOwned.length === 6 && secondOwned.length === 6,
            'first=' + firstOwned.length + ' second=' + secondOwned.length);
        check('global-ideas-no-duplicates', duplicates.length === 0, JSON.stringify(duplicates));
        check('global-ideas-carry-own-channelId', globalIdeas.every((i) => !!i.channelId));
        check('channel-1-snapshot-unchanged-after-channel-2',
            snapshotOf(findChannel(id1)) === firstSnapshot);

        // --- Two analyzed parent channel cards visible ---------------------
        // Saved channels intentionally also lists local child drafts, so count
        // only cards whose Start button targets one of the two analyzed parents.
        await refreshUI(win);
        await click(win, '[data-ap2-action="home-tab"][data-key="saved"]');
        const parentStartFn = '(function(){var wanted=' + JSON.stringify([id1, id2]) +
            ';var sel=' + JSON.stringify('[data-ap2-action="home-channel-start"]') +
            ';return Array.from(document.querySelectorAll(".ah-channel-card"))' +
            '.map(function(c){var b=c.querySelector(sel);return b?b.getAttribute("data-id"):null;})' +
            '.filter(function(v){return wanted.indexOf(v)>=0;});})';
        const parentsReady = await waitFor(win, '(' + parentStartFn + '()).length === 2', 60);
        const parentCardIds = await js(win, '(' + parentStartFn + ')()');
        const parentIds = Array.isArray(parentCardIds) ? parentCardIds : [];
        check('two-saved-cards', parentsReady && parentIds.length === 2 &&
            parentIds.indexOf(id1) >= 0 && parentIds.indexOf(id2) >= 0,
            'analyzed-parent-cards=' + JSON.stringify(parentIds));
        check('saved-card-first-visible', await savedCardVisible(win, id1, channel1.name));
        check('saved-card-second-visible', await savedCardVisible(win, id2, channel2.name));
        const cardsWithIds = await js(win, '(function(){return Array.from(document.querySelectorAll(".ah-channel-card"))' +
            '.map(function(c){return Array.from(c.querySelectorAll("[data-id]"))' +
            '.map(function(e){return e.getAttribute("data-id");});});})()');
        check('saved-cards-carry-both-ids',
            JSON.stringify(cardsWithIds).indexOf(JSON.stringify(id1)) >= 0 &&
            JSON.stringify(cardsWithIds).indexOf(JSON.stringify(id2)) >= 0,
            JSON.stringify(cardsWithIds).slice(0, 200));
        step('two-saved-channels-verified');

        // --- AFTER screenshots at all three widths (saved view) -------------
        for (const width of WIDTHS) {
            await win.setBounds({ width, height: 1000 });
            await sleep(180);
            check('after-' + width + '-no-overflow',
                await js(win, 'document.body.scrollWidth <= document.body.clientWidth + 2'));
            await shot(win, 'after-' + width, timings);
        }
        await win.setBounds({ width: 1440, height: 1000 });
        step('after-screenshots-captured');

        // --- Detail views for both channels --------------------------------
        await click(win, '[data-ap2-action="home-tab"][data-key="saved"]');
        const opened1 = await click(win, '[data-ap2-action="home-view"][data-id="' + id1 + '"]');
        check('detail-first-opened', opened1 === true);
        await shot(win, 'after-1440-detail-first', timings);
        await click(win, '[data-ap2-action="home-tab"][data-key="saved"]');
        const opened2 = await click(win, '[data-ap2-action="home-view"][data-id="' + id2 + '"]');
        check('detail-second-opened', opened2 === true);
        await shot(win, 'after-1440-detail-second', timings);
        step('detail-screenshots-captured');

        // --- Start button on the SECOND saved card via real UI -------------
        await click(win, '[data-ap2-action="home-tab"][data-key="saved"]');
        await waitFor(win, '!!document.querySelector(".ah-channel-card")', 60);
        await js(win, '(function(){window.__r45b={done:false,ok:false,result:null,error:"",action:""};return true;})()');
        const startBefore = qaActions.length;
        startClicked = await click(win, '[data-ap2-action="home-channel-start"][data-id="' + id2 + '"]');
        if (!startClicked) noteFallback('second-start-button');
        check('second-start-button-clicked', startClicked === true);
        const secondDone = await waitFor(win, '!!(window.__r45b && window.__r45b.done)', 200);
        check('second-start-resolved', secondDone);
        const startRecord = qaActions.slice(startBefore).find((a) => a.action === 'research-start');
        const startViaGesture = !!(startRecord && startRecord.payload.id === id2);
        if (!startViaGesture) noteFallback('research-start');
        check('second-start-id-from-ui-card', startViaGesture,
            startRecord ? String(startRecord.payload.id) : 'no-record');
        check('second-start-via-ui-gesture', startClicked === true && startViaGesture);
        const startRaw = await js(win, 'JSON.stringify(window.__r45b.result||null)');
        const startError = await js(win, 'window.__r45b.error||""');
        check('second-start-no-error', !startError, startError);
        try { startResult = startRaw ? JSON.parse(startRaw) : null; } catch (_) { startResult = null; }
        const startStages = (startResult && startResult.stages) || [];
        check('second-start-ok', !!(startResult && startResult.ok === true && startStages.length === 8 &&
            startStages.every((s) => /^(complete|done|ok)$/i.test(String(s.status)))),
            startResult ? JSON.stringify({ ok: startResult.ok, code: startResult.code }) : 'no-result');
        check('channel-1-snapshot-unchanged-after-second-start',
            snapshotOf(findChannel(id1)) === firstSnapshot);
        step('second-start-verified');

        // --- Legacy workspaces: generated prompt/headline for channel 2 ---
        await click(win, '[data-ap2-action="home-tab"][data-key="saved"]');
        const reopened2 = await click(win, '[data-ap2-action="home-view"][data-id="' + id2 + '"]');
        check('detail-2-reopened-for-workspaces', reopened2 === true);
        await click(win, '[data-ap2-action="home-open-legacy"][data-key="template"]');
        const tplReady = await waitFor(win, '!!document.getElementById("ap2-tpl-prompt")', 60);
        check('template-workspace-opened', tplReady);
        const tplText = tplReady
            ? await js(win, '(function(){var e=document.getElementById("ap2-tpl-prompt");' +
                'return e?(e.value||e.textContent||""):"";})()')
            : '';
        const prompt2 = (channel2 && channel2.template && channel2.template.prompt) || '';
        const marker2 = prompt2.slice(0, Math.min(48, prompt2.length));
        check('ui-template-generated-prompt-2', !!marker2 && tplText.indexOf(marker2) >= 0 &&
            PLACEHOLDERS.every((p) => tplText.indexOf('{' + p + '}') >= 0), tplText.slice(0, 120));

        await js(win, '(function(){var r=document.querySelector(".ah-root");' +
            'if(r)r.classList.remove("show-legacy");return true;})()');
        await click(win, '[data-ap2-action="home-tab"][data-key="saved"]');
        await click(win, '[data-ap2-action="home-view"][data-id="' + id2 + '"]');
        await click(win, '[data-ap2-action="home-open-legacy"][data-key="thumbnails"]');
        const thumbReady = await waitFor(win,
            '!!document.querySelector("[data-ap2-id=\\"thumb-prompt\\"]") && ' +
            '!!document.querySelector("[data-ap2-id=\\"thumb-headline\\"]")', 60);
        check('thumbnail-workspace-opened', thumbReady);
        const thumbRaw = thumbReady ? await js(win, 'JSON.stringify({prompt:document.querySelector(' +
            JSON.stringify('[data-ap2-id="thumb-prompt"]') + ').value,' +
            'headline:document.querySelector(' + JSON.stringify('[data-ap2-id="thumb-headline"]') + ').value})') : null;
        let thumbUi = {};
        try { thumbUi = JSON.parse(thumbRaw || '{}'); } catch (_) { /* handled below */ }
        const thumbs2 = (channel2 && channel2.thumbnails) || {};
        const genPrompt2 = String(thumbs2.promptInstructions || '');
        const genHeadline2 = String(thumbs2.headline || '');
        check('ui-thumbnail-generated-prompt-2', !!genPrompt2 &&
            String(thumbUi.prompt || '').indexOf(genPrompt2.slice(0, 48)) >= 0,
            String(thumbUi.prompt || '').slice(0, 120));
        check('ui-thumbnail-generated-headline-2', !!genHeadline2 &&
            String(thumbUi.headline || '').indexOf(genHeadline2.slice(0, 20)) >= 0,
            String(thumbUi.headline || ''));
        step('generated-workspace-artifacts-verified');

        // --- Back to the two-card saved view for the final screenshot ------
        await js(win, '(function(){if(window.AutopilotUI2&&typeof window.AutopilotUI2.showHome==="function")' +
            'window.AutopilotUI2.showHome();var r=document.querySelector(".ah-root");' +
            'if(r)r.classList.remove("show-legacy");return true;})()');
        const savedReady = await waitFor(win,
            '(function(){var r=document.querySelector(".ah-root");' +
            'return !!r && /Saved channels/i.test(r.innerText||"") && ' +
            'r.querySelectorAll(\'[data-ap2-action="home-view"]\').length>=2;})()', 60);
        const savedDebug = await js(win, '(function(){var r=document.querySelector(".ah-root");' +
            'return JSON.stringify({hasRoot:!!r,head:r?(r.innerText||"").slice(0,180):"",' +
            'views:r?r.querySelectorAll(\'[data-ap2-action="home-view"]\').length:0,' +
            'legacy:!!document.getElementById("ap2-root")&&' +
            'document.getElementById("ap2-root").classList.contains("show-legacy"),' +
            'shellTab:(function(){var t=document.querySelector(\'[data-ap2-tab][aria-selected="true"]\');' +
            'return t?t.getAttribute("data-ap2-tab"):"";})()});})()');
        check('final-saved-view-ready', savedReady === true, savedDebug);
        if (!savedReady) noteFallback('final-saved-view');
        const finalSavedHash = await shot(win, 'after-two-channels-1440', timings);
        const detailSecondHash = (timings.screenshots.find((s) =>
            s.name === 'after-1440-detail-second') || {}).sha256 || '';
        check('final-saved-shot-distinct-from-detail',
            !!finalSavedHash && !!detailSecondHash && finalSavedHash !== detailSecondHash,
            JSON.stringify({ detail: detailSecondHash.slice(0, 12),
                saved: String(finalSavedHash || '').slice(0, 12) }));

        // --- Console hygiene / fallback hygiene ----------------------------
        const errorText = consoleMessages.filter((m) => m.level >= 3).map((m) => m.message).join('\n');
        check('no-console-errors', !consoleMessages.some((m) => m.level >= 3 ||
            /Uncaught|TypeError|ReferenceError|No handler registered/i.test(m.message)),
            errorText.slice(0, 300));
        check('zero-fallbacks', qaFallbacks.length === 0, JSON.stringify(qaFallbacks));
        check('actions-observed-count',
            qaActions.filter((a) => a.action === 'channel-research-start').length === 2 &&
            qaActions.filter((a) => a.action === 'research-start').length === 1,
            JSON.stringify(qaActions.map((a) => a.action)));
        step('console-and-fallback-hygiene-verified');

        // --- Refresh persisted state for channel 2 after the Start run -----
        try {
            diskState = JSON.parse(fs.readFileSync(path.join(SETTINGS, 'autopilot-state.json'), 'utf8'));
        } catch (_) { /* best effort */ }
        persisted2 = diskState && (diskState.channels || []).find((c) => c.id === id2) || null;
        check('channel-2-persisted-to-disk', !!persisted2);

        const evidence = {
            round: 46,
            feature: 'TRUE second-channel run in one Electron profile',
            at: new Date().toISOString(),
            channelUrls: [enteredUrl1, enteredUrl2],
            pass, fail,
            gestures: {
                analyzeButton: analyzeClicked1 === true && analyzeClicked2 === true,
                addChannelButton: addClicked === true,
                startButton: startClicked === true,
                fallbacks: qaFallbacks.slice(),
                actionsObserved: qaActions.map((a) => ({
                    action: a.action,
                    source: a.payload.source || null,
                    id: a.payload.id || null,
                    at: a.at,
                })),
            },
            channels: [
                {
                    id: id1, name: channel1 && channel1.name, url: enteredUrl1,
                    ideas: ideas1.length, stages: stages1.map((s) => ({ key: s.key, status: s.status })),
                    persisted: !!persisted1,
                },
                {
                    id: id2, name: channel2 && channel2.name, url: enteredUrl2,
                    ideas: ideas2.length, stages: stages2.map((s) => ({ key: s.key, status: s.status })),
                    persisted: !!persisted2,
                },
            ],
            globalIdeas: {
                total: globalIdeas.length,
                first: firstOwned.length, second: secondOwned.length,
                duplicates: duplicates.length,
            },
            persistedToDisk: { first: !!persisted1, second: !!persisted2 },
            channel1SnapshotUnchanged: snapshotOf(findChannel(id1)) === firstSnapshot,
            researchStart: {
                ok: !!(startResult && startResult.ok),
                id: id2,
                stages: startStages.map((s) => ({ key: s.key, status: s.status })),
            },
            consoleErrors: consoleMessages.filter((m) => m.level >= 3 ||
                /Uncaught|TypeError|ReferenceError|No handler registered/i.test(m.message)),
            screenshots: timings.screenshots.map((s) => s.name + '.png'),
            timings,
        };
        timings.finishedAt = new Date().toISOString();
        fs.writeFileSync(path.join(OUT, 'evidence.json'), JSON.stringify(evidence, null, 2));
        console.log('EVIDENCE ' + path.join(OUT, 'evidence.json'));
        step('evidence-written');
    } catch (e) {
        fail++;
        console.log('FAIL harness-error — ' + String(e && e.stack ? e.stack : e));
    }
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* best effort */ }
    console.log('---');
    console.log('PASS ' + pass + ' / FAIL ' + fail);
    app.exit(fail ? 1 : 0);
}).catch((e) => { console.error('QA ERROR ' + String(e && e.stack || e)); app.exit(1); });
