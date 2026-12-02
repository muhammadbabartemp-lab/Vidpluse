'use strict';
/**
 * ROUND 62 Settings stage verification harness (QA, read-only on product code).
 *
 * Run:  node scripts/test-settings-stage-r62.js
 *
 * Plain Node + vm fake-window. No Electron, no network, no engine requires.
 * If the builder module is not on disk yet the harness prints
 * HARNESS_READY_AWAITING_MODULE and exits 0 (no false failure). Once it exists,
 * every check is asserted against the reference semantics of a-b-v4/templates/index.html
 * apTestMinutes / apTestBandLabel / apPromptsStudioHtml / apFreshnessHtml /
 * apDubbingEffective / apSettingsCareHtml and the ap-home.js stage contract.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const MODULE = path.join(ROOT, 'src/app/assets/js/ap-settings-stage.js');
const MODULE_REL = 'src/app/assets/js/ap-settings-stage.js';
const REF_ROOT = 'E:/Muhammad Babar/DESKTOP-EGN72E6/Data/C/Users/Muhammad Babar/Documents/GitHub/a-b-v4';
const REF_BASELINE = {
    'templates/index.html': 1795436644,
    'Brain/Autopilot/autopilot.py': 1795436932,
    'Brain/Autopilot/channel_creation.py': 1795085284
};
/* Protected files are checked by content hash, not mtime: other agents are
 * actively editing unrelated areas in this workspace. */
const PROTECTED = {
    'src/app/assets/js/ap-research-insights.js': '25d993b438d5106de65f9fb80dd7e969249eb38edeae20446262ce5378fbb61f',
    'src/app/assets/js/transcript-intelligence.js': '19fe7b7acd41b3483f425394f29e5631a65e6fa10c6b18055ea03b63dc0367d7',
};

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' - ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ': ' + detail : ': condition not met')); }
}
function section(title) { console.log('\n== ' + title + ' =='); }
function threw(fn) { try { fn(); return false; } catch (e) { return true; } }
function str(v) { return v === null || v === undefined ? '' : String(v); }
function json(v) { try { return JSON.stringify(v); } catch (e) { return str(v); } }
function rel(p) { return path.relative(ROOT, p).replace(/\\/g, '/'); }

if (!fs.existsSync(MODULE)) {
    console.log('HARNESS_READY_AWAITING_MODULE ' + MODULE_REL);
    process.exit(0);
}

const SOURCE = fs.readFileSync(MODULE, 'utf8');

/* ----------------------------------------------------------- fake browser */
function escFn(v) {
    return str(v).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c];
    });
}
function makeSandbox(values, blobSink) {
    values = values || {};
    const doc = {
        readyState: 'complete',
        addEventListener: function () {},
        removeEventListener: function () {},
        getElementById: function (id) {
            return Object.prototype.hasOwnProperty.call(values, id) ? values[id] : null;
        },
        querySelector: function () { return null; },
        querySelectorAll: function () { return []; },
        createElement: function () {
            return { style: {}, setAttribute: function () {}, appendChild: function () {},
                click: function () {}, parentNode: null };
        },
        head: { appendChild: function () {} },
        body: { appendChild: function () {} }
    };
    const win = { document: doc, confirm: function () { return true; }, prompt: function () { return null; }, AP2: {} };
    const quiet = { log: function () {}, warn: function () {}, error: function () {} };
    const sandbox = {
        window: win, document: doc, console: quiet,
        setTimeout: setTimeout, clearTimeout: clearTimeout,
        Date: Date, Math: Math, JSON: JSON
    };
    if (blobSink) {
        sandbox.Blob = function (parts) { blobSink.push(str(parts && parts[0])); };
        sandbox.URL = { createObjectURL: function () { return 'blob:harness'; },
            revokeObjectURL: function () {} };
    }
    sandbox.globalThis = sandbox;
    return sandbox;
}

let SS = null;
let sandbox = makeSandbox();
section('1. module load, CommonJS, hostile input');
try {
    vm.runInNewContext(SOURCE, sandbox, { filename: MODULE, timeout: 5000 });
    check('module-loads-in-vm', true);
} catch (e) {
    check('module-loads-in-vm', false, String(e && e.message || e));
}
SS = (sandbox.window.AP2 && sandbox.window.AP2.settingsStage) || null;
check('global-window.AP2.settingsStage', !!SS, SS ? Object.keys(SS).length + ' keys' : 'missing');

// CommonJS require must work too (module must not assume a real browser only).
const priorWindow = global.window;
const priorDocument = global.document;
let required = null;
let requireThrew = false;
try {
    global.window = { AP2: {}, confirm: function () { return true; } };
    global.document = sandbox.document;
    delete require.cache[require.resolve(MODULE)];
    required = require(MODULE);
} catch (e) { requireThrew = true; check('commonjs-require', false, String(e && e.message || e)); }
finally { global.window = priorWindow; global.document = priorDocument; }
if (!requireThrew) {
    const cjsApi = required || (global.window && global.window.AP2 && global.window.AP2.settingsStage);
    check('commonjs-require', !!cjsApi && typeof cjsApi.render === 'function',
        cjsApi && typeof cjsApi.render === 'function' ? 'render exported' : 'render missing');
}

if (!SS) {
    check('render-api', false, 'cannot continue without window.AP2.settingsStage');
    console.log('\nTOTAL PASS ' + pass + ' / FAIL ' + fail);
    process.exit(1);
}
check('render-api', typeof SS.render === 'function');
check('bind-api', typeof SS.bind === 'function');

/* ------------------------------------------------------------- test state */
const HOSTILE = '<img src=x onerror=alert(1)><script>window.__r62xss=1</script>"\'&';
const CH_A = {
    id: 'ch-A', name: 'Channel A', source: 'https://example/@a', avatarOn: true,
    voiceMode: 'manual', voice: 'voice-a', testMode: true, testLengthMinutes: 5,
    videosPerDay: 3, targetLengthMin: 6, targetLengthMax: 12,
    weekPlan: { mon: 2, tue: 1 }, visualMode: 'web', videoBuildMode: 'full_visuals',
    dubbingLanguages: ['German'], avatarPrompt: 'guide-' + HOSTILE,
    thumbnailPromptInstructions: 'THUMB {VIDEO_TITLE} {SPECIFIC_QUOTATIONS}',
    prompts: { phase1: 'Title: {VIDEO_TITLE}\nSummary: {VIDEO_SUMMARY}' }
};
const CH_B = {
    id: 'ch-B', name: 'Channel B', source: 'https://example/@b', voice: 'voice-b',
    visualMode: 'ai_images', dubbingLanguages: null, testLengthMinutes: 0.5
};
function makeState(channel) {
    return {
        channels: [CH_A, CH_B],
        settings: {
            channels: {
                'ch-A': { testLengthMinutes: 5, videoBuildMode: 'full_visuals', dubbingFollowMain: false,
                    dubbingLanguages: ['German'], avatarPrompt: 'guide-' + HOSTILE,
                    weekPlan: { mon: 2 }, targetLengthMin: 6, targetLengthMax: 12 },
                'ch-B': { testLengthMinutes: 0.5, dubbingFollowMain: true, dubbingLanguages: null }
            },
            prompts: { phase1: 'Title: {VIDEO_TITLE}\nSummary: {VIDEO_SUMMARY}', brand_names: 'NAME: x | WHY: y' },
            care: {
                summaries: { rows: [{ channel: 'Channel A', rows: [{ label: 'Voice', value: 'voice-a', help: 'h' }] }] },
                changes: { rows: [{ at: '2026-12-01T00:00:00Z', what: 'voice', change: 'a -> b' }] },
                risky: { rows: [] }, sets: { rows: [] }
            },
            freshness: [{ name: 'Channel A', stale: false }, { name: 'Channel B', stale: true }],
            mainDubbingLanguages: ['French', 'Spanish']
        }
    };
}
const calls = [];
function makeHelpers(tag, capture, uiContext) {
    return {
        esc: escFn,
        action: function (name, payload) {
            if (capture) capture.push({ tag: tag,
                uiAction: uiContext && uiContext.action ? str(uiContext.action) : '',
                name: str(name), payload: payload });
            return { ok: true, results: [{ name: 'step', status: 'pass', elapsed_ms: 1 }], channel: {}, path: 'exports/x.zip' };
        },
        state: function () { return makeState(CH_A); },
        refresh: function () {},
        toast: { success: function () {}, error: function () {} },
        allChannels: function (st) { return (st && st.channels) || []; },
        currentChannel: function () { return CH_A; },
        setCurrent: function () {}
    };
}
let html = '';
let renderThrew = null;
try { html = SS.render(escFn, CH_A, makeState(CH_A), makeHelpers('A', calls)); }
catch (e) { renderThrew = String(e && e.message || e); }
check('normal-render-no-throw', !renderThrew, renderThrew || 'string length ' + html.length);
check('normal-render-returns-string', typeof html === 'string' && html.length > 500, 'length ' + html.length);
if (typeof html !== 'string') html = '';

