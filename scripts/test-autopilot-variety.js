'use strict';
/**
 * Static regression harness for the ROUND 11 "Add Variety" contract.
 *
 * Plain Node `fs` only — zero external dependencies, no Electron, no engine
 * requires, no network. Every fixture is read relative to
 * `path.resolve(__dirname, '..')`. Run from anywhere:
 *
 *   node scripts/test-autopilot-variety.js
 *
 * The harness validates the CONTRACT, not whatever happens to be on disk, so
 * it stays correct before the builder branches are merged. In this worktree
 * the cross-file checks intentionally FAIL until the other builders land;
 * the integrator re-runs after the merge.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const REL = {
    v2: 'src/app/assets/js/autopilot-v2.js',
    html: 'src/app/index.html',
    variety: 'src/app/assets/js/ap-variety.js',
    store: 'src/engine/autopilotStore.js',
    engine: 'src/engine/autopilotEngine.js',
    css: 'src/app/assets/css/autopilot-v2.css'
};

const EXISTING_TAB_KEYS = [
    'home', 'research', 'transcripts', 'niche', 'template', 'ideas', 'metadata',
    'thumbnails', 'channels', 'jobs', 'publishing', 'history', 'daily', 'settings'
];

/* All exact labels required by CONTRACT.md ROUND 11 (line 323). */
const VARIETY_LABELS = [
    'Add a YouTube channel',
    'Channel URL, @handle, or channel ID',
    'Videos to study',
    'Transcripts to download',
    'Add channel',
    'Add many',
    'Import channel',
    'Assign unique voices',
    'Test mode all channels',
    'Select all',
    'Clear all',
    'Clear work with',
    'Delete selected',
    'Restore',
    /* 7 table headers */
    'Channel name',
    'Voice',
    'Voice gender',
    'Videos',
    'Visual sources',
    'Test mode',
    'Avatar'
];

/* New per-channel fields required in defaultChannel() (CONTRACT.md line 308). */
const NEW_CHANNEL_FIELDS = [
    'videosToStudy', 'voiceMode', 'voiceGender', 'voiceId', 'visualMode',
    'testMode', 'avatar', 'selected', 'deletedAt', 'recycleSlot', 'videosPerDay'
];

const VARIETY_ACTIONS = ['variety-add', 'variety-update', 'variety-bulk', 'variety-delete', 'variety-restore'];

let passCount = 0;
let failCount = 0;

/** Every check prints exactly one PASS/FAIL line. Failures carry file:line. */
function check(name, ok, rel, line, msg) {
    if (ok) {
        passCount++;
        console.log('PASS ' + name);
    } else {
        failCount++;
        console.log('FAIL ' + name + ' — ' + rel + ':' + (line || 0) + ' — ' + (msg || 'condition not met'));
    }
}

function load(rel) {
    const abs = path.join(ROOT, rel);
    let raw = null;
    try { raw = fs.readFileSync(abs, 'utf8'); } catch (err) { /* absent */ }
    if (raw === null) return { rel: rel, ok: false, raw: '', lines: [], text: '' };
    return {
        rel: rel,
        ok: true,
        raw: raw,
        text: raw,
        lines: raw.split(/\r?\n/).map(function (t, i) { return { n: i + 1, t: t }; })
    };
}

/** 1-based line of the first raw-line match, or 0. */
function lineOf(rec, re) {
    if (!rec.ok) return 0;
    for (let i = 0; i < rec.lines.length; i++) {
        if (re.test(rec.lines[i].t)) return rec.lines[i].n;
    }
    return 0;
}

/** Strip JS comments so a comment-only token cannot satisfy a positive check. */
function stripJsComments(src) {
    let out = '', i = 0, n = src.length, quote = null;
    while (i < n) {
        const c = src[i], d = src.charAt(i + 1);
        if (quote) {
            out += c;
            if (c === '\\' && i + 1 < n) { out += d; i += 2; continue; }
            if (c === quote) quote = null;
            i++; continue;
        }
        if (c === '"' || c === "'" || c === '`') { quote = c; out += c; i++; continue; }
        if (c === '/' && d === '/') { i += 2; while (i < n && src[i] !== '\n') i++; continue; }
        if (c === '/' && d === '*') {
            i += 2;
            while (i + 1 < n && !(src[i] === '*' && src[i + 1] === '/')) i++;
            i = Math.min(n, i + 2);
            continue;
        }
        out += c; i++;
    }
    return out;
}

