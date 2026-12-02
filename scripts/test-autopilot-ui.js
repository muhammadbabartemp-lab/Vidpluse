'use strict';
/**
 * Static regression harness for the Autopilot UI v2 ("ap2") contract.
 *
 * Plain Node `fs` only — no framework, no engine requires, no Electron, no
 * network. Run from anywhere:
 *   node scripts/test-autopilot-ui.js
 *
 * The harness validates the EXPECTED contract, not whatever happens to be on
 * disk. Before the r9-ui-* builder branches are merged the new files are
 * absent, so FAIL lines for those files are expected. After merge all checks
 * should pass. Any check that fails prints a one-line reason.
 */
const fs = require('fs');
const path = require('path');

const ROOT = process.env.AP2_UI_ROOT
    ? path.resolve(process.env.AP2_UI_ROOT)
    : path.resolve(__dirname, '..');
if (process.env.AP2_UI_ROOT) {
    console.log('AP2_UI_ROOT=' + ROOT);
}
const APP = path.join(ROOT, 'src', 'app');
const JS = path.join(APP, 'assets', 'js');
const CSS = path.join(APP, 'assets', 'css');

/* ROUND 56/62: only Analyze and Saved are visible strip tabs. The former
 * 14-tab strip is retired; its panels remain as hidden compatibility views
 * because the stage modules still render into them. */
const VISIBLE_TAB_KEYS = ['analyze', 'saved'];
const LEGACY_TAB_KEYS = [
    'home', 'research', 'transcripts', 'niche', 'template', 'ideas', 'metadata',
    'thumbnails', 'channels', 'jobs', 'publishing', 'history', 'daily', 'settings'
];
const ALL_PANEL_KEYS = VISIBLE_TAB_KEYS.concat(LEGACY_TAB_KEYS);
const SCRIPT_ORDER = ['ap-research', 'ap-channels', 'ap-content', 'ap-ops', 'ap-settings',
    'control-room', 'ap-home', 'autopilot-v2'];
const CORE_AP_FILES = ['ap-research.js', 'ap-channels.js', 'ap-content.js', 'ap-ops.js',
    'ap-settings.js', 'ap-home.js'];
const REQUIRED_AP_MODULES = ['home', 'research', 'transcripts', 'niche', 'template', 'ideas', 'metadata', 'thumbnails', 'channels', 'jobs', 'publishing', 'history', 'daily', 'settings'];
/* ROUND 55 — Variety UI is retired; only retained-module safety checks are allowed here. */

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
    if (ok) pass(name); else fail(name, msg || 'condition not met');
}
function readFile(p) {
    try { return fs.readFileSync(p, 'utf8'); } catch (err) { return null; }
}

/* Strip JS line/block comments so a comment-only token match cannot satisfy a
 * check. Quoted strings (incl. URLs) are preserved. */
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
/* CSS: only block comments count; // may legitimately appear inside url(). */
function stripCssComments(src) {
    return src.replace(/\/\*[\s\S]*?\*\//g, '');
}
function stripHtmlComments(src) {
    return src.replace(/<!--[\s\S]*?-->/g, '');
}
/* Remove var(...) calls (including nested fallbacks) before palette scanning. */
function stripVarCalls(s) {
    var out = '', i = 0, n = s.length;
    var re = /var\s*\(/gi, m;
    while (i < n) {
        re.lastIndex = i;
        m = re.exec(s);
        if (!m) { out += s.slice(i); break; }
        out += s.slice(i, m.index);
        var depth = 1, j = m.index + m[0].length;
        while (j < n && depth > 0) {
            if (s[j] === '(') depth++;
            else if (s[j] === ')') depth--;
            j++;
        }
        i = j;
    }
    return out;
}
/* A 2000 literal only violates the contract when it drives a timer: either
 * directly as a setTimeout/setInterval delay, or via a variable assigned 2000
 * that is later passed to one of those timers. Comments/constants are ignored. */
function has2000Timer(src) {
    if (/(?:setTimeout|setInterval)\s*\([^)]*\b2000\b[^)]*\)/.test(src)) return true;
    var m, varRe = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*2000\b/g;
    while ((m = varRe.exec(src)) !== null) {
        if (new RegExp('(?:setTimeout|setInterval)\\s*\\([^)]*\\b' + m[1] + '\\b').test(src)) return true;
    }
    return false;
}

