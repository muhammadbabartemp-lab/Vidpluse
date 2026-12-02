'use strict';
/**
 * ROUND 62 — real Electron UI probe for the Settings stage (stage 13).
 * Launch with ELECTRON_RUN_AS_NODE unset:
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-settings-stage-r62.js
 * Optional: R62_SETTINGS_DIR=D:/path/to/shots
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r62-settings-'));
const SETTINGS = path.join(TMP, 'settings');
fs.mkdirSync(SETTINGS, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setPath('userData', path.join(TMP, 'userdata'));
const OUT = process.env.R62_SETTINGS_DIR || path.join(ROOT, 'screenshots', 'after', 'r62-settings-stage');
fs.mkdirSync(OUT, { recursive: true });

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const fixture = {
  channels: [{
    id: 'c1', name: 'Northstar Studio', source: 'https://www.youtube.com/@NorthstarStudio',
    handle: '@northstar', research: [{ videos: [{ id: 'v1', title: 'How a studio grew', views: 9000 }] }],
    transcripts: [], ideas: [], prompts: { phase1: 'old phase prompt' },
    voice: { name: 'Old voice', mode: 'manual', gender: 'female' },
    schedule: { videosPerDay: 3, mon: 1 }, visualMode: 'web', avatarOn: false,
    createdAt: '2026-01-01T00:00:00Z', aspectRatio: '16:9'
  }],
  deletedChannels: [], ideas: [], jobs: [],
  run: { status: 'idle', startedAt: null, finishedAt: null, progress: 0, logs: [] },
  publishing: { enabled: false, destinations: [], queue: [], calendar: [] },
  history: [], daily: [], prompts: {}, settings: {}, updatedAt: null
};

const captured = [];
let pass = 0, fail = 0;
const STAGE = '#ap2-panel-saved .ah-sec-settings .ahs-root';
function check(name, ok, detail) {
  if (ok) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}
function saw(name, predicate) {
  return captured.some((c) => c.name === name && (!predicate || predicate(c.payload)));
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

const stubs = {
  'get-license': async () => null,
  'get-auth': async () => null,
  'save-auth': async () => true,
  'clear-auth': async () => true,
  'local-offline-session': async () => mk.offlineSession('r62-settings-qa'),
  'ota-status': async () => ({ base: '1.1.52', running: '1.1.52', pending: null, ready: null, bad: [], localOnly: true }),
  'ota-check': async () => ({ status: 'local-only' }),
  'get-app-version': async () => '1.1.52',
  'get-config': async () => ({}),
  'set-config': async () => ({}),
  'get-system-info': async () => ({}),
  'flow-status': async () => ({ connected: false }),
  'antigravity-status': async () => ({ accounts: [] }),
  'jobs-list': async () => [],
  'youtube-status': async () => ({ ok: true, connected: false, queue: [] }),
  'visual-provider-prefs-get': async () => ({ ok: true, schemaVersion: 2, bing: true, google: true }),
  'character-lock-image-get': async () => ({ ok: true, path: '' }),
  'video-settings-get': async () => ({ ok: true, settings: { resolution: '1080p', fps: '30', kbps: 6000, gpuEnabled: true } }),
  'antigravity-quota': async () => ({ ok: true, quota: { fetchedAt: Date.now(), accounts: [], models: [], blocked: null } }),
  'autopilot-state': async () => ({ ok: true, state: fixture }),
  'autopilot-action': async (event, action, payload) => {
    captured.push({ name: action, payload: payload || {} });
    return { ok: true, state: fixture, results: [{ name: 'check', status: 'pass', elapsed_ms: 1 }] };
  }
};
const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
const ipcChannels = [...new Set([...mainSrc.matchAll(/ipcMain\.handle\(['"]([^'"]+)['"]/g)].map((m) => m[1]))];
for (const channel of ipcChannels) if (!stubs[channel]) stubs[channel] = async () => ({ ok: true });
Object.entries(stubs).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

const windows = [];
app.on('window-all-closed', (e) => e.preventDefault());
const ANIMATION_OFF = `(function(){
  var s=document.createElement('style'); s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;opacity:1!important;visibility:visible!important;scroll-behavior:auto!important}'; document.head.appendChild(s); return true;
})()`;

async function boot(vp) {
  const win = new BrowserWindow({ width: vp.width, height: vp.height, show: true, skipTaskbar: true,
    webPreferences: { preload: path.join(ROOT, 'preload.js'), nodeIntegration: false,
      contextIsolation: true, sandbox: true, webSecurity: true } });
  windows.push(win);
  await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'autopilot' });
  for (let i = 0; i < 80; i++) {
    try {
      if (await win.webContents.executeJavaScript('!!(window.AutopilotUI2 && window.AP2 && window.AP2.home)', true)) break;
    } catch (_) {}
    await sleep(120);
  }
  for (let i = 0; i < 60; i++) {
    const ready = await win.webContents.executeJavaScript(`(function(){
      if(typeof window.showView==='function') window.showView('autopilot');
      if(window.AutopilotUI2 && typeof window.AutopilotUI2.showHome==='function') window.AutopilotUI2.showHome('saved');
      var home=window.AP2 && window.AP2.home;
      if(home && typeof home.openDetail==='function') home.openDetail('c1');
      var panel=document.getElementById('ap2-panel-saved');
      var tab=panel && panel.querySelector('[data-ap2-action="home-detail-section"][data-key="settings"]');
      if(tab) tab.click();
      var stage=panel && panel.querySelector('.ah-sec-settings .ahs-root');
      return !!stage && !stage.hasAttribute('hidden');
    })()`, true);
    if (ready) break;
    await sleep(120);
  }
  await win.webContents.executeJavaScript(ANIMATION_OFF, true);
  await sleep(150);
  return win;
}

async function metrics(win) {
  return win.webContents.executeJavaScript(`(() => {
    var root=document.querySelector(${JSON.stringify(STAGE)});
    if(!root) return {exists:false};
    var cs=getComputedStyle(root);
    return {exists:true, display:cs.display, visibility:cs.visibility,
      cards:root.querySelectorAll('.ahs-card').length,
      controls:root.querySelectorAll('[data-ahs-action]').length,
      scroll:root.scrollWidth, client:root.clientWidth};
  })()`, true);
}

async function click(win, selector, label) {
  const ok = await win.webContents.executeJavaScript(`(function(){
    var el=document.querySelector(${JSON.stringify(selector)});
    if(!el || typeof el.click!=='function') return false;
    el.click(); return true;
  })()`, true);
  check('click ' + label, !!ok, selector);
  await sleep(180);
}

async function waitFor(predicate, label, ms) {
  const end = Date.now() + (ms || 8000);
  while (Date.now() < end) {
    if (predicate()) return true;
    await sleep(120);
  }
  return false;
}

async function interactions(win) {
  captured.length = 0;
  await click(win, STAGE + ' [data-ahs-action="test-quick"][data-value="5"]', 'test 5 minutes');
  check('action test length', await waitFor(() => saw('settings-update', (p) =>
    p.patch && p.patch.settings && p.patch.settings.channels && p.patch.settings.channels.c1 &&
    p.patch.settings.channels.c1.testLengthMinutes === 5), 'test-length'));

  captured.length = 0;
  await click(win, STAGE + ' [data-ahs-action="prompt-tab"][data-tab="brand_names"]', 'brand prompt tab');
  const typed = await win.webContents.executeJavaScript(`(function(){
    var ta=document.querySelector(${JSON.stringify(STAGE + ' [data-ahs-field="prompt"]')});
    if(!ta) return false;
    ta.value='NAME: LIVE EDIT | BEST: LIVE EDIT';
    ta.dispatchEvent(new Event('input',{bubbles:true}));
    ta.dispatchEvent(new Event('blur',{bubbles:false}));
    return true;
  })()`, true);
  check('brand prompt typed', !!typed);
  check('action prompt writes channel', await waitFor(() => saw('channels-update', (p) =>
    p.id === 'c1' && p.patch && p.patch.prompts && p.patch.prompts.brand_names === 'NAME: LIVE EDIT | BEST: LIVE EDIT'), 'prompt-write'));

  captured.length = 0;
  const changed = await win.webContents.executeJavaScript(`(function(){
    var box=document.querySelector(${JSON.stringify(STAGE + ' [data-ahs-action="weekly-refresh"]')});
    if(!box) return false;
    box.checked=true;
    box.dispatchEvent(new Event('change',{bubbles:true}));
    return true;
  })()`, true);
  check('weekly refresh changed', !!changed);
  check('action weekly refresh', await waitFor(() => saw('settings-update', (p) =>
    p.patch && p.patch.settings && p.patch.settings.channels && p.patch.settings.channels.c1 &&
    p.patch.settings.channels.c1.weeklyRefresh === true), 'weekly-refresh'));
}

async function shot(win, name) {
  let png = Buffer.alloc(0);
  for (let i = 0; i < 6 && png.length < 1000; i++) {
    try { png = (await win.webContents.capturePage()).toPNG(); } catch (_) { png = Buffer.alloc(0); }
    if (png.length < 1000) { try { win.show(); win.focus(); } catch (_) {} await sleep(250); }
  }
  check('shot ' + name, png.length >= 1000, png.length + ' bytes');
  fs.writeFileSync(path.join(OUT, name + '.png'), png);
}

async function main() {
  const viewports = [
    { name: 'desktop', width: 1440, height: 1000 },
    { name: 'tablet', width: 768, height: 1000 },
    { name: 'mobile', width: 375, height: 900 }
  ];
  for (let i = 0; i < viewports.length; i++) {
    const vp = viewports[i];
    const win = await boot(vp);
    const m = await metrics(win);
    check(vp.name + ' stage exists', !!m.exists);
    check(vp.name + ' stage visible', m.exists && m.display !== 'none' && m.visibility !== 'hidden');
    check(vp.name + ' full workspace', m.cards >= 14 && m.controls >= 80, JSON.stringify(m));
    check(vp.name + ' no stage overflow', m.scroll <= m.client + 1, m.scroll + '/' + m.client);
    if (i === 0) await interactions(win);
    await shot(win, 'settings-stage-' + vp.name);
    await Promise.race([new Promise((r) => { win.once('closed', r); win.close(); }), sleep(2500)]);
    try { if (!win.isDestroyed()) win.destroy(); } catch (_) {}
    await sleep(200);
  }
  console.log('---');
  console.log('R62 settings UI: ' + pass + '/' + (pass + fail));
  if (fail) throw new Error(fail + ' R62 settings UI check(s) failed');
}

app.whenReady().then(async () => {
  try { await main(); }
  catch (e) { console.error('R62 SETTINGS UI ERROR ' + (e && e.stack ? e.stack : String(e))); app.exit(1); return; }
  windows.forEach((w) => { try { if (!w.isDestroyed()) w.destroy(); } catch (_) {} });
  app.exit(0);
}).catch((e) => { console.error('APP READY ERROR ' + String(e)); app.exit(1); });