function stripCssComments(src) { return src.replace(/\/\*[\s\S]*?\*\//g, ''); }

/** Slice a function/block from `startRe` up to (not including) `endRe`. */
function sliceBlock(rec, startRe, endRe) {
    if (!rec.ok) return null;
    const m = startRe.exec(rec.text);
    if (!m) return null;
    const start = m.index;
    const rest = rec.text.slice(start + m[0].length);
    const em = endRe.exec(rest);
    const end = em ? start + m[0].length + em.index : rec.text.length;
    return { text: rec.text.slice(start, end), start: start };
}

/** Absolute 1-based line of a regex match inside a previously sliced block. */
function lineInBlock(block, rec, re) {
    if (!block) return 0;
    const m = re.exec(block.text);
    if (!m) return 0;
    return rec.raw.slice(0, block.start + m.index).split('\n').length;
}

function parseKeys(src) {
    const m = /\b(?:var|let|const)\s+KEYS\s*=\s*\[([\s\S]*?)\]/.exec(src);
    if (!m) return null;
    const body = m[1].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    const out = [];
    const re = /["']([^"']+)["']/g;
    let mm;
    while ((mm = re.exec(body)) !== null) out.push(mm[1]);
    return out;
}

function tabKeys(text) {
    const out = [];
    const re = /data-ap2-tab\s*=\s*["']([^"']+)["']/gi;
    let m;
    while ((m = re.exec(text)) !== null) out.push(m[1]);
    return out;
}

function firstTabLabel(text) {
    const m = /<button\b[^>]*\bdata-ap2-tab\s*=\s*["'][^"']+["'][^>]*>([\s\S]*?)<\/button>/i.exec(text);
    if (!m) return '';
    return m[1].replace(/<[^>]*>/g, '').replace(/&hellip;|&#8230;/gi, '...').replace(/\s+/g, ' ').trim();
}

function scriptSrcs(text) {
    const out = [];
    const re = /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
    let m;
    while ((m = re.exec(text)) !== null) out.push(m[1]);
    return out;
}

function scriptIndex(srcs, name) {
    const re = new RegExp('(^|/)' + name + '\\.js(\\?|#|$)', 'i');
    return srcs.findIndex(function (s) { return re.test(s); });
}

/* =========================================================== autopilot-v2.js */
const v2 = load(REL.v2);
const v2src = v2.ok ? stripJsComments(v2.text) : '';
check('v2-exists', v2.ok, REL.v2, 0, 'file unreadable');

const keys = v2.ok ? parseKeys(v2src) : null;
const keysLine = lineOf(v2, /\b(?:var|let|const)\s+KEYS\s*=/);
check('v2-keys-home-first', !!keys && keys[0] === 'home', REL.v2, keysLine,
    "KEYS[0] must be 'home'; found " + (keys && keys.length ? JSON.stringify(keys[0]) : 'no KEYS'));
check('v2-keys-count-14', !!keys && keys.length === 14, REL.v2, keysLine,
    'KEYS must have exactly 14 entries (home + 13 Control Room tabs); found ' + (keys ? keys.length : 'no KEYS'));
check('v2-variety-retired', !!keys && keys.indexOf('variety') === -1, REL.v2, keysLine,
    '"variety" must be retired from KEYS (Analyze channel replaces it)');

[['v2-no-ap2-header', /\bap2-header\b/, '.ap2-header'],
 ['v2-no-ap2-status-strip', /\bap2-status-strip\b/, '.ap2-status-strip'],
 ['v2-no-ap2-banner', /\bap2-banner\b/, '#ap2-banner'],
 ['v2-no-setInterval', /\bsetInterval\s*\(/, 'setInterval() polling']
].forEach(function (entry) {
    const re = entry[1];
    check(entry[0], v2.ok && !re.test(v2src), REL.v2, lineOf(v2, re),
        'forbidden reference remains in v2 controller: ' + entry[2]);
});

var toastObject = /toast\s*:\s*(?:\{|[A-Za-z_$][\w$]*)/.test(v2src) && !/\btoast\s*:\s*function\b/.test(v2src);
check('v2-helpers-toast-object', v2.ok && toastObject, REL.v2, lineOf(v2, /toast\s*:/),
    'helpers.toast must be exposed as an object (e.g. toast: toastApi), not a function');

/* ================================================================ index.html */
const html = load(REL.html);
check('html-exists', html.ok, REL.html, 0, 'file unreadable');

/* Scope to the #view-autopilot pane so the inline <script> far below cannot
 * satisfy or violate the "inside the pane" checks. */
let paneLines = [];
if (html.ok) {
    const start = html.lines.findIndex(function (l) { return /id\s*=\s*["']view-autopilot["']/i.test(l.t); });
    let end = html.lines.length;
    if (start >= 0) {
        for (let i = start + 1; i < html.lines.length; i++) {
            if (/id\s*=\s*["']view-[^"']*["']/i.test(html.lines[i].t)) { end = i; break; }
        }
        paneLines = html.lines.slice(start, end);
    }
}
const paneText = paneLines.map(function (l) { return l.t; }).join('\n');
function paneLine(re) {
    for (let i = 0; i < paneLines.length; i++) if (re.test(paneLines[i].t)) return paneLines[i].n;
    return 0;
}

[['html-no-ap2-header-in-pane', /\bap2-header\b/, 'ap2-header'],
 ['html-no-ap2-status-strip-in-pane', /\bap2-status-strip\b/, 'ap2-status-strip'],
 ['html-no-ap2-banner-in-pane', /\bap2-banner\b/, 'ap2-banner']
].forEach(function (entry) {
    const re = entry[1];
    check(entry[0], html.ok && paneLines.length > 0 && !re.test(paneText), REL.html, paneLine(re),
        entry[2] + ' still present inside #view-autopilot');
});

const keysInHtml = html.ok ? tabKeys(html.text) : [];
check('html-tab-count-14', html.ok && keysInHtml.length === 14, REL.html, lineOf(html, /data-ap2-tab\s*=/),
    'expected exactly 14 data-ap2-tab buttons (home + 13 Control Room tabs); found ' + keysInHtml.length);
check('html-home-tab-first', html.ok && keysInHtml[0] === 'home', REL.html,
    lineOf(html, /data-ap2-tab\s*=\s*["'][^"']+["']/),
    'first tab must be data-ap2-tab="home"; found ' + JSON.stringify(keysInHtml[0]));
check('html-home-tab-label', html.ok && firstTabLabel(html.text) === 'Overview', REL.html,
    lineOf(html, /data-ap2-tab\s*=\s*["']home["']/),
    'first tab label must be "Overview"; found ' + JSON.stringify(firstTabLabel(html.text)));

check('html-panel-variety-retired', html.ok && !/id\s*=\s*["']ap2-panel-variety["']/i.test(html.text), REL.html,
    lineOf(html, /ap2-panel-variety/i), '#ap2-panel-variety must be removed');
check('html-body-variety-retired', html.ok && !/id\s*=\s*["']ap2-body-variety["']/i.test(html.text), REL.html,
    lineOf(html, /ap2-body-variety/i), '#ap2-body-variety must be removed');

const srcs = html.ok ? scriptSrcs(html.text) : [];
const vIdx = scriptIndex(srcs, 'ap-variety');
const cIdx = scriptIndex(srcs, 'autopilot-v2');
check('html-script-ap-variety-retired', vIdx < 0, REL.html, lineOf(html, /ap-variety\.js/i),
    'ap-variety.js <script> tag must be removed (module stays on disk for stored data)');
check('html-core-script-present', cIdx >= 0, REL.html,
    lineOf(html, /autopilot-v2\.js/i), 'autopilot-v2.js <script> tag not found');

EXISTING_TAB_KEYS.forEach(function (key) {
    const re = new RegExp('data-ap2-tab\\s*=\\s*["\']' + key + '["\']', 'i');
    check('html-tab-' + key, html.ok && re.test(html.text), REL.html, lineOf(html, re),
        'existing tab data-ap2-tab="' + key + '" was lost');
});

/* ============================================================== ap-variety.js */
// The Variety tab is retired in ROUND 55. The legacy module stays on disk only
// so older stored data can still be read; it is no longer a UI contract.
const variety = load(REL.variety);
const vsrc = variety.ok ? stripJsComments(variety.text) : '';
check('variety-exists-for-stored-data', variety.ok, REL.variety, 0,
    'legacy compatibility module is missing');
check('variety-no-inline-onclick', variety.ok && !/\bonclick\s*=/i.test(vsrc), REL.variety,
    lineOf(variety, /onclick\s*=/i), 'inline onclick is forbidden in modules');
check('variety-no-electronAPI', variety.ok && !/\belectronAPI\b/.test(vsrc), REL.variety,
    lineOf(variety, /electronAPI/), 'modules must not call window.electronAPI directly');
check('variety-no-setInterval', variety.ok && !/\bsetInterval\s*\(/.test(vsrc), REL.variety,
    lineOf(variety, /setInterval\s*\(/), 'polling via setInterval is forbidden');

/* =========================================================== autopilotStore.js */
const store = load(REL.store);
check('store-exists', store.ok, REL.store, 0, 'file unreadable');
check('store-schema-version-1', store.ok && /const\s+SCHEMA_VERSION\s*=\s*1\b/.test(store.text), REL.store,
    lineOf(store, /SCHEMA_VERSION\s*=\s*1\b/), 'SCHEMA_VERSION must remain 1 (load() wipes on mismatch)');

const dsBlock = sliceBlock(store, /function\s+defaultState\s*\(/, /function\s+defaultChannel\s*\(/);
const deletedRe = /\bdeletedChannels\s*:/;
check('store-deletedChannels-in-defaultState', store.ok && !!dsBlock && deletedRe.test(dsBlock.text), REL.store,
    lineInBlock(dsBlock, store, deletedRe), 'deletedChannels recycle list missing from defaultState()');

const dcBlock = sliceBlock(store, /function\s+defaultChannel\s*\(/, /\bconst\s+DAY_KEYS\b/);
NEW_CHANNEL_FIELDS.forEach(function (field) {
    const re = new RegExp('\\b' + field + '\\s*:');
    check('store-channel-field-' + field, store.ok && !!dcBlock && re.test(dcBlock.text), REL.store,
        lineInBlock(dcBlock, store, re), 'new per-channel field missing from defaultChannel(): ' + field);
});
check('store-transcriptLimit-default-3', store.ok && !!dcBlock &&
    /transcriptLimit\s*:\s*int\([^)]*,\s*3\b/.test(dcBlock.text), REL.store,
    lineInBlock(dcBlock, store, /transcriptLimit\s*:/), 'transcriptLimit default must remain 3');

/* ========================================================== autopilotEngine.js */
const engine = load(REL.engine);
check('engine-exists', engine.ok, REL.engine, 0, 'file unreadable');
VARIETY_ACTIONS.forEach(function (action) {
    const re = new RegExp("case\\s+['\"]" + action + "['\"]\\s*:");
    check('engine-case-' + action, engine.ok && re.test(engine.text), REL.engine, lineOf(engine, re),
        'missing dispatch case for ' + action);
});
const unknownRe = /default\s*:\s*return\s+fail\(\s*['"]unknown-action['"]/;
check('engine-unknown-action-unchanged', engine.ok && unknownRe.test(engine.text), REL.engine,
    lineOf(engine, /default\s*:/), "default branch must still return fail('unknown-action', ...)");

/* ========================================================== autopilot-v2.css */
const css = load(REL.css);
const cssSrc = css.ok ? stripCssComments(css.text) : '';
check('css-exists', css.ok, REL.css, 0, 'file unreadable');

[['css-no-ap2-hero', /\.ap2-hero\b/, '.ap2-hero'],
 ['css-no-ap2-header', /\.ap2-header\b/, '.ap2-header'],
 ['css-no-ap2-status-strip', /\.ap2-status-strip\b/, '.ap2-status-strip'],
 ['css-no-ap2-banner', /\.ap2-banner\b/, '.ap2-banner']
].forEach(function (entry) {
    const re = entry[1];
    check(entry[0], css.ok && !re.test(cssSrc), REL.css, lineOf(css, re),
        'dead selector remains in stylesheet: ' + entry[2]);
});
const mqRe = /@media\s*\(max-width\s*:\s*900px\s*\)/;
check('css-900px-media-query', css.ok && mqRe.test(cssSrc), REL.css,
    lineOf(css, mqRe), '900px responsive media query missing');

/* ------------------------------------------------------------------ summary */
console.log('---');
console.log('PASS ' + passCount);
console.log('FAIL ' + failCount);
process.exit(failCount ? 1 : 0);
