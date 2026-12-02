'use strict';
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-home-debug-'));
process.env.VIDPULSE_SETTINGS_DIR = path.join(TMP, 'settings');
fs.mkdirSync(process.env.VIDPULSE_SETTINGS_DIR, { recursive: true });
app.setPath('userData', path.join(TMP, 'userdata'));
const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);
const engine = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'));
engine.dispatch('variety-add', { source: 'https://www.youtube.com/@NorthstarStudio' });
const stubs = {
  'get-license': async () => null, 'get-auth': async () => null, 'save-auth': async () => true,
  'clear-auth': async () => true, 'save-license': async () => true, 'clear-license': async () => true,
  'get-device-id': async () => 'x', 'local-license-activate': async () => ({}),
  'local-license-check': async () => ({}), 'local-offline-session': async () => mk.offlineSession('x'),
  'ota-status': async () => ({}), 'ota-check': async () => ({}), 'ota-restart': async () => ({}),
  'get-install-info': async () => ({}), 'get-app-version': async () => '1.1.54',
  'get-config': async () => ({}), 'set-config': async () => ({}), 'get-system-info': async () => ({}),
  'autopilot-state': async () => ({ ok: true, state: engine.getState() }),
  'autopilot-action': async (e, a, p) => engine.dispatch(a, p || {}),
  'jobs-list': async () => [], 'youtube-status': async () => ({}), 'youtube-queue': async () => ({ ok: true, items: [] })
};
Object.entries(stubs).forEach(([k, v]) => ipcMain.handle(k, v));
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1440, height: 1000, show: true, webPreferences: {
    preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true
  }});
  win.webContents.on('console-message', (e, lvl, msg) => console.log('CONSOLE', lvl, msg));
  await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'));
  await new Promise(r => setTimeout(r, 2500));
  await win.webContents.executeJavaScript(`(function(){ window.showView('autopilot'); var t=document.querySelector('[data-ap2-tab="home"]'); if(t) t.click(); return true; })()`, true);
  await new Promise(r => setTimeout(r, 800));
  await win.webContents.executeJavaScript(`(function(){ var t=document.querySelector('[data-ap2-action="home-tab"][data-key="saved"]'); if(t) t.click(); return true; })()`, true);
  await new Promise(r => setTimeout(r, 300));
  const before = await win.webContents.executeJavaScript(`document.querySelector('.ah-root') ? document.querySelector('.ah-root').innerText.slice(0,300) : 'none'`, true);
  console.log('BEFORE', JSON.stringify(before));
  await win.webContents.executeJavaScript(`(function(){ var t=document.querySelector('[data-ap2-action="home-view"]'); if(t) t.click(); return true; })()`, true);
  await new Promise(r => setTimeout(r, 500));
  const after = await win.webContents.executeJavaScript(`document.querySelector('.ah-root') ? document.querySelector('.ah-root').innerText.slice(0,400) : 'none'`, true);
  console.log('AFTER', JSON.stringify(after));
  const out = await win.webContents.executeJavaScript(`(() => {
    const root = document.getElementById('ap2-root');
    const view = document.getElementById('view-autopilot');
    const panel = document.getElementById('ap2-panel-home');
    const inner = document.querySelector('[data-ap2-panel-inner="home"]');
    const body = document.getElementById('ap2-body-home');
    const info = el => el ? {
      tag: el.tagName, id: el.id, cls: el.className, hidden: el.hidden,
      display: getComputedStyle(el).display, visibility: getComputedStyle(el).visibility,
      opacity: getComputedStyle(el).opacity, width: el.getBoundingClientRect().width,
      height: el.getBoundingClientRect().height, children: el.children.length,
      html: el.innerHTML.slice(0, 400)
    } : null;
    return {
      module: typeof window.AP2 === 'object' && !!window.AP2.home,
      catalog: !!(window.SHOT_TEMPLATES && window.SHOT_TEMPLATES.templates),
      viewDisplay: view ? getComputedStyle(view).display : null,
      viewParent: view ? view.parentElement.id : null,
      nestedInGenerate: !!document.querySelector('#view-generate #view-autopilot'),
      generateChildren: Array.from(document.getElementById('view-generate').children).map(e => e.id).slice(-12),
      rootDisplay: root ? getComputedStyle(root).display : null,
      rootClass: root ? root.className : null,
      panel: info(panel), inner: info(inner), body: info(body),
      activeTab: (document.querySelector('[data-ap2-tab].active') || {}).getAttribute ? document.querySelector('[data-ap2-tab].active').getAttribute('data-ap2-tab') : null,
      chain: (() => {
        const list = [];
        let el = panel;
        while (el && list.length < 8) {
          const cs = getComputedStyle(el);
          list.push({ tag: el.tagName, id: el.id, cls: String(el.className).slice(0,60), display: cs.display, width: Math.round(el.getBoundingClientRect().width), height: Math.round(el.getBoundingClientRect().height), overflow: cs.overflowX, position: cs.position });
          el = el.parentElement;
        }
        return list;
      })()
    };
  })()`, true);
  console.log(JSON.stringify(out, null, 2));
  app.exit(0);
});
