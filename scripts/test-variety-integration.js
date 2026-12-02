'use strict';
/**
 * Cross-file integration harness for the ROUND 11 "Add Variety" feature.
 *
 * Plain Node `fs`/`path`/`child_process` only — no framework, no engine
 * require, no Electron, no network, no .exe build. Run from anywhere:
 *   node scripts/test-variety-integration.js
 *
 * It asserts the contract between files that are built independently. If one
 * builder renames a key, forgets an engine case, misspells a DOM id, etc.,
 * this harness fails even though each individual file may look self-consistent.
 *
 * Before the variety branch changes are merged into this worktree the new
 * files/symbols are absent, so FAIL lines are EXPECTED. Do not weaken the
 * assertions here to make a partial tree green.
 *
 * Contract source: CONTRACT.md "ROUND 11" (line 283+).
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const KEY = 'variety';

/* CONTRACT.md ROUND 11, "Per-channel fields" (line 307-310). */
const FIELDS = [
    'videosToStudy', 'transcriptLimit', 'voiceMode', 'voiceGender', 'voiceId',
    'visualMode', 'testMode', 'avatar', 'selected', 'deletedAt', 'recycleSlot',
    'videosPerDay'
];
/* CONTRACT.md ROUND 11, "New actions" (line 292-299). */
const ACTIONS = [
    'variety-add', 'variety-update', 'variety-bulk', 'variety-delete', 'variety-restore'
];
/* CONTRACT.md ROUND 11, "Renderer DOM contract" (line 319). */
const DEAD_TOKENS = ['ap2-header', 'ap2-status-strip', 'ap2-banner'];
/* ROUND 19 tab set: hidden Overview/home first, then 11 legacy tools.
 * The Add Variety tab is retired; the module file stays for stored data. */
const LEGACY_TABS = [
    'home', 'research', 'transcripts', 'niche', 'template', 'ideas', 'metadata',
    'thumbnails', 'channels', 'jobs', 'publishing', 'settings'
];

const F = {
    html: path.join(ROOT, 'src', 'app', 'index.html'),
    v2: path.join(ROOT, 'src', 'app', 'assets', 'js', 'autopilot-v2.js'),
    css: path.join(ROOT, 'src', 'app', 'assets', 'css', 'autopilot-v2.css'),
    variety: path.join(ROOT, 'src', 'app', 'assets', 'js', 'ap-variety.js'),
    engine: path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'),
    store: path.join(ROOT, 'src', 'engine', 'autopilotStore.js')
};

let passCount = 0;
let failCount = 0;

function pass(name, detail) {
    passCount++;
    console.log('PASS ' + name + (detail ? ' (' + detail + ')' : ''));
}
function fail(name, msg) {
    failCount++;
    console.log('FAIL ' + name + ': ' + msg);
}
function check(name, ok, msg) {
    if (ok) pass(name, msg); else fail(name, msg);
}
function read(p) {
    try { return fs.readFileSync(p, 'utf8'); } catch (err) { return null; }
}
function rel(p) { return path.relative(ROOT, p).replace(/\\/g, '/'); }
function loc(p, line) { return rel(p) + ':' + (line || '?'); }
function lineAt(src, needle) {
    if (!src) return null;
    var i = src.indexOf(needle);
    return i < 0 ? null : src.slice(0, i).split('\n').length;
}
function lineRe(src, re) {
    if (!src) return null;
    re.lastIndex = 0;
    var m = re.exec(src);
    return m ? src.slice(0, m.index).split('\n').length : null;
}
function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/* Strip comments so a token in a comment cannot satisfy a check. Quoted
 * strings are preserved (action names live inside them). Comment characters
 * are blanked — not deleted — so reported line numbers match the real file. */
