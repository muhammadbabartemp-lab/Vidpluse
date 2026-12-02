'use strict';
/**
 * Static contract harness for ROUND 17 — Anti-detect browser.
 * Plain Node, no Electron. Mirrors the frozen IPC contract in CONTRACT.md.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => {
    try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
    catch (_) { return ''; }
};
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

const html = read('src/app/index.html');
const css = read('src/app/assets/css/antidetect.css');
const renderer = read('src/app/assets/js/antidetect.js');
const enginePath = exists('src/engine/antidetectEngine.js')
    ? 'src/engine/antidetectEngine.js'
    : 'src/engine/antiDetectEngine.js';
const engine = read(enginePath);
const browserPreload = read('src/engine/antidetectPreload.js');
const main = read('main.js');
const preload = read('preload.js');
const launcher = read('src/engine/chromeLauncher.js');
const proxyTestEngine = read('src/engine/proxyTestEngine.js');

let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' \u2014 ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ': ' + detail : '')); }
}
const count = (text, re) => (text.match(re) || []).length;
const has = (text, re) => re.test(text);

// ---------------------------------------------------------------- shell ----
const anchors = html.match(/<a\b[^>]*>/g) || [];
const adAnchors = anchors.filter((a) => a.indexOf("showView('antidetect')") >= 0);
check('shell-sidebar-single-antidetect', adAnchors.length === 1,
    adAnchors.length + ' sidebar anchor(s)');
check('shell-sidebar-data-view', adAnchors.length === 1 && adAnchors[0].indexOf('data-view="antidetect"') >= 0);
check('shell-sidebar-after-help',
    html.indexOf("showView('help')") < html.indexOf("showView('antidetect')"));

const viewTags = html.match(/<div\b[^>]*id="view-antidetect"[^>]*>/g) || [];
check('shell-view-present', viewTags.length === 1, viewTags.length + ' #view-antidetect');
check('shell-view-tabindex', viewTags.length === 1 && viewTags[0].indexOf('tabindex="-1"') >= 0);
check('shell-antidetect-root',
    has(html, /id="antidetect-root"/) &&
    html.indexOf('id="view-antidetect"') < html.indexOf('id="antidetect-root"'));

check('css-tag-present', has(html, /href="assets\/css\/antidetect\.css"/));
check('css-tag-after-settings-accounts',
    html.indexOf('settings-accounts.css') >= 0 &&
    html.indexOf('antidetect.css') > html.indexOf('settings-accounts.css'));
const scriptTag = '<script src="assets/js/antidetect.js"></script>';
check('script-tag-present', html.indexOf(scriptTag) >= 0);
const inlineShowView = html.indexOf('function showView(name)');
check('script-tag-before-inline-showView',
    html.indexOf(scriptTag) >= 0 && inlineShowView >= 0 &&
    html.indexOf(scriptTag) < inlineShowView);

check('titleLabels-entry',
    has(html, /titleLabels\s*=\s*\{[\s\S]{0,1200}?antidetect\s*:/) ||
    has(html, /antidetect\s*:\s*['"]Anti-detect browser['"]/));
check('short-title-browser',
    has(html, /dataset\.shortTitle[\s\S]{0,300}?antidetect[\s\S]{0,120}?['"]Browser['"]/) ||
    html.indexOf("name === 'antidetect' ? 'Browser'") >= 0);
check('links-entry',
    has(html, /links\s*=\s*\{[\s\S]{0,1200}?antidetect\s*:\s*["']showView\('antidetect'\)["']/));
check('hash-whitelist-entry',
    has(html, /\[[^\]]*['"]antidetect['"][^\]]*\]\.includes\(initialView\)/));
check('lazy-load-hook',
    has(html, /name === ['"]antidetect['"]\s*&&\s*window\.AntiDetectUI/) &&
    has(html, /AntiDetectUI\.load\(\)/));

// ------------------------------------------------------------------- css ----
check('css-file-present', css.length > 1000, css.length + ' chars');
check('css-scoped-under-view', count(css, /#view-antidetect/g) >= 2,
    count(css, /#view-antidetect/g) + ' scoped selectors');
check('css-focus-visible', has(css, /:focus-visible/));
check('css-reduced-motion', has(css, /prefers-reduced-motion/));
check('css-44px-touch-targets', has(css, /min-height:\s*44px/));
check('css-no-gradient', !has(css, /linear-gradient|radial-gradient|conic-gradient/));
check('css-no-neon-glow', !has(css, /box-shadow:\s*0\s+0/));
check('css-no-emoji', !has(css, /[\u{1F000}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u));

// --------------------------------------------------------------- renderer ---
check('renderer-file-present', renderer.length > 1000, renderer.length + ' chars');
check('renderer-exposes-AntiDetectUI', has(renderer, /window\.AntiDetectUI\s*=/));
['init', 'load', 'render'].forEach((m) => check('renderer-method-' + m,
    has(renderer, new RegExp('window\\.AntiDetectUI[\\s\\S]{0,400}?\\b' + m + '\\b')) ||
    has(renderer, new RegExp('\\b' + m + '\\s*[:(]'))));

const ALLOWED_BRIDGE = [
    'antidetectState', 'antidetectStoragePick', 'antidetectStorageReveal',
    'antidetectProfileCreate', 'antidetectProfileDetail', 'antidetectProfileUpdate',
    'antidetectProfileClone', 'antidetectProfileRemove', 'antidetectProfileOpen',
    'antidetectProfileExtensions', 'antidetectCookiesExport', 'antidetectCookiesImport',
    'antidetectProxyFilePick', 'onAntidetectProfileEvent', 'proxyTest', 'clipboardReadText'
];
const called = Array.from(new Set(
    []
        .concat((renderer.match(/\belectronAPI\.([A-Za-z_$][\w$]*)/g) || []).map((s) => s.split('.')[1]))
        .concat((renderer.match(/\bbridge\.([A-Za-z_$][\w$]*)/g) || []).map((s) => s.split('.')[1]))
        .concat((renderer.match(/\bcall\(\s*['"]([A-Za-z_$][\w$]*)['"]/g) || [])
            .map((s) => s.match(/['"]([A-Za-z_$][\w$]*)['"]/)[1]))
));
const badBridge = called.filter((n) => ALLOWED_BRIDGE.indexOf(n) < 0);
check('renderer-bridge-allowlist', called.length > 0 && badBridge.length === 0,
    called.length + ' bridge method(s)' + (badBridge.length ? ' unexpected=' + badBridge.join(',') : ''));
check('renderer-no-ipcRenderer', !has(renderer, /\bipcRenderer\b/));
check('renderer-no-external-fetch', !has(renderer, /fetch\(\s*['"]https?:/));

const REQUIRED_IDS = [
    'ad-storage-path', 'ad-profile-count', 'ad-new-profile', 'ad-change-folder',
    'ad-import-profile', 'ad-reveal-folder', 'ad-error-banner', 'ad-profile-list', 'ad-empty-state',
    'ad-create-modal', 'ad-cookies-modal', 'ad-rail-add', 'ad-profile-rail-list',
    'ad-profile-table-head',
    'ad-edit-modal', 'ad-edit-form', 'ad-edit-identity-seed', 'ad-edit-cpu',
    'ad-edit-ram', 'ad-edit-gpu', 'ad-edit-camera-noise', 'ad-edit-audio-noise',
    'ad-edit-client-rects', 'ad-edit-webgl-noise', 'ad-edit-proxy-mode',
    'ad-edit-proxy-file', 'ad-edit-proxy-entries',
    'ad-create-proxy-paste', 'ad-create-proxy-test', 'ad-create-proxy-status',
    'ad-create-proxy-username', 'ad-create-proxy-password'
];
REQUIRED_IDS.forEach((id) => check('renderer-id-' + id, renderer.indexOf(id) >= 0));
check('renderer-create-family', count(renderer, /ad-create-[a-z0-9-]+/g) >= 2);
check('renderer-cookies-family', count(renderer, /ad-cookies-[a-z0-9-]+/g) >= 2);
check('renderer-edit-family', count(renderer, /ad-edit-[a-z0-9-]+/g) >= 20);
check('renderer-profile-menu', has(renderer, /ad-menu-trigger/) && has(renderer, /data-ad-action="menu-toggle"/) &&
    has(renderer, /data-ad-action="edit"/) && has(renderer, /data-ad-action="clone"/));
check('renderer-hover-reveal', has(renderer, /ad-hover-settings/) && has(css, /ad-profile-card:hover \.ad-menu-trigger/));
check('renderer-profile-rows', has(renderer, /ad-profile-table-head/) &&
    has(renderer, /ad-profile-row/) && has(css, /--ad-row-cols/) &&
    has(css, /grid-template-columns:\s*var\(--ad-row-cols\)/));
check('renderer-inline-rename', has(renderer, /function startRename/) && has(renderer, /input\.select\(\)/));
check('renderer-left-rail-plus', has(renderer, /ad-rail-add/) && has(renderer, /aria-label="Add profile"/));
check('renderer-no-open-prompt', !has(renderer, /ad-open-modal|ad-open-url|data-ad-action=["']preset-url["']/));
check('renderer-default-run-url', has(renderer, /https:\/\/browserleaks\.com\/ip/));
check('renderer-run-direct', has(renderer, /case\s*['"]open['"]:\s*runProfile\(/) &&
    has(renderer, /const payload = startingUrl \?/));
check('renderer-import-profile-action', has(renderer, /data-ad-action="import-profile"/) &&
    has(renderer, /case\s*['"]import-profile['"]:\s*importProfile\(/));
check('renderer-export-profile-action', has(renderer, /data-ad-action="export-profile"/) &&
    has(renderer, /case\s*['"]export-profile['"]:\s*exportProfile\(/));

// Quick-setup ("bulk create") panel: imported proxy lines + one-click creation.
const QUICK_SETUP_IDS = [
    'ad-bulk-setup', 'ad-bulk-proxy-lines', 'ad-bulk-proxy-type',
    'ad-bulk-create', 'ad-bulk-status'
];
QUICK_SETUP_IDS.forEach((id) => check('renderer-quick-setup-id-' + id, renderer.indexOf(id) >= 0));
check('renderer-quick-setup-family', count(renderer, /ad-bulk-[a-z0-9-]+/g) >= 5,
    count(renderer, /ad-bulk-[a-z0-9-]+/g) + ' ad-bulk token(s)');
check('renderer-quick-setup-test-proxy-action', has(renderer, /data-ad-action=["']test-proxy["']/));
check('renderer-quick-setup-test-proxy-handler',
    has(renderer, /case\s*['"]test-proxy['"]/) || has(renderer, /\btestProxy\s*\(/));
check('renderer-quick-setup-proxy-type-options',
    has(renderer, /ad-bulk-proxy-type[\s\S]{0,800}?socks5/i) &&
    has(renderer, /ad-bulk-proxy-type[\s\S]{0,800}?http/i));
check('renderer-real-gpu-pairs', count(renderer, /ANGLE \((NVIDIA|AMD|Intel)/g) >= 10);
check('renderer-loading-state', has(renderer, /loading|Loading|ad-loading/i));
check('renderer-empty-state', has(renderer, /empty|Empty|ad-empty/i));
check('renderer-error-state', has(renderer, /error|Error|ad-error/i));

// ----------------------------------------------------------------- engine ---
check('engine-file-present', engine.length > 1000, enginePath + ' ' + engine.length + ' chars');
check('browser-preload-file-present', browserPreload.length > 300, browserPreload.length + ' chars');
check('engine-module-exports', has(engine, /module\.exports\s*=/));
const defaultUrlsBlock = (engine.match(/const DEFAULT_PROFILE_URLS = Object\.freeze\(\[([\s\S]*?)\]\)/) || ['', ''])[1];
check('engine-default-profile-url-is-browserleaks-only',
    /https:\/\/browserleaks\.com\/ip/.test(defaultUrlsBlock) &&
    (defaultUrlsBlock.match(/https:\/\//g) || []).length === 1 &&
    !/ipinfo|dnsleaktest|webgl|whatismybrowser/.test(defaultUrlsBlock));
check('engine-run-opens-default-urls-without-prompt', has(engine, /normalizeOpenUrls/) &&
    has(engine, /launchProfile\(\{[\s\S]{0,240}?\burls\b/) && has(launcher, /Target\.createTarget/));
check('engine-storage-adopt-and-merge', has(engine, /function findStorageRoot/) &&
    has(engine, /function mergeTree/) && has(engine, /!fs\.existsSync\(to\)/));
check('engine-import-profile-mode', has(engine, /mode === ['"]import-profile['"]/) &&
    has(engine, /function importProfilesFrom/));
check('engine-export-profile-mode', has(engine, /mode === ['"]export-profile['"]/) &&
    has(engine, /function exportProfile/) && has(engine, /function writeProfileZip/));
const CANONICAL_EXPORTS = ['init', 'state', 'pickStorage', 'revealStorage', 'createProfile',
    'profileDetail', 'updateProfile', 'cloneProfile', 'removeProfile', 'openProfile',
    'openExtensions', 'exportCookies', 'importCookies', 'pickProxyFile', 'generateFingerprint'];
CANONICAL_EXPORTS.forEach((m) => check('engine-export-' + m,
    has(engine, new RegExp('\\b' + m + '\\b'))));
const exportBody = (engine.match(/module\.exports\s*=\s*Object\.freeze\(\{([\s\S]*?)\}\)/) || ['', ''])[1];
const exportedNames = (exportBody.match(/^\s*([A-Za-z_$][\w$]*)\s*,?\s*$/gm) || [])
    .map((s) => s.trim().replace(/,$/, ''));
const sortedExports = exportedNames.slice().sort().join(',');
const sortedExpected = CANONICAL_EXPORTS.slice().sort().join(',');
check('engine-exports-exactly-canonical', sortedExports === sortedExpected,
    sortedExports || '(no Object.freeze export block)');
const ENGINE_CAPABILITIES = {
    state: ['state'],
    storagePick: ['pickStorage'],
    storageReveal: ['revealStorage'],
    profileCreate: ['createProfile'],
    profileDetail: ['profileDetail'],
    profileUpdate: ['updateProfile'],
    profileClone: ['cloneProfile'],
    profileRemove: ['removeProfile'],
    profileOpen: ['openProfile'],
    profileExtensions: ['openExtensions'],
    cookiesExport: ['exportCookies'],
    cookiesImport: ['importCookies'],
    proxyFilePick: ['pickProxyFile']
};
Object.keys(ENGINE_CAPABILITIES).forEach((cap) => {
    const aliases = ENGINE_CAPABILITIES[cap];
    check('engine-capability-' + cap,
        aliases.some((a) => has(engine, new RegExp('\\b' + a + '\\b'))),
        aliases.join('|'));
});
check('engine-real-chrome-launcher',
    has(engine, /chromeLauncher\.launchProfile\s*\(/) &&
    has(launcher, /findChromeExecutable/) &&
    has(launcher, /--user-data-dir=/));
check('engine-showOpenDialog', has(engine, /dialog\.showOpenDialog/));
check('engine-safeStorage', has(engine, /safeStorage/));
check('engine-legacy-host-guard',
    has(engine, /legacy/i) &&
    has(engine, /(block|deny|reject|forbid|invalid|refus)/i));
check('engine-atomic-bak-writes', has(engine, /\.bak/) && has(engine, /rename/i));
check('engine-cookie-netscape', has(engine, /Netscape HTTP Cookie File/));
check('engine-cookie-json',
    has(engine, /vidpulse-cookies/) ||
    (has(engine, /['"]json['"]/) && has(engine, /JSON\.stringify\s*\(\s*[A-Za-z_$][\w$]*/)));