/* hostile / missing inputs must never throw and must never emit raw markup */
const hostileInputs = [
    ['undefined', [undefined, undefined, undefined, undefined]],
    ['null', [null, null, null, null]],
    ['empty-objects', [{}, {}, {}, {}]],
    ['primitives', [7, 'oops', [], 42]],
    ['hostile-values', [escFn,
        { id: HOSTILE, name: HOSTILE, avatar_thumb_guideline: HOSTILE, voice: HOSTILE },
        { settings: { channels: { [HOSTILE]: HOSTILE }, prompts: HOSTILE, care: HOSTILE, freshness: HOSTILE } },
        { esc: null, action: null, refresh: null }]]
];
hostileInputs.forEach(function (entry) {
    let out = '';
    let err = null;
    try { out = SS.render.apply(null, entry[1]); } catch (e) { err = String(e && e.message || e); }
    check('hostile-render-no-throw-' + entry[0], !err, err || 'ok');
    const text = str(out);
    // Safe means either the hostile string is rejected, or it is HTML-escaped.
    // In both cases no raw script/onerror marker and no raw payload may appear.
    check('hostile-render-escaped-' + entry[0],
        text.indexOf('<script') < 0 && !/<img\b[^>]*\sonerror\s*=/i.test(text) &&
        text.indexOf(HOSTILE) < 0,
        'len ' + text.length);
    check('hostile-render-finite-' + entry[0],
        !/NaN|Infinity|\[object Object\]|undefined/.test(text), 'no NaN/Infinity/undefined');
});

/* ------------------------------------------------- 2. feature groups */
section('2. render feature groups');
const FEATURES = [
    ['avatar', /avatar/i],
    ['test length', /test mode length|test length/i],
    ['voice', /voice/i],
    ['videos per day', /videos per day/i],
    ['video length', /video length/i],
    ['weekday plan', /plan for each weekday|weekday plan/i],
    ['image style', /image style/i],
    ['visual source', /visuals for this channel|visual source/i],
    ['build mode', /build(?:s)? videos|build mode/i],
    ['output package', /output package/i],
    ['dubbing', /dubbing/i],
    ['settings care', /settings you can trust|settings care/i],
    ['portability/export', /export this channel|portability/i],
    ['prompts studio', /prompts studio/i],
    ['test-all', /test all/i],
    ['freshness', /freshness/i],
    ['diagnostics', /diagnostics/i]
];
FEATURES.forEach(function (f) {
    check('feature-' + f[0].replace(/\s+/g, '-'), f[1].test(html), 'render contains ' + f[0]);
});
['channels-update', 'settings-update', 'test-all', 'export-channel', 'channels-research'].forEach(function (a) {
    check('source-action-' + a, SOURCE.indexOf(a) >= 0, 'action present in module source');
});

/* --------------------------------- 3. dual local markers / no double dispatch */
section('3. local action markers');
const controls = [];
const controlRe = /<(button|select|textarea|input)\b([^>]*)>/gi;
let cm;
while ((cm = controlRe.exec(html))) {
    const tag = cm[1];
    const attrs = cm[2];
    function attr(name) {
        const r = new RegExp('\\b' + name + '\\s*=\\s*"([^"]*)"', 'i').exec(attrs);
        if (r) return r[1];
        return new RegExp('\\b' + name + '\\b', 'i').test(attrs) ? '' : null;
    }
    const act = attr('data-ahs-action');
    if (act === null) continue;
    controls.push({ tag: tag, action: str(act), attrs: attrs, hasAhs: true,
        hasLocal: attr('data-ap2-local') !== null, hasAp2Action: attr('data-ap2-action') !== null,
        id: str(attr('id')) });
}
check('interactive-controls-found', controls.length >= 8, controls.length + ' local controls');
check('all-controls-have-data-ap2-local', controls.length > 0 && controls.every(function (c) { return c.hasLocal; }),
    controls.filter(function (c) { return !c.hasLocal; }).map(function (c) { return c.action; }).join(',') || 'all marked');
check('no-global-data-ap2-action-on-local-controls', controls.every(function (c) { return !c.hasAp2Action; }),
    controls.filter(function (c) { return c.hasAp2Action; }).map(function (c) { return c.action; }).join(',') || 'none');
