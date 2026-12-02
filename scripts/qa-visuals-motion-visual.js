'use strict';
/**
 * Real-Electron screenshot + measurement harness for Create Video step 3
 * ("Visuals & Motion FX"): visual sources, Character lock and Camera motion.
 *
 * Run:
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-visuals-motion-visual.js
 *   env -u ELECTRON_RUN_AS_NODE VP_UI_PHASE=after ./node_modules/.bin/electron scripts/qa-visuals-motion-visual.js
 *
 * Captures the current working tree at 1440 / 768 / 375 with real product
 * markup. The imported-portrait state is seeded in the renderer only (a real
 * bundled PNG is used as the preview source); no product file is edited.
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-visuals-motion-'));
const SETTINGS = path.join(TMP, 'settings');
fs.mkdirSync(SETTINGS, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setPath('userData', path.join(TMP, 'userdata'));

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const PHASE = process.env.VP_UI_PHASE === 'after' ? 'after' : 'before';
// The genuine before PNGs are the baseline. Only an explicit opt-in may write
// into screenshots/before/; after-phase captures are the normal run.
const BASELINE_OPT_IN = process.env.VP_BASELINE_VISUALS_MOTION_BROKEN === '1';
if (PHASE === 'before' && !BASELINE_OPT_IN) {
    console.error('REFUSING_BEFORE_PHASE_WITHOUT_OPT_IN: set VP_BASELINE_VISUALS_MOTION_BROKEN=1 before any before-phase capture.');
    process.exit(2);
}
const SHOT_DIR = path.join(ROOT, 'screenshots', PHASE, 'visuals-motion-fx');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const stubs = {
    'get-license': async () => null,
    'get-auth': async () => null,
    'save-auth': async () => true,
    'clear-auth': async () => true,
    'save-license': async () => true,
    'clear-license': async () => true,
    'get-device-id': async () => 'qa-visuals-motion-device',
    'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}),
    'local-offline-session': async () => mk.offlineSession('qa-visuals-motion-device'),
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
    'autopilot-state': async () => ({ ok: true, state: { channels: [], variety: [] } }),
    'autopilot-action': async () => ({ ok: true }),
    'flow-status': async () => ({ connected: false }),
    'flow-accounts-list': async () => ({ accounts: [] }),
    'antigravity-status': async () => ({ online: false, accounts: [], models: [] }),
    'antigravity-accounts': async () => ({ accounts: [] }),
    'tiktok-accounts-list': async () => ({ accounts: [] }),
    'gvids-accounts-list': async () => ({ accounts: [] }),
    'ytc-accounts-get': async () => ({ ok: true, accounts: [] }),
    'character-lock-image-save': async () => ({ ok: true, path: 'qa-portrait.png' }),
    'character-lock-image-get': async () => ({ ok: true, path: '' }),
    'character-lock-image-clear': async () => ({ ok: true }),
    'visual-provider-prefs-get': async () => ({ ok: true, bing: true, google: true,
        web: { bing: true, google: true },
        stock_images: { gvids: true, commons: true, nasa: true },
        stock_videos: { gvids: true, commons: true, archive: true } }),
    'visual-provider-prefs-save': async () => ({ ok: true }),
    'open-external': async () => true
};
Object.entries(stubs).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function js(win, code) { return win.webContents.executeJavaScript(code, true); }
async function waitFor(win, expr, tries = 120) {
    for (let i = 0; i < tries; i++) {
        try { if (await js(win, expr)) return true; } catch (_) {}
        await sleep(100);
    }
    return false;
}
async function waitPaint(win) {
    try {
        await js(win, 'window.__qaPaint=false; requestAnimationFrame(()=>requestAnimationFrame(()=>{window.__qaPaint=true})); true');
        if (await waitFor(win, 'window.__qaPaint===true', 20)) return;
    } catch (_) {}
    await sleep(150);
}
async function forcePseudo(win, sel, pseudo) {
    try {
        const dbg = win.webContents.debugger;
        if (!dbg.isAttached()) dbg.attach('1.3');
        await dbg.sendCommand('DOM.enable');
        await dbg.sendCommand('CSS.enable');
        const { root } = await dbg.sendCommand('DOM.getDocument', { depth: 1 });
        const { nodeId } = await dbg.sendCommand('DOM.querySelector', { nodeId: root.nodeId, selector: sel });
        if (!nodeId) return false;
        await dbg.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: pseudo ? [pseudo] : [] });
        await sleep(80);
        return true;
    } catch (e) { return false; }
}

const VIEWPORTS = [
    { width: 1440, height: 1000, tag: 'desktop' },
    { width: 768, height: 1024, tag: 'tablet' },
    { width: 375, height: 812, tag: 'mobile' }
];
const PORTRAIT_B64 = fs.readFileSync(path.join(ROOT, 'src', 'app', 'assets', 'img', 'styles', 'realistic.png')).toString('base64');
const SAMPLE_PROMPT = 'Same woman, early 30s, auburn hair, green jacket, warm smile';
const consoleErrors = [];
const evidence = { phase: PHASE, generatedAt: new Date().toISOString(), states: [], consoleErrors };

async function openStep3(win, width, height) {
    win.setContentSize(width, height);
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'generate' });
    if (!await waitFor(win, '!!window.Dashboard && window.Dashboard._initialized === true && !!window.showView', 140)) {
        console.log('INIT_WAIT_FAILED width=' + width);
    }
    await js(win, `localStorage.removeItem('vp-character-lock'); localStorage.removeItem('vp-character-prompt'); localStorage.removeItem('vp-character-image'); true`);
    await js(win, `(function(){
      var s=document.createElement('style'); s.id='vp-qa-static';
      s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;opacity:1!important;visibility:visible!important;scroll-behavior:auto!important}';
      document.head.appendChild(s); window.confirm=function(){return true}; return true;
    })()`);
    await js(win, `window.showView('generate'); if(window.Dashboard && Dashboard.setScriptMode) Dashboard.setScriptMode('script'); true`);
    await js(win, `(function(){
      var t=document.querySelector('.wizard-step-item[data-step-target="3"]'); if(t) t.click();
      var g=document.getElementById('view-generate'); if(g) g.style.display='block';
      var other=document.getElementById('view-autopilot'); if(other) other.style.display='none';
      return true;
    })()`);
    if (!await waitFor(win, `!!document.getElementById('wizard-step-3') && document.getElementById('wizard-step-3').classList.contains('active') && document.querySelectorAll('#anim-picker .mfx-card').length >= 18`, 100)) {
        console.log('STEP3_WAIT_FAILED width=' + width);
    }
    await js(win, 'document.documentElement.scrollTop=0; window.scrollTo(0,0); true');
    await waitPaint(win);
}

async function applyState(win, state) {
    if (state === 'default') return;
    if (state === 'character_lock_empty' || state === 'character_lock_portrait') {
        await js(win, `(function(){
          var ai=document.querySelector('#visual-source-cards .visual-source-btn[data-source="ai_images"]');
          if(ai && !ai.classList.contains('active')) ai.click();
          return true;
        })()`);
        await sleep(350);
        await js(win, `(function(){
          var c=document.getElementById('character-lock');
          if(c && !c.checked){ c.checked=true; c.dispatchEvent(new Event('change',{bubbles:true})); }
          var t=document.getElementById('character-lock-prompt');
          if(t){ t.value=${JSON.stringify(SAMPLE_PROMPT)}; t.dispatchEvent(new Event('input',{bubbles:true})); }
          return true;
        })()`);
        await sleep(200);
        if (state === 'character_lock_portrait') {
            await js(win, `(function(){
              var img=document.getElementById('character-lock-preview-img');
              if(img){ img.src='data:image/png;base64,${PORTRAIT_B64}'; img.hidden=false; }
              var n=document.getElementById('character-lock-file-name'); if(n) n.textContent='portrait-ava.png';
              return true;
            })()`);
            await waitPaint(win);
        }
    }
    if (state === 'more_open') {
        await js(win, `(function(){var d=document.getElementById('wz-step3-more'); if(d) d.open=true; return true;})()`);
    }
    if (state === 'motion_focus') await forcePseudo(win, '#anim-picker .mfx-card[data-val="zoom_in"]', 'focus-visible');
}

async function measure(win) {
    return js(win, `(function(){
      function px(sel, prop){ var e=document.querySelector(sel); if(!e) return null; return getComputedStyle(e)[prop]; }
      function box(sel){ var e=document.querySelector(sel); if(!e) return null; var r=e.getBoundingClientRect(); return {w:Math.round(r.width),h:Math.round(r.height)}; }
      var pane=document.getElementById('wizard-step-3');
      return {
        viewport: {w: window.innerWidth, h: window.innerHeight},
        doc: {scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth, scrollHeight: document.documentElement.scrollHeight},
        pane: pane ? {scrollWidth: pane.scrollWidth, clientWidth: pane.clientWidth, scrollHeight: pane.scrollHeight} : null,
        title: {size: px('#wizard-step-3 .studio-card-title','fontSize'), weight: px('#wizard-step-3 .studio-card-title','fontWeight')},
        groupTitle: {size: px('#wizard-step-3 .wz-group-title','fontSize')},
        sourceDesc: {size: px('#wizard-step-3 .vsb-desc','fontSize')},
        note: {size: px('#wizard-step-3 .wz-note','fontSize')},
        motion: {size: px('#anim-picker .mfx-card','fontSize'), box: box('#anim-picker .mfx-card'), count: document.querySelectorAll('#anim-picker .mfx-card').length, selected: document.querySelectorAll('#anim-picker .mfx-card.is-selected').length},
        motionNote: (document.getElementById('motion-selection-note')||{}).textContent || '',
        locks: {switchBox: box('#wizard-step-3 .wz-lock-switch'), promptBox: box('#character-lock-prompt'), previewBox: box('#character-lock-preview')},
        sourceBox: box('#visual-source-cards .visual-source-btn'),
        summaryBox: box('.wz-panel')
      };
    })()`);
}

async function shot(win, name) {
    await waitPaint(win);
    const viewportHeight = evidence.viewportHeight;
    const scrollHeight = Number(await js(win, 'document.documentElement.scrollHeight')) || viewportHeight;
    const captureHeight = Math.min(4400, Math.max(viewportHeight, scrollHeight));
    const grew = captureHeight > viewportHeight;
    if (grew) {
        win.setContentSize(evidence.viewportWidth, captureHeight);
        await waitFor(win, `Math.abs(window.innerHeight - ${captureHeight}) <= 1`, 40);
        await waitPaint(win);
    }
    const file = path.join(SHOT_DIR, name + '.png');
    let png = null, last = null;
    for (let i = 0; i < 5; i++) {
        try {
            const image = await win.webContents.capturePage({ x: 0, y: 0, width: evidence.viewportWidth, height: captureHeight });
            const candidate = image.toPNG();
            last = candidate;
            console.log('CAPTURE_TRY ' + name + ' attempt=' + i + ' bytes=' + (candidate ? candidate.length : 0) +
                ' size=' + (image.getSize ? JSON.stringify(image.getSize()) : '?'));
            if (candidate && candidate.length > 1000) { png = candidate; break; }
        } catch (e) { console.log('CAPTURE_RETRY ' + name + ' ' + String(e).slice(0, 120)); }
        await sleep(200);
        await waitPaint(win);
    }
    if (!png) {
        if (last) fs.writeFileSync(file + '.debug.png', last);
        const state = await js(win, `({bodyText:(document.body.innerText||'').length, url:location.href, size:[innerWidth,innerHeight], step3:!!document.getElementById('wizard-step-3'), active:!!document.querySelector('#wizard-step-3.active')})`);
        throw new Error('empty capture: ' + name + ' state=' + JSON.stringify(state));
    }
    fs.writeFileSync(file, png);
    console.log('SHOT ' + file + ' ' + evidence.viewportWidth + 'x' + captureHeight);
    if (grew) {
        win.setContentSize(evidence.viewportWidth, viewportHeight);
        await waitFor(win, `Math.abs(window.innerHeight - ${viewportHeight}) <= 1`, 40);
    }
}

async function main() {
    const win = new BrowserWindow({
        width: 1440, height: 1000, show: true, skipTaskbar: true,
        webPreferences: { preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true }
    });
    win.webContents.on('console-message', (e, level, msg) => {
        if (level === 3) consoleErrors.push(String(msg).slice(0, 300));
    });
    for (const vp of VIEWPORTS) {
        for (const state of ['default', 'character_lock_empty', 'character_lock_portrait', 'motion_focus', 'more_open']) {
            evidence.viewportWidth = vp.width;
            evidence.viewportHeight = vp.height;
            await openStep3(win, vp.width, vp.height);
            await applyState(win, state);
            const name = `step3_${state}_${vp.tag}`;
            const metrics = await measure(win);
            evidence.states.push({ name, viewport: vp.tag, state, metrics });
            if (state === 'motion_focus') await win.setContentSize(vp.width, vp.height);
            await shot(win, name);
            if (state === 'motion_focus') await forcePseudo(win, '#anim-picker .mfx-card[data-val="zoom_in"]', null);
        }
    }
    fs.writeFileSync(path.join(SHOT_DIR, 'evidence.json'), JSON.stringify(evidence, null, 2));
    console.log('EVIDENCE ' + path.join(SHOT_DIR, 'evidence.json') + ' states=' + evidence.states.length + ' consoleErrors=' + consoleErrors.length);
    win.close();
    app.quit();
}

app.whenReady().then(main).catch((e) => { console.error('HARNESS_FAIL ' + (e && e.stack || e)); app.exit(1); });
