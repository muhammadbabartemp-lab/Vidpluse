'use strict';
/**
 * ROUND 56 static harness - dependency-free source contract checks for the
 * Niche-Copier-style Control Room (Analyze channel / Saved channels).
 *
 * Run with plain Node:  node scripts/test-round56-control-room.js
 * Exits 0 only when every check passes; prints PASS/FAIL per check.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const checks = [];
function check(name, fn) {
    try {
        const detail = fn();
        checks.push({ name, pass: detail !== false, detail: detail === true ? '' : String(detail || '') });
    } catch (err) {
        checks.push({ name, pass: false, detail: err.message });
    }
}
function must(cond, message) { if (!cond) throw new Error(message); return true; }

const html = read('src/app/index.html');
const shell = read('src/app/assets/js/autopilot-v2.js');
const home = read('src/app/assets/js/ap-home.js');
const tracker = read('src/app/assets/js/control-room.js');
const trackerCss = read('src/app/assets/css/control-room.css');
const homeCss = read('src/app/assets/css/autopilot-home.css');
const main = read('main.js');
const engine = read('src/engine/autopilotEngine.js');
const ytApi = read('src/engine/youtubeDataApi.js');
const dubber = read('src/engine/videoDubber.js');
const dispatch = read('src/app/assets/js/autopilot.js');

/* ---------------------------------------------------------------- markup */
check('index.html: exactly two tabs - Analyze channel, Saved channels', () => {
    const start = html.indexOf('id="ap2-tabs"');
    const strip = html.slice(start, html.indexOf('</nav>', start));
    const keys = [...strip.matchAll(/data-ap2-tab="([a-z0-9_]+)"/g)].map((m) => m[1]);
    must(keys.length === 2, `found ${keys.length} tabs: ${keys.join(',')}`);
    must(keys[0] === 'analyze', `first tab is ${keys[0]}`);
    must(keys[1] === 'saved', `second tab is ${keys[1]}`);
    must(/Saved channels\s*<span class="ap2-tab-count"/.test(strip), 'saved count badge missing');
    return keys.join(',');
});

check('index.html: the workspace rail is gone', () => {
    must(!/class="ar-rail"/.test(html), 'rail markup still present');
    must(!/id="ar-rail-list"/.test(html), 'rail list still present');
    return 'ok';
});

check('index.html: both new panels exist, legacy panels stay hidden', () => {
    must(/id="ap2-panel-analyze"[^>]*data-ap2-panel="analyze"/.test(html), 'analyze panel missing');
    must(/id="ap2-panel-saved"[^>]*data-ap2-panel="saved"/.test(html), 'saved panel missing');
    must(html.includes('id="ap2-body-analyze"') && html.includes('id="ap2-body-saved"'), 'panel bodies missing');
    const legacy = ['research', 'transcripts', 'niche', 'template', 'ideas', 'metadata',
        'thumbnails', 'channels', 'jobs', 'publishing', 'history', 'daily', 'settings'];
    const shown = legacy.filter((k) => {
        const start = html.indexOf('id="ap2-panel-' + k + '"');
        if (start < 0) return true;
        const tag = html.slice(start, html.indexOf('>', start) + 1);
        return !/\shidden(\s|>|$)/.test(tag);
    });
    must(shown.length === 0, `legacy panels not hidden: ${shown.join(',')}`);
    return `${legacy.length} legacy panels hidden`;
});