let SHELL_SOURCE = '';
try { SHELL_SOURCE = fs.readFileSync(path.join(ROOT, 'src/app/assets/js/autopilot-v2.js'), 'utf8'); } catch (_) {}
check('shell-router-skips-local-controls',
    /closest\(\s*['"]\[data-ap2-action\]['"]\s*\)[\s\S]{0,300}isLocalControl\(el\)\)\s*return/.test(SHELL_SOURCE),
    'a local control must not be dispatched twice by the shell router');
check('source-uses-ahs-action', SOURCE.indexOf('data-ahs-action') >= 0);
check('source-uses-ap2-local', SOURCE.indexOf('data-ap2-local') >= 0);
const ACTIONS = Array.from(new Set(controls.map(function (c) { return c.action; })));

/* --------------------------------------------------- 4. pure helper logic */
section('4. pure helpers (reference semantics)');
function pick(names) {
    for (let i = 0; i < names.length; i++) {
        if (SS && typeof SS[names[i]] === 'function') return { name: names[i], fn: SS[names[i]] };
    }
    return null;
}
const P = {
    minutes: pick(['testMinutes', 'testLength', 'clampTestLength', 'normalizeTestLength', 'apTestMinutes']),
    band: pick(['testBandLabel', 'testLengthLabel', 'apTestBandLabel']),
    build: pick(['buildModeLabel', 'apBuildModeLabel']),
    freshRows: pick(['freshnessRows', 'normalizeFreshness']),
    freshStale: pick(['freshnessStaleCount', 'staleCount']),
    promptTokens: pick(['promptTokens', 'lintTokens', 'tokensFor']),
    promptLint: pick(['promptLint', 'lintPrompt']),
    summary: pick(['settingsSummary', 'normalizeSettingsSummary']),
    changeLog: pick(['changeLogRows', 'normalizeChangeLog']),
    dubPinned: pick(['dubbingPinned', 'isDubbingPinned']),
    dubEffective: pick(['dubbingEffective', 'effectiveDubbingLanguages'])
};
Object.keys(P).forEach(function (k) {
    check('export-' + k, !!P[k], P[k] ? P[k].name : 'missing (looked for: ' + JSON.stringify({
        minutes: ['testMinutes', 'testLength', 'clampTestLength', 'normalizeTestLength', 'apTestMinutes'],
        band: ['testBandLabel', 'testLengthLabel', 'apTestBandLabel'],
        build: ['buildModeLabel', 'apBuildModeLabel'],
        freshRows: ['freshnessRows', 'normalizeFreshness'],
        freshStale: ['freshnessStaleCount', 'staleCount'],
        promptTokens: ['promptTokens', 'lintTokens', 'tokensFor'],
        promptLint: ['promptLint', 'lintPrompt'],
        summary: ['settingsSummary', 'normalizeSettingsSummary'],
        changeLog: ['changeLogRows', 'normalizeChangeLog'],
        dubPinned: ['dubbingPinned', 'isDubbingPinned'],
        dubEffective: ['dubbingEffective', 'effectiveDubbingLanguages']
    }[k]) + ')');
});
function safe(fn, a, b) {
    let out;
    try { out = fn(a, b); } catch (e) { return { threw: String(e && e.message || e) }; }
    return { value: out };
}
function asArray(v) {
    if (Array.isArray(v)) return v;
    if (v && typeof v === 'object') {
        if (Array.isArray(v.rows)) return v.rows;
        if (Array.isArray(v.results)) return v.results;
        if (Array.isArray(v.channels)) return v.channels;
    }
    return [];
}
function finite(v) { const n = Number(v); return isFinite(n) ? n : null; }
function tokenStrings(v) {
    return asArray(v).map(function (t) {
        if (typeof t === 'string') return t;
        if (t && typeof t === 'object') return str(t.token || t.name || t.key || t.text);
        return '';
    }).filter(Boolean);
}
function listOf(v) {
    if (Array.isArray(v)) return v.map(str);
    if (typeof v === 'string') return v.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    return asArray(v).map(str);
}

if (P.minutes) {
    const cases = [[0.5, 0.5], [1, 1], [5, 5], [60, 60], [0.7, 0.5], [1.9, 1], [61, 60], [0, 1], [-4, 1], [null, 1], [undefined, 1], [NaN, 1], ['5', 5]];
    let bad = [];
    cases.forEach(function (c) {
        const r = safe(P.minutes.fn, c[0]);
        if (r.threw || finite(r.value) !== c[1]) bad.push(json(c[0]) + '=>' + (r.threw || json(r.value)));
    });
    check('test-minutes-clamp-labels', bad.length === 0, bad.length ? bad.join(' | ') : '0.5/1/5/60 + bounds ok');
    const hostile = safe(P.minutes.fn, HOSTILE);
    check('test-minutes-hostile-finite', !hostile.threw && finite(hostile.value) !== null && finite(hostile.value) >= 0,
        hostile.threw || json(hostile.value));
}
if (P.band) {
    const cases = [
        [0.5, /30 seconds/i], [1, /1 minute \(100.{0,3}150 words\)/],
        [5, /5 minutes \(675.{0,3}825 words\)/], [60, /60 minutes \(8,?100.{0,3}9,?900 words\)/]
    ];
    let bad = [];
    cases.forEach(function (c) {
        const r = safe(P.band.fn, c[0]);
        if (r.threw || !c[1].test(str(r.value))) bad.push(c[0] + '=>' + (r.threw || str(r.value)));
    });
    check('test-band-label', bad.length === 0, bad.length ? bad.join(' | ') : '0.5/1/5/60 labels ok');
    const hostile = safe(P.band.fn, HOSTILE);
    check('test-band-hostile-no-throw', !hostile.threw && !/NaN|Infinity/.test(str(hostile.value)), hostile.threw || str(hostile.value));
}
if (P.build) {
    const a = safe(P.build.fn, 'audio_static_thumbnail');
    const b = safe(P.build.fn, 'full_visuals');
    check('build-mode-label', !a.threw && !b.threw && /Audio \+ one static thumbnail/i.test(str(a.value)) &&
        /Full visuals/i.test(str(b.value)), (a.threw || str(a.value)) + ' / ' + (b.threw || str(b.value)));
}
if (P.freshRows) {
    const a = safe(P.freshRows.fn, null);
    const b = safe(P.freshRows.fn, { rows: [{ name: 'x', stale: true }] });
    check('freshness-rows-safe', !a.threw && Array.isArray(a.value) && a.value.length === 0 &&
        !b.threw && asArray(b.value).length === 1, a.threw || json(a.value));
}
if (P.freshStale) {
    const rows = [{ stale: true }, { stale: false }, { stale: true }, {}];
    const a = safe(P.freshStale.fn, rows);
    const b = safe(P.freshStale.fn, null);
    check('freshness-stale-logic', !a.threw && finite(a.value) === 2 && !b.threw && finite(b.value) === 0,
        (a.threw || json(a.value)) + ' / ' + (b.threw || json(b.value)));
    const hostile = safe(P.freshStale.fn, HOSTILE);
    check('freshness-stale-hostile', !hostile.threw && finite(hostile.value) !== null, hostile.threw || json(hostile.value));
}
const TOKENS = {
    thumbnail: ['{VIDEO_TITLE}', '{VIDEO_SUMMARY}', '{SPECIFIC_QUOTATIONS}'],
    angle_micro: ['ANGLE:', 'SCORE:', 'TITLES:'],
    angle_bend: ['ANGLE:', 'SCORE:', 'TITLES:'],
    brand_names: ['NAME:', 'BEST:'],
    brand_description: ['{CHANNEL_NAME}'],
    phase1: ['{VIDEO_TITLE}', '{VIDEO_SUMMARY}']
};
if (P.promptTokens) {
    let bad = [];
    Object.keys(TOKENS).forEach(function (tab) {
        const r = safe(P.promptTokens.fn, tab);
        const got = tokenStrings(r.value);
        if (r.threw || !TOKENS[tab].every(function (t) { return got.indexOf(t) >= 0; }))
            bad.push(tab + '=>' + (r.threw || json(got)));
    });
    check('prompt-token-checks', bad.length === 0, bad.length ? bad.join(' | ') : 'all tabs');
    const hostile = safe(P.promptTokens.fn, HOSTILE);
    check('prompt-tokens-hostile-no-throw', !hostile.threw, hostile.threw || json(tokenStrings(hostile.value).length));
}
if (P.promptLint) {
    let bad = [];
    Object.keys(TOKENS).forEach(function (tab) {
        const text = TOKENS[tab].join(' ') + ' body';
        const r = safe(P.promptLint.fn, tab, text);
        if (r.threw) bad.push(tab + ' threw');
    });
    const empty = safe(P.promptLint.fn, 'phase1', '');
    check('prompt-lint-token-checks', bad.length === 0 && !empty.threw,
        bad.length ? bad.join(' | ') : 'tokens recognised; empty allowed');
}
if (P.summary) {
    const a = safe(P.summary.fn, null);
    const b = safe(P.summary.fn, { rows: [{ channel: 'Channel A', rows: [] }] });
    check('settings-summary-handling', !a.threw && asArray(a.value).length === 0 && !b.threw && asArray(b.value).length === 1,
        (a.threw || json(a.value)) + ' / ' + (b.threw || json(b.value)));
}
if (P.changeLog) {
    const a = safe(P.changeLog.fn, null);
    const b = safe(P.changeLog.fn, { rows: [{ at: '2026-12-01', what: 'voice', change: 'x' }] });
    check('changelog-handling', !a.threw && asArray(a.value).length === 0 && !b.threw && asArray(b.value).length === 1,
        (a.threw || json(a.value)) + ' / ' + (b.threw || json(b.value)));
}
if (P.dubPinned) {
    const a = safe(P.dubPinned.fn, { dubbingLanguages: ['German'] });
    const b = safe(P.dubPinned.fn, { dubbingLanguages: null });
    const c = safe(P.dubPinned.fn, null);
    check('dubbing-pinned-logic', !a.threw && a.value === true && !b.threw && b.value === false &&
        !c.threw && c.value === false, [a, b, c].map(function (x) { return x.threw || json(x.value); }).join('/'));
}
if (P.dubEffective) {
    const a = safe(P.dubEffective.fn, { dubbingLanguages: ['German'] }, ['French', 'Spanish']);
    const b = safe(P.dubEffective.fn, { dubbingLanguages: null }, ['French', 'Spanish']);
    const c = safe(P.dubEffective.fn, null, null);
    check('dubbing-follow-main-effective-list',
        !a.threw && json(listOf(a.value)) === json(['German']) &&
        !b.threw && json(listOf(b.value)) === json(['French', 'Spanish']) &&
        !c.threw && Array.isArray(c.value),
        [a, b, c].map(function (x) { return x.threw || json(x.value); }).join('/'));
}

/* ROUND 62 regression: prompts must be stored where stage 8 and the engine
 * actually read them, and a full reset must clear channel-level overrides. */
{
    const scoped = Object.assign({}, CH_A, {
        prompts: Object.assign({}, CH_A.prompts, { phase1: 'CHANNEL SCOPED PHASE1' })
    });
    const scopedState = makeState(scoped);
    scopedState.settings.prompts.phase1 = 'GLOBAL ORPHAN PHASE1';
    const scopedHtml = str(SS.render(escFn, scoped, scopedState, makeHelpers('scope', null)));
    check('prompts-read-channel-scope',
        scopedHtml.indexOf('CHANNEL SCOPED PHASE1') >= 0 && scopedHtml.indexOf('GLOBAL ORPHAN PHASE1') < 0,
        scopedHtml.indexOf('CHANNEL SCOPED PHASE1') >= 0 ? 'channel prompt rendered' : 'channel prompt missing');
    check('prompt-blur-writes-channel-prompts',
        /case 'prompt-blur'/.test(SOURCE) &&
        /prompts\[tab\] = raw;[\s\S]{0,400}channels-update/.test(SOURCE),
        'prompt blur must patch channel.prompts, not write-only settings.prompts');
    const resetPatch = typeof SS.channelResetPatch === 'function'
        ? SS.channelResetPatch({ schedule: { videosPerDay: 9, mon: 2 }, voice: { name: 'old' },
            avatarOn: true, avatarPrompt: 'old', thumbnailPromptInstructions: 'old',
            prompts: { phase1: 'old' }, testMode: true })
        : null;
    check('reset-clears-channel-overrides', !!resetPatch &&
        resetPatch.voice === '' && resetPatch.avatarPrompt === '' &&
        resetPatch.thumbnailPromptInstructions === '' && json(resetPatch.prompts) === '{}' &&
        resetPatch.testMode === false && resetPatch.schedule.videosPerDay === 1 &&
        resetPatch.schedule.mon === 2,
        resetPatch ? json(resetPatch) : 'channelResetPatch not exported');
    let deep = { leaf: 'kept' };
    for (let i = 0; i < 8; i++) deep = { child: deep };
    const clean = typeof SS.careValue === 'function' ? SS.careValue(deep, 0) : null;
    check('care-import-keeps-legitimate-depth', !!clean && clean.child.child.child.child.child.child.child.child.leaf === 'kept',
        'legitimate settings snapshot must survive import');
}

/* ---------------------------------- 5. bounded, channel-keyed state writes */
section('5. state write safety');
function makeElement(actionName, id, props) {
    const el = {
        tagName: 'BUTTON',
        getAttribute: function (n) {
            if (n === 'data-ahs-action') return actionName;
            if (n === 'data-ap2-local') return '';
            if (n === 'id') return id || '';
            if (n === 'data-ahs-field') return this.field || null;
            return null;
        },
        matches: function (sel) {
            if (sel.indexOf('data-ahs-action') >= 0) return true;
            if (sel.indexOf('data-ap2-local') >= 0) return true;
            if (sel.indexOf('button') >= 0) return true;
            return false;
        },
        value: '', checked: false,
        dataset: { tab: 'phase1' },
        hasAttribute: function (n) { return n === 'data-ahs-field' ? !!this.field : false; }
    };
    if (props && props.dataset) el.dataset = props.dataset;
    if (props) Object.assign(el, props);
    el.closest = function (sel) { return el.matches(sel) ? el : null; };
    return el;
}
function makeRoot(cid, values) {
    const listeners = {};
    const rootCid = str(cid || 'ch-A');
    const root = {
        __listeners: listeners,
        tagName: 'DIV',
        addEventListener: function (type, fn) { (listeners[type] || (listeners[type] = [])).push(fn); },
        querySelector: function (sel) {
            const m = /data-ahs-field="([^"]+)"/.exec(str(sel));
            return (m && values && values[m[1]]) || null;
        },
        querySelectorAll: function () { return []; },
        contains: function () { return true; },
        classList: { contains: function (name) { return name === 'ahs-root'; } },
        dataset: {},
        setAttribute: function () {},
        getAttribute: function (name) { return name === 'data-channel' ? rootCid : null; }
    };
    return root;
}
function fire(root, actionName, confirmValue, uiContext, props) {
    const oldConfirm = sandbox.window.confirm;
    if (uiContext) {
        uiContext.action = actionName;
        uiContext.confirmCalls = uiContext.confirmCalls || 0;
    }
    sandbox.window.confirm = function (message) {
        if (uiContext) {
            uiContext.confirmCalls++;
            (uiContext.confirmLog || (uiContext.confirmLog = [])).push({
                action: actionName, message: str(message)
            });
        }
        return confirmValue !== false;
    };
    const el = makeElement(actionName, '', props);
    const ev = { target: { closest: function (sel) { return el.matches(sel) ? el : null; } },
        preventDefault: function () {}, stopPropagation: function () {}, type: 'click' };
    let err = null;
    try { (root.__listeners.click || []).forEach(function (fn) { fn(ev); }); }
    catch (e) { err = String(e && e.message || e); }
    sandbox.window.confirm = oldConfirm;
    return err;
}
function idOf(payload) {
    if (!payload || typeof payload !== 'object') return '';
    const nested = (payload.patch && payload.patch.settings && payload.patch.settings.channels) ||
        (payload.settings && payload.settings.channels);
    const nestedIds = nested && typeof nested === 'object' ? Object.keys(nested) : [];
    return str(payload.id || payload.channelId || payload.channel_id ||
        (payload.channel && payload.channel.id) || (payload.data && payload.data.id) ||
        (nestedIds.length === 1 ? nestedIds[0] : ''));
}

