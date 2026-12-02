'use strict';
/* Real-Electron QA for the Transcripts Intelligence workspace only.
 * Boots the real renderer + preload + autopilot engine, seeds three captions,
 * opens Saved channels -> View -> 2. Transcripts, drives the real controls,
 * and captures 1440/768/375 evidence. Research is left untouched.
 *
 * env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-transcript-intelligence.js
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-ti-qa-'));
fs.mkdirSync(path.join(TMP, 'settings'), { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = path.join(TMP, 'settings');
app.setPath('userData', path.join(TMP, 'userdata'));
const OUT = process.env.TI_QA_DIR || path.join(ROOT, 'screenshots', 'after', 'transcript-intelligence');
fs.mkdirSync(OUT, { recursive: true });

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);
let engine = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'));
engine.setEmitter(() => {});

const TEXT_A = 'How do hidden secrets change everything? First, the data tells a story. ' +
    'Stay tuned for the second part. Actually, the data tells a story again. ' +
    'Why does this matter? The answer is simpler than you think.';
engine.dispatch('variety-add', { source: 'https://www.youtube.com/@TranscriptQA' });
// getState() is a plain clone: seed that clone, not the returned channel.
const seeded = engine.getState();
const channel = (seeded.channels || [])[0];
if (!channel) throw new Error('Could not seed a QA channel');
channel.name = 'Transcript QA';
channel.status = 'complete';
channel.automation = { status: 'complete' };
channel.transcripts = [
    { id: 'tr-AAAaaaaaaaa', videoId: 'AAAaaaaaaaa', title: 'Hidden secrets', status: 'ready', source: 'yt-dlp-vtt', text: TEXT_A },
    { id: 'tr-BBBbbbbbbbb', videoId: 'BBBbbbbbbbb', title: 'Public facts', status: 'ready', source: 'yt-dlp-vtt', text: TEXT_A.replace('hidden secrets', 'public facts') },
    { id: 'tr-CCCcccccccc', videoId: 'CCCcccccccc', title: 'Missing captions', status: 'rate-limited', source: '', text: '', error: 'HTTP 429' }
];
channel.research = [{
    videos: [
        { id: 'AAAaaaaaaaa', title: 'Hidden secrets', duration_seconds: 60, view_count: 1200 },
        { id: 'BBBbbbbbbbb', title: 'Public facts', duration_seconds: 120, view_count: 800 },
        { id: 'CCCcccccccc', title: 'Missing captions', duration_seconds: 30, view_count: 400 }
    ],
    insights: {
        source: 'antigravity',
        transcript_patterns: { average_words_per_minute: 100, transcripts_measured: 2 },
        word_target: 900
    }
}];
channel.selectedTranscripts = ['tr-AAAaaaaaaaa'];

// Persist the seeded state and reload the engine from that file. The renderer
// then reads exactly these transcripts and engine actions mutate that channel.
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
    'get-device-id': async () => 'ti-qa-device',
    'local-license-activate': async () => ({ success: false, message: 'qa' }),
    'local-license-check': async () => ({ success: false, valid: false, message: 'qa' }),
    'local-offline-session': async () => mk.offlineSession('ti-qa-device'),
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

let pass = 0, fail = 0;
const failures = [];
const consoleErrors = [];
let lastHash = '';
function check(name, cond, detail) {
    if (cond) pass++;
    else { fail++; failures.push(name + (detail ? ' :: ' + detail : '')); console.log('FAIL ' + name + (detail ? ' :: ' + detail : '')); }
}

async function boot(vp) {
    const win = new BrowserWindow({
        width: vp.width, height: vp.height, show: true, skipTaskbar: true,
        webPreferences: { preload: path.join(ROOT, 'preload.js'), nodeIntegration: false,
            contextIsolation: true, sandbox: true, webSecurity: true }
    });
    win.webContents.on('console-message', (e, level, message) => {
        const m = String(message);
        // Known Electron/startup noise, not a transcript-stage regression.
        if (level === 2 && !/\[Avatars\]|Electron Security Warning|Insecure Content-Security-Policy/.test(m)) {
            consoleErrors.push(m);
        }
    });
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'autopilot' });
    for (let i = 0; i < 80; i++) {
        const ready = await win.webContents.executeJavaScript(
            '!!(window.AutopilotUI2 && window.AP2 && window.AP2.home && window.TranscriptIntelligence)', true).catch(() => false);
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
      var t=document.querySelector('[data-ap2-action="home-detail-section"][data-key="transcripts"]'); if(t) t.click(); return true;
    })()`, true);
    for (let i = 0; i < 40; i++) {
        const ready = await win.webContents.executeJavaScript(
            'document.querySelectorAll(".ah-ti-card").length >= 3', true).catch(() => false);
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
      const sec=q('.ah-sec-transcripts');
      const r=sec?sec.getBoundingClientRect():null;
      return {
        cards: qa('.ah-ti-card').length,
        kpis: qa('.ah-ti-kpi').length,
        filters: qa('[data-ap2-action="home-tr-filter"]').length,
        sortOptions: qa('[data-ap2-action="home-tr-sort"] option').length,
        search: !!q('#ap2-home-transcript-search'),
        hooks: qa('#ap2-home-tr-hooks .ah-ti-hook').length,
        sparks: qa('#ap2-home-tr-hooks svg').length,
        compares: qa('[data-ap2-action="home-tr-compare"]').length,
        details: qa('.ah-ti-details').length,
        copy: qa('[data-ap2-action="home-tr-copy"]').length,
        csv: !!q('[data-ap2-action="home-tr-csv"]'),
        bundle: !!q('[data-ap2-action="home-tr-bundle"]'),
        top: !!q('[data-ap2-action="home-tr-select-top"]'),
        researchStage: !!q('.ah-sec-research'),
        overflow: sec ? sec.scrollWidth - sec.clientWidth : -1,
        width: r ? Math.round(r.width) : 0,
        bodyOverflow: document.body.scrollWidth - document.body.clientWidth,
        title: sec ? sec.textContent.slice(0, 120) : ''
      };
    })()`, true);
}

async function interact(win) {
    const out = {};
    out.filter = await win.webContents.executeJavaScript(`(() => {
      var b=[...document.querySelectorAll('[data-ap2-action="home-tr-filter"]')].find(x=>x.dataset.value==='ready');
      if(!b) return -1; b.click();
      return document.querySelectorAll('.ah-ti-card').length;
    })()`, true);
    await sleep(120);
    out.sort = await win.webContents.executeJavaScript(`(() => {
      var s=document.querySelector('[data-ap2-action="home-tr-sort"]'); if(!s) return '';
      s.value='wpm'; s.dispatchEvent(new Event('change',{bubbles:true}));
      var first=document.querySelector('.ah-ti-card'); return first?first.dataset.tid:'';
    })()`, true);
    await sleep(120);
    out.search = await win.webContents.executeJavaScript(`(() => {
      var s=document.querySelector('#ap2-home-transcript-search'); if(!s) return -1;
      s.value='public facts'; s.dispatchEvent(new Event('input',{bubbles:true}));
      return document.querySelectorAll('.ah-ti-card').length;
    })()`, true);
    await sleep(120);
    out.highlight = await win.webContents.executeJavaScript(
        '!!document.querySelector(".ah-ti-preview mark")', true);
    await win.webContents.executeJavaScript(`(() => {
      var s=document.querySelector('#ap2-home-transcript-search'); if(!s) return false;
      s.value=''; s.dispatchEvent(new Event('input',{bubbles:true})); return true;
    })()`, true);
    await sleep(120);
    out.compare = await win.webContents.executeJavaScript(`(() => {
      var s=document.querySelectorAll('[data-ap2-action="home-tr-compare"]');
      if(s.length!==2) return '';
      s[0].value='tr-AAAaaaaaaaa'; s[0].dispatchEvent(new Event('change',{bubbles:true}));
      return 'ok';
    })()`, true);
    await sleep(120);
    out.compare = await win.webContents.executeJavaScript(`(() => {
      var s=document.querySelectorAll('[data-ap2-action="home-tr-compare"]');
      if(s.length!==2) return '';
      s[1].value='tr-BBBbbbbbbbb'; s[1].dispatchEvent(new Event('change',{bubbles:true}));
      return document.querySelector('#ap2-home-tr-compare').textContent;
    })()`, true);
    out.details = await win.webContents.executeJavaScript(`(() => {
      var d=document.querySelector('.ah-ti-details'); if(!d) return false;
      d.querySelector('summary').click(); return true;
    })()`, true);
    await sleep(120);
    return out;
}

async function shot(win, name) {
    await win.webContents.executeJavaScript(`(() => {
      var sec=document.querySelector('.ah-sec-transcripts');
      if(sec && sec.scrollIntoView) sec.scrollIntoView({block:'start'});
      document.body.dataset.tiFrame='${Date.now()}-${name}';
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
    console.log('SEEDED transcripts=' + (engine.getState().channels[0] || {}).transcripts.length +
        ' id=' + (engine.getState().channels[0] || {}).id);
    const win = await boot(VIEWPORTS[0]);
    console.log('QA_STAGE booted');
    const evidence = { startedAt: new Date().toISOString(), viewports: [], consoleErrors };
    const first = await probe(win);
    console.log('QA_STAGE probed cards=' + first.cards);
    check('desktop cards', first.cards === 3, JSON.stringify(first));
    check('desktop KPIs', first.kpis === 6);
    check('desktop filter chips', first.filters === 6);
    check('desktop sort options', first.sortOptions === 4);
    check('desktop search', first.search);
    check('desktop hooks', first.hooks === 2 && first.sparks === 2);
    check('desktop compare selects', first.compares === 2);
    check('desktop details', first.details === 2);
    check('desktop copy buttons', first.copy === 3);
    check('desktop exports', first.csv && first.bundle && first.top);
    check('research stage intact', first.researchStage);
    check('desktop no horizontal card overflow', first.overflow <= 0, String(first.overflow));
    const actions = await interact(win);
    console.log('QA_STAGE interacted ' + JSON.stringify(actions));
    check('real filter click', actions.filter === 2, String(actions.filter));
    check('real sort change', actions.sort === 'tr-AAAaaaaaaaa', String(actions.sort));
    check('real search input', actions.search === 1 && actions.highlight, JSON.stringify(actions));
    check('real compare selects', /Shared vocabulary %/.test(actions.compare || ''), String(actions.compare).slice(0, 80));
    check('real details toggle', actions.details === true);
    const s0 = await shot(win, 'transcripts_desktop');
    console.log('QA_STAGE desktop shot');
    // Dedicated evidence for the non-ready card contract.
    const rateLimited = await win.webContents.executeJavaScript(`(() => {
      var b=[...document.querySelectorAll('[data-ap2-action="home-tr-filter"]')].find(x=>x.dataset.value==='rate-limited');
      if(!b) return false; b.click(); return true;
    })()`, true);
    await sleep(200);
    console.log('QA_STAGE rate filter clicked');
    const rateCard = await probe(win);
    check('rate limited filter shows one card', rateLimited && rateCard.cards === 1);
    const rateText = await win.webContents.executeJavaScript(
        'document.querySelector(".ah-ti-card") ? document.querySelector(".ah-ti-card").textContent : ""', true);
    check('rate limited card label', /Rate limited/.test(rateText) && !/Unavailable/.test(rateText));
    check('rate limited card hides zero metrics', !/0 words|WPM n\/a|needs a stronger hook/.test(rateText));
    check('rate limited card shows reason', /HTTP 429/.test(rateText));
    await shot(win, 'transcripts_rate_limited');
    evidence.viewports.push({ name: 'desktop', metrics: first, actions, shot: s0 });
    lastHash = '';

    for (const vp of VIEWPORTS.slice(1)) {
        win.setBounds({ width: vp.width, height: vp.height });
        await sleep(450);
        await win.webContents.executeJavaScript(ANIM_OFF, true);
        // Interactions above leave the Ready filter active; reset to All so
        // every viewport captures the complete workspace.
        await win.webContents.executeJavaScript(`(() => {
          var b=[...document.querySelectorAll('[data-ap2-action="home-tr-filter"]')].find(x=>x.dataset.value==='all');
          if(b) b.click(); return true;
        })()`, true);
        await sleep(150);
        const m = await probe(win);
        check(vp.name + ' cards', m.cards === 3, JSON.stringify(m));
        check(vp.name + ' no card overflow', m.overflow <= 0, String(m.overflow));
        check(vp.name + ' no body overflow', m.bodyOverflow <= 1, String(m.bodyOverflow));
        const s = await shot(win, 'transcripts_' + vp.name);
        evidence.viewports.push({ name: vp.name, metrics: m, shot: s });
        lastHash = '';
    }

    check('zero console errors', consoleErrors.length === 0, consoleErrors.join(' | '));
    evidence.pass = pass;
    evidence.fail = fail;
    evidence.failures = failures;
    evidence.finishedAt = new Date().toISOString();
    fs.writeFileSync(path.join(OUT, 'evidence.json'), JSON.stringify(evidence, null, 2));
    console.log('Transcript Intelligence Electron QA: ' + pass + '/' + (pass + fail) + ' checks passed.');
    console.log('Evidence: ' + path.join(OUT, 'evidence.json'));
    try { win.close(); } catch (_) {}
    app.exit(fail ? 1 : 0);
}

main().catch((e) => {
    console.error('QA ERROR ' + (e && e.stack ? e.stack : String(e)));
    app.exit(2);
});
