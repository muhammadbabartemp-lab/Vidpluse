'use strict';
/** Static contract harness for the Settings + Connect Accounts visual redesign. */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => {
    try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
    catch (_) { return ''; }
};

const html = read('src/app/index.html');
const accounts = read('src/app/assets/js/antigravity.js');
const css = read('src/app/assets/css/settings-accounts.css');
const harness = read('scripts/qa-settings-accounts-visual.js');

let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ': ' + detail : '')); }
}

const SETTINGS_IDS = [
    'video-settings-resolution', 'video-settings-fps', 'video-settings-kbps',
    'video-settings-status', 'video-gpu-enabled'
];
SETTINGS_IDS.forEach((id) => check('settings-id-' + id, html.indexOf('id="' + id + '"') >= 0));
check('settings-onclick-save', html.indexOf('VideoSettingsUI.save()') >= 0);
check('settings-labels-associated',
    /for="video-settings-resolution"/.test(html) && /for="video-settings-fps"/.test(html) &&
    /for="video-settings-kbps"/.test(html) && /for="video-gpu-enabled"/.test(html));
const settingsStart = html.indexOf('id="view-settings"');
const settingsEnd = html.indexOf('</main>', settingsStart);
const settingsHtml = html.slice(settingsStart, settingsEnd > 0 ? settingsEnd : undefined);
check('settings-no-api-key-fields',
    !/stock-keys-pexels|stock-keys-pixabay|StockKeysUI/.test(html) &&
    !/type="password"/.test(settingsHtml));
check('settings-scoped-classes', /class="sa-wrap"/.test(html) && /class="sa-settings-grid"/.test(html));
check('settings-visual-sources-card-removed',
    !html.includes('id="visual-sources-settings"') && !/Visual sources/.test(settingsHtml));

const ACCOUNT_IDS = [
    'ag-toggle-enabled', 'ag-model-primary', 'ag-model-image', 'ag-model-fallback',
    'flow-login-banner', 'ag-login-notice', 'tiktok-accounts-list', 'tiktok-accounts-count',
    'gvids-accounts-list', 'gvids-accounts-count'
];
ACCOUNT_IDS.forEach((id) => check('accounts-id-' + id, accounts.indexOf(id) >= 0));
check('accounts-handlers-preserved',
    ['refresh()', 'addFlowAccount()', 'startConnect()', 'connectYouTubeAccount()', 'addTiktokAccount', 'addGvidsAccount', 'updateSetting(']
        .every((token) => accounts.indexOf(token) >= 0));
check('accounts-no-460px-grid', accounts.indexOf('minmax(460px') < 0);
check('accounts-save-status', accounts.indexOf('id="ag-save-status"') >= 0 && accounts.indexOf("status.textContent = 'Saving…'") >= 0);
check('accounts-toggle-labelled', accounts.indexOf('aria-label="Use Local Antigravity Engine"') >= 0);
check('accounts-primary-classes', accounts.indexOf('btn btn-primary btn-sm sa-primary') >= 0);
check('accounts-secondary-classes', accounts.indexOf('btn btn-secondary btn-sm sa-secondary') >= 0);
check('accounts-antigravity-test-button',
    accounts.indexOf('testAntigravityAccount(this,') >= 0 &&
    accounts.indexOf('antigravityTestAccount({ file: file, email: email })') >= 0 &&
    accounts.indexOf('Connected — ') >= 0);
check('accounts-antigravity-test-status-style',
    /\.sa-ag-test-status\s*\{[^}]*overflow-wrap:\s*anywhere/.test(css) &&
    /\.sa-ag-test-btn\[disabled\]/.test(css));
check('accounts-select-labels', /for="ag-model-primary"/.test(accounts) && /for="ag-model-image"/.test(accounts) && /for="ag-model-fallback"/.test(accounts));
check('accounts-mobile-short-title', /dataset\.shortTitle[\s\S]{0,300}?name === 'antigravity' \? 'Connect Accounts'/.test(html));

check('css-file-present', css.length > 1000, css.length + ' chars');
check('css-scoped-only', css.indexOf(':is(#view-settings, #view-antigravity)') >= 0);
check('css-no-gradient', !/linear-gradient|radial-gradient/.test(css));
check('css-no-460px-grid', css.indexOf('minmax(460px') < 0);
check('css-two-column-desktop', /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/.test(css));
check('css-mobile-44px', /min-height:\s*44px\s*!important/.test(css));
check('css-helper-14px', /\.sa-hint\s*\{[^}]*font-size:\s*14px/.test(css) && /\.sa-card-desc\s*\{[^}]*font-size:\s*14px/.test(css));
check('css-focus-visible', css.indexOf(':focus-visible') >= 0);
check('css-no-box-shadow-glow', !/box-shadow:\s*0[^\n]*rgba\(190,\s*255,\s*0/.test(css));
check('html-exclusive-view-support',
    /id="view-settings"[^>]*style="display:none"/.test(html) &&
    /id="view-antigravity"[^>]*style="display:none"/.test(html));
check('css-mobile-short-title', /header-title::after\s*\{[^}]*content:\s*attr\(data-short-title\)/.test(css));
check('stylesheet-tag-present', /href="assets\/css\/settings-accounts\.css"/.test(html));
check('stylesheet-tag-after-theme', html.indexOf('settings-accounts.css') > html.indexOf('theme-v2.css'));

console.log('---');
console.log('PASS ' + pass + ' / FAIL ' + fail);
process.exitCode = fail ? 1 : 0;
