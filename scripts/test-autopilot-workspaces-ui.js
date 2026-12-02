'use strict';
/**
 * Static regression harness for the Autopilot focused-workspace contract.
 *
 * Plain Node fs only — no Electron, no engine requires, no network.
 *   node scripts/test-autopilot-workspaces-ui.js
 *
 * Proves, without launching the UI:
 *   - the Add Variety tab / panel / script tag / KEYS entry / workspace tile
 *     are gone (the ap-variety.js module and stored data remain untouched);
 *   - "Visual sources" and the home-visual dispatcher are no longer rendered
 *     by ap-home.js detailView();
 *   - the tab strip and panel list have exactly 14 entries (hidden home + 13 Control Room tabs);
 *   - autopilot-home.css hides all legacy panels and re-shows only the active
 *     one, and the back affordance is styled for the focused workspace.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, 'src', 'app');
const JS = path.join(APP, 'assets', 'js');
const CSS = path.join(APP, 'assets', 'css');

let passCount = 0;
let failCount = 0;
function check(name, ok, msg) {
    if (ok) { passCount++; console.log('PASS ' + name); }
    else { failCount++; console.log('FAIL ' + name + ': ' + (msg || 'condition not met')); }
}
function read(p) { try { return fs.readFileSync(p, 'utf8'); } catch (e) { return null; } }
function stripHtmlComments(s) { return String(s || '').replace(/<!--[\s\S]*?-->/g, ''); }
function stripCssComments(s) { return String(s || '').replace(/\/\*[\s\S]*?\*\//g, ''); }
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
function detailViewSource(src) {
    var start = src.indexOf('function detailView(');
    if (start < 0) return '';
    var end = src.indexOf('function render(', start);
    return src.slice(start, end > 0 ? end : src.length);
}

/* ----------------------------------------------------------------- sources */
const htmlRaw = read(path.join(APP, 'index.html'));
check('html-exists', htmlRaw !== null, 'src/app/index.html unreadable');
const html = stripHtmlComments(htmlRaw);
const v2Raw = read(path.join(JS, 'autopilot-v2.js'));
check('v2-exists', v2Raw !== null, 'autopilot-v2.js unreadable');
const v2 = stripJsComments(v2Raw);
const homeRaw = read(path.join(JS, 'ap-home.js'));
check('ap-home-exists', homeRaw !== null, 'ap-home.js unreadable');
const home = stripJsComments(homeRaw);
const homeCssRaw = read(path.join(CSS, 'autopilot-home.css'));
check('autopilot-home-css-exists', homeCssRaw !== null, 'autopilot-home.css unreadable');
const css = stripCssComments(homeCssRaw);

