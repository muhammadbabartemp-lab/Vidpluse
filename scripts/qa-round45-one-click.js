'use strict';
/**
 * ROUND 45 real-Electron harness: one-click Autopilot Research/Start.
 *
 * Launch (ELECTRON_RUN_AS_NODE must be unset):
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-round45-one-click.js
 *
 * Real index.html, real preload, real engine and real store. Only unrelated
 * startup IPC is stubbed; autopilot IPC is backed by the real engine. State,
 * jobs and userData are isolated in a temp dir and screenshots/evidence are
 * written under screenshots/after/round45-one-click/. No key, no .exe.
 */
if (process.env.ELECTRON_RUN_AS_NODE) {
    console.error('FAIL harness requires real Electron: unset ELECTRON_RUN_AS_NODE first.');
    process.exit(1);
}
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r45-one-click-'));
const SETTINGS = path.join(TMP, 'settings');
const JOBS = path.join(TMP, 'jobs');
const USERDATA = path.join(TMP, 'userdata');
const OUT = path.join(ROOT, 'screenshots', 'after', 'round45-one-click');
[SETTINGS, JOBS, USERDATA, OUT].forEach((dir) => fs.mkdirSync(dir, { recursive: true }));
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setName('vidpulse-ai-studio');
app.setPath('userData', USERDATA);
const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const CHANNEL_URL = 'https://www.youtube.com/@afterthecrown-j6q';
const STAGES = [
    'research', 'transcripts', 'script_template', 'video_ideas', 'metadata',
    'thumbnail_template', 'channel_creation', 'saved',
];
const PLACEHOLDERS = ['topic', 'audience', 'hook', 'cta'];
const WIDTHS = [1440, 768, 375];
// The UI gesture goes through the real electronAPI -> this IPC stub. Record the
// result here and mirror it into the renderer's __r45/__r45b hook so the test
// can observe the outcome of a real button click, not a harness-side call.
let mainWin = null;
const qaActions = [];
const qaFallbacks = [];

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
    'get-device-id': async () => 'qa-r45', 'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}), 'local-offline-session': async () => mk.offlineSession('qa-r45'),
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
    'jobs-enqueue': async () => ({ ok: true, id: 'qa-r45-job', jobId: 'qa-r45-job' }),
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
async function shot(win, name, timings) {
    // capturePage() can return a transient empty frame while Electron
    // repaints; retry before declaring the evidence screenshot invalid.
    const magic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (let attempt = 1; attempt <= 3; attempt++) {
        await sleep(350 * attempt);
        const png = (await win.webContents.capturePage()).toPNG();
        const valid = png.length > 24 && png.subarray(0, magic.length).equals(magic);
        if (valid) {
            check('png-magic-' + name, true, png.length + ' bytes');
            const file = path.join(OUT, name + '.png');
            fs.writeFileSync(file, png);
            timings.screenshots.push({
                name, file, at: new Date().toISOString(), bytes: png.length,
                width: png.readUInt32BE(16), height: png.readUInt32BE(20)
            });
            console.log('SHOT ' + name + ' (' + png.length + ' bytes)');
            return;
        }
        if (attempt === 3) check('png-magic-' + name, false, 'invalid signature after 3 attempts');
    }
}
async function openRunDefaults(win) {
    return js(win, '(function(){var d=document.querySelector(".ah-advanced");if(d)d.open=true;' +
        'return !!document.getElementById("ap2-home-run-controls");})()');
}
async function refreshUI(win) {
    return js(win, '(async function(){if(window.AutopilotUI2)await window.AutopilotUI2.load();return true;})()');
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
    let result = null;
    let channel = null;
    let persistedChannel = null;
    let secondResult = null;
    try {
        await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'antigravity' });
        await sleep(400);
        await js(win, 'window.showView("autopilot"); true');
        await click(win, '[data-ap2-action="home-tab"][data-key="analyze"]');
        const controlsReady = await waitFor(win,
            '!!document.getElementById("ap2-home-source") && !!document.getElementById("ap2-home-run-controls")', 80);
        check('autopilot-home-controls-ready', controlsReady);
        await js(win, '(function(){var s=document.createElement("style");s.id="qa-r45-no-fade";' +
            's.textContent="*{animation:none!important;transition:none!important;opacity:1!important}";' +
            'document.head.appendChild(s);return true;})()');
        const urlSet = await js(win, '(function(){var i=document.getElementById("ap2-home-source");' +
            'if(!i)return false;i.value=' + JSON.stringify(CHANNEL_URL) +
            ';i.dispatchEvent(new Event("input",{bubbles:true}));' +
            'i.dispatchEvent(new Event("change",{bubbles:true}));return true;})()');
        check('channel-url-entered', urlSet);
        const enteredUrl = await js(win,
            '(function(){var i=document.getElementById("ap2-home-source");return i?i.value:"";})()');
        check('url-input-read-back', enteredUrl === CHANNEL_URL, enteredUrl);
        await openRunDefaults(win);
        await js(win, '(function(){["ap2-home-test-mode","ap2-home-provider-bing","ap2-home-provider-google"]' +
            '.forEach(function(id){var e=document.getElementById(id);if(e&&!e.checked)e.click();});return true;})()');
        step('before-view-ready');

        // --- BEFORE screenshots at all three widths -----------------------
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

        // --- One-click action driven by the real Analyze button -----------
        await js(win, '(function(){window.__r45={done:false,ok:false,result:null,error:"",action:""};return true;})()');
        const analyzeClicked = await click(win, '[data-ap2-action="home-analyze"]');
        check('analyze-button-clicked', analyzeClicked === true);
        await sleep(80);
        await shot(win, 'post-action-1440', timings);
        let completed = await waitFor(win, '!!(window.__r45 && window.__r45.done)', 200);
        // Give the IPC record a moment to land after the renderer promise resolves.
        for (let i = 0; i < 40 && !qaActions.some((a) => a.action === 'channel-research-start'); i++) {
            await sleep(100);
        }
        const gestureUsed = analyzeClicked === true && completed &&
            qaActions.some((a) => a.action === 'channel-research-start');
        if (!gestureUsed) {
            // Bridge fallback is only for the case where the UI gesture is impossible.
            qaFallbacks.push('channel-research-start');
            check('action-via-ui-gesture', false, 'Analyze gesture unavailable; bridge fallback used');
            await js(win, '(function(){return window.electronAPI.autopilotAction(' +
                JSON.stringify('channel-research-start') + ',{source:' + JSON.stringify(enteredUrl) +
                ',testMode:true,webProviders:["bing","google_images"]})' +
                '.then(function(r){window.__r45.result=r;window.__r45.ok=!!(r&&r.ok);window.__r45.done=true;return true;})' +
                '.catch(function(e){window.__r45.error=String(e&&e.message||e);window.__r45.done=true;return true;});})()');
            completed = await waitFor(win, '!!(window.__r45 && window.__r45.done)', 200);
        } else {
            check('action-via-ui-gesture', true);
        }
        check('autopilot-action-resolved', completed);
        const firstRecord = qaActions.find((a) => a.action === 'channel-research-start');
        check('action-source-from-ui-input', !!(firstRecord && firstRecord.payload.source === enteredUrl),
            firstRecord ? String(firstRecord.payload.source) : 'no-record');
        const rawResult = await js(win, 'JSON.stringify(window.__r45.result||null)');
        const actionError = await js(win, 'window.__r45.error||""');
        check('autopilot-action-no-error', !actionError, actionError);
        try { result = rawResult ? JSON.parse(rawResult) : null; } catch (_) { result = null; }
        check('action-ok', !!(result && result.ok === true),
            result ? JSON.stringify({ ok: result.ok, code: result.code, message: result.message }) : 'no-result');
        check('action-created', !!(result && result.created === true));
        step('one-click-action-finished');

        const stages = Array.isArray(result && result.stages) ? result.stages : [];
        const stageStatuses = stages.map((s) => ({ key: s.key, status: s.status, label: s.label }));
        check('eight-stages-returned', stages.length === 8, 'count=' + stages.length);
        check('stage-order', stages.length === 8 &&
            stages.every((s, i) => s.key === STAGES[i]), JSON.stringify(stages.map((s) => s.key)));
        check('stage-statuses', stages.length === 8 &&
            stages.every((s) => typeof s.status === 'string' && s.status.length > 0 && !!s.label) &&
            stages.every((s) => /complete|done|ok/i.test(s.status)), JSON.stringify(stageStatuses));

        const state = engine.getState();
        const channelId = result && result.channel && result.channel.id;
        const found = (state.channels || []).find((c) => c.id === channelId);
        channel = found || {}; // keep field/UI checks and evidence runnable on failure
        check('channel-saved-in-state', !!found, channelId || 'no-id');
        let diskState = null;
        try {
            diskState = JSON.parse(fs.readFileSync(path.join(SETTINGS, 'autopilot-state.json'), 'utf8'));
        } catch (_) { /* checked below */ }
        persistedChannel = diskState && (diskState.channels || []).find((c) => c.id === channelId) || null;
        check('channel-persisted-to-disk', !!persistedChannel);

        const research0 = (channel.research && channel.research[0]) || {};
        const researchTitles = (Array.isArray(research0.videos) ? research0.videos.length : 0) +
            (Array.isArray(research0.topics) ? research0.topics.length : 0);
        check('research-first-entry-has-titles-topics', researchTitles > 0,
            'videos=' + ((research0.videos || []).length) + ' topics=' + ((research0.topics || []).length));

        const ideas = Array.isArray(channel.ideas) ? channel.ideas : [];
        check('six-ideas-persisted', ideas.length === 6, 'count=' + ideas.length);
        check('ideas-score-100', ideas.length === 6 && ideas.every((i) => Number(i.score) === 100),
            JSON.stringify(ideas.map((i) => i.score)));
        check('idea-shape', ideas.length === 6 && ideas.every((i) => i.id && i.channelId && i.title &&
            i.summary && typeof i.score === 'number' && i.status && i.source));

        const meta = channel.metadata || {};
        const hasValue = (v) => v !== undefined && v !== null &&
            (Array.isArray(v) ? v.length > 0 : String(v).trim().length > 0);
        check('metadata-fields-persisted',
            ['title', 'description', 'tags', 'audience', 'quality'].every((k) => hasValue(meta[k])),
            JSON.stringify(Object.keys(meta)));
        const prompt = (channel.template && channel.template.prompt) || '';
        const promptTokens = [...new Set(prompt.match(/\{[A-Za-z_][A-Za-z0-9_]*\}/g) || [])];
        check('template-placeholders-recognized', promptTokens.length > 0 &&
            promptTokens.every((t) => PLACEHOLDERS.indexOf(t.slice(1, -1)) >= 0), promptTokens.join(','));
        check('template-all-four-placeholders', PLACEHOLDERS.every((p) => prompt.indexOf('{' + p + '}') >= 0),
            promptTokens.join(','));
        const thumbs = channel.thumbnails || {};
        check('thumbnail-fields-persisted',
            ['promptInstructions', 'headline', 'subline', 'style', 'referencePath', 'quality']
                .every((k) => thumbs[k] !== undefined && thumbs[k] !== null), JSON.stringify(Object.keys(thumbs)));
        check('thumbnail-compat-fields-persisted',
            channel.thumbnailTemplate !== undefined && channel.thumbnailPrompt !== undefined &&
            channel.thumbnailReference !== undefined);
        check('automation-persisted', !!(channel.automation &&
            /complete|done|ok/i.test(String(channel.automation.status)) &&
            Array.isArray(channel.automation.stages) && channel.automation.stages.length === 8),
            JSON.stringify(channel.automation && channel.automation.status));
        check('stageStatus-persisted', !!(channel.stageStatus &&
            Object.keys(channel.stageStatus).length === 8),
            JSON.stringify(Object.keys(channel.stageStatus || {})));

        // --- Saved channels UI -------------------------------------------
        await refreshUI(win);
        await click(win, '[data-ap2-action="home-tab"][data-key="saved"]');
        const name = String(channel.name || '');
        const savedVisible = await waitFor(win, '(function(){var id=' + JSON.stringify(channel.id) +
            ';var name=' + JSON.stringify(name) + ';return Array.from(document.querySelectorAll(".ah-channel-card"))' +
            '.some(function(card){var heading=(card.querySelector(".ah-channel-name")||{}).textContent||"";' +
            'var hasId=Array.from(card.querySelectorAll("[data-id]")).some(function(e){' +
            'return e.getAttribute("data-id")===id;});' +
            'return (!!name && heading.indexOf(name)>=0) || hasId;});})()', 60);
        check('saved-channel-visible-in-ui', savedVisible);
        const startButton = await js(win, '(function(){return Array.from(document.querySelectorAll(".ah-channel-card"))' +
            '.some(function(card){return Array.from(card.querySelectorAll("button[data-ap2-action]")).some(function(b){' +
            'return /^start/i.test((b.textContent||"").trim()) && /start/i.test(b.getAttribute("data-ap2-action")||"");' +
            '});});})()');
        check('saved-card-start-button-visible', startButton === true);
        for (const width of WIDTHS) {
            await win.setBounds({ width, height: 1000 });
            await sleep(180);
            check('after-' + width + '-no-overflow',
                await js(win, 'document.body.scrollWidth <= document.body.clientWidth + 2'));
            await shot(win, 'after-' + width, timings);
        }
        await win.setBounds({ width: 1440, height: 1000 });
        step('saved-channel-screenshots-captured');

        // --- Detail view: ideas at 100/100, metadata, template, thumbnails -
        await click(win, '[data-ap2-action="home-tab"][data-key="saved"]');
        const opened = await click(win, '.ah-channel-card [data-ap2-action="home-view"]');
        check('saved-card-opened', opened === true);
        await click(win, '[data-ap2-action="home-show-more"]');
        const rawIdeas = await js(win, 'JSON.stringify(Array.from(document.querySelectorAll(".ah-idea-card"))' +
            '.map(function(e){var s=e.querySelector(".ah-chip-score");return {score:s?s.textContent.trim():""};}))');
        let uiIdeas = [];
        try { uiIdeas = JSON.parse(rawIdeas || '[]'); } catch (_) { /* handled below */ }
        check('ui-six-idea-cards', uiIdeas.length === 6, 'count=' + uiIdeas.length);
        check('ui-ideas-100', uiIdeas.length === 6 &&
            uiIdeas.every((i) => /100\s*\/\s*100/.test(i.score)),
            JSON.stringify(uiIdeas.map((i) => i.score)));
        await click(win, '[data-ap2-tab="metadata"]');
        await sleep(220);
        const metadataView = await js(win, '(function(){' +
            'var tab=document.querySelector(' + JSON.stringify('[data-ap2-tab="metadata"]') + ');' +
            'var panel=document.querySelector(' + JSON.stringify('[data-ap2-panel="metadata"]') + ')' +
            '||document.getElementById(' + JSON.stringify('ap2-body-metadata') + ');' +
            'var active=!!tab&&(tab.classList.contains("is-active")||' +
            'tab.getAttribute("aria-selected")==="true");' +
            'var visible=!!panel&&panel.offsetParent!==null;' +
            'var text=panel?(panel.innerText||""):"";' +
            'return JSON.stringify({active:active,visible:visible,text:text});})()');
        let metaView = {};
        try { metaView = JSON.parse(metadataView || '{}'); } catch (_) { /* handled below */ }
        check('ui-metadata-visible', !!meta.title && metaView.active === true &&
            metaView.visible === true &&
            String(metaView.text || '').indexOf(String(meta.title)) >= 0,
            JSON.stringify({ active: metaView.active, visible: metaView.visible,
                title: String(meta.title || '') }));
        for (const width of WIDTHS) {
            await win.setBounds({ width, height: 1000 });
            await sleep(180);
            await shot(win, 'after-' + width + '-detail', timings);
        }
        await win.setBounds({ width: 1440, height: 1000 });
        step('detail-screenshots-captured');

        // --- Per-channel Start action driven by the saved-card button -----
        await click(win, '[data-ap2-action="home-tab"][data-key="saved"]');
        await waitFor(win, '!!document.querySelector(".ah-channel-card")', 60);
        await js(win, '(function(){window.__r45b={done:false,ok:false,result:null,error:"",action:""};return true;})()');
        let startClicked = await click(win, '[data-ap2-action="home-channel-start"][data-id="' + channel.id + '"]');
        if (!startClicked) {
            startClicked = await js(win, '(function(){return Array.from(document.querySelectorAll(".ah-channel-card button[data-ap2-action]"))' +
                '.some(function(b){if(/^start/i.test((b.textContent||"").trim()) && /start/i.test(b.getAttribute("data-ap2-action")||""))' +
                '{b.click();return true;}return false;});})()');
        }
        check('saved-card-start-clicked', startClicked === true);
        let secondDone = await waitFor(win, '!!(window.__r45b && window.__r45b.done)', 200);
        const startGestureUsed = startClicked === true && secondDone &&
            qaActions.some((a) => a.action === 'research-start');
        if (!startGestureUsed) {
            qaFallbacks.push('research-start');
            check('research-start-via-ui-gesture', false, 'Start gesture unavailable; bridge fallback used');
            await js(win, '(function(){return window.electronAPI.autopilotAction(' +
                JSON.stringify('research-start') + ',{id:' + JSON.stringify(channel.id) + ',force:true})' +
                '.then(function(r){window.__r45b.result=r;window.__r45b.ok=!!(r&&r.ok);window.__r45b.done=true;return true;})' +
                '.catch(function(e){window.__r45b.error=String(e&&e.message||e);window.__r45b.done=true;return true;});})()');
            secondDone = await waitFor(win, '!!(window.__r45b && window.__r45b.done)', 200);
        } else {
            check('research-start-via-ui-gesture', true);
        }
        check('research-start-resolved', secondDone);
        const secondRaw = await js(win, 'JSON.stringify(window.__r45b.result||null)');
        const secondError = await js(win, 'window.__r45b.error||""');
        check('research-start-no-error', !secondError, secondError);
        try { secondResult = secondRaw ? JSON.parse(secondRaw) : null; } catch (_) { secondResult = null; }
        check('research-start-ok', !!(secondResult && secondResult.ok === true &&
            Array.isArray(secondResult.stages) && secondResult.stages.length === 8),
            secondResult ? JSON.stringify({ ok: secondResult.ok, code: secondResult.code }) : 'no-result');
        step('research-start-verified');

        // --- Generated prompt/headline inside the real workspaces ---------
        await click(win, '[data-ap2-action="home-tab"][data-key="saved"]');
        const reopened = await click(win, '.ah-channel-card [data-ap2-action="home-view"]');
        check('detail-reopened-for-workspaces', reopened === true);
        await click(win, '[data-ap2-action="home-open-legacy"][data-key="template"]');
        const tplReady = await waitFor(win, '!!document.getElementById("ap2-tpl-prompt")', 60);
        check('template-workspace-opened', tplReady);
        const tplText = tplReady
            ? await js(win, '(function(){var e=document.getElementById("ap2-tpl-prompt");' +
                'return e?(e.value||e.textContent||""):"";})()')
            : '';
        const tplMarker = prompt.slice(0, Math.min(48, prompt.length));
        check('ui-template-generated-prompt', !!tplMarker && tplText.indexOf(tplMarker) >= 0 &&
            PLACEHOLDERS.every((p) => tplText.indexOf('{' + p + '}') >= 0), tplText.slice(0, 120));

        // Return to the detail view before opening a second legacy workspace.
        await js(win, '(function(){var r=document.querySelector(".ah-root");' +
            'if(r)r.classList.remove("show-legacy");return true;})()');
        await click(win, '[data-ap2-action="home-tab"][data-key="saved"]');
        await click(win, '.ah-channel-card [data-ap2-action="home-view"]');
        await click(win, '[data-ap2-action="home-open-legacy"][data-key="thumbnails"]');
        const thumbReady = await waitFor(win,
            '!!document.querySelector("[data-ap2-id=\\"thumb-prompt\\"]") && ' +
            '!!document.querySelector("[data-ap2-id=\\"thumb-headline\\"]")', 60);
        check('thumbnail-workspace-opened', thumbReady);
        const thumbRaw = thumbReady ? await js(win, 'JSON.stringify({prompt:document.querySelector(' +
            JSON.stringify('[data-ap2-id="thumb-prompt"]') + ').value,' +
            'headline:document.querySelector(' + JSON.stringify('[data-ap2-id="thumb-headline"]') + ').value})') : null;
        let thumbUi = {};
        try { thumbUi = JSON.parse(thumbRaw || '{}'); } catch (_) { /* checked below */ }
        const genPrompt = String(thumbs.promptInstructions || '');
        const genHeadline = String(thumbs.headline || '');
        check('ui-thumbnail-generated-prompt', !!genPrompt &&
            String(thumbUi.prompt || '').indexOf(genPrompt.slice(0, 48)) >= 0,
            String(thumbUi.prompt || '').slice(0, 120));
        check('ui-thumbnail-generated-headline', !!genHeadline &&
            String(thumbUi.headline || '').indexOf(genHeadline.slice(0, 20)) >= 0,
            String(thumbUi.headline || ''));
        step('generated-workspace-artifacts-verified');

        // --- Console hygiene ----------------------------------------------
        const errorText = consoleMessages.filter((m) => m.level >= 3).map((m) => m.message).join('\n');
        check('no-console-errors', !consoleMessages.some((m) => m.level >= 3 ||
            /Uncaught|TypeError|ReferenceError|No handler registered/i.test(m.message)),
            errorText.slice(0, 300));

        const evidence = {
            round: 45,
            feature: 'one-click Autopilot Research/Start',
            at: new Date().toISOString(),
            channelUrl: enteredUrl,
            pass, fail,
            gestures: {
                analyzeButton: analyzeClicked === true,
                startButton: startClicked === true,
                fallbacks: qaFallbacks.slice(),
                actionsObserved: qaActions.map((a) => ({ action: a.action, source: a.payload.source || null, id: a.payload.id || null }))
            },
            action: {
                ok: !!(result && result.ok), created: !!(result && result.created),
                channelId: channel.id, stages: stageStatuses
            },
            ideas: ideas.map((i) => ({ id: i.id, title: i.title, score: i.score, status: i.status, source: i.source })),
            metadata: meta,
            template: channel.template,
            thumbnails: channel.thumbnails,
            thumbnailCompat: {
                thumbnailTemplate: channel.thumbnailTemplate,
                thumbnailPrompt: channel.thumbnailPrompt,
                thumbnailReference: channel.thumbnailReference
            },
            automation: channel.automation,
            stageStatus: channel.stageStatus,
            persistedToDisk: !!persistedChannel,
            researchStart: {
                ok: !!(secondResult && secondResult.ok),
                stages: (secondResult && secondResult.stages || []).map((s) => ({ key: s.key, status: s.status }))
            },
            timings,
            consoleErrors: consoleMessages.filter((m) => m.level >= 3 || /Uncaught|TypeError|ReferenceError|No handler registered/i.test(m.message)),
            screenshots: timings.screenshots.map((s) => s.name + '.png')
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
