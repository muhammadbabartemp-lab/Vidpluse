'use strict';
/**
 * Real-Electron visual + interaction QA for the exact videosprint template bridge.
 * Captures Autopilot template stage and Create Video picker at 1440/768/375.
 * Launch: env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-source-template-ui.js
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-source-templates-'));
const SETTINGS = path.join(TMP, 'settings');
fs.mkdirSync(SETTINGS, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setPath('userData', path.join(TMP, 'userdata'));
const consoleErrors = [];

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);
const engine = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'));
engine.setEmitter(() => {});
try {
    engine.dispatch('variety-add', {
        source: 'https://www.youtube.com/@QASourceTemplateChannel',
        transcriptLimit: 2, videosToStudy: 10, testMode: true
    });
} catch (e) { console.log('FIXTURE_NOTE ' + String(e).slice(0, 160)); }

const PHASE = process.env.VP_UI_PHASE === 'before' ? 'before' : 'after';
const OUT = path.join(ROOT, 'screenshots', PHASE, 'source-templates');
fs.mkdirSync(OUT, { recursive: true });

const stubs = {
    'get-license': async () => null,
    'get-auth': async () => null,
    'save-auth': async () => true,
    'clear-auth': async () => true,
    'save-license': async () => true,
    'clear-license': async () => true,
    'get-device-id': async () => 'qa-source-templates-device',
    'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}),
    'local-offline-session': async () => mk.offlineSession('qa-source-templates-device'),
    'ota-status': async () => ({}),
    'ota-check': async () => ({}),
    'ota-restart': async () => ({}),
    'get-install-info': async () => ({}),
    'get-app-version': async () => '1.1.54',
    'get-config': async () => ({}),
    'set-config': async () => ({}),
    'get-system-info': async () => ({}),
    'avatars-list': async () => [],
    'stock-media-keys-get': async () => ({ ok: true, pexels: false, pixabay: false }),
    'stock-media-keys-save': async () => ({ ok: true }),
    'video-settings-get': async () => ({ ok: true, settings: { resolution: '1080p', fps: '30', kbps: 6000 } }),
    'video-settings-save': async () => ({ ok: true }),
    'edge-voices': async () => ({}),
    'tiktok-voices': async () => ({}),
    'gvids-voices': async () => ({}),
    'image-presets-list': async () => ({ ok: true, presets: [] }),
    'caption-style-previews': async () => [],
    'caption-style': async () => null,
    'niches-list': async () => [],
    'media-search': async () => ({ results: [] }),
    'jobs-list': async () => [],
    'youtube-status': async () => ({ ok: true, destinations: [] }),
    'youtube-queue': async () => ({ ok: true, items: [] }),
    'autopilot-state': async () => ({ ok: true, state: engine.getState() }),
    'autopilot-action': async (event, action, payload) => engine.dispatch(action, payload || {}),
    'flow-status': async () => ({ connected: false }),
    'flow-accounts-list': async () => ({ accounts: [] }),
    'antigravity-status': async () => ({ online: false, accounts: [], models: [] }),
    'antigravity-accounts': async () => ({ accounts: [] }),
    'antigravity-quota': async () => ({ ok: false, message: 'No accounts connected' }),
    'tiktok-accounts-list': async () => ({ accounts: [] }),
    'gvids-accounts-list': async () => ({ accounts: [] }),
    'ytc-accounts-get': async () => ({ ok: true, accounts: [] }),
    'character-lock-image-get': async () => ({ ok: false }),
    'visual-provider-prefs-get': async () => ({ ok: true, prefs: {} }),
    'yt-data-key-status': async () => ({ ok: false }),
    'open-external': async () => true
};
Object.entries(stubs).forEach(([channel, fn]) => ipcMain.handle(channel, fn));
try {
    const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
    const channels = [...mainSrc.matchAll(/ipcMain\.handle\(\s*['"]([^'"]+)['"]/g)].map(m => m[1]);
    channels.forEach(ch => { if (!ipcMain.listenerCount(ch)) ipcMain.handle(ch, async () => ({ ok: true })); });
} catch (_) {}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function js(win, code) { return win.webContents.executeJavaScript(code, true); }
async function waitFor(win, expr, tries = 120) {
    for (let i = 0; i < tries; i++) {
        try { if (await js(win, expr)) return true; } catch (_) {}
        await sleep(100);
    }
    return false;
}
async function resize(win, width, height) {
    win.setContentSize(width, height);
    await waitFor(win, `Math.abs(window.innerWidth - ${width}) <= 1`, 40);
    await win.webContents.invalidate();
    await sleep(120);
}
let lastHash = '';
const seenHashes = new Set();
async function shot(win, name, width, height) {
    await win.focus();
    await win.moveTop();
    await win.webContents.invalidate();
    await sleep(180);
    await js(win, `window.scrollTo(0,0);true`);
    await sleep(120);
    // Custom source fonts are now local files; wait for them before rasterizing.
    await waitFor(win, `!document.fonts || document.fonts.status === 'loaded'`, 40);
    const scrollHeight = Number(await js(win, 'document.documentElement.scrollHeight')) || height;
    const captureHeight = Math.min(7000, Math.max(height, scrollHeight));
    if (captureHeight > height) {
        win.setContentSize(width, captureHeight);
        await waitFor(win, `Math.abs(window.innerHeight - ${captureHeight}) <= 1`, 40);
        await win.webContents.invalidate();
        await sleep(180);
    }
    const file = path.join(OUT, name + '.png');
    let png = null, hash = '';
    for (let i = 0; i < 6; i++) {
        try {
            await js(win, `document.body.dataset.qaShot=${JSON.stringify(name + '-' + Date.now() + '-' + i)};true`);
            await win.webContents.invalidate();
            await sleep(120);
            let image = await win.webContents.capturePage({ x: 0, y: 0, width, height: captureHeight });
            let candidate = image.toPNG();
            // Some Chromium builds return an empty raster for tall clipped
            // captures once custom fonts load. The resized viewport has the
            // same dimensions, so an unclipped capture is equivalent.
            if (!candidate || candidate.length <= 1000) {
                image = await win.webContents.capturePage();
                candidate = image.toPNG();
            }
            if (!candidate || candidate.length <= 1000) console.log('CAPTURE_SHORT ' + name + ' attempt=' + i + ' bytes=' + (candidate ? candidate.length : 0));
            if (candidate && candidate.length > 1000) {
                hash = crypto.createHash('sha256').update(candidate).digest('hex');
                png = candidate;
                if (hash !== lastHash) break;
            }
        } catch (e) { console.log('CAPTURE_RETRY ' + name + ' ' + String(e).slice(0, 120)); }
        await sleep(160);
    }
    if (!png) throw new Error('empty PNG for ' + name);
    if (hash === lastHash) console.log('STALE_FRAME ' + name);
    check('frame-unique/' + name, !seenHashes.has(hash), hash.slice(0, 12));
    seenHashes.add(hash);
    lastHash = hash;
    fs.writeFileSync(file, png);
    console.log('SHOT ' + file + ' bytes=' + png.length + ' ' + width + 'x' + captureHeight);
    if (captureHeight > height) {
        win.setContentSize(width, height);
        await waitFor(win, `Math.abs(window.innerHeight - ${height}) <= 1`, 40);
    }
    return file;
}

async function loadView(win, view, other, readyExpr) {
    await js(win, `window.showView(${JSON.stringify(view)});true`);
    if (!await waitFor(win, readyExpr)) console.log('WAIT_FAILED ' + view);
    await js(win, `(function(){
      var t=document.getElementById('view-${view}'), o=document.getElementById('view-${other}');
      if(t) t.style.display='block'; if(o) o.style.display='none';
      window.scrollTo(0,0); return true;
    })()`);
}

async function goDetail(win) {
    await loadView(win, 'autopilot', 'generate', `!!window.AP2 && !!window.AP2.home`);
    for (let i = 0; i < 40; i++) {
        await js(win, `(function(){
          var r=document.getElementById('ap2-root'); if(r) r.classList.remove('show-legacy');
          var tab=document.querySelector('[data-ap2-tab="saved"]'); if(tab)tab.click();
          return true;
        })()`);
        await sleep(140);
        await js(win, `(function(){var v=document.querySelector('[data-ap2-action="home-view"]');if(v)v.click();return true;})()`);
        await sleep(140);
        await js(win, `(function(){var s=document.querySelector('[data-ap2-action="home-detail-section"][data-key="template"]');if(s)s.click();return true;})()`);
        await sleep(180);
        const ready = await js(win, `(function(){
          var h=document.querySelector('.vp-source-gallery');
          if(!h||!h.shadowRoot||h.shadowRoot.querySelectorAll('[role="tab"]').length!==8) return false;
          var r=h.getBoundingClientRect();
          return r.width>100 && r.height>100;
        })()`);
        if (ready) break;
    }
    return js(win, `(function(){
      var h=document.querySelector('.vp-source-gallery');
      if(!h||!h.shadowRoot||h.shadowRoot.querySelectorAll('[role="tab"]').length!==8) return false;
      var r=h.getBoundingClientRect(); return r.width>100 && r.height>100;
    })()`);
}

async function goStep3(win) {
    await loadView(win, 'generate', 'autopilot', `!!window.Dashboard && window.Dashboard._initialized === true && !!document.getElementById('wizard-step-3')`);
    await js(win, `(function(){
      var f=document.getElementById('first-run-card'); if(f) f.style.display='none';
      if(window.Dashboard) window.Dashboard.setScriptMode('script');
      var t=document.querySelector('.wizard-step-item[data-step-target="3"]'); if(t)t.click();
      window.scrollTo(0,0); return true;
    })()`);
    await sleep(400);
    return js(win, `(function(){var p=document.getElementById('wizard-step-3');return !!p && p.classList.contains('active');})()`);
}

const checks = [];
function check(label, pass, detail) {
    const ok = !!pass;
    checks.push({ label, ok, detail: detail || null });
    console.log((ok ? 'CHECK_OK ' : 'CHECK_FAIL ') + label + (detail ? ' ' + JSON.stringify(detail) : ''));
}
const evidence = { phase: PHASE, checks: [], files: [] };
const track = (f) => { evidence.files.push(f); return f; };

async function probeGallery(win, label) {
    const r = await js(win, `(function(){
      var h=document.querySelector('.vp-source-gallery');
      var sr=h&&h.shadowRoot;
      var tabs=sr?sr.querySelectorAll('[role="tab"]'):[];
      var cards=sr?sr.querySelectorAll('div.group.overflow-hidden'):[];
      var previews=sr?[...sr.querySelectorAll('button')].filter(function(b){return /Preview/.test(b.textContent||'');}):[];
      var suggestions=sr?[...sr.querySelectorAll('span')].filter(function(s){return /Suggestions for this line/.test(s.textContent||'');}):[];
      return {mounted:!!sr, total:window.VPSourceTemplates?window.VPSourceTemplates.TEMPLATE_TOTAL:0,
        tabs:tabs.length, cards:cards.length, previews:previews.length, suggestions:suggestions.length,
        firstCard:cards[0]?(cards[0].textContent||'').trim().slice(0,60):'',
        overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth};
    })()`);
    check('source-gallery/' + label, r.mounted && r.total === 1348 && r.tabs === 8 && r.cards > 0 && r.previews === r.cards && r.suggestions === 1 && r.overflow <= 1, r);
    return r;
}

app.whenReady().then(async () => {
    const win = new BrowserWindow({
        width: 1440, height: 1000, show: true, skipTaskbar: false,
        webPreferences: { preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true }
    });
    win.webContents.on('console-message', (e, level, msg) => {
        if (level === 3) {
            const text = String(msg).slice(0, 240);
            consoleErrors.push(text);
            console.log('CONSOLE_ERROR ' + text);
        }
    });
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'autopilot' });
    if (!await waitFor(win, `!!window.VPSourceTemplates && !!window.AP2 && !!window.Dashboard`, 160)) console.log('BOOT_WAIT_FAILED');
    await js(win, `(function(){var s=document.createElement('style');s.textContent='*,*::before,*::after{transition:none!important;scroll-behavior:auto!important}';document.head.appendChild(s);return true;})()`);

    console.log('=== AUTOPILOT SOURCE GALLERY ===');
    for (const [label, width, height] of [['desktop', 1440, 1000], ['tablet', 768, 1024], ['mobile', 375, 812]]) {
        await resize(win, width, height);
        check('detail-open/' + label, await goDetail(win));
        evidence['gallery_' + label] = await probeGallery(win, label);
        track(await shot(win, 'autopilot-template-' + width, width, height));
    }

    await resize(win, 1440, 1000);
    await goDetail(win);
    await js(win, `(function(){var sr=document.querySelector('.vp-source-gallery').shadowRoot;var b=[...sr.querySelectorAll('button')].find(function(x){return /Preview/.test(x.textContent||'');});if(b)b.click();return true;})()`);
    await sleep(220);
    const preview = await js(win, `(function(){var sr=document.querySelector('.vp-source-gallery').shadowRoot;var stops=[...sr.querySelectorAll('button')].filter(function(b){return /^Stop/.test((b.textContent||'').trim());});var frames=[...sr.querySelectorAll('img,video')];return {stops:stops.length, frames:frames.length};})()`);
    check('single-preview-playing', preview.stops === 1 && preview.frames > 0, preview);
    track(await shot(win, 'autopilot-template-preview-1440', 1440, 1000));

    const categories = ['layout', 'map', 'look', 'motion', 'title', 'text', 'transition', 'graphic'];
    for (let i = 0; i < categories.length; i++) {
        await js(win, `(function(){var sr=document.querySelector('.vp-source-gallery').shadowRoot;var tabs=sr.querySelectorAll('[role="tab"]');if(tabs[${i}])tabs[${i}].click();return true;})()`);
        await sleep(200);
        const state = await js(win, `(function(){var sr=document.querySelector('.vp-source-gallery').shadowRoot;return {cards:sr.querySelectorAll('div.group.overflow-hidden').length, active:[...sr.querySelectorAll('[role="tab"]')].findIndex(function(t){return t.getAttribute('aria-selected')==='true';})};})()`);
        check('category-' + categories[i], state.cards > 0 && state.active === i, state);
        if (i === 2 || i === 3) track(await shot(win, 'autopilot-category-' + categories[i] + '-1440', 1440, 1000));
    }

    console.log('=== CREATE VIDEO SOURCE GALLERY ===');
    for (const [label, width, height] of [['desktop', 1440, 1000], ['tablet', 768, 1024], ['mobile', 375, 812]]) {
        await resize(win, width, height);
        check('step3-open/' + label, await goStep3(win));
        await js(win, `(function(){var b=document.getElementById('stg-cv-open');if(b&&document.getElementById('shot-template-panel').hidden)b.click();return true;})()`);
        await waitFor(win, `(function(){var h=document.querySelector('#shot-template-panel .vp-source-gallery');return !!h&&!!h.shadowRoot&&h.shadowRoot.querySelectorAll('div.group.overflow-hidden').length>0;})()`);
        const ready = await js(win, `(function(){var h=document.querySelector('#shot-template-panel .vp-source-gallery');return {mounted:!!h&&!!h.shadowRoot, cards:h&&h.shadowRoot?h.shadowRoot.querySelectorAll('div.group.overflow-hidden').length:0, overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth};})()`);
        check('create-picker/' + label, ready.mounted && ready.cards > 0 && ready.overflow <= 1, ready);
        if (width === 1440) {
            const favClick = await js(win, `(function(){
              var h=document.querySelector('#shot-template-panel .vp-source-gallery');
              var sr=h&&h.shadowRoot; var star=sr?sr.querySelector('button[aria-label^="Pin"]'):null;
              if(!star) return {clicked:false}; star.click(); return {clicked:true};
            })()`);
            await sleep(120);
            const favValue = await js(win, `document.getElementById('template-favorites-input').value || ''`);
            check('favorite-sync', favClick.clicked && !!favValue, { clicked: favClick.clicked, value: favValue });
        }
        track(await shot(win, 'create-video-template-' + width, width, height));
    }

    check('console-clean', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
    evidence.checks = checks;
    const evidenceFile = path.join(OUT, 'source-templates-' + PHASE + '-evidence.json');
    fs.writeFileSync(evidenceFile, JSON.stringify(evidence, null, 2));
    const failures = checks.filter(c => !c.ok).map(c => c.label);
    console.log('SUMMARY ' + PHASE + ' checks=' + checks.length + ' failures=' + failures.length + ' files=' + evidence.files.length);
    if (failures.length) console.log('VERIFY_FAIL ' + JSON.stringify(failures));
    else console.log('VERIFY_PASS exact source template gallery verified');
    console.log('EVIDENCE ' + evidenceFile);
    // Force the BrowserWindow down before exiting so utility/GPU children do
    // not linger and poison the next tall-capture run.
    win.destroy();
    app.exit(failures.length ? 1 : 0);
}).catch((e) => {
    console.error(e && e.stack ? e.stack : String(e));
    app.exit(1);
});