/* The Settings markup uses data-ahs-field, not id, on inputs/textareas.
 * Seed every rendered field so oversized-write assertions exercise real
 * valueOf() lookups instead of silently falling back to defaults. */
function seedFields(html, value, checked) {
    const values = {};
    const tagRe = /<(?:input|textarea|select)\b([^>]*)>/gi;
    let tm;
    while ((tm = tagRe.exec(html))) {
        const f = /\bdata-ahs-field\s*=\s*"([^"]*)"/i.exec(tm[1]);
        if (f) values[f[1]] = { value: str(value), checked: !!checked };
    }
    return values;
}
function exercise(channel, tag, confirmValue) {
    const st = makeState(channel);
    const out = str(SS.render(escFn, channel, st, makeHelpers(tag, null)));
    const values = seedFields(out, 'x'.repeat(20000), true);
    // Valid JSON and a real donor channel are required for the destructive
    // controls to reach their confirm gate instead of failing validation first.
    values.careImport = { value: '{"settings":{"channels":{"' + str(channel && channel.id) + '":{}}}}', checked: false };
    values.bundleImport = { value: '{"prompts":{"phase1":"imported"}}', checked: false };
    const channels = st && Array.isArray(st.channels) ? st.channels : [];
    const donor = channels.map(function (c) { return str(c && c.id); }).filter(function (id) {
        return id && id !== str(channel && channel.id);
    })[0] || 'ch-B';
    values.copyFrom = { value: donor, checked: false };
    const localSandbox = makeSandbox(values);
    // bind() is from the original sandbox; give it this document for getElementById.
    const priorDoc = sandbox.document;
    sandbox.document = localSandbox.document;
    const r = makeRoot(channel && channel.id, values);
    const captured = [];
    const uiContext = { action: '', confirmCalls: 0 };
    let bindErr = null;
    try { SS.bind(r, makeHelpers(tag, captured, uiContext)); } catch (e) { bindErr = String(e && e.message || e); }
    const errs = [];
    const firedActions = [];
    ACTIONS.forEach(function (a) {
        const props = a === 'care-reset' ? { dataset: { id: str(channel && channel.id), tab: 'phase1' } } :
            (a === 'set-use' ? { dataset: { name: 'qa-set', tab: 'phase1' } } : undefined);
        const e = fire(r, a, confirmValue, uiContext, props);
        firedActions.push(a);
        if (e) errs.push(a + ': ' + e);
    });
    sandbox.document = priorDoc;
    return { bindErr: bindErr, errs: errs, captured: captured, html: out,
        values: values, uiContext: uiContext, firedActions: firedActions };
}

