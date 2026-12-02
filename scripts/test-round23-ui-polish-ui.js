'use strict';
/**
 * Round 23 UI polish STATIC contract checks.
 *
 * Verifies (a) the product files contain the required selectors / classes /
 * IDs / handlers introduced by the three scoped fixes, and (b) the verification
 * harnesses themselves do not write to any forbidden product file (a simple
 * source + git-diff check). Complements the real-Electron harness
 * scripts/qa-round23-ui-polish-visual.js.
 *
 * Run: node scripts/test-round23-ui-polish-ui.js
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let pass = 0;
let fail = 0;
function check(label, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + label); }
    else { fail++; console.log('FAIL ' + label + (detail ? ' :: ' + JSON.stringify(detail) : '')); }
}

const html = read('src/app/index.html');
const css = read('src/app/assets/css/settings-accounts.css');
const ag = read('src/app/assets/js/antigravity.js');
const theme = read('src/app/assets/css/theme-v2.css');

// ---- 1) Create Video title input -----------------------------------------
check('title/input-present', /id="video-title-input"/.test(html));
check('title/maxlength-100', /id="video-title-input"[^>]*maxlength="100"/.test(html) ||
    /maxlength="100"[^>]*id="video-title-input"/.test(html));
check('title/placeholder-preserved', html.includes('placeholder="The exact title your finished video will carry"'));
check('title/label-for', /<label[^>]*for="video-title-input"/.test(html));
check('title/hidden-direction-input', /id="shot-direction-input"/.test(html) && /type="hidden"/.test(html));
check('title/css-dark-surface', /#video-title-input\s*\{[^}]*background:\s*var\(--sa-surface-3\)/s.test(css));
check('title/css-readability', /#video-title-input\s*\{[^}]*font-size:\s*14px/s.test(css) &&
    /#video-title-input\s*\{[^}]*min-height:\s*44px/s.test(css) &&
    /#video-title-input\s*\{[^}]*border-radius:\s*var\(--sa-r-8\)/s.test(css));
check('title/css-placeholder-light', /#video-title-input::placeholder\s*\{[^}]*color:/.test(css));
check('title/css-focus-visible-outline', /#video-title-input:focus-visible\s*\{[^}]*outline:\s*2px solid/s.test(css));
check('title/css-stylesheet-linked', html.includes('assets/css/settings-accounts.css'));

// ---- 2) Connected Accounts ----------------------------------------------
check('accounts/grid-class', /sa-grid\s+ca-account-grid/.test(ag));
check('accounts/four-account-cards-in-grid', (ag.match(/<section class="sa-card">/g) || []).length === 4);
check('accounts/advanced-details', /<details class="ca-advanced">/.test(ag));
check('accounts/disclosure-summary', /<summary class="ca-disclosure-summary">/.test(ag));
['ag-toggle-enabled', 'ag-model-primary', 'ag-model-image', 'ag-model-fallback', 'ag-save-status',
 'ag-login-notice', 'flow-login-banner'].forEach((id) => {
    check('accounts/id-' + id, ag.includes('id="' + id + '"'));
});
['AntigravityUI.refresh()', 'AntigravityUI.startConnect()', 'AntigravityUI.addFlowAccount()',
 'AntigravityUI.connectYouTubeAccount()', 'AntigravityUI.updateSetting(', 'AntigravityUI.removeAccount(']
    .forEach((h) => check('accounts/handler-' + h, ag.includes(h)));
['Add TikTok Account', 'Add Google Vids Account'].forEach((l) =>
    check('accounts/action-label-' + l, ag.includes(l)));
check('accounts/css-grid-three-columns', /#view-antigravity \.ca-account-grid\s*\{[^}]*repeat\(3,/s.test(css));
check('accounts/css-advanced-closed-styles', /#view-antigravity \.ca-advanced\s*\{/.test(css) &&
    /#view-antigravity \.ca-disclosure-summary\s*\{/.test(css));
check('accounts/css-mobile-touch-targets', /#view-antigravity \.ca-account-grid \.sa-icon-btn\s*\{[^}]*44px/s.test(css));

// ---- 3) Settings Video Quality -------------------------------------------
check('settings/grid-class', html.includes('class="sa-settings-grid"'));
['video-settings-resolution', 'video-settings-fps', 'video-settings-kbps', 'video-settings-status']
    .forEach((id) => check('settings/id-' + id, html.includes('id="' + id + '"')));
['video-settings-resolution', 'video-settings-fps', 'video-settings-kbps'].forEach((id) =>
    check('settings/label-for-' + id, new RegExp('<label[^>]*for="' + id + '"').test(html)));
check('settings/aria-live-status', /id="video-settings-status"[^>]*aria-live="polite"/.test(html) ||
    /aria-live="polite"[^>]*id="video-settings-status"/.test(html));
check('settings/save-onclick', html.includes('onclick="VideoSettingsUI.save()"'));
check('settings/options-preserved', html.includes('<option value="1080p">') &&
    html.includes('<option value="720p">') && html.includes('<option value="480p">') &&
    html.includes('<option value="29.97">') && html.includes('<option value="23.976">'));
check('settings/validation-contract', /id="video-settings-kbps"[^>]*min="200"[^>]*max="10000"/.test(html));
check('settings/css-compact-grid', /#view-settings \.sa-settings-grid > \.sa-card:first-child\s*\{[^}]*repeat\(3,/s.test(css));
check('settings/css-responsive-override', /@media \(max-width: 560px\)\s*\{[^}]*\.sa-settings-grid > \.sa-card:first-child[^}]*grid-template-columns/s.test(css));
// Decision: mobile 2-up is accepted. The mobile grid must place res/fps in the
// same row side by side; the real-Electron probe confirms this at runtime.
// Other later sections also use a 560px breakpoint, so select the specific
// block that owns the Settings quality card rather than the last one in the file.
const mobileBlocks = css.split('@media (max-width: 560px)').slice(1);
const mobileQualityBlocks = mobileBlocks.filter(block => /\.sa-settings-grid > \.sa-card:first-child/.test(block));
check('settings/css-mobile-two-up',
    mobileQualityBlocks.some(block => /grid-template-columns:\s*repeat\(2,\s*minmax\(0, 1fr\)\)/.test(block)) &&
    mobileQualityBlocks.some(block => /"res fps"/.test(block)));
check('settings/css-mobile-touch-targets', /\.sa-card:first-child \.sa-control\s*\{\s*min-height:\s*44px/.test(css));
check('settings/theme-css-loads', /--text-primary/.test(theme) && /--bg-700/.test(theme));

// ---- 4) Verification harness does not edit forbidden files ---------------
const FORBIDDEN = [
    'src/app/index.html',
    'src/app/assets/css/theme-v2.css',
    'src/app/assets/js/antigravity.js',
    'src/app/assets/css/settings-accounts.css',
    'main.js',
    'preload.js'
];
const HARNESS = ['scripts/qa-round23-ui-polish-visual.js', 'scripts/test-round23-ui-polish-ui.js'];
let writeViolations = [];
HARNESS.forEach((rel) => {
    const src = read(rel);
    const re = /(writeFileSync|appendFileSync|unlinkSync|renameSync|rmSync|copyFileSync|writeFile)\s*\([\s\S]{0,400}?(index\.html|theme-v2\.css|antigravity\.js|settings-accounts\.css|main\.js|preload\.js)/g;
    let m;
    while ((m = re.exec(src)) !== null) writeViolations.push(rel + ': ' + m[0].slice(0, 100));
});
check('harness/no-product-file-writes', writeViolations.length === 0, writeViolations);

let gitDiff = '';
try {
    gitDiff = execFileSync('git', ['diff', '--name-only'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
} catch (e) {
    console.log('GIT_DIFF_UNAVAILABLE ' + String(e.message).slice(0, 120));
}
const changedForbidden = FORBIDDEN.filter((f) => gitDiff.split(/\r?\n/).some((line) => line.trim() === f));
console.log('INFO forbidden-files-with-working-tree-changes=' + JSON.stringify(changedForbidden) +
    ' (expected: builder edits are present in this shared working tree)');
const harnessSource = HARNESS.map((f) => read(f)).join('\n');
const productTreeWrite = /(writeFileSync|appendFileSync|unlinkSync|renameSync|rmSync|copyFileSync)\s*\([^;]{0,400}?(src[\\/]app|main\.js|preload\.js)/.test(harnessSource);
check('harness/no-product-tree-writes', !productTreeWrite, null);
check('harness/both-files-present', HARNESS.every((f) => fs.existsSync(path.join(ROOT, f))));

console.log('SUMMARY round23-ui-polish-static pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
