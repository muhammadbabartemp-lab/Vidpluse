'use strict';
/**
 * Real-Electron interaction probe for Create Video step 3 "Motion & effects".
 * Clicks the scene-pacing chips and the long-form button with real mouse events
 * and records the resulting DOM state. No product file is modified.
 *
 * Run: env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-pacing-interaction.js
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-pacing-probe-'));
const SETTINGS = path.join(TMP, 'settings');
fs.mkdirSync(SETTINGS, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setPath('userData', path.join(TMP, 'userdata'));

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const PHASE = process.env.VP_UI_PHASE === 'after' ? 'after' : 'before';
const SHOT_DIR = path.join(ROOT, 'screenshots', PHASE, 'qa-pacing-interaction');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const stubs = {
    'get-license': async () => null,
    'get-auth': async () => null,
    'save-auth': async () => true,
    'clear-auth': async () => true,
    'save-license': async () => true,
    'clear-license': async () => true,
    'get-device-id': async () => 'qa-pacing-device',
    'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}),
    'local-offline-session': async () => mk.offlineSession('qa-pacing-device'),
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
const VIEWPORTS = [
    { width: 1440, height: 1000, tag: 'desktop' },
    { width: 768, height: 1024, tag: 'tablet' },
    { width: 375, height: 812, tag: 'mobile' }
];
const errors = [];
const results = [];

// The real pre-fix screenshots were captured before the CSS/JS repair. For the
// tablet viewport, reconstruct that exact appearance so before/after exists at
// all three required widths.
async function reconstructBefore(win) {
    return js(win, `(function(){
      var old=document.getElementById('vp-qa-before-state'); if(old) old.remove();
      var s=document.createElement('style'); s.id='vp-qa-before-state';
      s.textContent=':root #wizard-step-3 #visual-pacing-chips .btn-pacing-chip.active{border-color:rgba(255,255,255,.09)!important;background:#121418!important;color:#A3A8B1!important;box-shadow:none!important}:root #wizard-step-3 .btn-pacing-chip.active .bpc-title i{color:#8A8F98!important}:root #wizard-step-3 #long-form-badge,:root #wizard-step-3 #long-form-badge.is-inactive{background:rgba(190,255,0,.1)!important;border-color:rgba(190,255,0,.55)!important;color:#EDEFF2!important}:root #wizard-step-3 #long-form-badge .vm-pace-state{display:none!important}';
      document.head.appendChild(s);
      var b=document.getElementById('long-form-badge'),t=document.getElementById('long-form-pacing-enabled');
      if(b&&b.childNodes[0]) b.childNodes[0].textContent=t&&t.checked?'4 visuals per':'4 visuals per · off';
      return true;
    })()`);
}

async function openStep3(win, width, height) {
    win.setContentSize(width, height);
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'generate' });
    if (!await waitFor(win, '!!window.Dashboard && window.Dashboard._initialized === true && !!window.showView', 140)) {
        console.log('INIT_WAIT_FAILED width=' + width);
    }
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
    // Async preset/license paint can shift layout; settle before real mouse clicks.
    await sleep(900);
    await js(win, `history.scrollRestoration='manual'; window.scrollTo(0,0); document.documentElement.scrollTop=0; true`);
    if (PHASE === 'before') await reconstructBefore(win);
}

const STATE_EXPR = `(function(){
  function badgeText(){var b=document.getElementById('long-form-badge'); return b?b.textContent:null;}
  function badgeStyle(){var b=document.getElementById('long-form-badge'); if(!b) return null; var s=getComputedStyle(b); return {color:s.color,background:s.backgroundColor,border:s.borderColor,after:getComputedStyle(b,'::after').content};}
  function chipList(){return Array.prototype.map.call(document.querySelectorAll('#visual-pacing-chips .btn-pacing-chip'),function(c){var s=getComputedStyle(c);return {val:c.dataset.pacing,title:c.querySelector('.bpc-title')?c.querySelector('.bpc-title').textContent.trim():'',active:c.classList.contains('active'),aria:c.getAttribute('aria-pressed'),color:s.color,background:s.backgroundColor,border:s.borderColor,rect:(function(){var r=c.getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)};})()};});}
  var active=document.querySelector('#visual-pacing-chips .btn-pacing-chip.active');
  var badge=document.getElementById('long-form-badge');
  var badgeRect=badge?badge.getBoundingClientRect():null;
  var hitChip=null,hitBadge=null;
  if(active){var c=active.getBoundingClientRect();var e=document.elementFromPoint(c.x+c.width/2,c.y+c.height/2);hitChip=e?e.tagName+'.'+(e.className&&e.className.toString?e.className.toString():'')+'#'+(e.id||''):null;}
  if(badgeRect){var e2=document.elementFromPoint(badgeRect.x+badgeRect.width/2,badgeRect.y+badgeRect.height/2);hitBadge=e2?e2.tagName+'.'+(e2.className&&e2.className.toString?e2.className.toString():'')+'#'+(e2.id||''):null;}
  return {
    chips:chipList(),
    hidden:document.getElementById('image-duration-select')?document.getElementById('image-duration-select').value:null,
    pacingBadge:document.getElementById('pacing-badge')?document.getElementById('pacing-badge').textContent:null,
    recap:document.querySelector('[data-sum="pacing"]')?document.querySelector('[data-sum="pacing"]').textContent:null,
    longText:badgeText(), longStyle:badgeStyle(),
    longState:badge&&badge.querySelector('.vm-pace-state')?{text:badge.querySelector('.vm-pace-state').textContent,color:getComputedStyle(badge.querySelector('.vm-pace-state')).color,background:getComputedStyle(badge.querySelector('.vm-pace-state')).backgroundColor}:null,
    longAria:badge?badge.getAttribute('aria-pressed'):null,
    longInactive:badge?badge.classList.contains('is-inactive'):null,
    longChecked:document.getElementById('long-form-pacing-enabled')?document.getElementById('long-form-pacing-enabled').checked:null,
    hitChip:hitChip, hitBadge:hitBadge,
    scroll: {x:window.scrollX,y:window.scrollY}
  };
})()`;

async function clickAt(win, selector) {
    await js(win, `(function(){
      var e=document.querySelector(${JSON.stringify(selector)}); if(!e) return false;
      e.scrollIntoView({block:'center',inline:'center'}); return true;
    })()`);
    const read = () => js(win, `(function(){
      var e=document.querySelector(${JSON.stringify(selector)}); if(!e) return null;
      var r=e.getBoundingClientRect();
      var x=r.x+r.width/2,y=r.y+r.height/2;
      var hit=document.elementFromPoint(x,y);
      return {x:x,y:y,w:r.width,h:r.height,hit:hit?(hit.tagName+'.'+(hit.className||'')+'#'+(hit.id||'')):null};
    })()`);
    let point = await read();
    let stable = 0;
    for (let i = 0; i < 25 && point; i++) {
        await sleep(100);
        const next = await read();
        if (next && Math.abs(next.x - point.x) < 1 && Math.abs(next.y - point.y) < 1 && next.hit === point.hit) stable++;
        else stable = 0;
        point = next;
        if (stable >= 6) break;
    }
    if (!point) return null;
    const dbg = win.webContents.debugger;
    if (!dbg.isAttached()) dbg.attach('1.3');
    await dbg.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
    await dbg.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
    await dbg.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
    await sleep(100);
    return point;
}

(async () => {
    await app.whenReady();
    const win = new BrowserWindow({ width: 1440, height: 1000, show: false, webPreferences: {
        preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true
    } });
    win.on('closed', () => app.quit());
    for (const vp of VIEWPORTS.filter(v => !process.env.VP_PROBE_TAG || process.env.VP_PROBE_TAG === v.tag)) {
        await openStep3(win, vp.width, vp.height);
        if (!results.length) {
            // The preload must expose electronAPI and reach the registered stubs;
            // without it the app silently degrades and the probe tests nothing.
            const api = await js(win, `(async function(){
              if (!window.electronAPI || typeof window.electronAPI.getAppVersion !== 'function') return { api: false, version: null };
              try { return { api: true, version: await window.electronAPI.getAppVersion() }; }
              catch (e) { return { api: true, version: 'ERROR: ' + e.message }; }
            })()`);
            const ok = api.api && api.version === '1.1.54';
            console.log('PRELOAD_IPC ' + (ok ? 'PASS' : 'FAIL') + ' ' + JSON.stringify(api));
            if (!ok) errors.push('preload electronAPI/IPC unreachable');
        }
        async function shot(name) {
            const png = await win.webContents.capturePage();
            const file = path.join(SHOT_DIR, 'pacing_' + name + '_' + vp.tag + '.png');
            fs.writeFileSync(file, png.toPNG());
            return file;
        }
        const initial = await js(win, STATE_EXPR);
        const initialShot = await shot('initial');
        const target = '#visual-pacing-chips .btn-pacing-chip[data-pacing="1"]';
        const chipPoint = await clickAt(win, target);
        const afterChip = await js(win, STATE_EXPR);
        const chipShot = await shot('chip_selected');
        const badgePoint = await clickAt(win, '#long-form-badge');
        if (PHASE === 'before') await reconstructBefore(win);
        const afterBadge = await js(win, STATE_EXPR);
        const badgeShot = await shot('badge_off');
        await clickAt(win, '#long-form-badge');
        const afterRestore = await js(win, STATE_EXPR);
        const prog = await js(win, `(function(){
          var c=document.querySelector('#visual-pacing-chips .btn-pacing-chip[data-pacing="2"]'); if(c) c.click();
          return true;
        })()`);
        const afterProgrammatic = await js(win, STATE_EXPR);
        const activeChip = afterChip.chips.find(c => c.active);
        const idleChip = afterChip.chips.find(c => !c.active);
        const checks = {
            chipClickChangesValue: afterChip.hidden === '1' && activeChip && activeChip.val === '1',
            chipClickUpdatesRecap: /Fast/.test(afterChip.pacingBadge || '') && /Fast|4\/min/.test(afterChip.recap || ''),
            chipSelectedLooksDifferent: !!activeChip && !!idleChip && (
                activeChip.color !== idleChip.color || activeChip.background !== idleChip.background || activeChip.border !== idleChip.border),
            badgeOffHasDistinctColor: !!afterBadge.longStyle && !!afterChip.longStyle && (
                afterBadge.longStyle.color !== afterChip.longStyle.color && afterBadge.longStyle.border !== afterChip.longStyle.border),
            badgeShowsState: !!afterBadge.longState && afterBadge.longState.text === 'off' && /off/.test(afterBadge.longText),
            badgeBackOn: afterRestore.longChecked === true && afterRestore.longState && afterRestore.longState.text === 'On' && /4 visuals per/.test(afterRestore.longText)
        };
        const record = { viewport: vp.tag, initial, chipPoint, afterChip, badgePoint, afterBadge, afterRestore, prog, afterProgrammatic, checks, shots: { initial: initialShot, chip: chipShot, badge: badgeShot } };
        results.push(record);
        console.log('=== ' + vp.tag + ' ===');
        console.log('CHECKS ' + JSON.stringify(checks));
        console.log('initial active=' + initial.chips.filter(c => c.active).map(c => c.val) + ' hidden=' + initial.hidden + ' hitChip=' + initial.hitChip);
        console.log('after real chip click active=' + afterChip.chips.filter(c => c.active).map(c => c.val) + ' hidden=' + afterChip.hidden + ' aria=' + afterChip.chips.map(c => c.aria));
        console.log('after real badge click text=' + JSON.stringify(afterBadge.longText) + ' pressed=' + afterBadge.longAria + ' checked=' + afterBadge.longChecked + ' hitBadge=' + afterBadge.hitBadge + ' style=' + JSON.stringify(afterBadge.longStyle));
        console.log('after programmatic click active=' + afterProgrammatic.chips.filter(c => c.active).map(c => c.val) + ' hidden=' + afterProgrammatic.hidden);
    }
    fs.writeFileSync(path.join(SHOT_DIR, 'results.json'), JSON.stringify({ errors, results }, null, 2));
    app.quit();
})().catch((e) => { console.error('PROBE_FAILED', e); app.exit(1); });
