'use strict';
/**
 * ROUND 62 — real Electron UI probe for stage 8 Channel draft.
 * Launch with ELECTRON_RUN_AS_NODE unset:
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-channel-draft-ui.js
 * Optional: R62_DIR=D:/path/to/shots
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r62-ui-'));
const SETTINGS = path.join(TMP, 'settings');
fs.mkdirSync(SETTINGS, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setPath('userData', path.join(TMP, 'userdata'));
const OUT = process.env.R62_DIR || path.join(ROOT, 'screenshots', 'after', 'r62-channel-draft');
fs.mkdirSync(OUT, { recursive: true });

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const fixture = {
  channels: [{
    id: 'c1', name: 'Northstar Studio', source: 'https://www.youtube.com/@NorthstarStudio',
    handle: '@northstar', research: [{ videos: [
      { id: 'v1', title: 'How a small studio grew', views: 120000 },
      { id: 'v2', title: 'The quiet growth playbook', views: 88000 }
    ], topics: ['Small Studio Growth', 'Quiet Playbook'] }],
    brand: {
      name: 'Alpha Signal', best: 'Alpha Signal',
      names: [{ name: 'Alpha Signal', why: 'Short and searchable' },
              { name: 'Northstar Labs', why: 'Brandable' }],
      draft: { name: 'Alpha Signal', description: 'About Alpha Signal',
               logo_prompt: 'Minimal 1:1 logo', banner_prompt: 'Wide 16:9 banner' },
      auto: { names: [{ name: 'Auto Alpha', why: 'Best pick' }],
              selected_name: 'Auto Alpha',
              draft: { description: 'Auto about', logo_prompt: 'Auto logo', banner_prompt: 'Auto banner' } }
    },
    children: [
      { id: 'k1', name: 'Child One', brand: { description: 'Child about one' } },
      { id: 'k2', name: 'Child Two', brand: { description: 'Child about two' } }
    ],
    prompts: {}, voiceMode: 'automatic', schedule: { videosPerDay: 1 }, visualMode: 'web',
    createdAt: '2026-01-01T00:00:00Z', aspectRatio: '16:9'
  }],
  deletedChannels: [], ideas: [], jobs: [],
  run: { status: 'idle', startedAt: null, finishedAt: null, progress: 0, logs: [] },
  publishing: { enabled: false, destinations: [], queue: [], calendar: [] },
  history: [], daily: [], prompts: {}, settings: {}, updatedAt: null
};

const captured = [];
// A gated failure keeps the IPC promise pending while the renderer is
// inspected, so "no success before the awaited failure" is an observed fact.
let failGate = null;
function newGate() {
  let release = null;
  const promise = new Promise((resolve) => { release = resolve; });
  return { promise, release: (value) => { if (release) { const r = release; release = null; r(value); } } };
}
let pass = 0;
let fail = 0;
const DEBUG = !!process.env.R62_DEBUG;
// ROUND 56 renders a detail view only inside the Saved panel; Analyze is
// always the form. Scope the probe to Saved so a hidden legacy panel can
// never satisfy a selector.
const STAGE = '#ap2-panel-saved .ah-sec-channel ';
function dbg(label, value) { if (DEBUG) console.log('DEBUG ' + label + ' ' + JSON.stringify(value)); }
function check(name, ok, detail) {
  if (ok) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}
function saw(name, predicate) {
  return captured.some((c) => c.name === name && (!predicate || predicate(c.payload)));
}
const stubs = {
  'get-license': async () => null,
  'get-auth': async () => null,
  'save-auth': async () => true,
  'clear-auth': async () => true,
  'save-license': async () => true,
  'clear-license': async () => true,
  'get-device-id': async () => 'r62-qa-device',
  'local-license-activate': async () => ({ success: false, message: 'r62 qa' }),
  'local-license-check': async () => ({ success: false, valid: false, message: 'r62 qa' }),
  'local-offline-session': async () => mk.offlineSession('r62-qa-device'),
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
  'tiktok-voices': async () => [],
  'gvids-voices': async () => [],
  'image-presets-list': async () => ({ ok: true, presets: [] }),
  'caption-style': async () => null,
  'caption-style-previews': async () => [],
  'flow-status': async () => ({ connected: false, message: 'r62 qa' }),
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
  'visual-provider-prefs-save': async (event, prefs) => ({ ok: true, schemaVersion: 2,
    bing: true, google: true, web: { bing: true, google: true },
    stock_images: { gvids: true, commons: true, nasa: true },
    stock_videos: { gvids: true, commons: true, archive: true },
    ...(prefs && typeof prefs === 'object' ? prefs : {}) }),
  'open-external': async () => true,
  'character-lock-image-get': async () => ({ ok: true, path: '' }),
  'video-settings-get': async () => ({ ok: true, settings: { resolution: '1080p', fps: '30', kbps: 6000, gpuEnabled: true } }),
  'video-settings-save': async () => ({ ok: true }),
  'antigravity-quota': async () => ({ ok: true, quota: { fetchedAt: Date.now(), accounts: [], models: [], blocked: null } }),
  'autopilot-state': async () => ({ ok: true, state: fixture }),
  'autopilot-action': async (event, action, payload) => {
    captured.push({ name: action, payload: payload || {} });
    if (failGate) return failGate.promise;
    if (action === 'brand-generate') {
      if (payload && payload.step === 'name') {
        return { ok: true, names: [
          { name: 'QA Signal', why: 'Short and searchable' },
          { name: 'QA Works', why: 'Clear and brandable' }
        ], best: 'QA Signal' };
      }
      return { ok: true, text: 'QA ' + String((payload && payload.step) || 'step') + ' copy' };
    }
    return { ok: true, state: fixture };
  }
};
// Register a safe default for every real IPC channel first. Renderer checks
// must never emit "No handler registered" into main-process stderr.
const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
const ipcChannels = [...new Set([...mainSrc.matchAll(/ipcMain\.handle\(['"]([^'"]+)['"]/g)].map((m) => m[1]))];
for (const channel of ipcChannels) {
  if (!stubs[channel]) stubs[channel] = async () => ({ ok: true });
}
Object.entries(stubs).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

const windows = [];
// Each viewport uses a fresh window. Closing one must not quit the app before
// the remaining viewport checks run.
app.on('window-all-closed', (e) => e.preventDefault());
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
const ANIMATION_OFF = `(function(){
  var s=document.createElement('style'); s.id='qa-r62-no-animation';
  s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;opacity:1!important;visibility:visible!important;scroll-behavior:auto!important}';
  document.head.appendChild(s); return true;
})()`;

async function boot(viewport) {
  const win = new BrowserWindow({
    width: viewport.width, height: viewport.height, show: true, skipTaskbar: true,
    webPreferences: { preload: path.join(ROOT, 'preload.js'), nodeIntegration: false,
      contextIsolation: true, sandbox: true, webSecurity: true }
  });
  windows.push(win);
  await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'autopilot' });
  for (let i = 0; i < 80; i++) {
    try {
      if (await win.webContents.executeJavaScript('!!(window.AutopilotUI2 && window.AP2 && window.AP2.home)', true)) break;
    } catch (_) {}
    await sleep(120);
  }
  for (let i = 0; i < 40; i++) {
    const step = await win.webContents.executeJavaScript(`(function(){
      if (typeof window.showView === 'function') window.showView('autopilot');
      if (window.AutopilotUI2 && typeof window.AutopilotUI2.showHome === 'function') {
        window.AutopilotUI2.showHome('saved');
      }
      var home = window.AP2 && window.AP2.home;
      if (home && typeof home.openDetail === 'function') home.openDetail('c1');
      var panel = document.getElementById('ap2-panel-saved');
      var tab = panel && panel.querySelector('[data-ap2-action="home-detail-section"][data-key="channel"]');
      if (tab) tab.click();
      var stage = panel && panel.querySelector('.ah-sec-channel');
      return {
        tabFound: !!tab, stageFound: !!stage,
        hidden: !!stage && stage.hasAttribute('hidden'),
        activeTab: (panel && (panel.querySelector('[data-ap2-action="home-detail-section"].active') || {}).textContent) || ''
      };
    })()`, true);
    dbg('boot ' + i, step);
    await sleep(120);
    const ready = await win.webContents.executeJavaScript(`(() => {
      var p=document.getElementById('ap2-panel-saved');
      var s=p && p.querySelector('.ah-sec-channel');
      return !!s && !s.hasAttribute('hidden') && getComputedStyle(s).display !== 'none' &&
        !!document.getElementById('ap2-tab-saved') &&
        document.getElementById('ap2-tab-saved').getAttribute('aria-selected') === 'true';
    })()`, true);
    if (ready) break;
  }
  await sleep(200);
  // Stabilise after the initial state event: openDetail resets to Research, so
  // re-select stage 8 once the last deferred render has landed.
  await win.webContents.executeJavaScript(`(function(){
    var p=document.getElementById('ap2-panel-saved');
    var tab=p && p.querySelector('[data-ap2-action="home-detail-section"][data-key="channel"]');
    if(tab) tab.click();
    return true;
  })()`, true);
  await sleep(160);
  await win.webContents.executeJavaScript(ANIMATION_OFF, true);
  await sleep(120);
  return win;
}

// Channel draft actions are async and chain IPC calls (save → generate →
// save). Wait for the specific action we are asserting, not a fixed delay.
async function waitFor(predicate, label, ms) {
  const end = Date.now() + (ms || 10000);
  while (Date.now() < end) {
    if (predicate()) return true;
    await sleep(120);
  }
  dbg('wait timeout ' + label, captured.map((c) => c.name));
  return false;
}

async function click(win, selector, label) {
  const ok = await win.webContents.executeJavaScript(`(function(){
    var el=document.querySelector(${JSON.stringify(selector)});
    if(!el || typeof el.click !== 'function') return false;
    el.click(); return true;
  })()`, true);
  check('click ' + label, !!ok, ok ? '' : selector);
  await sleep(120);
}

async function stageMetrics(win) {
  return win.webContents.executeJavaScript(`(() => {
    var s=document.querySelector(${JSON.stringify(STAGE.slice(0, -1))});
    if(!s) return {exists:false};
    var cs=getComputedStyle(s);
    return {
      exists:true, hidden:s.hasAttribute('hidden'), display:cs.display, visibility:cs.visibility,
      workspace:!!s.querySelector('.cd-workspace'), auto:!!s.querySelector('.cd-auto'),
      names:s.querySelectorAll('.cd-name').length, prompts:s.querySelectorAll('.cd-prompt-box').length,
      children:s.querySelectorAll('.cd-child').length,
      stageScroll:s.scrollWidth, stageClient:s.clientWidth,
      bodyScroll:document.body.scrollWidth, bodyClient:document.body.clientWidth
    };
  })()`, true);
}

async function interactions(win) {
  captured.length = 0;
  await click(win, STAGE + '[data-ap2-action="cd-suggest"]', 'suggest names');
  await waitFor(() => saw('brand-generate', (p) => p.step === 'name'), 'suggest-names');
  check('action suggest-names', saw('brand-generate', (p) => p.step === 'name'), JSON.stringify(captured));
  check('suggest carries prompt options', saw('brand-generate', (p) =>
    Object.prototype.hasOwnProperty.call(p, 'prompt') && typeof p.custom === 'boolean'), JSON.stringify(captured));
  check('suggest does not start research', !saw('channels-research', () => true), JSON.stringify(captured));

  captured.length = 0;
  await click(win, STAGE + '.cd-names [data-ap2-action="cd-name-pick"]', 'pick name');
  await waitFor(() => saw('channels-update', (p) => p.patch && p.patch.brand && p.patch.brand.selectedName), 'name-pick');
  check('action name-pick', saw('channels-update', (p) => p.patch && p.patch.brand && p.patch.brand.selectedName));

  captured.length = 0;
  const promptSet = await win.webContents.executeJavaScript(`(function(){
    var ta=document.querySelector(${JSON.stringify(STAGE + '[data-cd-prompt="brand_names"]')});
    if(!ta) return false;
    ta.value='QA BRAND PROMPT';
    ta.dispatchEvent(new Event('input',{bubbles:true}));
    ta.dispatchEvent(new Event('change',{bubbles:true}));
    return true;
  })()`, true);
  check('prompt input set', !!promptSet);
  await click(win, STAGE + '.cd-prompt [data-ap2-action="cd-prompt-save"][data-key="brand_names"]', 'save prompt');
  await waitFor(() => saw('channels-update', (p) => p.patch && p.patch.prompts &&
    p.patch.prompts.brand_names === 'QA BRAND PROMPT'), 'prompt-save');
  check('action prompt-save', saw('channels-update', (p) => p.patch && p.patch.prompts &&
    p.patch.prompts.brand_names === 'QA BRAND PROMPT'), JSON.stringify(captured));

  captured.length = 0;
  const logoPromptSet = await win.webContents.executeJavaScript(`(function(){
    var ta=document.querySelector(${JSON.stringify(STAGE + '[data-cd-prompt="brand_logo"]')});
    if(!ta) return false;
    ta.value='QA LOGO PROMPT';
    ta.dispatchEvent(new Event('input',{bubbles:true}));
    ta.dispatchEvent(new Event('change',{bubbles:true}));
    return true;
  })()`, true);
  check('logo prompt input set', !!logoPromptSet);
  await click(win, STAGE + '.cd-prompt [data-ap2-action="cd-prompt-save"][data-key="brand_logo"]', 'save logo prompt');
  await waitFor(() => saw('channels-update', (p) => p.patch && p.patch.prompts &&
    p.patch.prompts.brand_logo === 'QA LOGO PROMPT'), 'logo-prompt-save');

  captured.length = 0;
  await click(win, STAGE + '[data-ap2-action="cd-write"][data-step="logo"]', 'write logo');
  await waitFor(() => saw('brand-generate', (p) => p.step === 'logo'), 'write-logo');
  check('action write-logo', saw('brand-generate', (p) => p.step === 'logo'), JSON.stringify(captured));
  check('saved prompt drives generation', saw('brand-generate', (p) =>
    p.step === 'logo' && p.prompt === 'QA LOGO PROMPT' && p.custom === true), JSON.stringify(captured));
  // Let the chained final save finish before reusing the captured list.
  await waitFor(() => saw('channels-update', (p) => p.patch && p.patch.brand &&
    p.patch.brand.draft && p.patch.brand.draft.logo_prompt === 'QA logo copy'), 'write-logo-save');

  captured.length = 0;
  const styleSet = await win.webContents.executeJavaScript(`(function(){
    var sel=document.querySelector(${JSON.stringify(STAGE + '[data-ap2-action="cd-style-save"]')});
    if(!sel) return false;
    sel.value='cinematic';
    sel.dispatchEvent(new Event('change',{bubbles:true}));
    return true;
  })()`, true);
  check('style selector exists', !!styleSet);
  // Visual style lives in brand.templateStyle; brand.styleId is the donor
  // channel id consumed by the engine and must not become a style word.
  await waitFor(() => saw('channels-update', (p) => p.patch && p.patch.brand &&
    p.patch.brand.templateStyle === 'cinematic' && p.patch.brand.styleId !== 'cinematic'), 'style-save');
  check('action style-save', saw('channels-update', (p) => p.patch && p.patch.brand &&
    p.patch.brand.templateStyle === 'cinematic' && p.patch.brand.styleId !== 'cinematic'), JSON.stringify(captured));

  captured.length = 0;
  await click(win, STAGE + '[data-ap2-action="cd-create"]', 'create drafts');
  await waitFor(() => saw('brand-create', (p) => Array.isArray(p.names) && p.names.length > 0 && p.howMany === 1), 'create-drafts');
  check('action create-drafts', saw('brand-create', (p) => Array.isArray(p.names) && p.names.length > 0 && p.howMany === 1),
    JSON.stringify(captured));
  // The visual style chosen just above must ride along, or the dropdown is inert.
  check('action create-drafts-carries-style',
    saw('brand-create', (p) => p.templateStyle === 'cinematic'), JSON.stringify(captured));
  // Creation clears the source draft after the handoff; wait for that final
  // channels-update so it cannot leak into the next local-only assertion.
  await waitFor(() => saw('channels-update', (p) => p.patch && p.patch.brand &&
    p.patch.brand.draft && p.patch.brand.draft.name === ''), 'create-draft-clear');

  captured.length = 0;
  await click(win, STAGE + '[data-ap2-action="cd-child-select"]', 'select child');
  await sleep(600);
  check('child select stays local', captured.length === 0, JSON.stringify(captured));
  await click(win, STAGE + '[data-ap2-action="cd-child-delete"][data-id="k1"]', 'first delete click');
  await sleep(600);
  check('child delete needs confirmation', captured.length === 0, JSON.stringify(captured));
  await click(win, STAGE + '[data-ap2-action="cd-child-delete"][data-id="k1"]', 'confirm delete');
  await waitFor(() => saw('channels-delete', (p) => p.id === 'k1'), 'child-delete');
  check('action child-delete', saw('channels-delete', (p) => p.id === 'k1'), JSON.stringify(captured));

  const rollbackName = await win.webContents.executeJavaScript(`(function(){
    var input=document.querySelector(${JSON.stringify(STAGE + '[data-cd-field="name"]')});
    if(!input) return false;
    input.value='Rollback Probe';
    input.dispatchEvent(new Event('input',{bubbles:true}));
    return true;
  })()`, true);
  check('rollback fixture set', !!rollbackName);
  const successBefore = await win.webContents.executeJavaScript(`(function(){
    var el=document.querySelector('.ah-alert-success');
    return el ? (el.textContent || '').trim() : '';
  })()`, true);
  // Hold the IPC response pending so the pre-failure UI can be inspected.
  const gate = newGate();
  failGate = gate;
  captured.length = 0;
  await click(win, STAGE + '[data-ap2-action="cd-clear"]', 'forced failure clear');
  await waitFor(() => saw('channels-update', (p) => p.patch && p.patch.brand &&
    p.patch.brand.draft && p.patch.brand.draft.name === ''), 'forced-failure-pending');
  const pending = await win.webContents.executeJavaScript(`(() => {
    var root=document.querySelector(${JSON.stringify(STAGE.slice(0, -1))});
    var el=document.querySelector('.ah-alert-success');
    return { success:el ? (el.textContent || '').trim() : '',
      cleared:!!root && (root.textContent || '').indexOf('Channel draft cleared.') >= 0 };
  })()`, true);
  check('no-new-success-before-awaited-failure',
    pending.success === successBefore && !pending.cleared,
    JSON.stringify({ before: successBefore, pending }));
  gate.release({ ok: false, code: 'forced-failure' });
  failGate = null;
  await sleep(300);
  const failure = await win.webContents.executeJavaScript(`(() => {
    var root=document.querySelector(${JSON.stringify(STAGE.slice(0, -1))});
    var nameInput=root && root.querySelector('[data-cd-field="name"]');
    var text=root ? (root.textContent || '') : '';
    return { error:text.indexOf('Could not save the Channel draft.') >= 0,
      success:text.indexOf('Channel draft cleared.') >= 0 || !!document.querySelector('.ah-alert-success'),
      name:nameInput ? nameInput.value : '', inline:!!root && !!root.querySelector('.cd-error') };
  })()`, true);
  check('forced-failure-error-surfaced', !!failure.error && !!failure.inline, JSON.stringify(failure));
  check('forced-failure-no-success', !failure.success, JSON.stringify(failure));
  check('forced-failure-restores-draft', failure.name === 'Rollback Probe', JSON.stringify(failure));
}

async function shot(win, name) {
  const file = path.join(OUT, name + '.png');
  // Bring stage 8 into view so the screenshot proves the workspace layout,
  // not just the page header on narrow viewports.
  await win.webContents.executeJavaScript(`(function(){
    var toasts=document.querySelector('.toast-container'); if(toasts) toasts.innerHTML='';
    var s=document.querySelector(${JSON.stringify(STAGE.slice(0, -1))});
    if(s && typeof s.scrollIntoView==='function') s.scrollIntoView({block:'start'});
    return true;
  })()`, true);
  await sleep(180);
  let png = Buffer.alloc(0);
  // A backgrounded/small window can return an empty PNG on the first attempt.
  // Retry after focusing instead of writing a zero-byte deliverable.
  for (let i = 0; i < 6 && png.length < 1000; i++) {
    try { png = (await win.webContents.capturePage()).toPNG(); } catch (_) { png = Buffer.alloc(0); }
    if (png.length < 1000) {
      try { win.show(); win.focus(); } catch (_) {}
      await sleep(250);
    }
  }
  check('shot ' + name, png.length >= 1000, png.length + ' bytes');
  fs.writeFileSync(file, png);
  console.log('SHOT ' + file);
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
    const metrics = await stageMetrics(win);
    check(vp.name + ' stage exists', !!metrics.exists);
    check(vp.name + ' stage visible', metrics.exists && !metrics.hidden && metrics.display !== 'none' && metrics.visibility !== 'hidden',
      JSON.stringify(metrics));
    check(vp.name + ' workspace cards', metrics.workspace && metrics.auto && metrics.names >= 2 &&
      metrics.prompts >= 4 && metrics.children >= 1, JSON.stringify(metrics));
    check(vp.name + ' no stage overflow', metrics.stageScroll <= metrics.stageClient + 1,
      metrics.stageScroll + '/' + metrics.stageClient);
    // Photograph the fresh workspace first; the interaction pass deliberately
    // leaves an inline failure banner as proof of the negative-path check.
    await shot(win, 'stage-8-' + vp.name);
    if (i === 0) await interactions(win);
    // A beforeunload prompt must not hang the whole three-viewport gate.
    await Promise.race([
      new Promise((resolve) => { win.once('closed', resolve); win.close(); }),
      sleep(2500)
    ]);
    try { if (!win.isDestroyed()) win.destroy(); } catch (_) {}
    await sleep(200);
  }
  console.log('---');
  console.log('R62 UI: ' + pass + '/' + (pass + fail));
  if (fail) throw new Error(fail + ' R62 UI check(s) failed');
}

app.whenReady().then(async () => {
  try { await main(); }
  catch (e) { console.error('R62 UI ERROR ' + (e && e.stack ? e.stack : String(e))); app.exit(1); return; }
  windows.forEach((w) => { try { if (!w.isDestroyed()) w.destroy(); } catch (_) {} });
  app.exit(0);
}).catch((e) => { console.error('APP READY ERROR ' + String(e)); app.exit(1); });
