'use strict';
/**
 * ROUND 56 live end-to-end harness - Analyze channel in the REAL app.
 *
 * Boots the real bootstrap.js/main.js (real IPC, real preload, real YouTube
 * Data API key, real yt-dlp captions, real Antigravity workspace) in an
 * ISOLATED userData folder, then drives the real Control Room UI:
 *
 *   Analyze channel tab -> paste channel URL -> live preview card -> click
 *   Analyze -> animated 8-step tracker -> lands on the saved channel detail
 *   -> every phase section has real content -> 1440/768/375 screenshots.
 *
 * Run (ELECTRON_RUN_AS_NODE must be unset):
 *   $env:VP_E2E_CONFIRM='1'
 *   node_modules\.bin\electron.cmd scripts\e2e\control-room-analyze.e2e.js
 *
 * Env:
 *   VP_E2E_CONFIRM=1     required (this hits the network and may spend AI quota)
 *   VP_E2E_CHANNEL       channel URL (default https://www.youtube.com/@alex_lastclimb/videos)
 *   VP_E2E_KEEP=1        keep the temp userData for inspection
 *   VP_E2E_TIMEOUT_MS    analyze timeout (default 720000)
 *
 * Evidence: screenshots/after/round56-e2e/evidence.json + PNGs.
 * No silent fallbacks: every skipped assertion is a failed check.
 */
