'use strict';
/**
 * Real-Electron before/after captures for ROUND 23 wiring:
 *   - Autopilot Analyze advanced setup (visual sources)
 *   - Autopilot Saved channels > View channel (channel defaults + template library)
 *   - Create Video > Visuals & Motion (pacing, shot templates, presenter avatar)
 *   - same step with a >25-minute script, plus the More options avatar panel
 *
 * Launch (ELECTRON_RUN_AS_NODE must be unset):
 *   VP_UI_PHASE=before env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-round23-wiring.js
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r23-'));
const SETTINGS = path.join(TMP, 'settings');
fs.mkdirSync(SETTINGS, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setPath('userData', path.join(TMP, 'userdata'));

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);
const engine = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'));
engine.setEmitter(() => {});
try {
    engine.dispatch('variety-add', {
        source: 'https://www.youtube.com/@QARound23Channel',
        transcriptLimit: 2, videosToStudy: 10, testMode: true
    });
} catch (e) { console.log('FIXTURE_NOTE ' + String(e).slice(0, 160)); }

const PHASE = process.env.VP_UI_PHASE === 'after' ? 'after' : 'before';
const OUT = path.join(ROOT, 'screenshots', PHASE, 'round23');
fs.mkdirSync(OUT, { recursive: true });

const stubs = {
    'get-license': async () => null,
    'get-auth': async () => null,
    'save-auth': async () => true,
    'clear-auth': async () => true,
    'save-license': async () => true,
    'clear-license': async () => true,
    'get-device-id': async () => 'qa-r23-device',
    'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}),
    'local-offline-session': async () => mk.offlineSession('qa-r23-device'),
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
    'stock-media-keys-get': async () => ({ ok: true, pexels: false, pixabay: false }),
    'stock-media-keys-save': async () => ({ ok: true }),
    'visual-provider-prefs-get': async () => ({ ok: true, bing: true, google: false }),
    'visual-provider-prefs-save': async () => ({ ok: true, bing: true, google: false }),
    'video-settings-get': async () => ({ ok: true, settings: { resolution: '1080p', fps: '30', kbps: 6000 } }),
    'video-settings-save': async () => ({ ok: true }),
    'edge-voices': async () => ({}),
    'tiktok-voices': async () => ({}),
    'gvids-voices': async () => ({}),
    'image-presets-list': async () => ({ ok: true, presets: [] }),
    'character-lock-image-save': async () => ({ ok: true, path: 'qa-portrait.png' }),
    'character-lock-image-get': async () => ({ ok: true, path: '' }),
    'character-lock-image-clear': async () => ({ ok: true }),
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
    'tiktok-accounts-list': async () => ({ accounts: [] }),
    'gvids-accounts-list': async () => ({ accounts: [] }),
    'ytc-accounts-get': async () => ({ ok: true, accounts: [] }),
    'open-external': async () => true
};
Object.entries(stubs).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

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
async function goDetail(win) {
    await loadView(win, 'autopilot', 'generate', `!!document.getElementById('ap2-body-home') && !!window.AP2 && !!window.AP2.home`);
    for (let i = 0; i < 25; i++) {
        await js(win, `(function(){
          var r=document.getElementById('ap2-root'); if(r) r.classList.remove('show-legacy');
          var b=document.getElementById('ap2-back-home'); if(b) b.click();
          var t=document.querySelector('[data-ap2-action="home-tab"][data-key="saved"]'); if(t)t.click();
          var v=document.querySelector('[data-ap2-action="home-view"]'); if(v)v.click();
          window.scrollTo(0,0); return true;
        })()`);
        await sleep(140);
        if (await js(win, `!!document.querySelector('.ah-detail .ah-gallery')`)) break;
    }
}
async function goStep3(win) {
    await loadView(win, 'generate', 'autopilot', `!!window.Dashboard && window.Dashboard._initialized === true && !!document.getElementById('wizard-step-3')`);
    await js(win, `(function(){
      var f=document.getElementById('first-run-card'); if(f) f.style.display='none';
      if(window.Dashboard) window.Dashboard.setScriptMode('script');
      var t=document.querySelector('.wizard-step-item[data-step-target="3"]'); if(t)t.click();
      window.scrollTo(0,0); return true;
    })()`);
    await sleep(350);
}

const evidence = { phase: PHASE, files: [], checks: [] };
function check(label, pass, detail) {
    const ok = !!pass;
    evidence.checks.push({ label, ok, detail: detail || null });
    console.log((ok ? 'CHECK_OK ' : 'CHECK_FAIL ') + label + (detail ? ' ' + JSON.stringify(detail) : ''));
}

app.whenReady().then(async () => {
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

    for (const [label, width, height] of [['desktop', 1440, 1000], ['tablet', 768, 1024], ['mobile', 375, 812]]) {
        await resize(win, width, height);
        await loadView(win, 'autopilot', 'generate', `!!document.getElementById('ap2-body-home') && !!window.AP2 && !!window.AP2.home`);
        await js(win, `(function(){
          var r=document.getElementById('ap2-root'); if(r)r.classList.remove('show-legacy');
          var b=document.getElementById('ap2-back-home'); if(b)b.click();
          var back=document.querySelector('.ah-detail-back [data-ap2-action="home-tab"]'); if(back)back.click();
          var analyze=document.querySelector('[data-ap2-action="home-tab"][data-key="analyze"]'); if(analyze)analyze.click();
          var d=document.querySelector('.ah-advanced'); if(d)d.open=true;
          window.scrollTo(0,0); return true;
        })()`);
        await sleep(180);
        // The old <select id="ap2-home-visual"> contract is gone: the Analyze
        // form now renders five multi-select checkboxes inside the group.
        const visual = await js(win, `(function(){
          var group=document.getElementById('ap2-home-visual');
          var boxes=document.querySelectorAll('#ap2-home-visual [data-ap2-visual-source]');
          var sources=[]; for(var i=0;i<boxes.length;i++) sources.push(boxes[i].getAttribute('data-ap2-visual-source'));
          return {group:!!group, checkboxes:boxes.length, sources:sources};
        })()`);
        const expected = ['web', 'stock_images', 'videos', 'ai_images', 'ai_videos'];
        check('visual-source-state/' + label, visual.group === true && visual.checkboxes === 5 &&
            expected.every((s) => visual.sources.indexOf(s) >= 0), visual);
        evidence.files.push(await shot(win, 'analyze-visual_' + width, width, height));

        await goDetail(win);
        const detail = await js(win, `(function(){return {gallery:!!document.querySelector('.ah-detail .ah-gallery'), avatar:document.body.textContent.indexOf('Presenter avatar')>=0 || document.body.textContent.indexOf('Avatar clip')>=0};})()`);
        check('channel-detail/' + label, detail.gallery, detail);
        evidence.files.push(await shot(win, 'channel-detail_' + width, width, height));

        await goStep3(win);
        await js(win, `(function(){var s=document.querySelector('#wz-step3-more summary');if(s && !document.getElementById('wz-step3-more').open)s.click();window.scrollTo(0,0);return true;})()`);
        await sleep(180);
        evidence.files.push(await shot(win, 'step3-avatar_' + width, width, height));

        await js(win, `(function(){
          var s=document.getElementById('script-input');
          if(s){var sentence='The room fills with quiet light as the team checks the map and writes one clear sentence. ';var text='';for(var i=0;i<1900;i++)text+=sentence;s.value=text;s.dispatchEvent(new Event('input',{bubbles:true}));}
          var len=document.getElementById('length-select');if(len){len.value='30';len.dispatchEvent(new Event('change',{bubbles:true}));}
          var d=document.getElementById('wz-step3-more');if(d)d.open=false;
          window.scrollTo(0,0);return true;
        })()`);
        await sleep(350);
        // ROUND 28: the compact badge is clickable and toggles the hidden checkbox.
        const pacing = await js(win, `(function(){var long=document.getElementById('long-form-pacing-enabled');var badge=document.getElementById('long-form-badge');return {option:!!long, on:!!(long&&long.checked), tag:(badge||{}).tagName||'', pressed:(badge&&badge.getAttribute('aria-pressed'))||'', badge:(badge||{}).textContent||''};})()`);
        check('long-form-option/' + label, pacing.option && pacing.on && pacing.tag === 'BUTTON' && pacing.pressed === 'true' && /4 visuals per/.test(pacing.badge), pacing);
        const toggled = await js(win, `(function(){var b=document.getElementById('long-form-badge'),t=document.getElementById('long-form-pacing-enabled');if(!b||!t)return {ok:false};b.click();var off={on:t.checked,text:b.textContent,pressed:b.getAttribute('aria-pressed')};b.click();var on={on:t.checked,text:b.textContent,pressed:b.getAttribute('aria-pressed')};return {ok:true,off:off,on:on};})()`);
        check('long-form-badge-click/' + label, toggled.ok && toggled.off.on === false && /off/.test(toggled.off.text) &&
            toggled.off.pressed === 'false' && toggled.on.on === true && toggled.on.pressed === 'true', toggled);
        evidence.files.push(await shot(win, 'step3-long_' + width, width, height));
    }

    const evidenceFile = path.join(OUT, 'round23-' + PHASE + '-evidence.json');
    fs.writeFileSync(evidenceFile, JSON.stringify(evidence, null, 2));
    const failures = evidence.checks.filter(c => !c.ok).map(c => c.label);
    console.log('SUMMARY ' + PHASE + ' checks=' + evidence.checks.length + ' failures=' + failures.length + ' files=' + evidence.files.length);
    if (failures.length) console.log('VERIFY_FAIL ' + JSON.stringify(failures));
    else console.log('VERIFY_PASS round23 wiring screenshots');
    console.log('EVIDENCE ' + evidenceFile);
    app.exit(failures.length ? 1 : 0);
}).catch((e) => {
    console.error(e && e.stack ? e.stack : String(e));
    app.exit(1);
});