const runA = exercise(CH_A, 'A', true);
check('bind-no-throw', !runA.bindErr, runA.bindErr || 'ok');
check('dispatch-no-throw-all-actions', runA.errs.length === 0, runA.errs.join(' | ') || ACTIONS.length + ' actions');
check('actions-dispatched-at-all', runA.captured.length > 0, runA.captured.length + ' calls');
check('oversized-fields-seeded', Object.keys(runA.values).length >= 8 &&
    str(runA.values.voiceText && runA.values.voiceText.value).length === 20000 &&
    str(runA.values.avatarGuide && runA.values.avatarGuide.value).length === 20000,
    Object.keys(runA.values).length + ' fields seeded');
const oversized = runA.captured.filter(function (c) { return json(c.payload).length > 200000; });
check('writes-bounded', oversized.length === 0, oversized.length ? json(oversized[0].payload).length + ' bytes' : 'all <= 200KB');
const cappedVoice = runA.captured.filter(function (c) {
    return c.payload && c.payload.patch && typeof c.payload.patch.voice === 'string' &&
        str(c.payload.patch.voice).length === 120;
});
const cappedGuide = runA.captured.filter(function (c) {
    return c.payload && c.payload.patch && typeof c.payload.patch.avatarPrompt === 'string' &&
        str(c.payload.patch.avatarPrompt).length === 2000;
});
check('oversized-fields-are-capped-at-write-boundary', cappedVoice.length > 0 && cappedGuide.length > 0,
    'voice=' + cappedVoice.length + ' / avatarGuide=' + cappedGuide.length);
const badSettingsPayloads = runA.captured.filter(function (c) {
    return c.name === 'settings-update' && !(c.payload && c.payload.patch && c.payload.patch.settings);
});
check('settings-update-payload-has-patch', badSettingsPayloads.length === 0,
    badSettingsPayloads.length ? json(badSettingsPayloads[0].payload).slice(0, 160) : 'all settings writes use payload.patch');
function isChannelScoped(c) {
    if (['channels-update', 'test-all', 'export-channel', 'channels-research'].indexOf(c.name) >= 0) return true;
    if (c.name !== 'settings-update' || !c.payload) return false;
    const settings = c.payload.patch && c.payload.patch.settings ? c.payload.patch.settings : (c.payload.settings || null);
    return !!(settings && settings.channels && Object.keys(settings.channels).length === 1);
}
const perChannel = runA.captured.filter(isChannelScoped);
check('writes-keyed-by-channel', perChannel.length > 0 && perChannel.every(function (c) { return idOf(c.payload) === CH_A.id; }),
    perChannel.map(function (c) { return c.name + ':' + (idOf(c.payload) || 'NO_ID'); }).join(','));
function otherChannelUntouched(c, otherId, baselineState) {
    const settings = c.payload && c.payload.patch && c.payload.patch.settings;
    if (!settings || !settings.channels || !settings.channels[otherId]) return true;
    const log = settings.changeLog || [];
    if (log.some(function (row) { return /Defaults everywhere/.test(str(row.what)); })) return true;
    return json(settings.channels[otherId]) === json(baselineState.settings.channels[otherId]);
}
const leakA = runA.captured.filter(function (c) { return !otherChannelUntouched(c, 'ch-B', makeState(CH_A)); });
check('no-channel-leak-in-A', leakA.length === 0,
    leakA.length ? leakA.map(function (c) { return c.name; }).join(',') : 'other channel entry preserved');

const runB = exercise(CH_B, 'B', true);
check('second-channel-dispatch', runB.captured.length > 0 && runB.errs.length === 0, runB.errs.join(' | ') || 'ok');
const leakB = runB.captured.filter(function (c) { return !otherChannelUntouched(c, 'ch-A', makeState(CH_B)); });
check('no-channel-leak-in-B', leakB.length === 0,
    leakB.length ? leakB.map(function (c) { return c.name; }).join(',') : 'other channel entry preserved');
const bPer = runB.captured.filter(isChannelScoped);
check('writes-keyed-by-channel-B', bPer.length === 0 || bPer.every(function (c) { return idOf(c.payload) === CH_B.id; }),
    bPer.map(function (c) { return c.name + ':' + (idOf(c.payload) || 'NO_ID'); }).join(',') || 'none');

function fireTyped(root, actionName, type, props) {
    const el = makeElement(actionName, '', props);
    const ev = type === 'blur'
        ? { target: el, type: type, preventDefault: function () {}, stopPropagation: function () {} }
        : { target: { closest: function () { return el; } }, type: type,
            preventDefault: function () {}, stopPropagation: function () {} };
    let err = null;
    try { (root.__listeners[type] || []).forEach(function (fn) { fn(ev); }); }
    catch (e) { err = String(e && e.message || e); }
    return err;
}
function exerciseTyped(channel) {
    const st = makeState(channel);
    const out = str(SS.render(escFn, channel, st, makeHelpers('typed', null)));
    const values = seedFields(out, 'x', true);
    const localSandbox = makeSandbox(values);
    const priorDoc = sandbox.document;
    sandbox.document = localSandbox.document;
    const r = makeRoot(channel.id, values);
    const captured = [];
    let bindErr = null;
    try { SS.bind(r, makeHelpers('typed', captured)); } catch (e) { bindErr = String(e && e.message || e); }
    const errs = [];
    errs.push(fireTyped(r, 'prompt-blur', 'blur', { value: 'typed prompt text {VIDEO_TITLE}', dataset: { tab: 'phase1' } }));
    errs.push(fireTyped(r, 'visual-change', 'change', { value: 'web' }));
    errs.push(fireTyped(r, 'build-change', 'change', { value: 'audio_static_thumbnail' }));
    errs.push(fireTyped(r, 'weekly-refresh', 'change', { checked: true }));
    sandbox.document = priorDoc;
    return { bindErr: bindErr, errs: errs.filter(Boolean), captured: captured };
}
const typed = exerciseTyped(CH_A);
check('typed-blur-and-change-dispatch', !typed.bindErr && typed.errs.length === 0 && typed.captured.length > 0,
    typed.bindErr || typed.errs.join(' | ') || typed.captured.map(function (c) { return c.name; }).join(','));
check('typed-actions-are-channel-scoped', typed.captured.every(function (c) {
    return c.name !== 'channels-update' || (c.payload && str(c.payload.id) === CH_A.id);
}), typed.captured.map(function (c) { return c.name; }).join(','));

const voiceWrites = runA.captured.filter(function (c) {
    return (c.name === 'channels-update' || c.name === 'variety-update') && c.payload && c.payload.patch &&
        Object.prototype.hasOwnProperty.call(c.payload.patch, 'voice');
});
check('voice-channel-field-is-string', voiceWrites.length > 0 && voiceWrites.every(function (c) {
    return typeof c.payload.patch.voice === 'string';
}), voiceWrites.map(function (c) { return c.name + ':' + typeof c.payload.patch.voice; }).join(',') || 'no voice writes');
const voiceModes = runA.captured.filter(function (c) {
    return c.name === 'variety-update' && c.payload && c.payload.patch &&
        ('voiceMode' in c.payload.patch || 'voiceGender' in c.payload.patch);
});
check('voice-mode-and-gender-reach-engine', voiceModes.length > 0 && voiceModes.every(function (c) {
    return ['automatic', 'manual'].indexOf(c.payload.patch.voiceMode) >= 0 &&
        ['man', 'woman'].indexOf(c.payload.patch.voiceGender) >= 0;
}), voiceModes.map(function (c) { return json(c.payload.patch); }).join(' | ') || 'no engine voice writes');
function fireFieldInput(root, field, value) {
    const el = makeElement('', '', { field: field, value: value });
    const ev = { target: el, type: 'input', preventDefault: function () {}, stopPropagation: function () {} };
    (root.__listeners.input || []).forEach(function (fn) { fn(ev); });
}
const weekRoot = makeRoot(CH_A.id);
SS.bind(weekRoot, makeHelpers('weekdraft', []));
fireFieldInput(weekRoot, 'week-mon', '11');
const weekHtml = str(SS.render(escFn, CH_A, makeState(CH_A), makeHelpers('weekdraft', [])));
check('week-plan-draft-survives-rerender', /data-ahs-field="week-mon"[^>]*value="11"/.test(weekHtml),
    /data-ahs-field="week-mon"[^>]*value="([^"]*)"/.exec(weekHtml) ? RegExp.$1 : 'not rendered');