/* ------------------------------------------------------------------ index.html */
const htmlRaw = readFile(path.join(APP, 'index.html'));
check('html-exists', htmlRaw !== null, 'src/app/index.html unreadable');
if (htmlRaw !== null) {
    var html = stripHtmlComments(htmlRaw);
    check('html-ap2-root', /id\s*=\s*["']ap2-root["']/i.test(html), '#ap2-root not found');

    VISIBLE_TAB_KEYS.forEach(function (key) {
        var tabRe = new RegExp('data-ap2-tab\\s*=\\s*["\']' + key + '["\']', 'i');
        check('html-tab-' + key, tabRe.test(html), 'missing data-ap2-tab="' + key + '"');
    });
    LEGACY_TAB_KEYS.forEach(function (key) {
        var tabRe = new RegExp('data-ap2-tab\\s*=\\s*["\']' + key + '["\']', 'i');
        check('html-legacy-tab-absent-' + key, !tabRe.test(html),
            'retired strip tab data-ap2-tab="' + key + '" is still visible');
    });
    ALL_PANEL_KEYS.forEach(function (key) {
        var panelRe = new RegExp('id\\s*=\\s*["\']ap2-panel-' + key + '["\']', 'i');
        check('html-panel-' + key, panelRe.test(html), 'missing id="ap2-panel-' + key + '"');
    });
    var tabKeys = html.match(/data-ap2-tab\s*=\s*["'][^"']+["']/gi) || [];
    /* ROUND 56: the live strip has exactly two tabs; all 14 former tabs are
     * hidden compatibility panels that only the stage modules render into. */
    check('html-tab-count-exact', tabKeys.length === VISIBLE_TAB_KEYS.length,
        'expected exactly ' + VISIBLE_TAB_KEYS.length + ' data-ap2-tab keys, found ' + tabKeys.length);
    check('html-analyze-tab-first', tabKeys.length > 0 && /analyze/i.test(tabKeys[0]),
        'first data-ap2-tab must be "analyze"; found ' + (tabKeys[0] || 'none'));
    check('html-no-variety-tab', !/data-ap2-tab\s*=\s*["']variety["']/i.test(html),
        'data-ap2-tab="variety" must be removed (Analyze channel replaces it)');
    check('html-no-variety-body', !/id\s*=\s*["']ap2-body-variety["']/i.test(html),
        '#ap2-body-variety must be removed');

    var srcs = [];
    var scriptRe = /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
    var m;
    while ((m = scriptRe.exec(html)) !== null) srcs.push(m[1]);

    var idxs = SCRIPT_ORDER.map(function (name) {
        var re = new RegExp('(^|/)' + name + '\\.js(\\?|#|$)', 'i');
        return srcs.findIndex(function (s) { return re.test(s); });
    });
    SCRIPT_ORDER.forEach(function (name, i) {
        check('html-script-' + name, idxs[i] >= 0, 'script src for ' + name + '.js not found');
    });
    var ordered = idxs.every(function (v) { return v >= 0; }) &&
        idxs.every(function (v, i) { return i === 0 || v > idxs[i - 1]; });
    check('html-script-order', ordered,
        'expected ' + SCRIPT_ORDER.join(' < ') + '; indices=' + idxs.join(','));

    /* ROUND 19: the Add Variety UI is retired. The module file remains on
     * disk for stored-data compatibility, but its script tag must be gone from
     * index.html so no variety tab/panel is registered at controller init. */
    var varietyIdx = srcs.findIndex(function (s) { return /(^|\/)ap-variety\.js(\?|#|$)/i.test(s); });
    var v2Idx = srcs.findIndex(function (s) { return /(^|\/)autopilot-v2\.js(\?|#|$)/i.test(s); });
    check('html-no-script-ap-variety', varietyIdx < 0,
        'ap-variety.js script tag must be removed from index.html');
    check('html-v2-script-present', v2Idx >= 0,
        'autopilot-v2.js script tag not found');

    check('html-css-autopilot-v2',
        /<link\b[^>]*\bhref\s*=\s*["'][^"']*autopilot-v2\.css[^"']*["'][^>]*>/i.test(html),
        'autopilot-v2.css stylesheet link not found');

    /* The legacy autopilot.js script tag is intentionally retained as a
     * fallback. Only the NEW pane must be free of the old ap-panel/ap-body
     * markup. Scope to #view-autopilot (up to the next view div) when present;
     * a fixture without that pane trivially has no legacy markup. */
    var pane = '';
    var paneIdx = html.search(/id\s*=\s*["']view-autopilot["']/i);
    if (paneIdx >= 0) {
        var nextViewRe = /\bid\s*=\s*["']view-[^"']*["']/gi;
        nextViewRe.lastIndex = paneIdx + 1;
        var nextView = nextViewRe.exec(html);
        pane = html.slice(paneIdx, nextView ? nextView.index : html.length);
    }
    check('html-no-legacy-autopilot-markup', !/\bap-panel\b|\bap-body\b/i.test(pane),
        'legacy ap-panel/ap-body markup still present in the #view-autopilot pane');

    /* ROUND 11: the hero header, status strip and banner are removed from the
     * autopilot view and the tab bar moves to the top of #ap2-root. */
    var heroRe = /\bap2-header\b|\bap2-status-strip\b|\bid\s*=\s*["']ap2-banner["']/i;
    check('html-no-hero-autopilot', !heroRe.test(pane),
        'ap2-header / ap2-status-strip / #ap2-banner still present in #view-autopilot');
}

/* ------------------------------------------------------------ autopilot-v2.js */
var v2Raw = readFile(path.join(JS, 'autopilot-v2.js'));
check('v2-exists', v2Raw !== null, 'src/app/assets/js/autopilot-v2.js unreadable');
if (v2Raw !== null) {
    var v2 = stripJsComments(v2Raw);
    var exposesGlobal = /window\s*\.\s*AutopilotUI2\b/.test(v2) ||
        /window\s*\[\s*["']AutopilotUI2["']\s*\]/.test(v2);
    check('v2-global-AutopilotUI2', exposesGlobal, 'window.AutopilotUI2 is not exposed');
    ['autopilotState', 'autopilotAction', 'onAutopilotEvent'].forEach(function (fn) {
        check('v2-uses-' + fn, new RegExp('\\b' + fn + '\\b').test(v2), fn + ' is not referenced');
    });
    check('v2-no-setInterval', !/\bsetInterval\s*\(/.test(v2), 'setInterval( found');
    check('v2-no-2000', !has2000Timer(v2), '2000 used as a timer delay (2s poll)');

    /* ROUND 56: only the two visible views are KEYS. The former 14 keys are
     * LEGACY_KEYS and must stay out of the rendered strip. */
    var keysMatch = /\bKEYS\s*=\s*\[([\s\S]*?)\]/.exec(v2);
    var keyList = keysMatch ? (keysMatch[1].match(/["'][^"']+["']/g) || []) : [];
    check('v2-analyze-key-first', keysMatch !== null && keyList.length > 0 &&
        /["']analyze["']/.test(keyList[0]),
        'analyze must be the first entry in autopilot-v2.js KEYS');
    check('v2-keys-count-2', keyList.length === VISIBLE_TAB_KEYS.length,
        'expected ' + VISIBLE_TAB_KEYS.length + ' KEYS entries (Analyze + Saved), found ' + keyList.length);
    var legacyMatch = /\bLEGACY_KEYS\s*=\s*\[([\s\S]*?)\]/.exec(v2);
    var legacyList = legacyMatch ? (legacyMatch[1].match(/["'][^"']+["']/g) || []) : [];
    check('v2-legacy-keys-14', legacyList.length === LEGACY_TAB_KEYS.length &&
        LEGACY_TAB_KEYS.every(function (k) {
            return legacyList.some(function (v) { return new RegExp('["\']' + k + '["\']').test(v); });
        }),
        'expected all ' + LEGACY_TAB_KEYS.length + ' hidden compatibility keys in LEGACY_KEYS');
    check('v2-no-variety-key', keyList.every(function (k) { return !/["']variety["']/.test(k); }),
        '"variety" must be removed from autopilot-v2.js KEYS');
}

/* ------------------------------------------------------------------ ap-*.js */
var apFiles = [];
try {
    apFiles = fs.readdirSync(JS).filter(function (f) { return /^ap-.*\.js$/i.test(f); });
} catch (err) { /* JS dir unreadable; existence checks below will fail */ }

CORE_AP_FILES.forEach(function (f) {
    check('ap-file-' + f, apFiles.indexOf(f) !== -1, 'missing ' + f);
});
var apSrcRaw = apFiles.map(function (f) { return readFile(path.join(JS, f)) || ''; }).join('\n');
var apSrc = stripJsComments(apSrcRaw);
var exposesAP2 = /window\s*\.\s*AP2\b/.test(apSrc) || /window\s*\[\s*["']AP2["']\s*\]/.test(apSrc);
check('ap-global-AP2', exposesAP2, 'window.AP2 is not exposed by ap-*.js');

var props = Object.create(null);
var dotRe = /window\s*\.\s*AP2\s*\.\s*([A-Za-z_$][\w$]*)/g;
var brRe = /window\s*\.\s*AP2\s*\[\s*["']([^"']+)["']\s*\]/g;
var mm;
while ((mm = dotRe.exec(apSrc)) !== null) props[mm[1].toLowerCase()] = true;
while ((mm = brRe.exec(apSrc)) !== null) props[mm[1].toLowerCase()] = true;
/* Object-literal exposure: window.AP2 = { helpers: ..., research: ... } or
 * shorthand { helpers, research, ... }. Keys are modules just like dot props. */
var litStartRe = /window\s*\.\s*AP2\s*=\s*\{/g;
var ls, km;
while ((ls = litStartRe.exec(apSrc)) !== null) {
    /* Balance braces so function(){} values do not end the literal early. */
    var start = ls.index + ls[0].length, depth = 1, j = start;
    while (j < apSrc.length && depth > 0) {
        if (apSrc[j] === '{') depth++;
        else if (apSrc[j] === '}') depth--;
        j++;
    }
    var body = apSrc.slice(start, j - 1);
    var keyRe = /\b([A-Za-z_$][\w$]*)\s*:/g;
    while ((km = keyRe.exec(body)) !== null) props[km[1].toLowerCase()] = true;
    var shortRe = /[,{]\s*([A-Za-z_$][\w$]*)\s*(?=[,}])/g;
    while ((km = shortRe.exec(body)) !== null) props[km[1].toLowerCase()] = true;
    litStartRe.lastIndex = j;
}
/* Alias exposure: var AP2 = window.AP2 = window.AP2 || {}; AP2.jobs = {...} */
var aliasRe2 = /\b(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*\(?\s*window\s*\.\s*AP2\b/g;
var am;
while ((am = aliasRe2.exec(apSrc)) !== null) {
    var alias = am[1];
    var propRe = new RegExp('\\b' + alias + '\\s*\\.\\s*([A-Za-z_$][\\w$]*)\\s*=', 'g');
    var pm;
    while ((pm = propRe.exec(apSrc)) !== null) props[pm[1].toLowerCase()] = true;
}
REQUIRED_AP_MODULES.forEach(function (mod) {
    check('ap-module-' + mod, !!props[mod.toLowerCase()], 'window.AP2.' + mod + ' is not exposed');
});
/* Accept helpers.esc, bracket access, a destructuring alias, or a variable
 * alias assigned from helpers and then used as alias.esc. */
var escOk = /\bhelpers\s*\.\s*esc\b/.test(apSrc) ||
    /\bhelpers\s*\[\s*["']esc["']\s*\]/.test(apSrc) ||
    /\{\s*esc\s*\}\s*=\s*(?:window\s*\.\s*AP2\s*\.\s*)?helpers\b/.test(apSrc);
var aliasRe = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:window\s*\.\s*AP2\s*\.\s*)?helpers\b/g;
var al;
while ((al = aliasRe.exec(apSrc)) !== null) {
    if (new RegExp('\\b' + al[1] + '\\s*\\.\\s*esc\\b').test(apSrc)) escOk = true;
}
check('ap-helpers-esc', escOk, 'helpers.esc is not used in ap-*.js');

/* ------------------------------------------------------------- ap-variety.js */
/* The Add Variety tab is retired. The module stays on disk only for stored
 * data compatibility, so this harness checks only that it remains safe. */
var varietyRaw = readFile(path.join(JS, 'ap-variety.js'));
check('ap-variety-retained-for-stored-data', varietyRaw !== null,
    'src/app/assets/js/ap-variety.js unreadable');
var varietySrc = varietyRaw !== null ? stripJsComments(varietyRaw) : '';
var inlineOnRe = /\bonclick\s*=\s*["']/i;
check('ap-variety-no-inline-onclick', !inlineOnRe.test(varietySrc) && !inlineOnRe.test(pane),
    'inline onclick="..." found in variety module or #view-autopilot');
check('ap-variety-no-setInterval', !/\bsetInterval\s*\(/.test(varietySrc),
    'setInterval( found in ap-variety.js');
check('ap-variety-no-2000-timer', !has2000Timer(varietySrc),
    '2000 used as a timer delay in ap-variety.js');

/* ------------------------------------------------------------ autopilot-v2.css */
var cssRaw = readFile(path.join(CSS, 'autopilot-v2.css'));
check('css-exists', cssRaw !== null, 'src/app/assets/css/autopilot-v2.css unreadable');
if (cssRaw !== null) {
    var css = stripCssComments(cssRaw);
    ['ap2-root', 'ap2-tab', 'ap2-panel'].forEach(function (cls) {
        check('css-class-' + cls, css.indexOf(cls) !== -1, '.' + cls + ' styling not found');
    });
    var ap2Classes = Object.create(null);
    var clsRe = /\.ap2-[\w-]+/g;
    var cm;
    while ((cm = clsRe.exec(css)) !== null) ap2Classes[cm[0].slice(1)] = true;
    var count = Object.keys(ap2Classes).length;
    check('css-ap2-class-count', count >= 3, 'only ' + count + ' distinct .ap2-* selectors');

    check('css-variables', /\bvar\s*\(\s*--[\w-]+/.test(css), 'no var(--...) usage found');

    /* Custom-property declarations may hold palette tokens; var(...) fallbacks
     * (e.g. var(--token, #fff)) are part of the variable-driven pattern, so the
     * whole var call is removed. Any remaining hex/rgb/hsl literal is hardcoded. */
    var withoutVars = stripVarCalls(css.replace(/--[\w-]+\s*:\s*[^;}]+/g, ''));
    var colors = withoutVars.match(/#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\s*\([^)]*\)/gi);
    check('css-no-hardcoded-palette', !colors,
        colors ? 'hardcoded colors outside variable declarations/fallbacks: ' + colors.slice(0, 6).join(', ') : 'palette is variable-driven');
}

/* ---------------------------------------------------------------------- summary */
console.log('---');
console.log('PASS ' + passCount + ' / FAIL ' + failCount);
process.exitCode = failCount ? 1 : 0;