/* ----------------------------------------------------------------- shell */
check('autopilot-v2.js: KEYS are exactly analyze + saved', () => {
    must(/var KEYS = \['analyze', 'saved'\];/.test(shell), 'KEYS is not the two-tab set');
    must(/var LEGACY_KEYS = \[/.test(shell), 'legacy mount keys not declared');
    must(/setTab: function \(key\) \{\s*if \(KEYS\.indexOf\(key\) < 0\) return false;/.test(shell), 'helpers.setTab guard missing');
    return 'ok';
});

check('autopilot-v2.js: lands on analyze and keeps the live tracker there', () => {
    must(/_tab: 'analyze'/.test(shell), 'default tab is not analyze');
    must(/key === 'analyze' \|\| key === 'saved'/.test(shell), 'tracker preservation does not cover analyze/saved');
    must(/viewMod\.setView\(key\)/.test(shell), 'setView is not called before rendering');
    return 'ok';
});

check('autopilot-v2.js: no legacy tab switching left', () => {
    must(!/classList\.add\('show-legacy'\)/.test(shell), 'a code path still enters the legacy workspace');
    must(/openLegacy: function \(key, id\)[\s\S]{0,600}self\._setTab\('saved', true\)/.test(shell), 'openLegacy does not route to the detail');
    must(/showHome: function \(\) \{\s*self\._setTab\('analyze'\)/.test(shell), 'showHome does not return to Analyze');
    return 'ok';
});

check('autopilot-v2.js: native form fields keep their default click behaviour', () => {
    must(/var isField = tag === 'INPUT' \|\| tag === 'SELECT' \|\| tag === 'TEXTAREA'/.test(shell), 'field guard missing');
    must(/if \(!isField\) e\.preventDefault\(\);/.test(shell), 'inputs are still preventDefault-ed');
    return 'ok';
});

check('autopilot-v2.js: the Saved tab badge follows the channel count', () => {
    must(/byId\('ap2-saved-count'\)/.test(shell), 'badge not updated');
    return 'ok';
});

/* ------------------------------------------------------------------ home */
check('ap-home.js: Analyze tab is the reference card (label, input, CTA)', () => {
    must(/class="ah-nc-card"/.test(home), 'reference card missing');
    must(/ah-nc-eyebrow/.test(home) && /YouTube channel to analyze/i.test(home), 'field label missing');
    must(/id="ap2-home-source"/.test(home), 'channel input missing');
    must(/button\(esc, 'home-analyze'/.test(home), 'Analyze action missing');
    must(/ah-nc-cta/.test(home), 'primary button class missing');
    return 'ok';
});

check('ap-home.js: live preview card is wired to the channel lookup', () => {
    must(home.includes('id="ap2-channel-preview"'), 'preview card markup missing');
    must(/ytDataChannelLookup\(\{ source: source \}\)/.test(home), 'lookup IPC not called');
    must(/previewSeq/.test(home), 'stale lookup guard missing');
    must(/card\.outerHTML = previewMarkup/.test(home), 'in-place preview paint missing');
    return 'ok';
});

check('ap-home.js: the stepper only appears with a run', () => {
    must(/ui\.live\.active \|\| ui\.live\.finished \|\| ui\.live\.failed \|\| ui\.stages\.length \|\| ui\.stageChannel/.test(home),
        'idle tracker is not gated');
    return 'ok';
});

check('ap-home.js: saved cards are rows with View + AI analysis', () => {
    must(/ah-channel-list/.test(home), 'row list missing');
    must(/button\(esc, 'home-view', 'View'/.test(home), 'View button missing');
    must(home.includes("'home-channel-start'") && home.includes("'AI analysis'"), 'AI analysis button missing');
    must(/home-delete', '', 'ah-btn ah-btn-ghost ah-btn-sm ah-icon-btn'/.test(home), 'icon delete button missing');
    return 'ok';
});

check('ap-home.js: View renders all thirteen phases inline', () => {
    const want = ['research', 'transcripts', 'niche', 'template', 'ideas', 'metadata',
        'thumbnail', 'channel', 'jobs', 'publishing', 'history', 'daily', 'settings'];
    const missing = want.filter((k) => home.indexOf('ah-sec-' + k) < 0);
    must(missing.length === 0, 'missing sections: ' + missing.join(','));
    must(/data-ah-sec="stages"/.test(home), 'stage rows section missing');
    must(/ah-sec-stages/.test(home), 'stage list missing');
    return `${want.length} phases + stages`;
});

check('ap-home.js: no dead workspace launcher left anywhere', () => {
    must(!/home-open-legacy/.test(home), 'a button still links to legacy tabs');
    must(!/Open in workspace/.test(home), 'section heads still offer the workspace');
    must(!/Open Control Room/.test(home), 'the dead overview header is still built');
    return 'ok';
});

check('ap-home.js: Analyze lands on the saved detail and surfaces real errors', () => {
    must(/helpers\.setTab\('saved'\)/.test(home), 'Analyze does not switch to Saved channels');
    must(/res\.error \|\| res\.message/.test(home), 'failure text ignores res.error');
    must(/ui\.selectedId = id;[\s\S]{0,160}ui\.tab = 'detail';/.test(home), 'AI analysis does not open the detail');
    return 'ok';
});

check('ap-home.js: logos keep a fallback behind the remote image', () => {
    must(/ah-logo-fallback/.test(home), 'card logo fallback missing');
    must(/ah-preview-fallback/.test(home), 'preview avatar fallback missing');
    must(/onerror="this\.remove\(\)"/.test(home), 'failed images are not removed');
    return 'ok';
});

/* --------------------------------------------------------------- tracker */
check('control-room.js: dot / spinner / check / fail markup', () => {
    ['ar-step-dot', 'ar-step-num', 'ar-step-spin', 'ar-step-check', 'ar-step-fail']
        .forEach((cls) => must(tracker.includes(cls), `missing ${cls}`));
    must(/data-lucide="check"/.test(tracker) && /data-lucide="alert-circle"/.test(tracker), 'icon names invalid for lucide 0.460');
    return 'ok';
});

check('control-room.css: Niche-style stepper + pulse + reduced motion', () => {
    must(/@keyframes arStepPulse/.test(trackerCss), 'arStepPulse missing');
    must(/grid-template-columns: repeat\(auto-fit, minmax\(150px, 1fr\)\)/.test(trackerCss), 'responsive stepper grid missing');
    must(/\.ar-step-spin \{[\s\S]*arStepSpin/.test(trackerCss), 'spinner animation missing');
    must(/prefers-reduced-motion/.test(trackerCss), 'reduced motion block missing');
    return 'ok';
});

check('control-room.css: reference shell - no rail, no outer card', () => {
    must(/\.ar-rail,[\s\S]{0,200}display: none !important/.test(trackerCss), 'rail not hidden');
    must(/#ap2-root\.ar-control-room\.ap2-shell \{[\s\S]{0,200}border: 0/.test(trackerCss), 'outer shell border still drawn');
    return 'ok';
});

check('autopilot-home.css: reference card, rows and phases are styled', () => {
    ['.ah-nc-card', '.ah-nc-cta', '.ah-channel-list', '.ah-picked-angle',
        '.ah-sec', '.ah-brief', '.ah-kv', '.ah-video-row', '.ah-transcript-text',
        '.ah-script-sample', '.ah-angle-row', '.ah-stage-list', '.ah-page-head-main',
        '.ah-logo-fallback', '.ah-preview-fallback']
        .forEach((sel) => must(homeCss.includes(sel), `missing rule ${sel}`));
    const open = (homeCss.match(/\{/g) || []).length;
    const close = (homeCss.match(/\}/g) || []).length;
    must(open === close, `unbalanced braces ${open}/${close}`);
    return 'ok';
});

/* ---------------------------------------------------------- bridge/engine */
check('main.js: research and transcripts are two visible bridge stages', () => {
    const bridge = main.slice(main.indexOf('async function autopilotEnrichResearch'), main.indexOf("ipcMain.handle('autopilot-action'"));
    must(bridge.includes('youtubeDataApi.fetchResearchContext(source, apiKey, videoLimit)'), 'research step missing');
    must(bridge.includes('youtubeDataApi.fetchTranscriptsWithYtDlp(apiKey, recentVideos, transcriptLimit)'), 'transcript step missing');
    must(!bridge.includes('fetchResearchContextWithTranscripts'), 'old combined call still used in the bridge');
    must(/emitAutopilotStage\(actionId, channelId, 'transcripts', 'running'/.test(bridge), 'transcripts running event missing');
    must(/emitAutopilotStage\(actionId, channelId, 'transcripts', 'failed'/.test(bridge), 'transcripts failure event missing');
    must(/stage: 'transcripts'/.test(bridge), 'caption failure is not attributed to transcripts');
    return 'ok';
});

check('main.js: the UI video and caption limits are honoured (clamped)', () => {
    must(/clampInt\(sourcePayload\.videosToStudy, 1, 15, 9\)/.test(main), 'video limit not clamped');
    must(/clampInt\(sourcePayload\.transcriptLimit, 1, 5, 3\)/.test(main), 'transcript limit not clamped');
    return 'ok';
});

check('youtubeDataApi.js: fetchResearchContext takes a limit', () => {
    must(/async function fetchResearchContext\(source, key, limit\)/.test(ytApi), 'limit parameter missing');
    must(/const count = Math\.max\(1, Math\.min\(15,/.test(ytApi), 'limit clamp missing');
    return 'ok';
});

check('autopilotEngine.js: the bridge owns transcripts', () => {
    const start = engine.indexOf('const BRIDGE_OWNED_STAGES');
    const set = engine.slice(start, engine.indexOf(']);', start));
    must(set.includes("'transcripts'"), 'transcripts not bridge-owned');
    must(!/key === 'transcripts' \|\| key === 'channel_creation'/.test(engine), 'engine still emits a late transcripts running');
    return 'ok';
});

check('videoDubber.js: newest yt-dlp wins, probed once', () => {
    must(/function probeYtDlpVersion/.test(dubber), 'version probe missing');
    must(/ytdlpResolvedPath/.test(dubber), 'resolution cache missing');
    must(/compareVersions\(version, versions\[best\]\) > 0/.test(dubber), 'newest comparison missing');
    return 'ok';
});

check('autopilot.js: dispatch shows the engine message when error is absent', () => {
    must(/\(res && res\.error\) \|\| \(res && res\.message\)/.test(dispatch), 'message fallback missing');
    return 'ok';
});

/* ------------------------------------------------------------------ report */
const failed = checks.filter((c) => !c.pass);
for (const c of checks) {
    console.log(`${c.pass ? 'PASS' : 'FAIL'}  ${c.name}${c.pass ? '' : `\n      -> ${c.detail}`}`);
}
console.log(`\nROUND 56 static: ${checks.length - failed.length}/${checks.length} checks passed.`);
if (failed.length) {
    console.log('FAILED:');
    failed.forEach((c) => console.log(` - ${c.name}: ${c.detail}`));
    process.exit(1);
}
