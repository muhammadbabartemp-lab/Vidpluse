'use strict';
/**
 * ROUND 56c UI probe — screenshot after every single step.
 *
 * Boots the real app (bootstrap.js + main.js) in an isolated profile that is
 * seeded with the real channel state, then walks the three screens one click
 * at a time. Each step writes a PNG *and* a DOM assertion, so a visual review
 * always has both halves of the evidence.
 *
 *   Remove-Item Env:ELECTRON_RUN_AS_NODE
 *   node_modules\.bin\electron.cmd scripts\e2e\ui-probe.js
 *
 * Output: screenshots/after/round56c-probe/*.png + probe.json
 */
if (process.env.ELECTRON_RUN_AS_NODE) {
    console.error('probe requires real Electron: unset ELECTRON_RUN_AS_NODE.');
    process.exit(1);
}
const { app } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'screenshots', 'after', 'round56c-probe');
const REAL_PROFILE = path.join(app.getPath('appData'), 'vidpulse-ai-studio');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r56c-probe-'));
const USERDATA = path.join(TMP, 'userdata');
fs.mkdirSync(USERDATA, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

const steps = [];
const problems = [];
function note(name, detail) {
    steps.push({ step: name, at: new Date().toISOString(), detail: detail || '' });
    console.log(`[probe] ${name}${detail ? ' :: ' + String(detail).slice(0, 240) : ''}`);
}
function problem(text) {
    problems.push(String(text));
    console.log(`[probe] PROBLEM ${text}`);
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/* seed the isolated profile with the real, already-analyzed channel state */
for (const name of ['youtube-data-key.enc', 'Local State', 'autopilot-state.json', 'jobs.json']) {
    const from = path.join(REAL_PROFILE, name);
    try { if (fs.existsSync(from)) fs.copyFileSync(from, path.join(USERDATA, name)); } catch (err) {
        console.error('[probe] seed failed', name, err.message);
    }
}
app.setPath('userData', USERDATA);

let win = null;
app.on('browser-window-created', (event, created) => {
    try {
        if (!win && created && created.webContents && created.webContents.getType() === 'window') win = created;
    } catch (_) { /* ignore */ }
});
require(path.join(ROOT, 'bootstrap.js'));

async function js(code) {
    if (!win || win.isDestroyed()) throw new Error('window destroyed');
    return win.webContents.executeJavaScript(`(function(){ try { return (${code}); } catch (e) { return '__ERR__' + e.message; } }())`, true);
}
async function waitFor(expression, timeoutMs, label) {
    const deadline = Date.now() + timeoutMs;
    let last = null;
    while (Date.now() < deadline) {
        try {
            const value = await js(expression);
            last = value;
            if (value && value !== '__ERR__' && String(value).indexOf('__ERR__') !== 0) return value;
        } catch (err) { last = err.message; }
        await sleep(200);
    }
    throw new Error(`timeout waiting for ${label}; last=${JSON.stringify(last).slice(0, 180)}`);
}
async function shot(name, width, height, scrollTop) {
    try { win.setMinimumSize(200, 200); } catch (_) { /* ignore */ }
    try { if (win.isMaximized()) win.unmaximize(); } catch (_) { /* ignore */ }
    win.setContentSize(width, height);
    await sleep(320);
    await js("(function(){var y=" + (Number(scrollTop) || 0) + "; document.documentElement.style.scrollBehavior='auto'; document.body.style.scrollBehavior='auto'; var sc=document.scrollingElement||document.documentElement; if(sc) sc.scrollTop=y; window.scrollTo(0,y); var v=document.getElementById('view-autopilot'); if(v) v.scrollTop=y; return 'ok';})()");
    await sleep(220);
    // Re-apply after layout settles, then prove the offset actually took.
    await js("(function(){var y=" + (Number(scrollTop) || 0) + "; var sc=document.scrollingElement||document.documentElement; if(sc) sc.scrollTop=y; window.scrollTo(0,y); return 'ok';})()");
    await sleep(280);
    const at = await js("(function(){return Math.round(window.scrollY||0);})()");
    if (Math.abs(Number(at) - (Number(scrollTop) || 0)) > 4) problem('scroll offset ' + at + ' != requested ' + scrollTop);
    const image = await win.webContents.capturePage();
    const png = image.toPNG();
    const size = image.getSize();
    const file = path.join(OUT, `${name}-${width}.png`);
    fs.writeFileSync(file, png);
    note(`shot ${name} @${width}`, `${size.width}x${size.height} ${png.length}B`);
    return { file: path.basename(file), width: size.width, height: size.height, sha256: crypto.createHash('sha256').update(png).digest('hex') };
}
async function click(selector) {
    return js(`(function(){var el=document.querySelector(${JSON.stringify(selector)}); if(!el) return 'missing'; el.click(); return 'clicked';})()`);
}

async function run() {
    await app.whenReady();
    note('electron ready', app.getVersion());
    const deadline = Date.now() + 60000;
    while (!win && Date.now() < deadline) await sleep(200);
    if (!win) throw new Error('no window');

    await waitFor("!!(window.electronAPI && window.AutopilotUI2 && window.AP2 && window.AP2.home)", 45000, 'renderer globals');
    note('globals ready');
    await js("(function(){ if(typeof window.showView==='function') window.showView('autopilot'); return 'ok';})()");
    await waitFor("!!document.querySelector('#ap2-panel-analyze') && !document.getElementById('ap2-panel-analyze').hidden", 20000, 'analyze panel');

    /* ---- 1. Analyze screen ---- */
    const analyzeDom = JSON.parse(await js(`(function(){
        var strip=document.getElementById('ap2-tabs');
        var tabs=Array.prototype.map.call(strip.querySelectorAll('[data-ap2-tab]'),function(b){return b.getAttribute('data-ap2-tab');});
        var rail=document.querySelector('#ar-rail');
        var railVisible=!!rail && rail.offsetParent!==null;
        return JSON.stringify({
            tabs:tabs,
            railPresent:!!rail,
            railVisible:railVisible,
            title:(document.querySelector('.ar-title')||{}).textContent||'',
            cta:(document.querySelector('.ah-nc-cta')||{}).textContent||'',
            eyebrow:(document.querySelector('.ah-nc-eyebrow')||{}).textContent||'',
            input:!!document.getElementById('ap2-home-source'),
            legacyTabs:Array.prototype.filter.call(strip.querySelectorAll('[data-ap2-tab]'),function(b){return !/^(analyze|saved)$/.test(b.getAttribute('data-ap2-tab'));}).length
        });})()`));
    note('analyze DOM', JSON.stringify(analyzeDom));
    if (analyzeDom.tabs.join(',') !== 'analyze,saved') problem('tab strip is ' + analyzeDom.tabs.join(','));
    if (analyzeDom.railPresent) problem('workspace rail still in the DOM');
    if (!analyzeDom.input) problem('channel input missing');
    await shot('01-analyze', 1440, 1000);
    await shot('02-analyze', 768, 1000);
    await shot('03-analyze', 375, 900);

    /* ---- 2. type a URL, preview resolves ---- */
    await js(`(function(){var i=document.getElementById('ap2-home-source'); if(!i) return 'missing';
        i.focus(); i.value='https://www.youtube.com/@alex_lastclimb/videos';
        i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true}));
        return 'set';})()`);
    await waitFor("!!document.querySelector('#ap2-channel-preview[data-status=\"ok\"]')", 25000, 'preview ok');
    await shot('04-analyze-preview', 1440, 1000);
    note('preview', await js("(function(){var p=document.querySelector('#ap2-channel-preview');return p?p.textContent.trim().slice(0,120):'';})()"));

    /* ---- 3. Saved channels ---- */
    note('click saved tab', await click('[data-ap2-tab="saved"]'));
    await waitFor("!!document.querySelector('#ap2-panel-saved') && !document.getElementById('ap2-panel-saved').hidden", 10000, 'saved panel');
    await waitFor("document.querySelectorAll('.ah-channel-card').length", 15000, 'saved cards');
    const savedDom = JSON.parse(await js(`(function(){
        var cards=Array.prototype.map.call(document.querySelectorAll('.ah-channel-card'),function(c){
            return {name:(c.querySelector('.ah-channel-name')||{}).textContent||'',
                meta:(c.querySelector('.ah-channel-meta')||{}).textContent||'',
                actions:Array.prototype.map.call(c.querySelectorAll('[data-ap2-action]'),function(b){return b.getAttribute('data-ap2-action');}),
                logo:!!c.querySelector('.ah-channel-logo img')};});
        return JSON.stringify({count:cards.length,cards:cards,badge:(document.getElementById('ap2-saved-count')||{}).textContent||''});})()`));
    note('saved DOM', JSON.stringify(savedDom));
    if (!savedDom.count) problem('no saved channel rows');
    if (savedDom.cards[0] && savedDom.cards[0].actions.indexOf('home-view') < 0) problem('View button missing');
    if (savedDom.cards[0] && savedDom.cards[0].actions.indexOf('home-channel-start') < 0) problem('AI analysis button missing');
    await shot('05-saved', 1440, 1000);
    await shot('06-saved', 768, 1000);
    await shot('07-saved', 375, 900);

    /* ---- 4. View: every phase, scrolled step by step ---- */
    note('click View', await click('[data-ap2-action="home-view"]'));
    await waitFor("!!document.querySelector('.ah-detail')", 15000, 'detail view');
    const detailDom = JSON.parse(await js(`(function(){
        var secs=Array.prototype.map.call(document.querySelectorAll('.ah-detail [data-ah-sec]'),function(s){return s.getAttribute('data-ah-sec');});
        return JSON.stringify({sections:secs,
            stages:document.querySelectorAll('.ah-sec-stages .ah-stage-list li').length,
            title:(document.querySelector('.ah-detail .ah-title')||{}).textContent||'',
            cards:document.querySelectorAll('.ah-detail .ah-card').length,
            scroll:(document.getElementById('view-autopilot')||{}).scrollHeight||0});})()`));
    note('detail DOM', JSON.stringify(detailDom));
    const want = ['research', 'transcripts', 'niche', 'template', 'ideas', 'metadata', 'thumbnail', 'channel', 'jobs', 'publishing', 'history', 'daily', 'settings'];
    const missing = want.filter((k) => detailDom.sections.indexOf(k) < 0);
    if (missing.length) problem('missing phases: ' + missing.join(','));
    if (detailDom.stages !== 8) problem('stage rows = ' + detailDom.stages);

    const heights = [0, 900, 1800, 2700, 3600, 4500, 5400, 6300];
    for (let i = 0; i < heights.length; i++) {
        const max = await js("(function(){var s=document.scrollingElement||document.documentElement;return Math.max(0,(s?s.scrollHeight:0)-window.innerHeight);})()");
        if (heights[i] > Number(max)) break;
        await shot(`08-detail-${String(i + 1).padStart(2, '0')}`, 1440, 1000, heights[i]);
    }
    await shot('09-detail', 768, 1000, 0);
    await shot('10-detail', 375, 900, 0);

    /* ---- 5. back to saved ---- */
    note('click back', await click('[data-ap2-action="home-tab"][data-key="saved"]'));
    await waitFor("document.querySelectorAll('.ah-channel-card').length", 10000, 'saved list again');
    await shot('11-saved-back', 1440, 1000);

    const evidence = {
        at: new Date().toISOString(),
        electron: app.getVersion(),
        userData: USERDATA,
        steps,
        problems,
        ok: problems.length === 0
    };
    fs.writeFileSync(path.join(OUT, 'probe.json'), JSON.stringify(evidence, null, 2));
    console.log(`[probe] done: ${problems.length} problems -> ${path.join(OUT, 'probe.json')}`);
    app.exit(problems.length ? 1 : 0);
}

run().catch((err) => {
    console.error('[probe] crashed:', err && err.stack ? err.stack : err);
    try { fs.writeFileSync(path.join(OUT, 'probe.json'), JSON.stringify({ steps, problems, crash: String(err && err.message || err) }, null, 2)); } catch (_) { /* ignore */ }
    app.exit(2);
});