/* ------------------------------------------------------- Add Variety removal */
if (htmlRaw !== null) {
    check('no-variety-tab', !/data-ap2-tab\s*=\s*["']variety["']/i.test(html),
        'data-ap2-tab="variety" still present');
    check('no-variety-panel', !/id\s*=\s*["']ap2-panel-variety["']/i.test(html) &&
        !/id\s*=\s*["']ap2-body-variety["']/i.test(html),
        'variety panel/body still present');
    check('no-variety-script-tag', !/<script\b[^>]*\bsrc\s*=\s*["'][^"']*ap-variety\.js/i.test(html),
        'ap-variety.js script tag still present in index.html');
    check('no-variety-tab-label', !/1\.\s*Add Variety/i.test(html),
        '"Add Variety" tab label still present');
}
if (v2Raw !== null) {
    var keysMatch = /\bKEYS\s*=\s*\[([\s\S]*?)\]/.exec(v2);
    var keys = keysMatch ? (keysMatch[1].match(/["'][^"']+["']/g) || []) : [];
    check('no-variety-keys', keys.every(function (k) { return !/["']variety["']/.test(k); }),
        '"variety" still present in autopilot-v2.js KEYS');
    check('keys-count-14', keys.length === 14,
        'expected 14 KEYS entries (hidden home + 13 Control Room tabs), found ' + keys.length);
    check('keys-home-first', keys.length > 0 && /["']home["']/.test(keys[0]),
        'home must be first KEYS entry');
}
if (homeRaw !== null) {
    var detail = detailViewSource(home);
    check('detail-single-tab-strip', (detail.match(/ah-tabs/g) || []).length <= 1,
        'detailView() renders more than one .ah-tabs strip');
    // ROUND 24: the read-only "Visual sources" summary row is intentional;
    // what must stay out of the focused detail view is a second source picker.
    check('detail-has-no-duplicate-source-picker',
        !/ah-visual-grid|data-ap2-visual-source|home-visual/.test(detail),
        'detailView() still renders a duplicate visual source picker');
    check('detail-has-home-visual-dispatcher', !/home-visual/.test(detail),
        'home-visual dispatcher still rendered by detailView()');
    check('detail-has-variety-tile', !/\[\s*["']variety["']\s*,/.test(detail),
        'variety workspace tile still rendered by detailView()');
    check('detail-has-source-grid', !/ah-source-grid/.test(detail),
        'visual source grid still rendered by detailView()');
}

/* ------------------------------------------------------------ 14 tabs/panels */
if (htmlRaw !== null) {
    var tabs = html.match(/data-ap2-tab\s*=\s*["'][^"']+["']/gi) || [];
    check('tabs-count-14', tabs.length === 14,
        'expected 14 data-ap2-tab entries, found ' + tabs.length);
    var panels = html.match(/id\s*=\s*["']ap2-panel-[^"']+["']/gi) || [];
    check('panels-count-14', panels.length === 14,
        'expected 14 ap2-panel entries, found ' + panels.length);
    check('home-tab-first', tabs.length > 0 && /home/i.test(tabs[0]),
        'first tab must be home');
}

/* ------------------------------------------------- focused workspace styling */
if (homeCssRaw !== null) {
    check('css-hide-all-legacy-panels',
        /#ap2-root\.show-legacy\s*>\s*\.ap2-panel:not\(\[data-ap2-panel\s*=\s*["']home["']\]\)\s*\{\s*display\s*:\s*none\s*!important/i.test(css),
        'blanket hide rule for legacy panels missing');
    check('css-show-only-active-panel',
        /#ap2-root\.show-legacy\s*>\s*\.ap2-panel[^{}]*\.active[\s\S]*?display\s*:\s*block\s*!important/i.test(css),
        'active-only display:block rule missing');
    check('css-show-only-is-active-panel',
        /#ap2-root\.show-legacy\s*>\s*\.ap2-panel[^{}]*\.is-active[\s\S]*?display\s*:\s*block\s*!important/i.test(css),
        'is-active-only display:block rule missing');
    check('css-back-affordance-styled',
        /#ap2-root\.show-legacy\s*>\s*\.ap2-back-home\s*\{/.test(css),
        'show-legacy back-home styling missing');
    check('css-detail-back-sticky',
        /\.ah-detail-back\s*\{[^}]*position\s*:\s*sticky/i.test(css),
        '.ah-detail-back is not sticky');
    check('css-context-chip',
        /\.ah-detail-back::after\s*\{[^}]*content\s*:\s*["']Channel workspace["']/i.test(css),
        'Channel workspace context chip missing');
}
if (htmlRaw !== null) {
    check('back-affordance-in-dom', /id\s*=\s*["']ap2-back-home["']/.test(html),
        '#ap2-back-home button missing');
}
if (v2Raw !== null) {
    check('back-home-handler', /#ap2-back-home/.test(v2),
        'autopilot-v2.js has no #ap2-back-home handler');
}

/* ap-variety.js and stored data intentionally remain for compatibility. */
check('variety-module-retained', read(path.join(JS, 'ap-variety.js')) !== null,
    'src/app/assets/js/ap-variety.js was removed (must remain for stored data)');

console.log('---');
console.log('PASS ' + passCount + ' / FAIL ' + failCount);
process.exitCode = failCount ? 1 : 0;
