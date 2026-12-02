'use strict';
/* Real-Electron QA for the Thumbnail Template stage only.
 * Boots the real renderer + preload + autopilot engine, seeds a channel with
 * a saved template and packaging shelf, opens Saved channels -> View ->
 * 7. Thumbnail template, drives the real controls, and captures 1440/768/375
 * evidence. Research, Transcripts and Video Ideas are left untouched.
 *
 * env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-thumbnail-template-visual.js
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-tt-qa-'));
fs.mkdirSync(path.join(TMP, 'settings'), { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = path.join(TMP, 'settings');
app.setPath('userData', path.join(TMP, 'userdata'));
const OUT = process.env.TT_QA_DIR || path.join(ROOT, 'screenshots', 'after', 'thumbnail-template');
fs.mkdirSync(OUT, { recursive: true });

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);
let engine = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'));
engine.setEmitter(() => {});

engine.dispatch('variety-add', { source: 'https://www.youtube.com/@ThumbnailQA' });
const seeded = engine.getState();
const channel = (seeded.channels || [])[0];
if (!channel) throw new Error('Could not seed a QA channel');
channel.id = 'tt-qa-channel';
channel.name = 'Thumbnail QA';
channel.source = 'https://www.youtube.com/@ThumbnailQA';
channel.status = 'complete';
channel.automation = { status: 'complete' };
channel.ideas = [{ id: 'tt-idea-1', title: 'One idea to test', summary: 'A short summary' }];
channel.research = [{
    videos: [{ id: 'AAAaaaaaaaa', title: 'Competitor thumbnail', view_count: 1200 }],
    insights: {}, channel: { title: 'Thumbnail QA' }
}];
channel.thumbnailTemplateId = 'tpl-1';
channel.thumbnailPromptInstructions =
    'Study every attached competitor thumbnail. Keep {VIDEO_TITLE}, {VIDEO_SUMMARY} ' +
    'and {SPECIFIC_QUOTATIONS}. Return observed_thumbnails, exact overlay text with ' +
    'font, colour, box and position, the repeated layout formula, and the click rules.';
channel.thumbnails = {
    promptTemplate: channel.thumbnailPromptInstructions,
    promptInstructions: channel.thumbnailPromptInstructions,
    headline: 'HEADLINE', subline: 'SUBLINE', style: 'red halo', maxWords: '4',
    observedPatterns: ['red halo', 'condensed caps'], generatedBy: 'antigravity'
};
channel.autoThumbnailTest = true;
channel.thumbnail_video_title = '';
channel.thumbnail_video_summary = '';
channel.packagingShelf = {
    derived_at: '2026-01-01',
    variants: [
        { id: 'v1', kind: 'proven', name: 'Proven halo', summary: 'A proven style', enabled: true,
            removed: false, template_id: 'tpl-1', created_at: '2026-01-01', history: [] },
        { id: 'v2', kind: 'invented', name: 'Fresh archival', summary: 'A fresh style', enabled: true,
            removed: false, method: 'Use a red halo', created_at: '2026-01-01', history: [] }
    ],
    samples: { title: 'Competitor thumbnail', task_id: 'task-1', items: [] }
};
channel.thumbnail_tasks = [];
seeded.thumbnail_vision_provider = 'googleai';
seeded.thumbnail_vision_model = 'gemini-2.5-flash';

fs.writeFileSync(path.join(TMP, 'settings', 'autopilot-state.json'), JSON.stringify(seeded));
const enginePath = require.resolve(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'));
const storePath = require.resolve(path.join(ROOT, 'src', 'engine', 'autopilotStore.js'));
delete require.cache[enginePath];
delete require.cache[storePath];
engine = require(enginePath);
engine.setEmitter(() => {});

const stubs = {
    'get-license': async () => null,
    'get-auth': async () => null,
    'save-auth': async () => true,
    'clear-auth': async () => true,
    'save-license': async () => true,
    'clear-license': async () => true,
    'get-device-id': async () => 'tt-qa-device',
    'local-license-activate': async () => ({ success: false, message: 'qa' }),
    'local-license-check': async () => ({ success: false, valid: false, message: 'qa' }),
    'local-offline-session': async () => mk.offlineSession('tt-qa-device'),
    'ota-status': async () => ({ base: '1.1.52', running: '1.1.52', pending: null, ready: null, bad: [], localOnly: true }),
    'ota-check': async () => ({ status: 'local-only' }),
    'ota-restart': async () => ({ ok: false, localOnly: true }),
    'get-install-info': async () => ({}),
    'get-app-version': async () => '1.1.52',
    'get-config': async () => ({}),
    'set-config': async () => ({}),
    'get-system-info': async () => ({}),
    'list-edge-voices': async () => ({ voices: [] }),
    'edge-voices': async () => [],
    'tiktok-voices': async () => ({ voices: [] }),
    'gvids-voices': async () => ({ voices: [] }),
    'image-presets-list': async () => ({ ok: true, presets: [] }),
    'caption-style': async () => null,
    'caption-style-previews': async () => [],
    'flow-status': async () => ({ connected: false, message: 'qa' }),
    'flow-accounts-list': async () => [],
    'antigravity-status': async () => ({ accounts: [] }),
    'antigravity-accounts': async () => [],
    'tiktok-accounts-list': async () => [],
    'gvids-accounts-list': async () => [],
    'jobs-list': async () => [],
    'youtube-queue': async () => ({ ok: true, items: [] }),
    'avatars-list': async () => [],
    'niches-list': async () => [],
    'media-search': async () => ({ results: [] }),
    'youtube-status': async () => ({ ok: true, connected: false, queue: [] }),
    'visual-provider-prefs-get': async () => ({ ok: true, schemaVersion: 2, bing: true, google: true,
        web: { bing: true, google: true }, stock_images: { gvids: true, commons: true, nasa: true },
        stock_videos: { gvids: true, commons: true, archive: true } }),
    'visual-provider-prefs-save': async (event, prefs) => Object.assign({ ok: true, schemaVersion: 2 }, prefs || {}),
    'open-external': async () => true,
    'character-lock-image-get': async () => ({ ok: false }),
    'video-settings-get': async () => ({ ok: true, settings: {} }),
    'autopilot-state': async () => ({ ok: true, state: engine.getState() }),
    'autopilot-action': async (event, action, payload) => engine.dispatch(action, payload || {})
};
Object.entries(stubs).forEach(([key, fn]) => ipcMain.handle(key, fn));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ANIM_OFF = `(function(){var s=document.createElement('style');s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;opacity:1!important;visibility:visible!important;scroll-behavior:auto!important}';document.head.appendChild(s);return true;})()`;
const VIEWPORTS = [
    { name: 'desktop', width: 1440, height: 1000 },
    { name: 'tablet', width: 768, height: 1000 },
    { name: 'mobile', width: 375, height: 900 }
];
const LABELS = [
    'Automatic thumbnail test', 'Test thumbnail template', 'Custom video',
    'Model connection', 'Editable analysis prompt', 'Niche packaging variants'
];

let pass = 0, fail = 0;
const failures = [];
const consoleErrors = [];
let lastHash = '';
function check(name, cond, detail) {
    if (cond) { pass++; return; }
    fail++;
    const row = name + (detail ? ' :: ' + detail : '');
    failures.push(row);
    console.log('FAIL ' + row);
}

async function boot(vp) {
    const win = new BrowserWindow({
        width: vp.width, height: vp.height, show: true, skipTaskbar: true,
        webPreferences: { preload: path.join(ROOT, 'preload.js'), nodeIntegration: false,
            contextIsolation: true, sandbox: true, webSecurity: true }
    });
    win.webContents.on('console-message', (e, level, message) => {
        const m = String(message);
        if (level === 2 && !/\[Avatars\]|Electron Security Warning|Insecure Content-Security-Policy/.test(m)) {
            consoleErrors.push(m);
        }
    });
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'autopilot' });
    for (let i = 0; i < 80; i++) {
        const ready = await win.webContents.executeJavaScript(
            '!!(window.AutopilotUI2 && window.AP2 && window.AP2.home && window.ThumbnailTemplateIntelligence)', true).catch(() => false);
        if (ready) break;
        await sleep(120);
    }
    for (let i = 0; i < 40; i++) {
        await win.webContents.executeJavaScript(`(function(){
          window.showView('autopilot');
          var b=document.querySelector('[data-ap2-tab="saved"]'); if(b) b.click();
          return true;
        })()`, true).catch(() => {});
        await sleep(100);
        const ready = await win.webContents.executeJavaScript(`(() => {
          var v=document.getElementById('view-autopilot');
          return !!v && getComputedStyle(v).display !== 'none' && !!document.querySelector('[data-ap2-action="home-view"]');
        })()`, true).catch(() => false);
        if (ready) break;
    }
    await win.webContents.executeJavaScript(`(function(){
      var v=document.querySelector('[data-ap2-action="home-view"]'); if(v) v.click(); return true;
    })()`, true);
    await sleep(250);
    await win.webContents.executeJavaScript(`(function(){
      var t=document.querySelector('[data-ap2-action="home-detail-section"][data-key="thumbnail"]'); if(t) t.click(); return true;
    })()`, true);
    for (let i = 0; i < 40; i++) {
        const ready = await win.webContents.executeJavaScript(
            'document.querySelectorAll(".ah-sec-thumbnail .tt-card").length >= 6', true).catch(() => false);
        if (ready) break;
        await sleep(100);
    }
    await win.webContents.executeJavaScript(ANIM_OFF, true);
    await sleep(200);
    return win;
}

async function probe(win) {
    return win.webContents.executeJavaScript(`(() => {
      const q=s=>document.querySelector(s), qa=s=>[...document.querySelectorAll(s)];
      const sec=q('.ah-sec-thumbnail');
      const r=sec?sec.getBoundingClientRect():null;
      const text=sec?sec.textContent:'';
      return {
        cards: qa('.ah-sec-thumbnail .tt-card').length,
        labels: ${JSON.stringify(LABELS)}.map(x=>text.indexOf(x)>=0),
        placeholders: ['{VIDEO_TITLE}','{VIDEO_SUMMARY}','{SPECIFIC_QUOTATIONS}'].map(x=>text.indexOf(x)>=0),
        textarea: !!q('#ap2-tt-prompt'),
        actions: qa('[data-ap2-action^="tt-"]').map(x=>x.getAttribute('data-ap2-action')),
        variants: qa('.tt-variant').length,
        status: q('.ah-sec-thumbnail .ah-chip-status') ? q('.ah-sec-thumbnail .ah-chip-status').textContent : '',
        overflow: sec ? sec.scrollWidth - sec.clientWidth : -1,
        bodyOverflow: document.body.scrollWidth - document.body.clientWidth,
        width: r ? Math.round(r.width) : 0
      };
    })()`, true);
}

async function interact(win) {
    const out = {};
    out.auto = await win.webContents.executeJavaScript(`(() => {
      var b=q=>document.querySelector(q);
      var box=b('[data-ap2-action="tt-auto-toggle"]'); if(!box) return -1;
      box.checked=false; box.dispatchEvent(new Event('change',{bubbles:true}));
      var save=b('[data-ap2-action="tt-auto-save"]'); if(save) save.click();
      return box.checked?1:0;
    })()`, true);
    await sleep(160);
    out.prompt = await win.webContents.executeJavaScript(`(() => {
      var s=document.querySelector('#ap2-tt-prompt'); if(!s) return -1;
      s.value='QA prompt {VIDEO_TITLE} {VIDEO_SUMMARY} {SPECIFIC_QUOTATIONS}';
      s.dispatchEvent(new Event('input',{bubbles:true}));
      var save=document.querySelector('[data-ap2-action="tt-prompt-save"]'); if(save) save.click();
      return s.value.length;
    })()`, true);
    await sleep(160);
    out.variant = await win.webContents.executeJavaScript(`(() => {
      var open=document.querySelector('[data-ap2-action="tt-variant-open"]');
      if(!open) return -1;
      open.click();
      return true;
    })()`, true);
    await sleep(160);
    out.variant = await win.webContents.executeJavaScript(`(() => {
      var b=document.querySelector('[data-ap2-action="tt-variant-toggle"]'); if(!b) return -1;
      b.click(); return b.getAttribute('data-vid') || 'clicked';
    })()`, true);
    await sleep(160);
    out.test = await win.webContents.executeJavaScript(`(() => {
      var b=document.querySelector('[data-ap2-action="tt-test-template"]'); if(!b) return -1;
      if(b.disabled) return 'disabled'; b.click(); return 'clicked';
    })()`, true);
    await sleep(160);
    return out;
}

function qaChannel() {
    return (engine.getState().channels || []).filter(c => String(c.id) === 'tt-qa-channel')[0] || {};
}

async function shot(win, name) {
    await win.webContents.executeJavaScript(`(() => {
      var box=document.querySelector('.toast-container');
      if(box) box.innerHTML='';
      var sec=document.querySelector('.ah-sec-thumbnail');
      if(sec && sec.scrollIntoView) sec.scrollIntoView({block:'start'});
      document.body.dataset.ttFrame='${Date.now()}-${name}';
      return true;
    })()`, true);
    await win.webContents.executeJavaScript(`new Promise(function(r){requestAnimationFrame(function(){requestAnimationFrame(function(){r(true);});});});`, true).catch(() => {});
    await sleep(220);
    let buf = null;
    try {
        const dbg = win.webContents.debugger;
        if (!dbg.isAttached()) dbg.attach('1.3');
        await dbg.sendCommand('Page.enable');
        const s = await dbg.sendCommand('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
        buf = Buffer.from(s.data, 'base64');
    } catch (_) { /* fall back */ }
    if (!buf) buf = (await win.webContents.capturePage()).toPNG();
    const hash = crypto.createHash('sha256').update(buf).digest('hex');
    if (hash === lastHash) console.log('STALE FRAME ' + name);
    lastHash = hash;
    const file = path.join(OUT, name + '.png');
    fs.writeFileSync(file, buf);
    return { file, hash };
}