/* The old assertion compared UI action names to engine action names, so it
 * could never fail. Assert against the UI action recorded at dispatch time. */
const destructiveUI = ACTIONS.filter(function (a) {
    return /^(care-reset|care-reset-all|set-use|copy-settings|avatar-guide-reset|care-import|prompt-reset|bundle-import)$/.test(a);
});
check('destructive-ui-actions-found', destructiveUI.length >= 4, destructiveUI.join(','));
check('confirm-gate-source', SOURCE.indexOf('confirmYes(') >= 0, 'module contains confirm gate');
if (destructiveUI.length) {
    const noConfirm = exercise(CH_A, 'no-confirm', false);
    const bypassed = noConfirm.captured.filter(function (c) {
        return destructiveUI.indexOf(c.uiAction) >= 0;
    });
    check('confirm-gate-not-bypassed', bypassed.length === 0 &&
        noConfirm.uiContext.confirmCalls >= destructiveUI.length,
        bypassed.length ? bypassed.map(function (c) { return c.uiAction + '→' + c.name; }).join(',') :
            noConfirm.uiContext.confirmCalls + ' confirms, ' + destructiveUI.length + ' destructive actions blocked');
    const missingConfirm = destructiveUI.filter(function (a) {
        return !(noConfirm.uiContext.confirmLog || []).some(function (c) { return c.action === a; });
    });
    check('destructive-actions-all-confirm', missingConfirm.length === 0,
        missingConfirm.length ? 'no confirm for ' + missingConfirm.join(',') : destructiveUI.join(',') + ' confirmed');
    // A cancelled prompt-reset deliberately leaves the built-in-default draft
    // in place; clear it with a confirmed pass so later export checks see the
    // saved channel prompt rather than an unrelated draft from this gate.
    exercise(CH_A, 'no-confirm-cleanup', true);
} else {
    check('confirm-gate-not-bypassed', false, 'no destructive action control exposed in render');
    check('destructive-actions-all-confirm', false, 'no destructive action control exposed in render');
}
check('no-raw-unsanitized-html-in-render',
    runA.html.indexOf('<script') < 0 && !/<[^>]*\sonerror\s*=/i.test(runA.html),
    'hostile channel values escaped');
check('avatar-guide-cap-matches-engine', /guide:\s*2000\b/.test(SOURCE) &&
    /key === 'avatarPrompt'/.test(
        fs.readFileSync(path.join(ROOT, 'src/engine/autopilotEngine.js'), 'utf8')),
    'client guide cap 2000 = engine avatarPrompt cap 2000');

/* -------------------------------------------- 6. static scope / no leakage */
section('6. scope gates');
/* mtime-only attribution is invalid here: other agents edit this workspace
 * concurrently. Verify the declared ledger stays inside the explicit scope,
 * then prove protected research/transcript files are byte-identical. */
const BUILDER_FILES = [
    'src/app/assets/js/ap-settings-stage.js',
    'src/app/assets/css/ap-settings-stage.css',
    'src/app/assets/js/ap-home.js',
    'src/app/index.html',
    'ROUND62_SETTINGS_CHANGES.md'
];
const ledgerPath = path.join(ROOT, 'ROUND62_SETTINGS_CHANGES.md');
const ledger = fs.existsSync(ledgerPath) ? fs.readFileSync(ledgerPath, 'utf8') : '';
const declared = BUILDER_FILES.filter(function (p) { return ledger.indexOf(p) >= 0; });
const undeclared = BUILDER_FILES.filter(function (p) { return declared.indexOf(p) < 0; });
check('scope-ledger-covers-allowed-files', undeclared.length === 0,
    undeclared.length ? undeclared.join(', ') : declared.length + ' declared files');
const protectedChanged = Object.keys(PROTECTED).filter(function (p) {
    const full = path.join(ROOT, p);
    if (!fs.existsSync(full)) return true;
    const digest = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
    return digest !== PROTECTED[p];
});
check('scope-no-research-or-transcript-edits', protectedChanged.length === 0,
    protectedChanged.join(', ') || 'protected files byte-identical');
/* Shared CSS is owned by parallel workstreams. Prove the Settings port did
 * not leak its .ahs-* selectors into shared stylesheets instead of hashing
 * a file other rounds legitimately edit. */
const CSS_DIR = path.join(ROOT, 'src/app/assets/css');
const SHARED_CSS = fs.existsSync(CSS_DIR)
    ? fs.readdirSync(CSS_DIR)
        .filter(function (f) { return /\.css$/i.test(f) && f !== 'ap-settings-stage.css'; })
        .map(function (f) { return path.join('src/app/assets/css', f); })
    : [];