if (process.env.ELECTRON_RUN_AS_NODE) {
    console.error('FAIL harness requires real Electron: unset ELECTRON_RUN_AS_NODE first.');
    process.exit(1);
}
const { app, BrowserWindow } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'screenshots', 'after', 'round56-e2e');
const CHANNEL = String(process.env.VP_E2E_CHANNEL || 'https://www.youtube.com/@alex_lastclimb/videos').trim();
const ANALYZE_TIMEOUT = Math.max(60000, Number(process.env.VP_E2E_TIMEOUT_MS || 720000));
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r56-e2e-'));
const USERDATA = path.join(TMP, 'userdata');
const REAL_KEY = path.join(app.getPath('appData'), 'vidpulse-ai-studio', 'youtube-data-key.enc');
fs.mkdirSync(USERDATA, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

/* Clear stale evidence so a later pass can never mistake an old PNG for proof. */
let cleared = 0;
for (const file of fs.readdirSync(OUT)) {
    if (!file.endsWith('.png')) continue;
    try { fs.unlinkSync(path.join(OUT, file)); cleared++; } catch (_) { /* locked */ }
}

const checks = [];
const shots = [];
const consoleErrors = [];
const logLines = [];
function log(line) {
    const text = `[r56-e2e] ${line}`;
    logLines.push(`${new Date().toISOString()} ${line}`);
    console.log(text);
}
function check(name, pass, detail) {
    checks.push({ name, pass: !!pass, detail: detail === undefined ? '' : String(detail) });
    log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 300) : ''}`);
    return !!pass;
}
function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
function sha256(buffer) { return crypto.createHash('sha256').update(buffer).digest('hex'); }

if (process.env.VP_E2E_CONFIRM !== '1') {
    console.error('FAIL set VP_E2E_CONFIRM=1 to run the live end-to-end test.');
    process.exit(2);
}

/* ---------------------------------------------------------- app bootstrap */
let keyCopied = false;
let stateCopied = false;
try {
    if (fs.existsSync(REAL_KEY)) {
        fs.copyFileSync(REAL_KEY, path.join(USERDATA, 'youtube-data-key.enc'));
        keyCopied = true;
    }
    // Electron safeStorage on Windows unwraps its OSCrypt key from the
    // profile's "Local State" (itself DPAPI-protected for this Windows user).
    // Without it the copied key cannot be decrypted in an isolated profile.
    const realState = path.join(path.dirname(REAL_KEY), 'Local State');
    if (fs.existsSync(realState)) {
        fs.copyFileSync(realState, path.join(USERDATA, 'Local State'));
        stateCopied = true;
    }
} catch (err) {
    console.error('[r56-e2e] profile copy failed:', err.message);
}
// Isolated profile BEFORE the app reads any path. Same Windows user, so the
// DPAPI-encrypted key decrypts inside Electron exactly as in the real app.
app.setPath('userData', USERDATA);
log(`temp userData ${USERDATA} (key copied: ${keyCopied}, local state: ${stateCopied})`);

let win = null;
app.on('browser-window-created', (event, created) => {
    try {
        if (!win && created && created.webContents && created.webContents.getType() === 'window') win = created;
    } catch (_) { /* ignore */ }
});

require(path.join(ROOT, 'bootstrap.js'));

/* -------------------------------------------------------------- page utils */
async function js(code) {
    if (!win || win.isDestroyed()) throw new Error('window destroyed');
    return win.webContents.executeJavaScript(`(function(){ try { return (${code}); } catch (e) { return '__ERR__' + e.message; } }())`, true);
}
async function waitFor(expression, timeoutMs, label) {
    const deadline = Date.now() + timeoutMs;
    let last = null;
    while (Date.now() < deadline) {
        try {
            const value = await js(expression);
            last = value;
            if (value && value !== '__ERR__') return value;
        } catch (err) { last = err.message; }
        await sleep(400);
    }
    throw new Error(`timeout (${Math.round(timeoutMs / 1000)}s) waiting for ${label}; last=${JSON.stringify(last).slice(0, 200)}`);
}
async function setViewport(width, height) {
    try { win.setMinimumSize(200, 200); } catch (_) { /* ignore */ }
    try { if (win.isMaximized()) win.unmaximize(); } catch (_) { /* ignore */ }
    win.setContentSize(width, height);
    await sleep(450);
}
async function shot(name, width, height) {
    await setViewport(width, height);
    await js("(function(){var v=document.getElementById('view-autopilot'); if(v) v.scrollTop=0; if(window.scrollTo) window.scrollTo(0,0); return 'ok';})()");
    await sleep(250);
    const image = await win.webContents.capturePage();
    const png = image.toPNG();
    const size = image.getSize();
    const magicOk = png.length > 8 && png[0] === 0x89 && png[1] === 0x50 && png[2] === 0x4e && png[3] === 0x47;
    const file = path.join(OUT, `${name}-${width}.png`);
    fs.writeFileSync(file, png);
    shots.push({ file: path.basename(file), width: size.width, height: size.height, bytes: png.length, sha256: sha256(png), magicOk });
    check(`screenshot ${name} @${width}`, magicOk && png.length > 1000 && size.width > 100,
        `${size.width}x${size.height}, ${png.length} bytes`);
    return png;
}

/* ------------------------------------------------------------------- run */
async function run() {
    await app.whenReady();
    const deadline = Date.now() + 40000;
    while (!win && Date.now() < deadline) {
        const all = BrowserWindow.getAllWindows().filter((w) => w.webContents && w.webContents.getType() === 'window');
        if (all.length) win = all[0];
        if (!win) await sleep(200);
    }
    if (!win) throw new Error('main window never appeared');
    win.focus();
    win.webContents.on('console-message', (event, level, message, line, sourceId) => {
        if (Number(level) >= 3) consoleErrors.push(`${String(message).slice(0, 300)} (${sourceId || ''}:${line || 0})`);
    });
    win.webContents.on('render-process-gone', (event, details) => {
        consoleErrors.push('render-process-gone: ' + JSON.stringify(details || {}));
    });
    if (!win.webContents.isLoading()) await sleep(300);

    log('waiting for renderer globals');
    await waitFor("!!(window.electronAPI && window.AutopilotUI2 && window.AP2 && window.AP2.home && window.ControlRoom)", 45000, 'renderer globals');

    check('encrypted YouTube Data API key was available to the isolated profile', keyCopied && stateCopied,
        keyCopied ? (stateCopied ? 'key + Local State copied' : 'Local State missing') : 'key missing in real userData');

    /* 1. land on Analyze channel */
    await js("(function(){ if(typeof window.showView==='function') window.showView('autopilot'); return 'ok';})()");
    await waitFor("(function(){var p=document.getElementById('ap2-panel-analyze');return !!(p && !p.hidden && p.querySelector('#ap2-home-source'));})()", 30000, 'analyze panel');
    const tabInfo = await js("(function(){var tabs=Array.prototype.map.call(document.querySelectorAll('#ap2-tabs [data-ap2-tab]'),function(b){return b.getAttribute('data-ap2-tab')+(b.hidden?'(hidden)':'');});var sel=document.querySelector('#ap2-tabs [data-ap2-tab][aria-selected=\"true\"]');return JSON.stringify({tabs:tabs,selected:sel?sel.getAttribute('data-ap2-tab'):'',panelVisible:!document.getElementById('ap2-panel-analyze').hidden});})()");
    const tabs = JSON.parse(tabInfo);
    check('Control Room lands on Analyze channel', tabs.selected === 'analyze' && tabs.panelVisible, JSON.stringify(tabs));
    check('first two tabs are Analyze channel / Saved channels', tabs.tabs[0] === 'analyze' && tabs.tabs[1] === 'saved', tabs.tabs.slice(0, 3).join(', '));
    check('tab strip holds exactly the two new tabs', tabs.tabs.length === 2, tabs.tabs.join(', '));
    await shot('01-analyze-empty', 1440, 1000);

    /* 2. live preview card */
    await js(`(function(){var i=document.querySelector('#ap2-home-source'); i.focus(); i.value=${JSON.stringify(CHANNEL)}; i.dispatchEvent(new Event('input',{bubbles:true})); return i.value;})()`);
    let preview = 'hidden';
    try {
        // 'hidden' is the pre-lookup state: keep polling until the debounced
        // lookup settles as ok or error.
        preview = await waitFor("(function(){var p=document.querySelector('#ap2-channel-preview'); if(!p) return ''; var s=p.getAttribute('data-status'); if(s==='ok'){var b=p.querySelector('.ah-preview-main b'); var img=p.querySelector('.ah-preview-avatar img')||p.querySelector('.ah-preview-avatar svg'); return JSON.stringify({status:s,title:b?b.textContent.trim():'',hasImg:!!img});} if(s==='error') return JSON.stringify({status:s,text:p.textContent.trim()}); return '';})()", 25000, 'channel preview');
    } catch (err) { preview = JSON.stringify({ status: 'timeout' }); }
    const previewObj = (() => { try { return JSON.parse(preview); } catch (_) { return { status: 'parse-error' }; } })();
    check('live channel preview resolves from the YouTube Data API', previewObj.status === 'ok' && !!previewObj.title, preview);
    await shot('02-analyze-preview', 1440, 1000);
    if (process.env.VP_E2E_BOOT_ONLY === '1') {
        // Boot smoke: proves the real app, the isolated profile, the landing
        // tab, the panel module and the preview IPC all work without spending
        // AI quota.
        log('boot-only mode: stopping before Analyze');
        check('boot smoke stops before Analyze', true, 'VP_E2E_BOOT_ONLY=1');
        return { finalState: 'boot-only', elapsed: 0, persisted: null };
    }

    /* 3. one click -> tracker */
    await js("(function(){window.__r56Events=[]; if(window.electronAPI && window.electronAPI.onAutopilotEvent){window.electronAPI.onAutopilotEvent(function(e){try{window.__r56Events.push(e);}catch(_){}});} var b=document.querySelector('[data-ap2-action=\"home-analyze\"]'); if(!b) return 'no-button'; b.click(); return 'clicked';})()");
    await waitFor("(function(){var t=document.querySelector('.ar-tracker'); return !!(t && t.getAttribute('data-state')==='running');})()", 30000, 'tracker running');
    check('tracker switches to running after one click', true, 'data-state=running');
    // Photograph the running stepper once two stages are done and one is active.
    let runningShot = false;
    const runDeadline = Date.now() + 180000;
    while (Date.now() < runDeadline && !runningShot) {
        const s = await js("(function(){var d=document.querySelectorAll('.ar-track li.is-done').length;var a=document.querySelectorAll('.ar-track li.is-active').length;var t=document.querySelector('.ar-tracker');return JSON.stringify({done:d,active:a,state:t?t.getAttribute('data-state'):'',spin:document.querySelector('.ar-track li.is-active .ar-step-spin')?getComputedStyle(document.querySelector('.ar-track li.is-active .ar-step-spin')).animationName:''});})()");
        let o = {}; try { o = JSON.parse(s); } catch (_) {}
        if (o.state !== 'running') break;
        if (o.done >= 2 && o.active === 1) {
            await shot('03-tracker-running', 1440, 1000);
            runningShot = true;
            check('exactly one active step with a spinning indicator', o.active === 1 && o.spin && o.spin !== 'none', s);
            break;
        }
        await sleep(500);
    }
    if (!runningShot) await shot('03-tracker-running', 1440, 1000);

    /* 4. wait for the real chain */
    const startedAt = Date.now();
    let finalState = '';
    let finalMessage = '';
    try {
        const waited = await waitFor("(function(){var t=document.querySelector('.ar-tracker'); if(!t) return ''; var s=t.getAttribute('data-state'); if(s==='done'||s==='failed'){var m=t.querySelector('.ar-progress-msg');return JSON.stringify({state:s,message:m?m.textContent.trim():''});} return '';})()", ANALYZE_TIMEOUT, 'tracker terminal state');
        const o = JSON.parse(waited);
        finalState = o.state; finalMessage = o.message;
    } catch (err) {
        finalState = 'timeout'; finalMessage = err.message;
    }
    const elapsed = Math.round((Date.now() - startedAt) / 1000);
    check('Analyze chain finishes without a failed stage', finalState === 'done', `${finalState} after ${elapsed}s :: ${finalMessage}`);
    await shot('04-detail-1440', 1440, 1000);

    /* 5. stage event order */
    let events = [];
    try { events = JSON.parse(await js("JSON.stringify(window.__r56Events||[])")); } catch (_) { events = []; }
    const stageEvents = events.filter((e) => e && e.type === 'stage');
    const actionIds = [...new Set(stageEvents.map((e) => String(e.actionId || '')))].filter(Boolean);
    const seq = stageEvents.map((e) => `${e.stage}:${e.status}`);
    const firstIndex = (needle) => seq.indexOf(needle);
    const order = ['research:running', 'research:complete', 'transcripts:running', 'transcripts:complete',
        'script_template:complete', 'video_ideas:complete', 'metadata:complete', 'thumbnail_template:complete',
        'channel_creation:complete', 'saved:complete'].map((n) => firstIndex(n));
    const orderOk = order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1]));
    const duplicates = seq.filter((v, i) => seq.indexOf(v) !== i);
    check('stage events arrive in canonical order', orderOk, orderOk ? seq.join(' > ') : `missing/out of order: ${JSON.stringify(order)} :: ${seq.join(' > ')}`);
    check('every stage event carries one actionId', actionIds.length === 1, actionIds.join(','));
    check('no duplicate stage/status events', duplicates.length === 0, duplicates.join(','));

    /* 6. landed on the saved detail with every phase inline */
    const detail = JSON.parse(await js(`(function(){
        var q=function(s){return document.querySelectorAll(s).length;};
        var txt=function(s){var e=document.querySelector(s);return e?e.textContent.trim():'';};
        var sel=document.querySelector('#ap2-tabs [data-ap2-tab][aria-selected="true"]');
        return JSON.stringify({
            selectedTab: sel?sel.getAttribute('data-ap2-tab'):'',
            detail: q('.ah-detail'),
            title: txt('.ah-detail .ah-title'),
            researchVideos: q('.ah-sec-research .ah-video-row'),
            transcripts: q('.ah-sec-transcripts .ah-transcript-item'),
            transcriptChips: Array.prototype.map.call(document.querySelectorAll('.ah-sec-transcripts .ah-chip-status'),function(c){return c.textContent.trim();}),
            templateLen: txt('.ah-sec-template').length,
            ideas: q('.ah-sec-ideas .ah-idea-card'),
            metadataLen: txt('.ah-sec-metadata').length,
            thumbnailLen: txt('.ah-sec-thumbnail').length,
            channelLen: txt('.ah-sec-channel').length,
            stages: q('.ah-sec-stages .ah-stage-list li'),
            stageStatuses: Array.prototype.map.call(document.querySelectorAll('.ah-sec-stages .ah-stage'),function(li){return li.getAttribute('data-status');}),
            barWidth: (document.querySelector('.ar-bar > i')||{style:{}}).style.width||'',
            count: (document.querySelector('.ar-tracker-count')||{}).textContent||''
        });
    })()`));
    check('Analyze lands on Saved channels', detail.selectedTab === 'saved', detail.selectedTab);
    check('channel detail is open with the analyzed channel', detail.detail === 1 && !!detail.title, `${detail.title}`);
    check('research section lists real videos', detail.researchVideos >= 1, `${detail.researchVideos} rows`);
    check('transcripts section lists real captions', detail.transcripts >= 1 && detail.transcriptChips.indexOf('Ready') >= 0, `${detail.transcripts} items, chips=${detail.transcriptChips.join('|')}`);
    check('script template section has content', detail.templateLen > 200, `${detail.templateLen} chars`);
    check('video ideas section has cards', detail.ideas >= 1, `${detail.ideas} cards`);
    check('metadata section has content', detail.metadataLen > 40, `${detail.metadataLen} chars`);
    check('thumbnail section has content', detail.thumbnailLen > 100, `${detail.thumbnailLen} chars`);
    check('channel draft section has content', detail.channelLen > 50, `${detail.channelLen} chars`);
    check('all eight stage rows are rendered', detail.stages === 8, `${detail.stages} rows: ${detail.stageStatuses.join(',')}`);
    check('tracker bar reached 100% and 8/8', detail.barWidth === '100%' && detail.count.indexOf('8/8') >= 0, `${detail.barWidth} ${detail.count}`);
    const phases = JSON.parse(await js("(function(){return JSON.stringify(Array.prototype.map.call(document.querySelectorAll('.ah-detail [data-ah-sec]'),function(s){return s.getAttribute('data-ah-sec');}));})()"));
    const wantPhases = ['research','transcripts','niche','template','ideas','metadata','thumbnail','channel','jobs','publishing','history','daily','settings'];
    const missingPhases = wantPhases.filter((k) => phases.indexOf(k) < 0);
    check('every one of the thirteen phases is inline in View', missingPhases.length === 0, missingPhases.length ? missingPhases.join(',') : phases.join(','));

    /* 7. responsive screenshots of the detail */
    await shot('05-detail', 768, 1000);
    await shot('06-detail', 375, 900);

    /* 8. back to the saved list: cards with View + AI analysis */
    await js("(function(){var b=document.querySelector('[data-ap2-action=\"home-tab\"][data-key=\"saved\"]'); if(b) b.click(); return 'ok';})()");
    await waitFor("document.querySelectorAll('.ah-channel-card').length", 15000, 'saved cards');
    const list = JSON.parse(await js("(function(){var cards=Array.prototype.map.call(document.querySelectorAll('.ah-channel-card'),function(c){return {name:(c.querySelector('.ah-channel-name')||{}).textContent||'',actions:Array.prototype.map.call(c.querySelectorAll('[data-ap2-action]'),function(b){return b.getAttribute('data-ap2-action');}),logo:!!c.querySelector('.ah-channel-logo img')};});return JSON.stringify({cards:cards});})()"));
    const card = list.cards[0] || { actions: [] };
    check('saved list shows the analyzed channel with a thumbnail', list.cards.length >= 1 && card.logo, JSON.stringify(list.cards.map((c) => c.name)));
    check('saved card exposes View and AI analysis', card.actions.indexOf('home-view') >= 0 && card.actions.indexOf('home-channel-start') >= 0, card.actions.join(','));
    await shot('07-saved-list', 1440, 1000);
    await shot('08-saved-list', 768, 1000);
    await shot('09-saved-list', 375, 900);

    /* 9. persisted state */
    const handle = (CHANNEL.match(/@([^/?#]+)/) || [])[1] || '';
    let persisted = null;
    try {
        const raw = fs.readFileSync(path.join(USERDATA, 'autopilot-state.json'), 'utf8');
        const state = JSON.parse(raw);
        const channels = Array.isArray(state.channels) ? state.channels : [];
        const match = channels.find((c) => String(c.handle || '').toLowerCase().includes(handle.toLowerCase()) ||
            String(c.url || c.source || '').toLowerCase().includes(handle.toLowerCase())) || channels[channels.length - 1];
        if (match) {
            const research = (match.research || [])[0] || {};
            const transcripts = Array.isArray(match.transcripts) ? match.transcripts : [];
            const thumbs = (match.thumbnails && Object.keys(match.thumbnails).length) ? match.thumbnails : (match.thumbnailTemplate || {});
            const brand = match.brand || match.brandAuto || {};
            persisted = {
                id: match.id, name: match.name, handle: match.handle,
                automation: (match.automation || {}).status,
                videos: (research.videos || []).length,
                insights: !!(research.insights && research.insights.brief),
                transcripts: transcripts.length,
                transcriptReady: transcripts.filter((t) => String(t.status) === 'ready').length,
                transcriptSource: (transcripts[0] || {}).source || '',
                ideas: (match.ideas || []).length,
                template: !!(match.template && match.template.prompt),
                metadata: !!(match.metadata && match.metadata.title),
                thumbnails: !!thumbs.promptTemplate,
                brand: !!brand.name,
                stageRows: Object.keys(match.stageStatus || {}).length
            };
        }
    } catch (err) { persisted = { error: err.message }; }
    check('persisted channel is complete in autopilot-state.json',
        !!persisted && persisted.automation === 'complete' && persisted.videos >= 1 && persisted.ideas >= 6,
        JSON.stringify(persisted));
    check('persisted research carries AI insights', !!persisted && persisted.insights === true, JSON.stringify(persisted && persisted.insights));
    check('persisted transcripts are real yt-dlp captions', !!persisted && persisted.transcriptReady >= 1 && /yt-dlp/.test(persisted.transcriptSource),
        JSON.stringify(persisted && { n: persisted.transcripts, ready: persisted.transcriptReady, src: persisted.transcriptSource }));
    check('persisted AI artifacts exist (template, metadata, thumbnail, brand)',
        !!persisted && persisted.template && persisted.metadata && persisted.thumbnails && persisted.brand, JSON.stringify(persisted));

    /* 10. console health */
    const noise = /CSP|Content Security Policy|\[Avatars\] undefined|Electron Security Warning|Autofill\./i;
    const real = consoleErrors.filter((e) => !noise.test(e));
    check('no unexpected renderer console errors', real.length === 0, real.slice(0, 8).join(' | '));
    return { finalState, elapsed, persisted };
}

/* ---------------------------------------------------------------- main */
(async () => {
    let result = null;
    let crash = '';
    try {
        result = await run();
    } catch (err) {
        crash = err && err.message ? err.message : String(err);
        check('harness completed', false, crash);
        try { await shot('99-failure', 1440, 1000); } catch (_) { /* ignore */ }
        try {
            const dump = await js("(function(){var t=document.querySelector('.ar-tracker');var m=t?t.querySelector('.ar-progress-msg'):null;var a=document.querySelector('.ah-alert');return JSON.stringify({state:t?t.getAttribute('data-state'):'',message:m?m.textContent:'',alert:a?a.textContent:'',steps:Array.prototype.map.call(document.querySelectorAll('.ar-track li'),function(li){return li.className+'|'+(li.querySelector('.ar-step-label')||{}).textContent;});});})()");
            log('failure dump ' + dump);
        } catch (_) { /* ignore */ }
    }
    const failed = checks.filter((c) => !c.pass);
    const evidence = {
        round: 56,
        kind: 'control-room-analyze-e2e',
        channel: CHANNEL,
        ranAt: new Date().toISOString(),
        tempUserData: TMP,
        keyCopied,
        ytDlp: 'newest installed copy (probed by videoDubber.ytDlp)',
        result: { finalState: result && result.finalState, elapsedSeconds: result && result.elapsed, persisted: result && result.persisted },
        crash: crash || null,
        checks,
        passed: checks.length - failed.length,
        total: checks.length,
        ok: failed.length === 0,
        screenshots: shots,
        consoleErrors,
        log: logLines.slice(-400)
    };
    fs.writeFileSync(path.join(OUT, 'evidence.json'), JSON.stringify(evidence, null, 2));
    log(`done: ${evidence.passed}/${evidence.total} checks passed -> ${path.join(OUT, 'evidence.json')}`);
    if (!process.env.VP_E2E_KEEP) {
        try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* locked */ }
    } else {
        log('kept temp userData: ' + TMP);
    }
    await sleep(300);
    app.exit(failed.length ? 1 : 0);
})();