async function main() {
    await app.whenReady();
    const win = await boot(VIEWPORTS[0]);
    const evidence = { startedAt: new Date().toISOString(), viewports: [], consoleErrors };
    const first = await probe(win);
    check('desktop six cards', first.cards === 6, JSON.stringify(first));
    check('desktop six labels', first.labels.every(Boolean), JSON.stringify(first.labels));
    check('desktop placeholders', first.placeholders.every(Boolean), JSON.stringify(first.placeholders));
    check('desktop prompt textarea', first.textarea);
    check('desktop actions rendered', first.actions.length >= 10, JSON.stringify(first.actions));
    check('desktop variants rendered', first.variants === 2, String(first.variants));
    check('desktop no stage overflow', first.overflow <= 0, String(first.overflow));
    check('research stage intact', await win.webContents.executeJavaScript('!!document.querySelector(".ah-sec-research")', true));
    const actions = await interact(win);
    check('real auto toggle', actions.auto === 0, JSON.stringify(actions));
    check('real prompt input', actions.prompt > 40, String(actions.prompt));
    check('real variant toggle', !!actions.variant && actions.variant !== -1, String(actions.variant));
    check('real test handoff', actions.test === 'clicked', String(actions.test));
    const c = qaChannel();
    check('auto persisted', c.autoThumbnailTest === false, String(c.autoThumbnailTest));
    check('prompt persisted', /QA prompt \{VIDEO_TITLE\}/.test(String(c.thumbnailPromptInstructions || '')),
        String(c.thumbnailPromptInstructions || '').slice(0, 80));
    check('variant persisted', (c.packagingShelf && c.packagingShelf.variants || []).some(v => v.id === 'v1' && v.enabled === false),
        JSON.stringify((c.packagingShelf || {}).variants || []));
    check('handoff persisted', (c.thumbnail_tasks || []).some(t => t.template_test === true),
        JSON.stringify(c.thumbnail_tasks || []));
    const s0 = await shot(win, 'thumbnail_template_desktop');
    evidence.viewports.push({ name: 'desktop', metrics: first, actions, shot: s0 });
    lastHash = '';

    for (const vp of VIEWPORTS.slice(1)) {
        win.setBounds({ width: vp.width, height: vp.height });
        await sleep(450);
        await win.webContents.executeJavaScript(ANIM_OFF, true);
        const m = await probe(win);
        check(vp.name + ' six cards', m.cards === 6, JSON.stringify(m));
        check(vp.name + ' no stage overflow', m.overflow <= 0, String(m.overflow));
        check(vp.name + ' no body overflow', m.bodyOverflow <= 1, String(m.bodyOverflow));
        const s = await shot(win, 'thumbnail_template_' + vp.name);
        evidence.viewports.push({ name: vp.name, metrics: m, shot: s });
        lastHash = '';
    }
    check('zero console errors', consoleErrors.length === 0, consoleErrors.join(' | '));
    evidence.pass = pass;
    evidence.fail = fail;
    evidence.failures = failures;
    evidence.finishedAt = new Date().toISOString();
    fs.writeFileSync(path.join(OUT, 'evidence.json'), JSON.stringify(evidence, null, 2));
    console.log('Thumbnail Template Electron QA: ' + pass + '/' + (pass + fail) + ' checks passed.');
    console.log('Evidence: ' + path.join(OUT, 'evidence.json'));
    try { win.close(); } catch (_) {}
    app.exit(fail ? 1 : 0);
}

main().catch((e) => {
    console.error('QA ERROR ' + (e && e.stack ? e.stack : String(e)));
    app.exit(2);
});
