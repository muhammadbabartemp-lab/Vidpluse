'use strict';
/**
 * ROUND 24 — network-only visual sources: real-Electron before/after captures.
 *
 * Screens: Create Video > Visuals & Motion, Settings > Visual sources,
 *          Autopilot Control Room > Analyze > Advanced setup.
 * Viewports: 1440x1000, 768x1024, 375x812.
 *
 * Run with ELECTRON_RUN_AS_NODE unset:
 *   VP_UI_PHASE=before env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-round24-media-sources.js
 *   VP_UI_PHASE=after  env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-round24-media-sources.js
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r24-'));
const SETTINGS = path.join(TMP, 'settings');
fs.mkdirSync(SETTINGS, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setPath('userData', path.join(TMP, 'userdata'));

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);
const engine = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'));
engine.setEmitter(() => {});

const PHASE = process.env.VP_UI_PHASE === 'after' ? 'after' : 'before';
const OUT = path.join(ROOT, 'screenshots', PHASE, 'round24-media');
fs.mkdirSync(OUT, { recursive: true });

const stubs = {
    'get-license': async () => null,
    'get-auth': async () => null,
    'save-auth': async () => true,
    'clear-auth': async () => true,
    'save-license': async () => true,
    'clear-license': async () => true,
    'get-device-id': async () => 'qa-r24-device',
    'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}),
    'local-offline-session': async () => mk.offlineSession('qa-r24-device'),
    'ota-status': async () => ({}),
    'ota-check': async () => ({}),
    'ota-restart': async () => ({}),
    'get-install-info': async () => ({}),
    'get-app-version': async () => '1.1.54',
    'get-config': async () => ({}),
    'set-config': async () => ({}),
    'get-system-info': async () => ({}),
    'avatars-list': async () => ({ ok: true, avatars: [] }),
    'avatar-local': async () => ({ ok: false, message: 'No avatar fixture in QA' }),
    'avatar-probe': async () => ({ error: 'No avatar fixture in QA' }),
    'select-video-file': async () => null,
    'visual-provider-prefs-get': async () => ({ ok: true,
        bing: true, google: true, web: { bing: true, google: true },
        stock_images: { gvids: true, commons: true, nasa: true },
        stock_videos: { gvids: true, commons: true, archive: true } }),
    'visual-provider-prefs-save': async (event, payload) => Object.assign({ ok: true }, payload || {}),
    'character-lock-image-get': async () => ({ ok: true, path: '' }),
    'character-lock-image-save': async () => ({ ok: true, path: '' }),
    'character-lock-image-clear': async () => ({ ok: true }),
    'video-settings-get': async () => ({ ok: true, settings: { resolution: '1080p', fps: '30', kbps: 6000 } }),
    'video-settings-save': async () => ({ ok: true }),
    'edge-voices': async () => ({}),
    'tiktok-voices': async () => ({}),
    'gvids-voices': async () => ({}),
    // Real built-in styles so the harness proves every IPC style renders an image.
    'image-presets-list': async () => ({ ok: true, presets: [
        ['cinematic', 'Realistic Cinematic', 'realistic.png'], ['anime', 'Anime', 'anime.png'],
        ['3d', '3D Render', '3d.png'], ['watercolor', 'Watercolor', 'watercolor.png'],
        ['dark', 'Dark Cinematic', 'dark-cinematic.png'], ['cosmic', 'Cosmic', 'cosmic.png'],
        ['comic', 'Comic', 'comic.png'], ['vintage', 'Vintage Film', 'vintage-film.png'],
        ['cyberpunk', 'Cyberpunk Neon', 'cyberpunk-neon.png'], ['digitalart', 'Digital Art', 'digital-art.png'],
        ['flat', 'Minimal Flat', 'minimal-flat.png']
    ].map(([id, name, file]) => ({ id, name, instruction: name + ' look',
        own: false, thumbnail_path: 'assets/img/styles/' + file })) }),
    'caption-style-previews': async () => [],
    'caption-style': async () => null,
    'niches-list': async () => [],
    'media-search': async () => ({ success: true, items: [], providers: [] }),
    'stock-media-search': async () => ({ success: true, items: [], providers: [] }),
    'jobs-list': async () => [],
    'youtube-status': async () => ({ ok: true, destinations: [] }),
    'youtube-queue': async () => ({ ok: true, items: [] }),
    'autopilot-state': async () => ({ ok: true, state: engine.getState() }),
    'autopilot-action': async (event, action, payload) => engine.dispatch(action, payload || {}),
    'flow-status': async () => ({ connected: false }),
    'flow-accounts-list': async () => ({ accounts: [] }),
    'antigravity-status': async () => ({ online: false, accounts: [], models: [] }),
    'antigravity-accounts': async () => ({ accounts: [] }),
    'tiktok-accounts-list': async () => ({ accounts: [] }),
    'gvids-accounts-list': async () => ({ accounts: [] }),
    'ytc-accounts-get': async () => ({ ok: true, accounts: [] }),
    'open-external': async () => true
};
Object.entries(stubs).forEach(([channel, fn]) => {
    if (!ipcMain.listenerCount(channel)) ipcMain.handle(channel, fn);
});

// The engine is required before any fixture is written, so its initial
// getState() would be an empty snapshot. Seed a saved channel WITH research,
// transcripts and ideas, then re-register the state-dependent IPC stubs so
// the renderer sees one consistent state across Analyze, saved channels and
// the advanced setup screens. dispatch() is async, so this runs in whenReady.
async function seedState() {
    const added = await engine.dispatch('variety-add', {
        source: 'https://www.youtube.com/@QaRound24Channel', testMode: true
    });
    const channel = added && Array.isArray(added.channels) ? added.channels[0] : null;
    if (!channel) { console.log('SEED_FAILED'); return null; }
    await engine.dispatch('channels-research', { id: channel.id });
    await engine.dispatch('ideas-generate', { id: channel.id, count: 4 });
    console.log('SEEDED_CHANNEL ' + channel.id);
    return channel;
}
function refreshStateStubs() {
    // Remove first: ipcMain.handle() throws when a channel already has a handler.
    for (const channel of ['autopilot-state', 'autopilot-action']) {
        try { ipcMain.removeHandler(channel); } catch (e) { /* no prior handler */ }
        ipcMain.handle(channel, stubs[channel]);
    }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function js(win, code) { return win.webContents.executeJavaScript(code, true); }