const cssLeaks = SHARED_CSS.filter(function (rel) {
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return false;
    const body = fs.readFileSync(full, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    return /\.ahs-[a-zA-Z0-9_-]+\s*[{,:]/.test(body);
});
const settingsCss = path.join(ROOT, 'src/app/assets/css/ap-settings-stage.css');
const settingsCssText = fs.existsSync(settingsCss) ? fs.readFileSync(settingsCss, 'utf8') : '';
const settingsCssOk = /\.ahs-[a-zA-Z0-9_-]+\s*[{,:]/.test(settingsCssText);
check('scope-settings-css-is-isolated', cssLeaks.length === 0 && settingsCssOk,
    cssLeaks.length ? 'leaked into ' + cssLeaks.join(', ') : (settingsCssOk ? 'scoped .ahs-* only' : 'settings CSS missing'));
let refChanged = [];
Object.keys(REF_BASELINE).forEach(function (p) {
    const full = path.join(REF_ROOT, p);
    if (!fs.existsSync(full)) return;
    const m = Math.floor(fs.statSync(full).mtimeMs / 1000);
    if (m !== REF_BASELINE[p]) refChanged.push(p + ':' + m);
});
check('scope-no-reference-workspace-writes', refChanged.length === 0, refChanged.join(', ') || 'reference files unchanged');

/* ------------------------------------------------------ 7. syntax gate */
section('7. syntax gate');
const jsFiles = [
    'src/app/assets/js/ap-settings-stage.js',
    'src/app/assets/js/ap-home.js',
    'scripts/test-settings-stage-r62.js'
];
let syntaxBad = [];
jsFiles.forEach(function (p) {
    try { execFileSync(process.execPath, ['--check', path.join(ROOT, p)], { stdio: 'ignore', windowsHide: true }); }
    catch (e) { syntaxBad.push(p); }
});
check('edited-js-parses', syntaxBad.length === 0, syntaxBad.length ? syntaxBad.join(', ') : jsFiles.length + ' files');
// The full repository syntax gate is run separately by the lead because
// concurrent agents keep adding files while this harness runs. The explicit
// edited-file parse check above remains mandatory.

/* --------------------------- 8. Settings-care prompts round-trip (BUG-941) */
section('8. Settings-care prompts import/export round-trip');
// The paste box itself is bounded to LIMIT.json (20000), so the import fixture
// stays just under that cap; the LIMIT.prompt (20000) cap is asserted directly.
const LONG_PROMPT = 'x'.repeat(19000);
const CANONICAL_PROMPTS = [
    'angle_micro', 'angle_bend', 'phase1', 'phase2', 'phase3', 'thumbnail',
    'brand_names', 'brand_description', 'brand_logo', 'brand_banner'
];
const CARE_IMPORT_JSON = JSON.stringify({
    settings: {
        channels: { 'ch-A': { testLengthMinutes: 7 }, 'ch-GHOST': { testLengthMinutes: 99 } },
        savedSets: [{ name: 'care set' }],
        changeLog: [{ at: '2026-12-01T00:00:00Z', what: 'care import' }],
        prompts: {
            phase1: 'IMPORTED phase1 {VIDEO_TITLE}',
            phase2: LONG_PROMPT,
            angle_micro: 'ANGLE: imported\nSCORE: 9\nTITLES: three titles',
            unknown_key: 'must be dropped',
            brand_names: 42 // non-string must be dropped
        }
    }
});
async function runCareAction(actionName, importText, actionOverride, extraValues, stateOverride) {
    const blobSink = [];
    const fieldValues = Object.assign({ careImport: { value: importText, checked: false } }, extraValues || {});
    const localSandbox = makeSandbox(fieldValues, blobSink);
    const priorDoc = sandbox.document;
    const priorBlob = sandbox.Blob;
    const priorURL = sandbox.URL;
    sandbox.document = localSandbox.document;
    sandbox.Blob = localSandbox.Blob;
    sandbox.URL = localSandbox.URL;
    const r = makeRoot(CH_A.id, fieldValues);
    const captured = [];
    const toasts = { success: [], error: [] };
    const helpers = makeHelpers('care', captured);
    helpers.toast = {
        success: function (m) { toasts.success.push(str(m)); },
        error: function (m) { toasts.error.push(str(m)); }
    };
    if (stateOverride) helpers.state = function () { return stateOverride; };
    if (actionOverride) {
        helpers.action = function (name, payload) {
            captured.push({ tag: 'care', name: str(name), payload: payload });
            return actionOverride(name, payload);
        };
    }
    let bindErr = null;
    try { SS.bind(r, helpers); } catch (e) { bindErr = String(e && e.message || e); }
    const fireErr = fire(r, actionName, true);
    // handleClick is async; let both awaited mutate() calls settle.
    await new Promise(function (resolve) { setTimeout(resolve, 0); });
    sandbox.document = priorDoc;
    sandbox.Blob = priorBlob;
    sandbox.URL = priorURL;
    return { bindErr: bindErr, fireErr: fireErr, captured: captured, toasts: toasts, blobSink: blobSink };
}
function toastSays(toasts, re) {
    return (toasts.success || []).some(function (m) { return re.test(str(m)); });
}
function settingsWritesOf(captured) {
    return captured.filter(function (c) { return c.name === 'settings-update'; });
}
function channelWritesOf(captured) {
    return captured.filter(function (c) { return c.name === 'channels-update'; });
}

async function finish() {
    const exported = await runCareAction('care-export', '');
    check('care-export-binds-and-fires', !exported.bindErr && !exported.fireErr && exported.blobSink.length === 1,
        exported.bindErr || exported.fireErr || exported.blobSink.length + ' blob(s)');
    let careOut = null;
    try { careOut = JSON.parse(exported.blobSink[0] || 'null'); } catch (e) { careOut = null; }
    check('care-export-contains-all-ten-prompts', !!careOut && !!careOut.prompts &&
        Object.keys(careOut.prompts).sort().join(',') === CANONICAL_PROMPTS.slice().sort().join(',') &&
        careOut.prompts.phase1 === CH_A.prompts.phase1,
        careOut ? json(Object.keys(careOut.prompts || {}).sort()) : 'no JSON');
    check('care-export-contains-thumbnail-prompt', !!careOut && !!careOut.prompts &&
        careOut.prompts.thumbnail === CH_A.thumbnailPromptInstructions,
        careOut ? str(careOut.prompts && careOut.prompts.thumbnail) : 'no JSON');
    check('care-export-has-no-dead-settings-prompts', !!careOut && !!careOut.settings &&
        !Object.prototype.hasOwnProperty.call(careOut.settings, 'prompts'),
        careOut ? json(Object.keys(careOut.settings || {})) : 'no JSON');
    const bigState = makeState(CH_A);
    bigState.channels[0].prompts = Object.assign({}, bigState.channels[0].prompts, { phase2: LONG_PROMPT });
    bigState.channels[0].thumbnailPromptInstructions = LONG_PROMPT;
    const bigExport = await runCareAction('care-export', '', null, null, bigState);
    const bigBlob = bigExport.blobSink[0] || '';
    check('care-export-json-is-not-truncated', bigBlob.length > 20000 &&
        bigBlob.trim().charAt(bigBlob.trim().length - 1) === '}' && !!JSON.parse(bigBlob),
        bigBlob.length + ' chars');
    const roundTrip = await runCareAction('care-import', exported.blobSink[0] || '');
    const rtChannel = channelWritesOf(roundTrip.captured)[0];
    const expectedNine = Object.assign({}, careOut.prompts);
    delete expectedNine.thumbnail;
    check('care-export-to-import-roundtrips-channel-prompts', !!rtChannel &&
        !!rtChannel.payload && !!rtChannel.payload.patch &&
        json(rtChannel.payload.patch.prompts) === json(expectedNine),
        rtChannel ? json(Object.keys(rtChannel.payload.patch.prompts || {}).sort()) : 'no channels-update payload');
    check('care-export-to-import-roundtrips-thumbnail-prompt', !!rtChannel &&
        !!rtChannel.payload && !!rtChannel.payload.patch &&
        rtChannel.payload.patch.thumbnailPromptInstructions === careOut.prompts.thumbnail,
        rtChannel ? str(rtChannel.payload.patch.thumbnailPromptInstructions) : 'no channels-update payload');

    const imported = await runCareAction('care-import', CARE_IMPORT_JSON);
    const sw = settingsWritesOf(imported.captured);
    const cw = channelWritesOf(imported.captured);
    const importedSettings = sw[0] && sw[0].payload && sw[0].payload.patch && sw[0].payload.patch.settings;
    const baselineExtras = makeState(CH_A).settings.channels;
    check('care-import-merges-channel-extras', !!importedSettings &&
        !!importedSettings.channels &&
        json(importedSettings.channels['ch-B']) === json(baselineExtras['ch-B']) &&
        !!importedSettings.channels['ch-A'] &&
        importedSettings.channels['ch-A'].testLengthMinutes === 7 &&
        importedSettings.channels['ch-A'].weekPlan &&
        importedSettings.channels['ch-A'].avatarPrompt === baselineExtras['ch-A'].avatarPrompt,
        importedSettings ? json(Object.keys(importedSettings.channels || {})) : 'no settings payload');
    check('care-import-ignores-unknown-channel-ids', !!importedSettings &&
        !!importedSettings.channels &&
        !Object.prototype.hasOwnProperty.call(importedSettings.channels, 'ch-GHOST'),
        importedSettings ? json(Object.keys(importedSettings.channels || {})) : 'no settings payload');
    const copied = await runCareAction('copy-settings', '', null, { copyFrom: { value: 'ch-B', checked: false } });
    const copyWrite = channelWritesOf(copied.captured)[0];
    check('copy-settings-includes-all-prompts', !!copyWrite && !!copyWrite.payload &&
        !!copyWrite.payload.patch && !!copyWrite.payload.patch.prompts &&
        Object.keys(copyWrite.payload.patch.prompts).length === 9 &&
        typeof copyWrite.payload.patch.thumbnailPromptInstructions === 'string',
        copyWrite && copyWrite.payload && copyWrite.payload.patch
            ? json(Object.keys(copyWrite.payload.patch.prompts || {})) : 'no copy payload');
    const noInherit = runA.captured.concat(runB.captured).filter(function (c) {
        return c.name === 'channels-update' && c.payload && c.payload.patch &&
            c.payload.patch.visualMode === 'inherit';
    });
    check('visual-mode-never-writes-inherit', noInherit.length === 0,
        noInherit.length ? json(noInherit[0].payload) : 'concrete modes only');
    const aiState = makeState(CH_A);
    aiState.settings.visualMode = 'ai';
    const aiOut = str(SS.render(escFn, CH_A, aiState, makeHelpers('ai-main', [])));
    check('main-ai-alias-resolves-to-ai-images', aiOut.indexOf('Follow main page (ai_images)') >= 0 &&
        aiOut.indexOf('Now using: ai_images (main page choice saved for this channel)') >= 0,
        /Follow main page \([^)]*\)/.test(aiOut) ? RegExp.$0 : 'alias not resolved');
    const aiReset = typeof SS.channelResetPatch === 'function' ? SS.channelResetPatch(CH_A, aiState) : null;
    check('reset-visual-follows-main-mode', !!aiReset && aiReset.visualMode === 'ai_images',
        aiReset ? str(aiReset.visualMode) : 'no reset patch');
    check('care-import-binds-and-fires', !imported.bindErr && !imported.fireErr,
        imported.bindErr || imported.fireErr || 'ok');
    check('care-import-dispatches-both-actions', sw.length === 1 && cw.length === 1,
        imported.captured.map(function (c) { return c.name; }).join(','));
    const cp = cw[0] && cw[0].payload;
    check('care-import-channels-update-exact-channel', !!cp && cp.id === CH_A.id,
        cp ? str(cp.id) : 'no channels-update payload');
    check('care-import-channels-update-patch-is-prompts-only', !!cp &&
        json(Object.keys(cp.patch || {}).sort()) === json(['prompts']),
        cp ? json(Object.keys(cp.patch || {})) : 'no patch');
    const normalized = cp && cp.patch && cp.patch.prompts;
    check('care-import-prompts-use-canonical-shape', !!normalized &&
        Object.keys(normalized).every(function (k) { return CANONICAL_PROMPTS.indexOf(k) >= 0; }) &&
        json(Object.keys(normalized).sort()) === json(['angle_micro', 'phase1', 'phase2']),
        normalized ? json(Object.keys(normalized).sort()) : 'no prompts');
    check('care-import-prompts-are-bounded', !!normalized &&
        normalized.phase1 === 'IMPORTED phase1 {VIDEO_TITLE}' &&
        str(normalized.phase2).length === LONG_PROMPT.length &&
        str(normalized.phase2).length <= 20000 &&
        str(normalized.angle_micro).indexOf('ANGLE: imported') === 0,
        normalized ? 'phase2 length ' + str(normalized.phase2).length : 'no prompts');
    const capped = typeof SS.carePrompts === 'function'
        ? SS.carePrompts({ phase1: 'y'.repeat(25000), evil: 'z' }) : null;
    check('care-prompts-normalizer-caps-at-limit', !!capped &&
        str(capped.phase1).length === 20000 && !Object.prototype.hasOwnProperty.call(capped, 'evil'),
        capped ? 'phase1 length ' + str(capped.phase1).length : 'carePrompts not exported');
    const thumbJson = JSON.stringify({ prompts: {
        phase1: 'THUMB FIXTURE phase1',
        thumbnail: 'THUMB FIXTURE thumbnail {VIDEO_TITLE}',
        brand_logo: 7
    } });
    const thumbRun = await runCareAction('care-import', thumbJson);
    const thumbCw = channelWritesOf(thumbRun.captured);
    check('care-import-thumbnail-single-channel-patch', thumbCw.length === 1 &&
        thumbCw[0].payload.id === CH_A.id,
        thumbCw.length ? str(thumbCw[0].payload.id) : 'no channels-update');
    check('care-import-thumbnail-patch-has-both-allowlisted-keys', thumbCw.length === 1 &&
        json(Object.keys(thumbCw[0].payload.patch || {}).sort()) ===
            json(['prompts', 'thumbnailPromptInstructions']),
        thumbCw.length ? json(Object.keys(thumbCw[0].payload.patch || {}).sort()) : 'no patch');
    check('care-import-thumbnail-routed-to-channel-field', thumbCw.length === 1 &&
        thumbCw[0].payload.patch.thumbnailPromptInstructions === 'THUMB FIXTURE thumbnail {VIDEO_TITLE}' &&
        json(thumbCw[0].payload.patch.prompts) === json({ phase1: 'THUMB FIXTURE phase1' }) &&
        settingsWritesOf(thumbRun.captured).length === 0,
        thumbCw.length ? json(thumbCw[0].payload.patch) : 'no patch');
    check('care-import-no-settings-prompts-write', sw.length === 1 && !!sw[0].payload &&
        !!sw[0].payload.patch && !!sw[0].payload.patch.settings &&
        !Object.prototype.hasOwnProperty.call(sw[0].payload.patch.settings, 'prompts'),
        sw.length ? json(sw[0].payload && sw[0].payload.patch && sw[0].payload.patch.settings).slice(0, 200) : 'no settings write');
    check('care-import-success-after-both-actions', toastSays(imported.toasts, /Settings read back/),
        imported.toasts.success.join(' | ') || 'no success toast');

    const failSettings = await runCareAction('care-import', CARE_IMPORT_JSON, function (name) {
        return { ok: name !== 'settings-update' };
    });
    check('care-import-no-success-or-channel-write-on-settings-failure',
        !toastSays(failSettings.toasts, /Settings read back/) &&
        channelWritesOf(failSettings.captured).length === 0,
        'success=' + json(failSettings.toasts.success) + ' channelWrites=' + channelWritesOf(failSettings.captured).length);
    const failPrompts = await runCareAction('care-import', CARE_IMPORT_JSON, function (name) {
        return { ok: name !== 'channels-update' };
    });
    check('care-import-no-success-on-prompts-failure',
        !toastSays(failPrompts.toasts, /Settings read back/) &&
        settingsWritesOf(failPrompts.captured).length === 1,
        'success=' + json(failPrompts.toasts.success) + ' settingsWrites=' + settingsWritesOf(failPrompts.captured).length);

    // Real engine dispatch -> getState: prove the exact UI payload is persisted
    // on channel.prompts, not merely recorded by a stub.
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r62-settings-'));
    process.env.VIDPULSE_SETTINGS_DIR = tmpDir;
    let Engine = null;
    try { Engine = require(path.join(ROOT, 'src/engine/autopilotEngine.js')); }
    catch (e) { check('engine-roundtrip-module-loads', false, String(e && e.message || e)); }
    if (Engine) {
        check('engine-roundtrip-module-loads', true);
        const added = await Engine.dispatch('channels-add', { source: '@R62CareImportProof' });
        check('engine-roundtrip-channel-added', added.ok === true && !!added.channel,
            added.error || (added.channel && added.channel.id) || 'no channel');
        if (added.ok === true && added.channel) {
            const engineId = added.channel.id;
            // Use the full care-export -> care-import payload so the engine
            // proves both channel.prompts and thumbnailPromptInstructions persist.
            const enginePatch = (rtChannel && rtChannel.payload && rtChannel.payload.patch) || cp.patch;
            const updated = await Engine.dispatch('channels-update', {
                id: engineId, patch: Object.assign({}, enginePatch)
            });
            check('engine-roundtrip-channels-update-ok', updated.ok === true, updated.error || 'ok');
            const persisted = (Engine.getState().channels || []).find(function (c) { return c.id === engineId; });
            check('engine-imported-prompts-persist-on-channel', !!persisted &&
                json(persisted.prompts || {}) === json(enginePatch.prompts || {}),
                persisted ? json(Object.keys(persisted.prompts || {})) : 'channel missing');
            check('engine-imported-thumbnail-persists-on-channel', !!persisted &&
                !!str(enginePatch.thumbnailPromptInstructions) &&
                persisted.thumbnailPromptInstructions === enginePatch.thumbnailPromptInstructions,
                persisted ? str(persisted.thumbnailPromptInstructions) : 'channel missing');
            check('engine-no-dead-settings-prompts-write',
                Engine.getState().settings === undefined ||
                !Object.prototype.hasOwnProperty.call(Engine.getState().settings, 'prompts'),
                json(Engine.getState().settings || {}).slice(0, 120));
        }
    }

    console.log('\nTOTAL PASS ' + pass + ' / FAIL ' + fail);
    if (fail) process.exitCode = 1;
}
finish().catch(function (e) {
    check('care-roundtrip-section-no-throw', false, String(e && e.message || e));
    console.log('\nTOTAL PASS ' + pass + ' / FAIL ' + fail);
    if (fail) process.exitCode = 1;
});