function blank(s) { return s.replace(/[^\n]/g, ' '); }
function stripJsComments(src) {
    var out = '', i = 0, n = src.length, quote = null;
    while (i < n) {
        var c = src[i], d = src.charAt(i + 1);
        if (quote) {
            out += c;
            if (c === '\\' && i + 1 < n) { out += d; i += 2; continue; }
            if (c === quote) quote = null;
            i++; continue;
        }
        if (c === '"' || c === "'" || c === '`') { quote = c; out += c; i++; continue; }
        if (c === '/' && d === '/') {
            out += '  '; i += 2;
            while (i < n && src[i] !== '\n') { out += ' '; i++; }
            continue;
        }
        if (c === '/' && d === '*') {
            out += '  '; i += 2;
            while (i + 1 < n && !(src[i] === '*' && src[i + 1] === '/')) {
                out += (src[i] === '\n' ? '\n' : ' '); i++;
            }
            if (i + 1 < n) { out += '  '; i += 2; }
            continue;
        }
        out += c; i++;
    }
    return out;
}
function stripCssComments(src) { return src.replace(/\/\*[\s\S]*?\*\//g, blank); }
function stripHtmlComments(src) { return src.replace(/<!--[\s\S]*?-->/g, blank); }

/* ---------------------------------------------------------------- sources */
var html = read(F.html);
var v2 = read(F.v2);
var css = read(F.css);
var variety = read(F.variety);
var engine = read(F.engine);
var store = read(F.store);

var htmlC = html ? stripHtmlComments(html) : '';
var v2C = v2 ? stripJsComments(v2) : '';
var cssC = css ? stripCssComments(css) : '';
var varietyC = variety ? stripJsComments(variety) : '';
var engineC = engine ? stripJsComments(engine) : '';
var storeC = store ? stripJsComments(store) : '';

/* --------------------------------------------------------- 1. KEYS[0] key */
var km = v2C.match(/var\s+KEYS\s*=\s*\[([\s\S]*?)\]/);
var keys = km ? (km[1].match(/['"]([^'"]+)['"]/g) || []).map(function (s) { return s.slice(1, -1); }) : [];
var keysLine = km ? lineRe(v2C, /var\s+KEYS\s*=\s*\[/) : null;
check('keys-first-is-home', keys[0] === 'home',
    keys[0] === 'home'
        ? loc(F.v2, keysLine) + ' — KEYS[0]=home'
        : (km ? loc(F.v2, keysLine) + ' — KEYS[0]=' + JSON.stringify(keys[0]) + ', expected "home"'
              : loc(F.v2, 1) + ' — KEYS array not found'));
check('keys-round19-intact',
    keys.length === 14 && keys[0] === 'home' &&
    LEGACY_TABS.every(function (k) { return keys.indexOf(k) >= 0; }) &&
    keys.indexOf('history') >= 0 && keys.indexOf('daily') >= 0 &&
    keys.indexOf('variety') === -1,
    loc(F.v2, keysLine) + ' — expected hidden home + 13 Control Room tabs, no variety; got ' + keys.length + ' [' + keys.join(',') + ']');

/* --------------------------------------------------- 2. index.html tabs */
var tabButtons = htmlC.match(/<button\b[^>]*\bdata-ap2-tab\s*=\s*['"][^'"]+['"][^>]*>/g) || [];
var tabKeys = tabButtons.map(function (t) { return (t.match(/data-ap2-tab\s*=\s*['"]([^'"]+)['"]/) || [])[1]; });
var tabFirstLine = tabButtons.length ? lineAt(htmlC, tabButtons[0]) : null;
var tabVarLine = lineRe(htmlC, new RegExp('data-ap2-tab\\s*=\\s*[\'"]' + KEY + '[\'"]'));
check('html-tab-variety-retired', tabKeys.indexOf(KEY) === -1,
    tabVarLine !== null ? loc(F.html, tabVarLine) + ' — data-ap2-tab="' + KEY + '" must be removed'
                        : rel(F.html) + ' — no data-ap2-tab="' + KEY + '" (retired)');
check('html-tab-home-is-first', tabKeys[0] === 'home',
    loc(F.html, tabFirstLine) + ' — first tab data-ap2-tab=' + JSON.stringify(tabKeys[0]) + ', expected "home"');
check('html-tabs-round19-intact',
    tabKeys.length === 14 && tabKeys[0] === 'home' &&
    LEGACY_TABS.every(function (k) { return tabKeys.indexOf(k) >= 0; }) &&
    tabKeys.indexOf('history') >= 0 && tabKeys.indexOf('daily') >= 0,
    rel(F.html) + ' — expected hidden home + 13 Control Room tabs, got ' + tabKeys.length + ' [' + tabKeys.join(',') + ']');

/* --------------------------------------- 3. panel / body ids and data attr */
function domCheck(name, needle, re) {
    var line = lineRe(htmlC, re);
    check(name, line !== null,
        line !== null ? loc(F.html, line) + ' — ' + needle
                      : rel(F.html) + ' — missing ' + needle);
}
function domAbsent(name, needle, re) {
    var line = lineRe(htmlC, re);
    check(name, line === null,
        line !== null ? loc(F.html, line) + ' — ' + needle + ' must be removed'
                      : rel(F.html) + ' — ' + needle + ' absent (retired)');
}
domAbsent('html-panel-id-retired', 'id="ap2-panel-' + KEY + '"', new RegExp('id\\s*=\\s*[\'"]ap2-panel-' + KEY + '[\'"]'));
domAbsent('html-panel-data-attr-retired', 'data-ap2-panel="' + KEY + '"', new RegExp('data-ap2-panel\\s*=\\s*[\'"]' + KEY + '[\'"]'));
domAbsent('html-body-id-retired', 'id="ap2-body-' + KEY + '"', new RegExp('id\\s*=\\s*[\'"]ap2-body-' + KEY + '[\'"]'));

var regRe = new RegExp('window\\.AP2(?:\\.' + KEY + '|\\[[\'"]' + KEY + '[\'"]\\])\\s*=');
var regLine = lineRe(varietyC, regRe);
check('module-registers-window-AP2-variety', regLine !== null,
    regLine !== null ? loc(F.variety, regLine) + ' — window.AP2.' + KEY + ' = ...'
                     : rel(F.variety) + ' — no window.AP2.' + KEY + ' registration (key must match tabs/panels)');

/* ------------------------------------------------- 4. script tag ordering */
var varietyIdx = htmlC.indexOf('ap-variety.js');
var v2Idx = htmlC.indexOf('autopilot-v2.js');
var varietyScriptLine = lineAt(htmlC, 'ap-variety.js');
check('script-variety-retired', varietyIdx < 0,
    varietyIdx >= 0
        ? loc(F.html, varietyScriptLine) + ' — ap-variety.js script tag must be removed'
        : rel(F.html) + ' — ap-variety.js script tag absent (module stays on disk)');
check('script-core-present', v2Idx >= 0,
    rel(F.html) + ' — autopilot-v2.js script tag missing');

/* -------------------------------------------- 5. actions <-> engine cases */
var usedActions = {};
/* Only strings passed to helpers.action()/autopilotAction() are engine actions.
 * data-ap2-action values (variety-field, variety-row-*, variety-add-many, ...)
 * are DOM handler names resolved inside ap-variety.js; they are NOT dispatched
 * to the engine and must not be counted as missing engine cases. */
var actionRe = /(?:helpers\s*\.\s*action|autopilotAction)\s*\(\s*(['"`])variety-[a-z][a-z0-9-]*\1/g;
var am;
while ((am = actionRe.exec(varietyC)) !== null) {
    var quote = am[1];
    var nameMatch = am[0].slice(am[0].indexOf(quote) + 1).match(/^variety-[a-z][a-z0-9-]*/);
    if (nameMatch) usedActions[nameMatch[0]] = true;
}

ACTIONS.forEach(function (action) {
    var useLine = lineAt(varietyC, "'" + action + "'");
    if (useLine === null) useLine = lineAt(varietyC, '"' + action + '"');
    check('module-uses-' + action, !!usedActions[action] || useLine !== null,
        useLine !== null
            ? loc(F.variety, useLine) + ' — ' + action
            : rel(F.variety) + ' — required action string "' + action + '" not used');

    var caseLine = lineRe(engineC, new RegExp("case\\s+['\"]" + escapeRe(action) + "['\"]"));
    check('engine-case-' + action, caseLine !== null,
        caseLine !== null ? loc(F.engine, caseLine) + ' — case \'' + action + '\''
                          : rel(F.engine) + ' — no case \'' + action + '\' in dispatch() (unknown-action at runtime)');
});
/* Catch any additional variety-* action the renderer uses but the contract
 * table above did not enumerate. */
Object.keys(usedActions).forEach(function (action) {
    if (ACTIONS.indexOf(action) >= 0) return;
    var caseLine = lineRe(engineC, new RegExp("case\\s+['\"]" + escapeRe(action) + "['\"]"));
    check('engine-case-extra-' + action, caseLine !== null,
        caseLine !== null ? loc(F.engine, caseLine) + ' — case \'' + action + '\''
                          : rel(F.variety) + ' — action "' + action + '" used by renderer has no engine case');
});

/* ------------------------------------- 6. defaultChannel fields / schema */
var dcLine = lineRe(storeC, /function\s+defaultChannel\s*\(/);
var dcMatch = storeC.match(/function\s+defaultChannel\s*\([^)]*\)\s*\{([\s\S]*?)\n\}/);
var dcBlock = dcMatch ? dcMatch[1] : '';
check('store-defaultChannel-exists', !!dcMatch,
    dcMatch ? loc(F.store, dcLine) + ' — defaultChannel()'
            : rel(F.store) + ' — defaultChannel() not found');
FIELDS.forEach(function (field) {
    var offset = lineRe(dcBlock, new RegExp('\\b' + escapeRe(field) + '\\s*:'));
    var line = (dcMatch && offset !== null) ? dcLine + offset - 1 : null;
    check('store-field-' + field, line !== null,
        line !== null ? loc(F.store, line) + ' — ' + field + ':'
                      : (dcMatch ? loc(F.store, dcLine) + ' — field "' + field + '" missing from defaultChannel() (normalize() drops it)'
                                 : rel(F.store) + ' — defaultChannel() unavailable'));
});
var svValues = (storeC.match(/SCHEMA_VERSION\s*=\s*(\d+)/g) || []).map(function (s) { return s.match(/\d+/)[0]; });
check('schema-version-not-bumped', svValues.length > 0 && svValues.every(function (v) { return v === '1'; }),
    loc(F.store, lineRe(storeC, /SCHEMA_VERSION\s*=\s*\d+/) || 1) + ' — SCHEMA_VERSION=[' + svValues.join(',') + '], must stay 1 (load() wipes state on mismatch)');

/* --------------------------------------------- 7. no dead AP2 chrome refs */
[['index.html', htmlC, F.html], ['autopilot-v2.js', v2C, F.v2], ['autopilot-v2.css', cssC, F.css]].forEach(function (entry) {
    var src = entry[1], file = entry[2], label = entry[0];
    DEAD_TOKENS.forEach(function (token) {
        var line = lineAt(src, token);
        check('no-dead-' + token + '-in-' + label, line === null,
            line !== null ? loc(file, line) + ' — stale "' + token + '" reference (element removed in ROUND 11)'
                          : rel(file) + ' — clean of "' + token + '"');
    });
});

/* ------------------------------- 8. CSS coverage for ap-variety classes */
var jsClasses = {};
var cssClasses = {};
var clsRe = /ap-variety-[a-zA-Z0-9_-]+/g;
var cm;
while ((cm = clsRe.exec(varietyC)) !== null) jsClasses[cm[0]] = true;
while ((cm = clsRe.exec(cssC)) !== null) cssClasses[cm[0]] = true;
var jsClassList = Object.keys(jsClasses);
var firstCssLine = lineRe(cssC, /ap-variety-[a-zA-Z0-9_-]+/);
check('css-has-ap-variety-rules', Object.keys(cssClasses).length > 0,
    Object.keys(cssClasses).length > 0
        ? loc(F.css, firstCssLine) + ' — ' + Object.keys(cssClasses).length + ' ap-variety-* rules'
        : rel(F.css) + ' — no ap-variety-* CSS rules');
check('module-uses-ap-variety-classes', jsClassList.length > 0,
    jsClassList.length > 0
        ? loc(F.variety, lineAt(varietyC, jsClassList[0])) + ' — ' + jsClassList.length + ' ap-variety-* classes'
        : rel(F.variety) + ' — no ap-variety-* classes found (CSS coverage check would be vacuous)');
jsClassList.forEach(function (cls) {
    var line = lineAt(varietyC, cls);
    check('css-styles-' + cls, !!cssClasses[cls],
        cssClasses[cls]
            ? loc(F.css, lineAt(cssC, cls)) + ' — styles ' + cls
            : loc(F.variety, line) + ' — class "' + cls + '" has no rule in ' + rel(F.css));
});

/* ------------------------------- 9. autopilot bridge remains wired through IPC */
var mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
var preloadSrc = fs.readFileSync(path.join(ROOT, 'preload.js'), 'utf8');
check('autopilot-ipc-bridge-intact',
    mainSrc.indexOf("'autopilot-action'") >= 0 && preloadSrc.indexOf('autopilotAction:') >= 0,
    'main.js/preload.js must keep the autopilot bridge after later workstreams');

/* --------------------------------------------------------------- summary */
console.log('---');
console.log('PASS ' + passCount + ' / FAIL ' + failCount);
process.exitCode = failCount ? 1 : 0;