async function waitFor(win, expr, tries = 100) {
    for (let i = 0; i < tries; i++) {
        try { if (await js(win, expr)) return true; } catch (_) {}
        await sleep(100);
    }
    return false;
}
async function waitPaint(win) {
    try {
        await js(win, `window.__qaPainted=false;requestAnimationFrame(()=>requestAnimationFrame(()=>{window.__qaPainted=true}));true`);
        if (await waitFor(win, `window.__qaPainted===true`, 20)) return;
    } catch (_) {}
    await sleep(150);
}
async function resize(win, width, height) {
    win.setContentSize(width, height);
    await waitFor(win, `Math.abs(window.innerWidth - ${width}) <= 1`, 30);
    await waitPaint(win);
}
let lastHash = '';
async function shot(win, name, width, height) {
    await waitPaint(win);
    const scrollHeight = Number(await js(win, 'document.documentElement.scrollHeight')) || height;
    const captureHeight = Math.min(4200, Math.max(height, scrollHeight));
    const grew = captureHeight > height;
    if (grew) {
        win.setContentSize(width, captureHeight);
        await waitFor(win, `Math.abs(window.innerHeight - ${captureHeight}) <= 1`, 30);
        await waitPaint(win);
    }
    const file = path.join(OUT, name + '.png');
    let png = null, hash = '';
    for (let i = 0; i < 8; i++) {
        try {
            await js(win, `document.body.dataset.qaShot=${JSON.stringify(name + '-' + Date.now() + '-' + i)};true`);
            await waitPaint(win);
            const image = await win.webContents.capturePage({ x: 0, y: 0, width, height: captureHeight });
            const candidate = image.toPNG();
            if (candidate && candidate.length > 1000) {
                hash = crypto.createHash('sha256').update(candidate).digest('hex');
                png = candidate;
                if (hash !== lastHash) break;
            }
        } catch (e) { console.log('CAPTURE_RETRY ' + name + ' ' + String(e).slice(0, 120)); }
        await sleep(200);
        await waitPaint(win);
    }
    if (!png) throw new Error('empty PNG for ' + name);
    if (hash === lastHash) console.log('STALE_FRAME ' + name);
    lastHash = hash;
    fs.writeFileSync(file, png);
    console.log('SHOT ' + file + ' bytes=' + png.length + ' ' + width + 'x' + captureHeight);
    if (grew) {
        win.setContentSize(width, height);
        await waitFor(win, `Math.abs(window.innerHeight - ${height}) <= 1`, 30);
    }
    return file;
}
async function loadView(win, view, other, readyExpr) {
    await js(win, `window.showView(${JSON.stringify(view)});true`);
    await waitFor(win, readyExpr);
    await js(win, `(function(){
      var t=document.getElementById('view-${view}'), o=document.getElementById('view-${other}');
      if(t) t.style.display='block'; if(o) o.style.display='none';
      window.scrollTo(0,0); return true;
    })()`);
}
async function goStep3(win) {
    await loadView(win, 'generate', 'settings', `!!window.Dashboard && window.Dashboard._initialized === true && !!document.getElementById('wizard-step-3')`);
    await js(win, `(function(){
      var f=document.getElementById('first-run-card'); if(f) f.style.display='none';
      if(window.Dashboard) window.Dashboard.setScriptMode('script');
      var t=document.querySelector('.wizard-step-item[data-step-target="3"]'); if(t)t.click();
      window.scrollTo(0,0); return true;
    })()`);
    await sleep(350);
}
async function goSettings(win) {
    await loadView(win, 'settings', 'generate', `!!document.getElementById('view-settings')`);
    await sleep(250);
}
async function goAutopilot(win) {
    await loadView(win, 'autopilot', 'settings', `!!document.getElementById('ap2-body-home') && !!window.AP2 && !!window.AP2.home`);
    await js(win, `(function(){
      var r=document.getElementById('ap2-root'); if(r) r.classList.remove('show-legacy');
      var b=document.getElementById('ap2-back-home'); if(b) b.click();
      var d=document.querySelector('.ah-advanced'); if(d) d.open=true;
      window.scrollTo(0,0); return true;
    })()`);
    await sleep(200);
}

