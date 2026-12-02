'use strict';
/**
 * ROUND 29 — frozen UI contract harness (static). Plain Node:
 *   node scripts/test-round29-ui-contract.js
 * Checks IDs, copy, bridge methods, stylesheet wiring and the scoped heading.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
function check(label, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + label); }
    else { fail++; console.log('FAIL ' + label + (detail !== undefined ? ' :: ' + JSON.stringify(detail).slice(0, 400) : '')); }
}
function read(rel) {
    try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return ''; }
}
function walk(dir, ext, out = []) {
    let names;
    try { names = fs.readdirSync(dir); } catch (_) { return out; }
    for (const name of names) {
        const full = path.join(dir, name);
        let stat;
        try { stat = fs.statSync(full); } catch (_) { continue; }
        if (stat.isDirectory()) walk(full, ext, out);
        else if (name.toLowerCase().endsWith(ext)) out.push(full);
    }
    return out;
}

const html = read('src/app/index.html');
const jsFiles = walk(path.join(ROOT, 'src', 'app', 'assets', 'js'), '.js').map((f) => fs.readFileSync(f, 'utf8'));
const scripts = html + '\n' + jsFiles.join('\n');
const cssFiles = walk(path.join(ROOT, 'src', 'app', 'assets', 'css'), '.css');
const css = cssFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
const preload = read('preload.js');
const main = read('main.js');
const htmlAndScripts = html + '\n' + jsFiles.join('\n');

// --- frozen IDs ------------------------------------------------------------
const groqIds = ['groq-api-key-input', 'groq-key-save', 'groq-key-status', 'groq-key-clear'];
for (const id of groqIds) {
    check('Groq card owns #' + id, new RegExp('id=["\']' + id + '["\']').test(htmlAndScripts), null);
}
check('Groq key input is a password field',
    /id=["\']groq-api-key-input["\'][^>]*type=["\']password["\']|type=["\']password["\'][^>]*id=["\']groq-api-key-input["\']/.test(htmlAndScripts), null);
const agSrc = read('src/app/assets/js/antigravity.js');
const cardStart = agSrc.indexOf('id="groq-key-card"');
const groqCard = cardStart >= 0 ? agSrc.slice(cardStart, agSrc.indexOf('</section>', cardStart)) : '';
check('Groq key entry lives in one Connect Accounts card',
    cardStart >= 0 && groqIds.every((id) => groqCard.includes(id)) &&
    /type=["\']password["\']/.test(groqCard) && !/value=/.test(groqCard), null);

check('GPU toggle #video-gpu-enabled exists in Video Settings',
    /id=["\']video-gpu-enabled["\']/.test(html), null);
const vsSrc = read('src/app/assets/js/video-settings.js');
check('GPU toggle is wired to videoSettingsSave',
    /video-gpu-enabled/.test(vsSrc) && /gpuEnabled/.test(vsSrc) &&
    /videoSettingsSave/.test(vsSrc) && /gpu\s*\?\s*gpu\.checked/.test(vsSrc), null);

const headerMatch = /<header class="app-header"[\s\S]*?<\/header>/.exec(html);
check('#gpu-status-pill is in the top bar',
    !!headerMatch && /id=["\']gpu-status-pill["\']/.test(headerMatch[0]), !!headerMatch);
check('.vp-job-gpu is rendered on job cards',
    /vp-job-gpu/.test(htmlAndScripts), null);
check('GPU labels use the frozen three strings',
    ['GPU on', 'GPU off', 'GPU unavailable'].every((s) => htmlAndScripts.includes(s)), null);

// --- Visual sources copy removed from Settings by user request -------------
const settingsStart = html.indexOf('id="view-settings"');
const settingsEnd = html.indexOf('</main>', settingsStart);
const settingsHtml = html.slice(settingsStart, settingsEnd > 0 ? settingsEnd : undefined);
check('Visual sources card removed from Settings',
    !/id="visual-sources-settings"/.test(settingsHtml), null);
check('No Visual sources provider prose in Settings',
    !/Web images come from Bing|Network-only sources are ready|Web image providers/.test(settingsHtml), null);

// --- Video Quality heading and untouched controls --------------------------
for (const id of ['video-settings-resolution', 'video-settings-fps', 'video-settings-kbps', 'video-settings-status']) {
    check('Video Quality control #' + id + ' unchanged', html.includes('id="' + id + '"'), null);
}
check('Video Quality save handler unchanged',
    html.includes('VideoSettingsUI.save()'), null);
const headingMatch = /<h3[^>]*>([^<]*Video [Qq]uality[^<]*)<\/h3>/.exec(html);
const headingClasses = headingMatch ? ((/class="([^"]*)"/.exec(headingMatch[0]) || [])[1] || '').split(/\s+/).filter(Boolean) : [];
const scopedClass = headingClasses.find((c) => /compact|scoped|video-quality/i.test(c));
check('Video Quality heading exists with a scoped class', !!scopedClass, headingMatch && headingMatch[0]);
let scopedHeadingRule = false;
if (scopedClass) {
    const bodyRe = new RegExp('(^|[,\\s])[^{}]*\\.' + scopedClass.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[^{}]*\\{([^{}]*)\\}', 'g');
    for (const m of css.matchAll(bodyRe)) {
        const body = m[2];
        if (/font-size:\s*14px/.test(body) && /font-weight:\s*600/.test(body)) { scopedHeadingRule = true; break; }
    }
}
check('Video Quality heading is 14px/600 in a scoped CSS rule', scopedHeadingRule, { scopedClass });
check('Shared card title remains 16px (only the scoped heading changed)',
    /sa-card-title\s*\{[^}]*font-size:\s*16px/.test(css), null);

// --- stylesheet wiring -----------------------------------------------------
const links = [...html.matchAll(/<link\b[^>]*rel=["\']stylesheet["\'][^>]*>/gi)].map((m) => m[0]);
const hrefs = links.map((tag) => (/href=["\']([^"\']+)["\']/.exec(tag) || [])[1]).filter(Boolean);
const gpuStylesheet = hrefs.find((href) => {
    if (!href || /^https?:/i.test(href)) return false;
    const file = path.join(ROOT, 'src', 'app', href.replace(/^\.?\//, ''));
    try {
        const text = fs.readFileSync(file, 'utf8');
        return /#gpu-status-pill/.test(text) && /\.vp-job-gpu/.test(text);
    } catch (_) { return false; }
});
check('a linked stylesheet defines #gpu-status-pill and .vp-job-gpu', !!gpuStylesheet, { hrefs, gpuStylesheet });

// --- IPC / preload bridge --------------------------------------------------
check('preload exposes groqKeyStatus() to the renderer',
    /groqKeyStatus\s*:\s*\([^)]*\)\s*=>\s*ipcRenderer\.invoke\(['"]groq-key-status['"]\)/.test(preload), null);
check('preload exposes groqKeySave(payload) to the renderer',
    /groqKeySave\s*:\s*\([^)]*\)\s*=>\s*ipcRenderer\.invoke\(['"]groq-key-save['"]/.test(preload), null);
check('Connect Accounts has a live Groq key test button',
    /id=["\']groq-key-test["\']/.test(agSrc) &&
    /groqKeyTest\s*:\s*\([^)]*\)\s*=>\s*ipcRenderer\.invoke\(['"]groq-key-test['"]/.test(preload) &&
    /ipcMain\.handle\(['"]groq-key-test['"]/.test(main), null);
check('main handles groq-key-status and groq-key-save',
    /ipcMain\.handle\(['"]groq-key-status['"]/.test(main) && /ipcMain\.handle\(['"]groq-key-save['"]/.test(main), null);
check('renderer bridge never exposes a raw getKey()',
    !/groqKeyGet|getKey\s*\(/.test(preload), null);
const groqStatusStart = main.indexOf('ipcMain.handle(\'groq-key-status\'');
const nextHandler = groqStatusStart >= 0 ? main.indexOf('ipcMain.handle(', groqStatusStart + 10) : -1;
const groqStatusBlock = groqStatusStart >= 0
    ? main.slice(groqStatusStart, nextHandler > 0 ? nextHandler : groqStatusStart + 800)
    : '';
check('Groq status IPC returns configured + masked only',
    /configured/.test(groqStatusBlock) && /masked/.test(groqStatusBlock) &&
    !/apiKey|getKey/.test(groqStatusBlock), null);

console.log('SUMMARY round29-ui-contract pass=' + pass + ' fail=' + fail);
if (fail) process.exitCode = 1;