check('engine-no-first-party-network',
    !has(engine, /fetch\(\s*['"]https?:\/\//) &&
    !has(engine, /(?:https?:)?\/\/[^\s'"`]*vidpluse\.(?:com|app)/i));
// Comments and the internal GUARD_KEY assignment are allowed; only forbidding
// a contextBridge/electronAPI exposure to the page.
const preloadCode = browserPreload
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
check('browser-preload-no-bridge',
    !has(preloadCode, /\bcontextBridge\b/) &&
    !has(preloadCode, /\belectronAPI\b/) &&
    !has(preloadCode, /exposeInMainWorld\s*\(/));
check('browser-preload-no-network',
    !has(browserPreload, /fetch\(\s*['"]https?:/));

// -------------------------------------------------------------- ipc/main ---
const CHANNELS = [
    'antidetect-state',
    'antidetect-storage-pick',
    'antidetect-storage-reveal',
    'antidetect-profile-create',
    'antidetect-profile-detail',
    'antidetect-profile-update',
    'antidetect-profile-clone',
    'antidetect-profile-remove',
    'antidetect-profile-open',
    'antidetect-profile-extensions',
    'antidetect-cookies-export',
    'antidetect-cookies-import',
    'antidetect-proxy-file-pick'
];
CHANNELS.forEach((ch) => {
    check('main-channel-' + ch,
        has(main, new RegExp("ipcMain\\.handle\\(\\s*['\"]" + ch + "['\"]")));
});
const mainChannels = Array.from(new Set(
    (main.match(/ipcMain\.handle\(\s*['"]antidetect-[a-z-]+['"]/g) || [])
        .map((s) => (s.match(/['"]([^'"]+)['"]/) || ['', ''])[1])
)).sort();
check('main-channels-exactly-canonical', mainChannels.join(',') === CHANNELS.slice().sort().join(','),
    mainChannels.join(',') || '(none)');
check('main-channel-count-thirteen', mainChannels.length === CHANNELS.length && CHANNELS.length === 13,
    mainChannels.length + ' present / ' + CHANNELS.length + ' canonical');
// The proxy test reuses a single generic channel. It must not be folded into
// the frozen antidetect-* channel family (which stays at exactly 13).
check('main-generic-proxy-test-channel',
    has(main, /ipcMain\.handle\(\s*['"]proxy-test['"]/));
check('main-proxy-test-not-in-antidetect-family',
    mainChannels.indexOf('proxy-test') < 0 && mainChannels.length === 13,
    mainChannels.length + ' antidetect channel(s)');
// Clipboard paste uses another generic channel; the antidetect family stays 13.
check('main-generic-clipboard-read-text-channel',
    has(main, /ipcMain\.handle\(\s*['"]clipboard-read-text['"]/));
check('main-clipboard-channel-not-in-antidetect-family',
    mainChannels.indexOf('clipboard-read-text') < 0 && mainChannels.length === 13,
    mainChannels.length + ' antidetect channel(s)');

// Opt-in CDP: a debug port is opened only when VIDPULSE_ANTIDETECT_DEBUG_PORT
// is set to a valid value. There must be no unconditional port/hardcoded flag.
const debugIdx = main.indexOf('VIDPULSE_ANTIDETECT_DEBUG_PORT');
check('main-debug-port-env-token', debugIdx >= 0);
const debugRegion = debugIdx < 0 ? '' : main.slice(Math.max(0, debugIdx - 400), debugIdx + 1800);
check('main-debug-port-flag-present', has(debugRegion, /remote-debugging-port/));
check('main-debug-port-numeric-guard',
    has(debugRegion, /\bparseInt\b/) || has(debugRegion, /\bNumber\.isInteger\b/) ||
    has(debugRegion, /\bisNaN\b/) || has(debugRegion, /65535/));
check('main-debug-port-conditional', has(debugRegion, /\bif\s*\(/) &&
    has(main, /VIDPULSE_ANTIDETECT_DEBUG_PORT[\s\S]{0,1200}?remote-debugging-port/));
check('main-debug-port-no-hardcoded-flag', !has(main, /--remote-debugging-port\s*=\s*['"`]?\d{2,5}/));
const BRIDGE = CHANNELS.map((ch) => ch.split('-').map((p, i) =>
    i === 0 ? p : p[0].toUpperCase() + p.slice(1)).join(''));
BRIDGE.forEach((m) => {
    check('preload-bridge-' + m, has(preload, new RegExp('\\b' + m + '\\s*\\(')));
});
check('ipc-push-event-channel',
    has(main, /antidetect-profile-event/) && has(preload, /antidetect-profile-event/));
check('no-rejected-camelcase-api',
    !has(preload, /\b(?:antiDetect[A-Z]|onAntiDetect[A-Z]|onAntiDetectEvent)\b/) &&
    !has(renderer, /\b(?:antiDetect[A-Z]|onAntiDetect[A-Z]|onAntiDetectEvent)\b/));
check('no-noncanonical-restore-api',
    !has(main, /antidetect-profile-restore/) &&
    !has(preload, /antidetectProfileRestore/) &&
    !has(engine, /\brestoreProfile\s*\(/));
check('bridge-method-onAntidetectProfileEvent', has(preload, /\bonAntidetectProfileEvent\b/));
const REJECTED_CHANNELS = [
    'antidetect-storage-set', 'antidetect-profile-delete',
    'antidetect-profile-launch', 'antidetect-profile-close', 'antidetect-profile-open-extensions',
    'antidetect-profile-restore'
];
const allAdCode = [main, preload, renderer, browserPreload].join('\n');
const foundRejected = REJECTED_CHANNELS.filter((ch) => allAdCode.indexOf(ch) >= 0);
check('no-noncanonical-channels', foundRejected.length === 0,
    foundRejected.length ? foundRejected.join(',') : 'none');
check('preload-no-raw-ipcRenderer',
    !has(preload, /exposeInMainWorld\(\s*['"]ipcRenderer['"]/) &&
    !has(preload, /\bipcRenderer\s*:/));

// ------------------------------------------ ROUND 17 defect regressions -------
/* These assertions are written against the FIXED behaviour: each one fails on
 * the pre-fix source. They are deliberately source-level so they run in plain
 * Node without Electron. */
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
function functionBody(src, signature) {
    const start = src.indexOf(signature);
    if (start < 0) return '';
    const open = src.indexOf('{', start);
    if (open < 0) return '';
    let depth = 0;
    for (let i = open; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') {
            depth--;
            if (depth === 0) return src.slice(start, i + 1);
        }
    }
    return '';
}
const rendererCode = stripComments(renderer);
const engineCode = stripComments(engine);

// ---------------- New-profile proxy paste + test (credentialed) ----------
/* A pasted host:port:user:pass feed populates host, port, user and password.
 * The create payload and test bridge payload carry the same three proxy fields
 * plus username/password; no credential value is ever put in status text. */
check('newproxy-actions-present',
    has(rendererCode, /['"]create-proxy-paste['"]/) &&
    has(rendererCode, /['"]create-proxy-test['"]/));
check('newproxy-action-handlers-present',
    has(rendererCode, /case\s*['"]create-proxy-paste['"]\s*:/) &&
    has(rendererCode, /case\s*['"]create-proxy-test['"]\s*:/));
check('newproxy-parse-helper-present',
    has(rendererCode, /\bparseCreateProxyFeed\s*\(/));
const parseFeedFn = functionBody(rendererCode, 'function parseCreateProxyFeed') ||
    functionBody(rendererCode, 'const parseCreateProxyFeed');
check('newproxy-parse-helper-body', parseFeedFn.length > 0, parseFeedFn.length + ' chars');
check('newproxy-parse-splits-colon-feed',
    (/split\s*\(\s*['"]:\s*['"]\s*\)/.test(parseFeedFn) ||
        /indexOf\s*\(\s*['"]:\s*['"]/.test(parseFeedFn) ||
        /split\s*\(\s*\/[^/]*:/.test(parseFeedFn)) &&
    /\bhost\s*:/.test(parseFeedFn) && /\bport\s*:/.test(parseFeedFn));
check('newproxy-parse-extracts-credentials',
    /\busername\s*:/.test(parseFeedFn) && /\bpassword\s*:/.test(parseFeedFn) &&
    /\bcleanFeedCredential\s*\(/.test(parseFeedFn) &&
    /parsed\.username/.test(functionBody(rendererCode, 'async function pasteCreateProxy')));
check('newproxy-parse-validates-port',
    /Number\.isInteger|isNaN|65535|\bport\b\s*[<>]=?\s*\d/.test(parseFeedFn));
const createProfileFn = functionBody(rendererCode, 'async function createProfile');
check('newproxy-create-path-includes-credentials',
    createProfileFn.length > 0 &&
    /\bhost\s*:/.test(createProfileFn) && /\bport\s*:/.test(createProfileFn) &&
    /\busername\s*:\s*username\b/.test(createProfileFn) &&
    /\bpassword\s*:\s*password\b/.test(createProfileFn));
check('newproxy-create-payload-carries-credentials',
    createProfileFn.length > 0 && /\btype\s*:/.test(createProfileFn) &&
    /payload\s*\.\s*proxy\s*=\s*proxy/.test(createProfileFn) &&
    !/syntheticUser|syntheticPass/.test(createProfileFn));
check('newproxy-bridge-key-added',
    has(rendererCode, /\bproxyTest\s*:/) &&
    has(preload, /\bproxyTest\s*\(/) &&
    has(main, /ipcMain\.handle\(\s*['"]proxy-test['"]/));
check('newproxy-clipboard-bridge-added',
    has(rendererCode, /\bclipboardReadText\s*:/) &&
    has(preload, /\bclipboardReadText\s*\(/) &&
    has(main, /ipcMain\.handle\(\s*['"]clipboard-read-text['"]/));
check('newproxy-credential-bridge-wiring',
    has(preload, /['"]username['"]\s*,\s*['"]password['"]\s*,\s*['"]user['"]\s*,\s*['"]pass['"]/) &&
    has(main, /cleaned\s*\[\s*key\s*\]\s*=\s*input\s*\[\s*key\s*\]/) &&
    has(proxyTestEngine, /proxy-user\s*=\s*["']/));
const pasteProxyFn = functionBody(rendererCode, 'async function pasteCreateProxy');
check('newproxy-paste-prefers-clipboard-bridge',
    pasteProxyFn.length > 0 &&
    pasteProxyFn.indexOf('clipboardReadText') >= 0 &&
    (pasteProxyFn.indexOf('clipboardReadText') < pasteProxyFn.indexOf('navigator.clipboard') ||
        pasteProxyFn.indexOf('navigator.clipboard') < 0),
    'bridge first, navigator fallback');
check('newproxy-paste-fills-password-inputs',
    pasteProxyFn.length > 0 &&
    /ad-create-proxy-username/.test(pasteProxyFn) &&
    /ad-create-proxy-password/.test(pasteProxyFn) &&
    /parsed\.username/.test(pasteProxyFn) && /parsed\.password/.test(pasteProxyFn));
const testProxyUiFn = functionBody(rendererCode, 'async function testCreateProxy');
check('newproxy-test-payload-includes-credentials',
    testProxyUiFn.length > 0 &&
    /call\(\s*['"]proxyTest['"]/.test(testProxyUiFn) &&
    /\busername\s*:\s*username\b/.test(testProxyUiFn) &&
    /\bpassword\s*:\s*password\b/.test(testProxyUiFn));
check('newproxy-ui-no-exit-ip-reporting',
    testProxyUiFn.length > 0 && !/\bexitIp\b|\bdata\.ip\b|Exit IP/i.test(testProxyUiFn));
check('newproxy-test-result-no-credential-echo',
    !/syntheticUser|syntheticPass/.test(rendererCode) &&
    !/\b(?:res|data)\s*\.\s*ip\b/i.test(testProxyUiFn));

// BUG-315: BRIDGE must forward both (id, format); exportCookies must pass format.
const exportBridgeLine = (rendererCode.match(/antidetectCookiesExport\s*:[^\n]*/) || [''])[0];
const bridgeTwoParams = /:\s*\(\s*[A-Za-z_$][\w$]*\s*,\s*[A-Za-z_$][\w$]*\s*\)\s*=>/.test(exportBridgeLine);
const bridgeRestParams = /:\s*\(\s*\.\.\.[A-Za-z_$][\w$]*\s*\)\s*=>/.test(exportBridgeLine);
const bridgeForwards = /antidetectCookiesExport\s*\(\s*[^)]*,[^)]*\)/.test(exportBridgeLine) ||
    /antidetectCookiesExport\s*\(\s*\.\.\./.test(exportBridgeLine);
check('reg-BUG315-bridge-forwards-two-args', (bridgeTwoParams || bridgeRestParams) && bridgeForwards,
    exportBridgeLine.trim() || '(no BRIDGE entry)');
check('reg-BUG315-bridge-not-single-arg',
    !/:\s*\(\s*[A-Za-z_$][\w$]*\s*\)\s*=>/.test(exportBridgeLine));
const exportCookiesFn = functionBody(rendererCode, 'async function exportCookies');
const exportCallArgs = (exportCookiesFn.match(/call\(\s*['"]antidetectCookiesExport['"]\s*,\s*([^)]*)\)/) || ['', ''])[1];
const exportArgs = exportCallArgs.split(',').map((s) => s.trim()).filter(Boolean);
check('reg-BUG315-export-passes-format', exportArgs.length >= 2,
    exportArgs.join(',') || '(no args)');
check('reg-BUG315-export-format-is-format', /json|netscape|format|kind|type/i.test(exportArgs[1] || ''),
    exportArgs[1] || '(missing)');

// BUG-316: openProfile must await setProxy and handle a rejected proxy setup.
const openProfileFn = functionBody(engineCode, 'async function openProfile');
check('reg-BUG316-bridge-proxy-awaited',
    /await\s+chromeLauncher\.launchProfile\s*\(/.test(openProfileFn) &&
    /decryptProxyCredentials\s*\(/.test(openProfileFn));
const afterProxy = openProfileFn.slice(Math.max(0, openProfileFn.search(/setProxy\s*\(/)));
check('reg-BUG316-setproxy-failure-handled',
    /catch\s*\([^)]*\)\s*\{[\s\S]{0,300}?(?:emit\(\s*['"]error|throw\s+adError|adError\(\s*['"]E_OPEN_FAILED)/.test(afterProxy));

// BUG-304: pickStorage must refuse a folder change while browsers are open.
const pickStorageFn = functionBody(engineCode, 'async function pickStorage');
check('reg-BUG304-pick-storage-open-windows-guard',
    /openWindows\.size/.test(pickStorageFn) && /throw\s+adError\s*\(/.test(pickStorageFn));

// BUG-303: legacy-host block must cover the launch URL and the CDP navigate path.
check('reg-BUG303-legacy-host-guard-on-chrome-paths',
    /isLegacySiteUrl\s*\(value\)/.test(functionBody(engineCode, 'function normalizeOpenUrls')) &&
    /isLegacySiteUrl\s*\(target\)/.test(functionBody(engineCode, 'function dispatchChromeCommand')));

// BUG-311: profile-event handler coalesces reloads through a pending flag.
const handlerAt = rendererCode.indexOf('function handleProfileEvent');
// The opening-state branch grew a local render path; widen the window so the
// reload-pending coalescing branch remains inside the inspected region.
const handlerRegion = handlerAt < 0 ? '' : rendererCode.slice(Math.max(0, handlerAt - 600), handlerAt + 1600);
const handlerFn = functionBody(rendererCode, 'function handleProfileEvent');
check('reg-BUG311-reload-pending-flag',
    count(rendererCode, /reloadPending/g) >= 3 &&
    has(rendererCode, /reloadPending\s*=\s*true/) &&
    has(rendererCode, /reloadPending\s*=\s*false/));
check('reg-BUG311-event-handler-coalesces',
    /reloadPending/.test(handlerRegion) &&
    !/S\.busy\s*!==\s*['"]load['"]\s*\)\s*load\(\)/.test(handlerFn));

// BUG-319 superseded by the user's explicit proxy requirement: credentials are
// now encrypted with safeStorage in main, never stored or returned in plaintext.
check('reg-BUG319-safeStorage-credential-path',
    has(engineCode, /encryptString/) && has(engineCode, /decryptString/) &&
    has(engineCode, /usernameEncrypted/) && has(engineCode, /passwordEncrypted/));
check('reg-BUG319-no-plaintext-storage',
    !/(?:username|password)\s*:\s*supplied(?:Username|Password)/.test(engineCode) &&
    has(engineCode, /username:\s*['"]{2}[\s\S]{0,80}password:\s*['"]{2}/));
check('feature-loopback-proxy-bridge',
    has(launcher, /createProxyForwarder/) &&
    has(launcher, /127\.0\.0\.1/) &&
    has(launcher, /Proxy-Authorization/) &&
    has(launcher, /socks5:\/\/127\.0\.0\.1/));
check('feature-proxy-no-credentials-in-argv',
    !/proxyUrl[\s\S]{0,300}(username|password)/.test(launcher) &&
    has(launcher, /basicAuth\(credentials\)/));

// New profile-management behaviour: unique seeds, real GPU pairs and full edit.
const cloneFn = functionBody(engineCode, 'function cloneProfile');
check('feature-clone-fresh-seed',
    has(cloneFn, /allocUniqueSeed/) && has(cloneFn, /generateFingerprint/) &&
    !has(cloneFn, /seed:\s*source\.seed/));
check('feature-unique-seed-allocator', has(engineCode, /function collectProfileSeeds/) &&
    has(engineCode, /function assertSeedUnique/));
check('feature-gpu-pair-validation', has(engineCode, /GPU_TABLE\.find/) &&
    has(engineCode, /GPU vendor and renderer must be a supported real pair/));
check('feature-profile-detail-no-secret',
    !/password:\s*proxy\.password/.test(functionBody(engineCode, 'function profileDetail')));
check('feature-proxy-masking', has(engineCode, /function maskUsername/) &&
    has(engineCode, /usernameMasked/));
check('feature-proxy-file-token', has(engineCode, /PROXY_FILE_TOKENS/) &&
    has(engineCode, /proxyFileRecord/));

// Shipped source must never carry a real proxy credential. Placeholder tuples
// (user/pass/changeme/etc.) are allowed; anything else is a red flag. We report
// only a count, never the matched text.
const shippedSource = [html, css, renderer, engine, browserPreload, main, preload].join('\n');
const tupleRe = /(?:https?:\/\/)?(?:\b\d{1,3}(?:\.\d{1,3}){3}\b|[a-z0-9-]+(?:\.[a-z0-9-]+)+)\s*:\s*\d{2,5}\s*:\s*([A-Za-z0-9._%+-]+)\s*:\s*([A-Za-z0-9._%!@#$^&*+=/-]+)/gi;
const placeholder = /^(?:user|username|pass|password|changeme|example|xxx+|test|sample|redacted|youruser|yourpass)$/i;
let embeddedCreds = 0;
let tupleMatch;
while ((tupleMatch = tupleRe.exec(shippedSource)) !== null) {
    if (!placeholder.test(tupleMatch[1]) && !placeholder.test(tupleMatch[2])) embeddedCreds++;
}
check('source-no-embedded-proxy-credentials', embeddedCreds === 0, embeddedCreds + ' suspicious tuple(s)');

// ----------------------------- Chrome shell + status reconciliation (R24) ----
/* The profile browser is now a Chromium-style shell window (BrowserWindow +
 * BrowserView) with a dedicated Windows taskbar button per profile. Live status
 * is 'open'; a stale persisted running/open value is swept to 'closed' on init.
 * All assertions here are source-level so they run in plain Node. */
const chromeHtmlPath = 'src/app/assets/antidetect-browser.html';
const chromeCssPath = 'src/app/assets/css/antidetect-browser.css';
const chromeJsPath = 'src/app/assets/js/antidetect-browser.js';
const chromePreloadPath = 'src/engine/antidetectChromePreload.js';
const chromeHtml = read(chromeHtmlPath);
const chromeCss = read(chromeCssPath);
const chromeJs = read(chromeJsPath);
const chromePreload = read(chromePreloadPath);

check('chrome-shell-html-present', chromeHtml.length > 200, chromeHtml.length + ' chars');
check('chrome-shell-css-present', chromeCss.length > 100, chromeCss.length + ' chars');
check('chrome-shell-js-present', chromeJs.length > 200, chromeJs.length + ' chars');
check('chrome-preload-present', chromePreload.length > 100, chromePreload.length + ' chars');

const CHROME_IDS = [
    'adchrome-toolbar', 'adchrome-back', 'adchrome-forward', 'adchrome-reload',
    'adchrome-url', 'adchrome-go', 'adchrome-profile', 'adchrome-proxy',
    'adchrome-location', 'adchrome-tabstrip', 'adchrome-newtab'
];
CHROME_IDS.forEach((id) => check('chrome-id-' + id,
    chromeHtml.indexOf('id="' + id + '"') >= 0 || chromeHtml.indexOf("id='" + id + "'") >= 0));
check('chrome-shell-links-css', has(chromeHtml, /antidetect-browser\.css/));
check('chrome-shell-links-js', has(chromeHtml, /antidetect-browser\.js/));
check('chrome-preload-exposes-browser-chrome', has(chromePreload, /adBrowserChrome/));
check('chrome-js-uses-browser-chrome', has(chromeJs, /adBrowserChrome/));
check('chrome-preload-referenced', has(main, /antidetectChromePreload\.js/) ||
    has(engine, /antidetectChromePreload\.js/));

// Collect every named function body so a status sweep may live in a helper.
const namedFns = [];
{
    const fnRe = /function\s+([A-Za-z_$][\w$]*)\s*\(/g;
    let fnMatch;
    while ((fnMatch = fnRe.exec(engineCode)) !== null) {
        const body = functionBody(engineCode, 'function ' + fnMatch[1]);
        if (body) namedFns.push({ name: fnMatch[1], body });
    }
}
const initFn = functionBody(engineCode, 'function init');
const statusResetFns = namedFns.filter((f) => /status\s*[:=]\s*['"]closed['"]/.test(f.body));
const resetNames = statusResetFns.map((f) => f.name);
check('engine-init-present', initFn.length > 0, initFn.length + ' chars');
check('engine-init-stale-status-swept-to-closed',
    statusResetFns.length > 0 && /['"]running['"]|stale/i.test(statusResetFns.map((f) => f.body).join('\n')),
    'reset helpers: ' + (resetNames.join(',') || '(none)'));
check('engine-init-wires-stale-reset',
    /status\s*[:=]\s*['"]closed['"]/.test(initFn) ||
    resetNames.some((n) => new RegExp('\\b' + n + '\\s*\\(').test(initFn)),
    'init calls: ' + (resetNames.filter((n) => new RegExp('\\b' + n + '\\s*\\(').test(initFn)).join(',') || '(direct)'));
check('engine-live-status-is-open',
    /openWindows\.has\s*\(\s*profile\.id\s*\)\s*\?\s*['"]open['"]/.test(engineCode),
    'listProfiles/state derive status from openWindows');
const statusResetBody = statusResetFns.map((f) => f.body).join('\n');
check('engine-init-clears-legacy-running-flag',
    /['"]running['"]/.test(statusResetBody) &&
    (/delete\s+[A-Za-z_$][\w$]*\.running/.test(statusResetBody) ||
        /running\s*:\s*false/.test(statusResetBody)),
    'legacy running value swept');
check('engine-state-uses-listProfiles', /profiles\s*:\s*listProfiles\s*\(/.test(engineCode));
const actionOpenFn = functionBody(engineCode, 'async function openProfile');
check('engine-open-profile-action-dispatch',
    /action\s*===?\s*['"]focus['"]/.test(actionOpenFn) &&
    /action\s*===?\s*['"]close['"]/.test(actionOpenFn));

// The canonical open channel stays; its handler now dispatches focus/close.
const openHandlerAt = main.indexOf("ipcMain.handle('antidetect-profile-open'");
const openHandler = openHandlerAt < 0 ? '' : main.slice(openHandlerAt, openHandlerAt + 900);
check('main-open-handler-has-action', /action/.test(openHandler));
check('main-open-handler-action-focus', /['"]focus['"]/.test(openHandler));
check('main-open-handler-action-close', /['"]close['"]/.test(openHandler));

// Chrome shell wiring in main.js (new non-antidetect channels only).
check('main-chrome-setAppDetails', has(main, /\bsetAppDetails\s*\(/));
check('main-chrome-unique-aumid', has(main, /appId\s*:\s*[`'"]com\.vidpulse\.antidetect\.profile\./));
check('main-chrome-setSkipTaskbar-false', has(main, /setSkipTaskbar\s*\(\s*false\s*\)/));
check('main-chrome-BrowserView', has(main, /\bBrowserView\b/));
check('main-chrome-addBrowserView', has(main, /\baddBrowserView\s*\(/));
check('main-chrome-command-channel', has(main, /['"]ad-chrome-command['"]/));
check('main-chrome-state-channel', has(main, /['"]ad-chrome-state['"]/));
check('main-no-profile-close-channel', !/antidetect-profile-close/.test(main) &&
    !/antidetectProfileClose/.test(preload));

// Renderer status labels / actions / proxy chip, no credentials.
check('renderer-status-labels-opened-opening-closed',
    has(renderer, /['"]Opened['"]/) && has(renderer, /['"]Opening['"]/) && has(renderer, /['"]Closed['"]/));
check('renderer-status-data-opened', /data-status\s*=\s*['"]opened['"]/.test(renderer) ||
    /['"]opened['"]/.test(renderer));
check('renderer-no-running-status-label', !has(renderer, /['"]Running['"]/));
check('renderer-focus-profile-window-action', has(renderer, /focus-profile-window/));
check('renderer-close-profile-window-action', has(renderer, /close-profile-window/));
check('renderer-ad-proxy-chip-markup', has(renderer, /ad-proxy-chip/));
check('renderer-ad-proxy-chip-style', has(css, /ad-proxy-chip/));
let rendererCreds = 0;
const rendererTupleRe = new RegExp(tupleRe.source, 'gi');
let rendererMatch;
while ((rendererMatch = rendererTupleRe.exec(renderer)) !== null) {
    if (!placeholder.test(rendererMatch[1]) && !placeholder.test(rendererMatch[2])) rendererCreds++;
}
check('renderer-no-hardcoded-credentials', rendererCreds === 0, rendererCreds + ' suspicious tuple(s)');

// ------------------------- New tab + extensions feature contract (R25) ------
/* The profile chrome now ships a working New Tab page and an in-browser
 * extension manager. Source-level assertions keep these checks runnable in
 * plain Node alongside the frozen thirteen-channel checks above. */
const newTabHtmlPath = 'src/app/assets/antidetect-newtab.html';
const extensionsHtmlPath = 'src/app/assets/antidetect-extensions.html';
const extensionPreloadPath = 'src/engine/antidetectExtensionPreload.js';
const newTabHtml = read(newTabHtmlPath);
const extensionsHtml = read(extensionsHtmlPath);
const extensionPreload = read(extensionPreloadPath);
const extJs = read('src/app/assets/js/antidetect-extensions.js');

check('feature-newtab-html-present', newTabHtml.length > 100,
    newTabHtmlPath + ' ' + newTabHtml.length + ' chars');
check('feature-newtab-url-input', has(newTabHtml, /id=["']ant-newtab-url["']/));
check('feature-newtab-go-button', has(newTabHtml, /id=["']ant-newtab-go["']/));
check('feature-extensions-html-present', extensionsHtml.length > 100,
    extensionsHtmlPath + ' ' + extensionsHtml.length + ' chars');
['ad-ext-add', 'ad-ext-list', 'ad-ext-refresh'].forEach((id) =>
    check('feature-extensions-html-' + id, has(extensionsHtml, new RegExp('id=["\']' + id + '["\']'))));

check('feature-chrome-extensions-button', has(chromeHtml, /id=["']adchrome-extensions["']/));
check('feature-chrome-js-extensions-button', has(chromeJs, /adchrome-extensions/));
check('feature-chrome-js-manage-extensions', has(chromeJs, /manage-extensions/));
check('feature-extension-preload-present', extensionPreload.length > 100,
    extensionPreloadPath + ' ' + extensionPreload.length + ' chars');
check('feature-extension-preload-exposes-manager', has(extensionPreload, /adExtensionManager/));

const mainCode = stripComments(main);
function windowAround(src, needle, radius) {
    const m = needle.exec(src);
    if (!m) return '';
    return src.slice(Math.max(0, m.index - radius), m.index + m[0].length + radius);
}
// ROUND 27: the custom extension-manager window and its IPC bridge are gone.
// Chrome's own chrome://extensions page is opened through CDP instead.
check('r27-legacy-extension-manager-ipc-removed',
    !/ad-extension-command|ad-extension-state|createExtensionManagerWindow|antidetect-extensions\.html/.test(mainCode));
check('r27-native-extension-manager-path',
    has(launcher, /Target\.createTarget/) && has(launcher, /chrome:\/\/extensions/) &&
    has(engineCode, /chromeLauncher\.openExtensionPage/));
check('r27-engine-extension-dispatcher-still-internal',
    has(engineCode, /function\s+dispatchExtensionCommand\s*\(/));
check('r27-no-antidetect-prefix-on-extension-channels',
    !/antidetect-ad-extension|antidetect-extension/i.test(mainCode));
const frozenAfter = Array.from(new Set(
    (mainCode.match(/ipcMain\.handle\(\s*['"]antidetect-[a-z-]+['"]/g) || [])
        .map((s) => (s.match(/['"]([^'"]+)['"]/) || ['', ''])[1])
)).sort();

// engine.js: dispatcher actions, ZIP extraction containment and safe errors.
check('r26-engine-import-zip-action', has(engineCode, /['"]import-zip['"]/));
check('r26-engine-export-action', has(engineCode, /['"]export['"]/));
const importZipRegion = windowAround(engineCode, /['"]import-zip['"]/, 2600);
check('r26-engine-zip-slip-containment',
    /(assertSafeChild|assertInside|isWithin)\s*\(/.test(importZipRegion) &&
    (/['"]\.\.['"]/.test(importZipRegion) || /zi?p[\s_-]?slip/i.test(importZipRegion) ||
        /path\.isAbsolute|startsWith\s*\(\s*['"]\//.test(importZipRegion)),
    'entry names are checked before extraction');
const exportRegion = windowAround(engineCode, /['"]export['"]/, 2600);
check('r26-engine-export-writes-zip',
    /\.zip/.test(exportRegion) && /manifest\.json/.test(exportRegion));
check('r26-engine-failure-carries-error',
    /error\s*:/.test(functionBody(engineCode, 'function fail(')) &&
    has(engineCode, /toFailure\s*\(/),
    'fail() always returns an error string');

// Extensions manager HTML/JS: new controls plus cancellation/busy handling.
['ad-ext-import-zip', 'ad-ext-status', 'ad-ext-empty', 'ad-ext-root'].forEach((id) =>
    check('r26-extensions-html-' + id,
        has(extensionsHtml, new RegExp('id=["\']' + id + '["\']'))));
check('r26-extensions-js-import-zip-handler',
    has(extJs, /ad-ext-import-zip/) && has(extJs, /['"]import-zip['"]/));
check('r26-extensions-js-export-button', has(extJs, /ad-ext-export/));
check('r26-extensions-js-cancellation',
    has(extJs, /E_CANCELLED/) && has(extJs, /Cancelled/i));
check('r26-extensions-js-busy-recovery',
    has(extJs, /setBusy\s*\(\s*false\s*\)/) &&
    has(extJs, /TIMEOUT_MS|timeoutId|timed out/i) &&
    has(extJs, /finish\s*\(\s*\{\s*ok\s*:\s*false/),
    'failure and timeout re-enable controls');
check('r26-extensions-js-no-busy-stuck-on-state-push',
    has(extJs, /busy\s*===\s*false/));

// No new antidetect-* channel, and no real credential literals anywhere in
// the new import/export surface.
const r26Sources = [extensionsHtml, extJs, mainCode, engineCode, extensionPreload].join('\n');
const newAdChannelRe = /(?:ipcMain\.handle|ipcRenderer\.(?:invoke|on|send))\s*\(\s*['"]antidetect-(?:import|export|extension|zip)[a-z-]*['"]/i;
check('r26-no-new-antidetect-channel',
    !newAdChannelRe.test(r26Sources) && frozenAfter.length === 13,
    frozenAfter.length + ' frozen channel(s)');
let r26Creds = 0;
const r26TupleRe = new RegExp(tupleRe.source, 'gi');
let r26Match;
while ((r26Match = r26TupleRe.exec(r26Sources)) !== null) {
    if (!placeholder.test(r26Match[1]) && !placeholder.test(r26Match[2])) r26Creds++;
}
check('r26-no-real-credentials', r26Creds === 0, r26Creds + ' suspicious tuple(s)');

// New-tab scheme validation: reject javascript:/data:/about: rather than only
// schemes written with '://'. Both a source assertion and a direct invocation
// of the extracted normalizeUrl() in a DOM-free Node context.
const newTabJs = read('src/app/assets/js/antidetect-newtab.js');
const newTabCode = stripComments(newTabJs);
check('r26-newtab-uses-URL-constructor', has(newTabCode, /new URL\s*\(/));
check('r26-newtab-explicit-scheme-rejection',
    has(newTabCode, /hasScheme\s*&&\s*!\/\^https/) &&
    has(newTabCode, /parsed\.username\s*\|\|\s*parsed\.password/));
function varFunctionBody(src, name) {
    const at = src.indexOf('var ' + name + ' =');
    if (at < 0) return '';
    const open = src.indexOf('{', at);
    if (open < 0) return '';
    let depth = 0;
    for (let i = open; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') {
            depth--;
            if (depth === 0) return src.slice(at, i + 1);
        }
    }
    return '';
}
let normalizeUrl = null;
try {
    normalizeUrl = new Function(varFunctionBody(newTabJs, 'normalizeUrl') +
        '\nreturn normalizeUrl;')();
} catch (_) { normalizeUrl = null; }
check('r26-newtab-normalizeUrl-callable', typeof normalizeUrl === 'function');
['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'about:blank',
    'file:///C:/secret.txt', 'vbscript:msgbox(1)'].forEach((bad) => {
    check('r26-newtab-rejects-' + bad.split(':')[0],
        typeof normalizeUrl === 'function' && normalizeUrl(bad) === '');
});
check('r26-newtab-rejects-embedded-credentials',
    typeof normalizeUrl === 'function' && normalizeUrl('https://user:pass@example.com') === '');
check('r26-newtab-accepts-https-url',
    typeof normalizeUrl === 'function' && normalizeUrl('https://example.com/path') === 'https://example.com/path');

// The chrome address bar received the same explicit-scheme hardening.
check('r26-chrome-shell-scheme-rejection',
    has(chromeJs, /var hasScheme = \/\^\[a-z\]\[a-z0-9\+\.-\]\*:\/i\.test\(raw\)/) &&
    has(chromeJs, /new URL\(target\)/) &&
    has(chromeJs, /parsed\.username\s*\|\|\s*parsed\.password/));

// Rollback must reload the previous extension after every path that unloaded
// it; otherwise list says "Loaded" while Electron has no active extension.
const installRegion = engineCode.slice(
    engineCode.indexOf('async function installExtensionDirectory'),
    engineCode.indexOf('async function dispatchExtensionCommand')
);
const restoreCalls = (installRegion.match(/await restoreOld\(\);/g) || []).length;
check('r26-install-rollback-restores-session', restoreCalls >= 4, restoreCalls + ' restore call(s)');
check('r26-install-no-unhandled-staged-unload',
    !/removeExtension\(stagedId\);\s*\}\s*catch \(err\) \{ \/\* handled below \*\/ \}/.test(installRegion));

// --------------------- strict A–Z Edit profile audit (source-level) ---------
/* Both sides must use plain GPU company vendors (NVIDIA/AMD/Intel), the UI
 * pair list must be a subset of the engine table, vendor/renderer companies
 * must agree, and the Edit flow must round-trip countryMode, clear/validate
 * geolocation, omit empty fonts, and migrate legacy vendor strings. */
const gpuTableBlock = (engineCode.match(/const GPU_TABLE\s*=\s*\[([\s\S]*?)\];/) || ['', ''])[1];
const gpuPairsBlock = (rendererCode.match(/const GPU_PAIRS\s*=\s*\[([\s\S]*?)\];/) || ['', ''])[1];
const enginePairs = [];
let pairMatch;
const enginePairRe = /\{\s*vendor:\s*['"]([^'"]+)['"]\s*,\s*renderer:\s*['"]([^'"]+)['"]\s*\}/g;
while ((pairMatch = enginePairRe.exec(gpuTableBlock)) !== null) enginePairs.push([pairMatch[1], pairMatch[2]]);
const uiPairs = [];
const uiPairRe = /\[\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*\]/g;
while ((pairMatch = uiPairRe.exec(gpuPairsBlock)) !== null) uiPairs.push([pairMatch[1], pairMatch[2]]);

check('edit-GPU_TABLE-parsed', enginePairs.length >= 10, enginePairs.length + ' engine pair(s)');
check('edit-GPU_PAIRS-parsed', uiPairs.length >= 10, uiPairs.length + ' UI pair(s)');
check('edit-GPU_TABLE-no-legacy-google-vendor', enginePairs.length > 0 &&
    enginePairs.every((p) => !/Google Inc\./i.test(p[0])));
check('edit-GPU_PAIRS-no-legacy-google-vendor', uiPairs.length > 0 &&
    uiPairs.every((p) => !/Google Inc\./i.test(p[0])));
check('edit-GPU_TABLE-vendors-are-companies', enginePairs.length > 0 &&
    enginePairs.every((p) => /^(NVIDIA|AMD|Intel)$/.test(p[0])),
    enginePairs.map((p) => p[0]).join(',') || '(none)');
check('edit-GPU_PAIRS-vendors-are-companies', uiPairs.length > 0 &&
    uiPairs.every((p) => /^(NVIDIA|AMD|Intel)$/.test(p[0])),
    uiPairs.map((p) => p[0]).join(',') || '(none)');
const pairKey = (p) => p[0] + '|' + p[1];
const engineKeys = new Set(enginePairs.map(pairKey));
const missingUiPairs = uiPairs.filter((p) => !engineKeys.has(pairKey(p)));
check('edit-GPU_PAIRS-all-in-engine-table', uiPairs.length > 0 && missingUiPairs.length === 0,
    missingUiPairs.length + ' missing: ' + missingUiPairs.map((p) => p[0]).join(','));
const companyOf = (s) => {
    const m = /^(?:ANGLE\s*\(\s*)?(NVIDIA|AMD|Intel)\b/i.exec(String(s || ''));
    return m ? m[1].toUpperCase() : '';
};
const engineMismatch = enginePairs.filter((p) => companyOf(p[0]) !== companyOf(p[1]));
const uiMismatch = uiPairs.filter((p) => companyOf(p[0]) !== companyOf(p[1]));
check('edit-GPU_TABLE-vendor-renderer-company-match', engineMismatch.length === 0,
    engineMismatch.length + ' mismatched pair(s)');
check('edit-GPU_PAIRS-vendor-renderer-company-match', uiMismatch.length === 0,
    uiMismatch.length + ' mismatched pair(s)');
const genFpFn = functionBody(engineCode, 'function generateFingerprint');
check('edit-no-legacy-google-vendor-in-lists-or-webgl',
    !/Google Inc\.\s*\(/.test(gpuTableBlock) &&
    !/Google Inc\.\s*\(/.test(gpuPairsBlock) &&
    !/Google Inc\.\s*\(/.test(genFpFn),
    'GPU lists and WebGL fallback use plain company vendors');

const profileDetailFn = functionBody(engineCode, 'function profileDetail');
const updateProfileFn = functionBody(engineCode, 'function updateProfile');
check('edit-countryMode-returned-by-profileDetail', /countryMode\s*:/.test(profileDetailFn));
check('edit-countryMode-persisted-by-updateProfile',
    (/countryMode\s*:/.test(updateProfileFn) || /\.countryMode\s*=/.test(updateProfileFn)) &&
    /country mode must be auto or manual/i.test(updateProfileFn));
check('edit-geolocation-range-validated-in-engine',
    /latitude[\s\S]{0,200}-90/.test(engineCode) &&
    /longitude[\s\S]{0,200}-180/.test(engineCode));

const saveEditFn = functionBody(rendererCode, 'async function saveEdit');
const geoPayloadRe = /geolocation\s*:\s*\{\s*latitude\s*:\s*([A-Za-z_$][\w$]*)\s*,\s*longitude\s*:\s*([A-Za-z_$][\w$]*)\s*\}/;
const geoPayloadMatch = geoPayloadRe.exec(saveEditFn);
const latVar = geoPayloadMatch ? geoPayloadMatch[1] : '';
const lonVar = geoPayloadMatch ? geoPayloadMatch[2] : '';
check('edit-geolocation-always-emitted-in-ui', !!geoPayloadMatch &&
    new RegExp('\\b' + latVar + '\\s*=\\s*[^;]*\\?\\s*Number\\([^)]*\\)\\s*:\\s*null').test(saveEditFn) &&
    new RegExp('\\b' + lonVar + '\\s*=\\s*[^;]*\\?\\s*Number\\([^)]*\\)\\s*:\\s*null').test(saveEditFn),
    'save always sends geolocation with null for empty fields');
check('edit-empty-fonts-omitted-in-ui',
    /if\s*\(\s*fonts\.length\s*\)\s*\{?\s*payload\.fonts\s*=\s*fonts/.test(saveEditFn) &&
    !/payload\.fonts\s*=\s*fonts\s*;/.test(saveEditFn.replace(/if\s*\(\s*fonts\.length\s*\)\s*\{?\s*payload\.fonts\s*=\s*fonts\s*;?\s*\}?/g, '')),
    'empty textarea omits fonts so generated fonts are kept');

const migrationFns = namedFns.filter((f) =>
    /google\s+inc/i.test(f.body) && /vendor/i.test(f.body) && /\bGPU_TABLE\b/.test(f.body));
check('edit-legacy-vendor-migration-helper-exists', migrationFns.length > 0,
    migrationFns.map((f) => f.name).join(',') || '(none)');
check('edit-legacy-vendor-migration-persists',
    migrationFns.length > 0 && /writeJsonAtomic\s*\(/.test(migrationFns[0].body),
    migrationFns.length ? migrationFns[0].name + ' persists to fingerprint.json' : '(no helper)');

console.log('---');
console.log('PASS ' + pass + ' / FAIL ' + fail);
process.exitCode = fail ? 1 : 0;