const evidence = { phase: PHASE, files: [], checks: [] };
function check(label, pass, detail) {
    const ok = !!pass;
    evidence.checks.push({ label, ok, detail: detail || null });
    console.log((ok ? 'CHECK_OK ' : 'CHECK_FAIL ') + label + (detail ? ' ' + JSON.stringify(detail) : ''));
}

app.whenReady().then(async () => {
    await seedState();
    refreshStateStubs();
    const win = new BrowserWindow({
        width: 1440, height: 1000, show: true, skipTaskbar: true,
        webPreferences: { preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true }
    });
    win.webContents.on('console-message', (e, level, msg) => {
        if (level === 3) console.log('CONSOLE_ERROR ' + String(msg).slice(0, 240));
    });
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'autopilot' });
    if (!await waitFor(win, `!!window.ShotTemplateUI && !!window.lucide && !!window.Dashboard`, 140)) console.log('BOOT_WAIT_FAILED');
    await js(win, `(function(){var s=document.createElement('style');s.id='qa-static';s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;opacity:1!important;visibility:visible!important;scroll-behavior:auto!important}';document.head.appendChild(s);window.confirm=function(){return true};return true;})()`);

    const state = {};
    for (const [label, width, height] of [['desktop', 1440, 1000], ['tablet', 768, 1024], ['mobile', 375, 812]]) {
        await resize(win, width, height);

        await goStep3(win);
        state.sources = await js(win, `({
          cards: document.querySelectorAll('#visual-source-cards .visual-source-btn').length,
          toggle: !!document.getElementById('web-source-providers'),
          stockPanel: !!document.getElementById('stock-source-providers'),
          videoPanel: !!document.getElementById('video-source-providers'),
          note: (document.getElementById('visual-source-note')||{}).textContent || '',
          pacing: (document.getElementById('long-form-badge')||{}).textContent || '',
          pacingOn: !!document.getElementById('long-form-pacing-enabled')?.checked,
          styleTiles: document.querySelectorAll('#ai-style-grid .ai-style-card').length,
          styleImages: document.querySelectorAll('#ai-style-grid .ai-style-card img.asc-img').length,
          styleLock: !!document.getElementById('visual-style-lock'),
          characterLock: !!document.getElementById('character-lock')
        })`);
        evidence.files.push(await shot(win, 'create-visual-sources_' + label, width, height));

        // Provider states exist only after the ROUND 24 UI lands; the before
        // pass simply has no switches to exercise.
        const hasProviderSwitches = await js(win, `!!document.getElementById('web-provider-bing')`);
        if (hasProviderSwitches) {
        // Both providers on: the user can run Bing and Google Images in parallel.
        await js(win, `(function(){
          var b=document.getElementById('web-provider-bing'),g=document.getElementById('web-provider-google');
          if(b){b.checked=true;b.dispatchEvent(new Event('change',{bubbles:true}));}
          if(g){g.checked=true;g.dispatchEvent(new Event('change',{bubbles:true}));}
          return true;
        })()`);
        await sleep(180);
        const bothOn = await js(win, `({
          bing:!!document.getElementById('web-provider-bing').checked,
          google:!!document.getElementById('web-provider-google').checked,
          status:(document.getElementById('web-provider-status')||{}).textContent||''
        })`);
        if (PHASE === 'after') check('provider-both-on/' + label, bothOn.bing && bothOn.google && /both/i.test(bothOn.status), bothOn);
        evidence.files.push(await shot(win, 'create-providers-both-on_' + label, width, height));

        // Both off: explicit warning, never a silent empty result.
        await js(win, `(function(){
          var b=document.getElementById('web-provider-bing'),g=document.getElementById('web-provider-google');
          if(b){b.checked=false;b.dispatchEvent(new Event('change',{bubbles:true}));}
          if(g){g.checked=false;g.dispatchEvent(new Event('change',{bubbles:true}));}
          return true;
        })()`);
        await sleep(180);
        const bothOff = await js(win, `({
          bing:!!document.getElementById('web-provider-bing').checked,
          google:!!document.getElementById('web-provider-google').checked,
          status:(document.getElementById('web-provider-status')||{}).textContent||''
        })`);
        if (PHASE === 'after') check('provider-both-off/' + label, !bothOff.bing && !bothOff.google && /No web image provider/i.test(bothOff.status), bothOff);
        evidence.files.push(await shot(win, 'create-providers-both-off_' + label, width, height));

        await js(win, `(function(){
          var b=document.getElementById('web-provider-bing'),g=document.getElementById('web-provider-google');
          if(b){b.checked=true;b.dispatchEvent(new Event('change',{bubbles:true}));}
          if(g){g.checked=false;g.dispatchEvent(new Event('change',{bubbles:true}));}
          return true;
        })()`);
        await sleep(120);
        }

        // ROUND 26: each selected source reveals its own short provider row.
        const nested = await js(win, `(function(){
          function click(s){var b=document.querySelector('#visual-source-cards .visual-source-btn[data-source="'+s+'"]');if(b&&!b.classList.contains('active'))b.click();}
          function shown(id){var e=document.getElementById(id);return !!e&&!e.hidden;}
          click('web'); var web=shown('web-source-providers');
          click('stock_images'); var stock=shown('stock-source-providers');
          click('videos'); var video=shown('video-source-providers');
          click('web');
          var chip=document.querySelector('.wz-provider-chip');
          return {web:web,stock:stock,video:video,
            chipHeight:chip?Math.round(chip.getBoundingClientRect().height):0};
        })()`);
        if (PHASE === 'after') check('nested-provider-panels/' + label,
            nested.web && nested.stock && nested.video && nested.chipHeight >= 44, nested);
        evidence.files.push(await shot(win, 'create-nested-providers_' + label, width, height));

        // ROUND 26: every style has a real preview image, and both locks exist.
        const locks = await js(win, `(function(){
          var b=document.querySelector('#visual-source-cards .visual-source-btn[data-source="ai_images"]');
          if(b&&!b.classList.contains('active'))b.click();
          var c=document.getElementById('character-lock');
          if(c){c.checked=true;c.dispatchEvent(new Event('change',{bubbles:true}));}
          return {
            styleTiles: document.querySelectorAll('#ai-style-grid .ai-style-card').length,
            styleImages: document.querySelectorAll('#ai-style-grid .ai-style-card img.asc-img').length,
            fieldsVisible: !(document.getElementById('character-lock-fields')||{}).hidden,
            lockHeight: (function(){var e=document.querySelector('.wz-lock-switch');return e?Math.round(e.getBoundingClientRect().height):0;})()
          };
        })()`);
        if (PHASE === 'after') check('style-previews-and-locks/' + label,
            locks.styleTiles >= 8 && locks.styleImages >= 8 && locks.fieldsVisible && locks.lockHeight >= 44, locks);
        evidence.files.push(await shot(win, 'create-style-locks_' + label, width, height));

        await goSettings(win);
        state.settings = await js(win, `({
          keysCard: !!document.getElementById('stock-keys-pexels'),
          sourcesCard: document.body.textContent.indexOf('Visual sources') >= 0
        })`);
        evidence.files.push(await shot(win, 'settings-visual-sources_' + label, width, height));

        await goAutopilot(win);
        state.autopilot = await js(win, `({
          legacyMode: !!document.querySelector('[data-ap2-action="home-visual"]') ||
            !!document.querySelector('#ap2-var-visual') ||
            ['inherit','flow','vids','perchance','youtube_clips'].some(function(v){
              return !!document.querySelector('option[value="' + v + '"]');
            }),
          boxes: document.querySelectorAll('[data-ap2-visual-source]').length
        })`);
        evidence.files.push(await shot(win, 'autopilot-visual_' + label, width, height));
    }
    evidence.state = state;
    console.log('UI_STATE ' + JSON.stringify(state));

    if (PHASE === 'after') {
        for (const [label, width, height] of [['desktop', 1440, 1000], ['tablet', 768, 1024], ['mobile', 375, 812]]) {
            check('no-key-fields/' + label, !state.settings.keysCard, state.settings);
            check('provider-toggle/' + label, state.sources.toggle && state.sources.stockPanel && state.sources.videoPanel, state.sources);
            check('compact-pacing-default-on/' + label, /4 visuals per/.test(state.sources.pacing) && state.sources.pacingOn, state.sources);
            check('all-style-previews/' + label, state.sources.styleTiles === 12 && state.sources.styleImages === 11, state.sources);
            check('style-locks-present/' + label, state.sources.styleLock && state.sources.characterLock, state.sources);
            check('autopilot-five-sources/' + label, state.autopilot.boxes === 5 && !state.autopilot.legacyMode, state.autopilot);

            const pacingOff = await js(win, `(function(){var b=document.getElementById('long-form-badge'),t=document.getElementById('long-form-pacing-enabled');if(!b||!t)return {ok:false};b.click();return {ok:true,on:t.checked,text:b.textContent,pressed:b.getAttribute('aria-pressed')};})()`);
            check('pacing-badge-click-off/' + label, pacingOff.ok && pacingOff.on === false && /off/.test(pacingOff.text) && pacingOff.pressed === 'false', pacingOff);
            evidence.files.push(await shot(win, 'create-pacing-off_' + label, width, height));
            const pacingOn = await js(win, `(function(){var b=document.getElementById('long-form-badge'),t=document.getElementById('long-form-pacing-enabled');if(!b||!t)return {ok:false};b.click();return {ok:true,on:t.checked,text:b.textContent,pressed:b.getAttribute('aria-pressed')};})()`);
            check('pacing-badge-click-on/' + label, pacingOn.ok && pacingOn.on === true && !/off/.test(pacingOn.text) && pacingOn.pressed === 'true', pacingOn);
        }
    }

    const evidenceFile = path.join(OUT, 'round24-media-' + PHASE + '-evidence.json');
    fs.writeFileSync(evidenceFile, JSON.stringify(evidence, null, 2));
    const failures = evidence.checks.filter(c => !c.ok).map(c => c.label);
    console.log('SUMMARY ' + PHASE + ' checks=' + evidence.checks.length + ' failures=' + failures.length + ' files=' + evidence.files.length);
    if (failures.length) console.log('VERIFY_FAIL ' + JSON.stringify(failures));
    else console.log('VERIFY_PASS round24 media screenshots');
    console.log('EVIDENCE ' + evidenceFile);
    app.exit(failures.length ? 1 : 0);
}).catch((e) => {
    console.error(e && e.stack ? e.stack : String(e));
    app.exit(1);
});
