'use strict';
/**
 * Lead-owned visual QA harness for the current home-first Autopilot Control Room
 * (Overview + 12 legacy tools; the legacy strip is revealed for QA).
 *
 * Boots the REAL Electron UI with the real preload, master-key hook and
 * autopilot engine. Only unrelated startup IPC is stubbed. It seeds a few
 * demo channels, disables entrance animations, and captures desktop/tablet/
 * mobile screenshots plus layout metrics into VARIETY_QA_DIR.
 *
 * Launch (ELECTRON_RUN_AS_NODE must be unset):
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-autopilot-visual.js
 * Optional: VARIETY_QA_LABEL=final VARIETY_QA_STATE=populated VARIETY_QA_DIR=D:/path/to/qa
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-variety-visual-'));
const SETTINGS = path.join(TMP, 'settings');
fs.mkdirSync(SETTINGS, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setPath('userData', path.join(TMP, 'userdata'));

const OUT = process.env.VARIETY_QA_DIR || path.join(os.tmpdir(), 'vp-variety-ui');
const LABEL = process.env.VARIETY_QA_LABEL || 'run';
const STATE = process.env.VARIETY_QA_STATE || 'populated';
fs.mkdirSync(OUT, { recursive: true });

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);
const engine = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'));

const DEMO = [
    { source: 'https://www.youtube.com/@NorthstarStudio', transcriptLimit: 4, videosToStudy: 30,
      voiceMode: 'automatic', voiceGender: 'woman', visualMode: 'flow_vids_yt', testMode: true, avatar: true },
    { source: 'https://www.youtube.com/@CuriousCoder', transcriptLimit: 2, videosToStudy: 20,
      voiceMode: 'manual', voiceGender: 'man', visualMode: 'inherit', testMode: false, avatar: false },
    { source: 'https://www.youtube.com/@QuietGeometry', transcriptLimit: 6, videosToStudy: 45,
      voiceMode: 'automatic', voiceGender: 'woman', visualMode: 'youtube_clips', testMode: false, avatar: true }
];
DEMO.forEach(p => engine.dispatch('variety-add', Object.assign({ uniqueVoice: false }, p)));

const TABS = ['home', 'research', 'transcripts', 'niche', 'template', 'ideas',
    'metadata', 'thumbnails', 'channels', 'jobs', 'publishing', 'settings'];
const VIEWPORTS = [{ name: 'desktop', width: 1440, height: 1000 },
    { name: 'tablet', width: 768, height: 1000 },
    { name: 'mobile', width: 375, height: 900 }];

const stubs = {
    'get-license': async () => null,
    'get-auth': async () => null,
    'save-auth': async () => true,
    'clear-auth': async () => true,
    'save-license': async () => true,
    'clear-license': async () => true,
    'get-device-id': async () => 'visual-qa-device',
    'local-license-activate': async () => ({ success: false, message: 'visual qa' }),
    'local-license-check': async () => ({ success: false, valid: false, message: 'visual qa' }),
    'local-offline-session': async () => mk.offlineSession('visual-qa-device'),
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
    'flow-status': async () => ({ connected: false, message: 'visual qa' }),
    'flow-accounts-list': async () => [],
    'antigravity-status': async () => ({ accounts: [] }),
    'antigravity-accounts': async () => [],
    'tiktok-accounts-list': async () => [],
    'gvids-accounts-list': async () => [],
    'jobs-list': async () => [],
    'avatars-list': async () => [],
    'niches-list': async () => [],
    'media-search': async () => ({ results: [] }),
    'youtube-status': async () => ({ ok: true, connected: false, queue: [] }),
    'stock-media-keys-get': async () => ({ ok: true, keys: {} }),
    'open-external': async () => true,
    'autopilot-state': async () => ({ ok: true, state: engine.getState() }),
    'autopilot-action': async (event, action, payload) => engine.dispatch(action, payload || {})
};
Object.entries(stubs).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

const windows = [];
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

const ANIMATION_OFF = `(function(){
  var s = document.createElement('style');
  s.id = 'qa-no-animation';
  s.textContent = '*,*::before,*::after{animation:none!important;transition:none!important;opacity:1!important;visibility:visible!important;scroll-behavior:auto!important}';
  document.head.appendChild(s);
  return true;
})()`;

async function seed() {
    if (STATE !== 'populated') return;
    try {
        const ch = (engine.getState().channels || [])[0];
        if (!ch) return;
        await engine.dispatch('channels-research', { id: ch.id });
        const fresh = (engine.getState().channels || []).find(c => String(c.id) === String(ch.id)) || ch;
        const transcriptIds = (fresh.transcripts || []).slice(0, 3).map(t => String(t.id));
        if (transcriptIds.length) await engine.dispatch('transcripts-select', { id: ch.id, transcriptIds, use: true });
        await engine.dispatch('angles-suggest', { id: ch.id, kind: 'micro', count: 6 });
        const angles = (engine.getState().channels || []).find(c => String(c.id) === String(ch.id)).angles || [];
        if (angles.length) await engine.dispatch('niche-pick', { id: ch.id, angleId: angles[0].id, createChild: false });
        await engine.dispatch('ideas-generate', { id: ch.id, count: 6 });
        await engine.dispatch('run-start', { channelIds: [ch.id] });
    } catch (e) {
        console.log('SEED NOTE ' + (e && e.message ? e.message : String(e)));
    }
}

async function boot(viewport) {
    const win = new BrowserWindow({
        width: viewport.width, height: viewport.height, show: true, skipTaskbar: true,
        webPreferences: {
            preload: path.join(ROOT, 'preload.js'),
            nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true
        }
    });
    windows.push(win);
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'));
    await win.webContents.executeJavaScript(`(function(){
      var root = document.getElementById('ap2-root');
      if (root) root.classList.add('show-legacy');
      return true;
    })()`, true);
    for (let i = 0; i < 60; i++) {
        try {
            if (await win.webContents.executeJavaScript('!!(window.AutopilotUI2 && window.AP2 && window.AP2.research)', true)) break;
        } catch (_) { /* still loading */ }
        await sleep(150);
    }
    // Startup may re-select Create Video after an early showView() call, so
    // keep re-selecting Autopilot until the real pane is the visible one.
    for (let i = 0; i < 25; i++) {
        await win.webContents.executeJavaScript(`(function(){
          window.showView('autopilot');
          var tab = document.querySelector('[data-ap2-tab="research"]');
          if (tab) tab.click();
          return true;
        })()`, true);
        await sleep(120);
        const ok = await win.webContents.executeJavaScript(`(() => {
          const ap = document.getElementById('view-autopilot');
          const create = document.getElementById('view-create') || document.querySelector('[id^="view-"]');
          return !!ap && getComputedStyle(ap).display !== 'none' &&
            (!create || create === ap || getComputedStyle(create).display === 'none');
        })()`, true);
        if (ok) break;
    }
    await sleep(200);
    await win.webContents.executeJavaScript(ANIMATION_OFF, true);
    await sleep(150);
    return win;
}

async function metrics(win, key) {
    return win.webContents.executeJavaScript(`(() => {
      const panel = document.querySelector('[data-ap2-panel="${key}"]');
      const body = document.getElementById('ap2-body-${key}');
      const cs = el => el ? getComputedStyle(el) : null;
      const inScrollable = el => {
        for (let p = el && el.parentElement; p && p !== document.body; p = p.parentElement) {
          const s = getComputedStyle(p);
          if ((s.overflowX === 'auto' || s.overflowX === 'scroll') && p.scrollWidth > p.clientWidth + 2) return true;
        }
        return false;
      };
      const buttons = body ? [...body.querySelectorAll('button')] : [];
      const leafText = body ? [...body.querySelectorAll('*')]
        .filter(e => e.childElementCount === 0 && (e.textContent || '').trim()) : [];
      const boxInfo = el => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return {
          left: Math.round(r.left), right: Math.round(r.right),
          offsetWidth: el.offsetWidth, clientWidth: el.clientWidth, scrollWidth: el.scrollWidth,
          cssWidth: s.width, minWidth: s.minWidth, maxWidth: s.maxWidth,
          display: s.display, gridTemplateColumns: s.gridTemplateColumns,
          paddingLeft: s.paddingLeft, paddingRight: s.paddingRight,
          overflowX: s.overflowX, position: s.position
        };
      };
      const researchButtonStyles = buttons.filter(b => (b.textContent || '').trim() === 'Research')
        .map(b => ({
          cls: b.className,
          background: getComputedStyle(b).backgroundColor,
          color: getComputedStyle(b).color,
          border: getComputedStyle(b).borderColor,
          hovered: b.matches(':hover'),
          focused: b.matches(':focus')
        }));
      const shellInfo = {
        body: boxInfo(document.body),
        html: boxInfo(document.documentElement),
        layout: boxInfo(document.querySelector('.app-layout')),
        header: boxInfo(document.querySelector('.app-header')),
        main: boxInfo(document.querySelector('.app-main')),
        sidebar: boxInfo(document.querySelector('.sidebar'))
      };
      const activeTabEl = document.querySelector('[data-ap2-tab].active, [data-ap2-tab][aria-selected="true"]');
      const tabStrip = document.getElementById('ap2-tabs');
      const tabNodes = [...document.querySelectorAll('[data-ap2-tab]')]
        .filter(e => e.offsetParent !== null);
      const clippedButtons = buttons.filter(b => {
        if (b.offsetParent === null || inScrollable(b)) return false;
        const r = b.getBoundingClientRect();
        return r.width > 0 && (r.right > document.body.clientWidth + 1 || r.left < -1);
      }).map(b => (b.textContent || '').trim().slice(0, 48));
      const overflowElements = [...document.querySelectorAll('body *')].filter(e => {
        if (e.offsetParent === null || inScrollable(e)) return false;
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.right > document.body.clientWidth + 1;
      }).slice(0, 16).map(e => {
        const r = e.getBoundingClientRect();
        return {
          tag: e.tagName.toLowerCase(),
          id: e.id || null,
          cls: typeof e.className === 'string' ? e.className.slice(0, 80) : null,
          right: Math.round(r.right),
          width: Math.round(r.width),
          scrollWidth: e.scrollWidth
        };
      });
      return {
        viewport: window.innerWidth,
        bodyScrollWidth: document.body.scrollWidth,
        bodyClientWidth: document.body.clientWidth,
        panelScrollWidth: panel ? panel.scrollWidth : null,
        panelClientWidth: panel ? panel.clientWidth : null,
        activeTab: activeTabEl ? activeTabEl.getAttribute('data-ap2-tab') : null,
        tabCount: tabNodes.length,
        tabStripScrollWidth: tabStrip ? tabStrip.scrollWidth : null,
        tabStripClientWidth: tabStrip ? tabStrip.clientWidth : null,
        tabStripScrollable: tabStrip ? tabStrip.scrollWidth > tabStrip.clientWidth + 2 : null,
        clippedButtons,
        overflowElements,
        shellInfo,
        researchButtonStyles,
        cards: body ? body.querySelectorAll('.ap2-card, .ux-card, .av-card').length : 0,
        buttons: buttons.length,
        primaryButtons: buttons.filter(b => /primary/.test(b.className || '')).length,
        minFontSize: leafText.length ? Math.min(...leafText.map(e => parseFloat(cs(e).fontSize) || 99)) : null,
        visible: panel ? getComputedStyle(panel).display !== 'none' : false
      };
    })()`, true);
}

async function shot(win, name) {
    const file = path.join(OUT, name + '.png');
    const png = await win.webContents.capturePage();
    fs.writeFileSync(file, png.toPNG());
    console.log('SHOT ' + file);
    return file;
}

async function activateTab(win, key) {
    let lastState = null;
    const legacy = key === 'home' ? 'false' : 'true';
    for (let i = 0; i < 30; i++) {
        await win.webContents.executeJavaScript(`(function(){
          var root = document.getElementById('ap2-root');
          if (root) root.classList.toggle('show-legacy', ${legacy});
          var t = document.querySelector('[data-ap2-tab="${key}"]');
          if (t) t.click();
          window.scrollTo(0, 0);
          return true;
        })()`, true);
        await sleep(120);
        const state = await win.webContents.executeJavaScript(`(() => {
          const t = document.querySelector('[data-ap2-tab="${key}"]');
          const p = document.querySelector('[data-ap2-panel="${key}"]');
          const b = document.getElementById('ap2-body-${key}');
          return {
            active: !!t && (t.classList.contains('active') || t.getAttribute('aria-selected') === 'true'),
            panelVisible: !!p && getComputedStyle(p).display !== 'none',
            bodyReady: !!b && b.children.length > 0 && !b.querySelector('.ap2-loading')
          };
        })()`, true);
        lastState = state;
        if (state.active && state.panelVisible && state.bodyReady) {
            // Bounded settle delay: capturePage() otherwise occasionally reuses
            // the previous tab's bitmap after a fast DOM swap.
            await sleep(250);
            return;
        }
    }
    throw new Error('Tab ' + key + ' did not become active and rendered: ' + JSON.stringify(lastState));
}

async function main() {
    engine.setEmitter(() => {}); // state is delivered by autopilotState on load
    if (STATE === 'populated') await seed();
    const results = [];
    // A single visible window avoids background windows returning stale
    // capturePage() bitmaps. Resize it between viewport passes.
    const win = await boot(VIEWPORTS[0]);
    let lastHash = null;
    for (const vp of VIEWPORTS) {
        if (vp !== VIEWPORTS[0]) {
            try { win.setBounds({ width: vp.width, height: vp.height }); } catch (_) {}
            await sleep(600);
        }
        try { await win.webContents.executeJavaScript('window.focus(); true', true); } catch (_) {}
        try { win.focus(); } catch (_) {}
        console.log('VIEWPORT ' + vp.name);
        for (const key of TABS) {
            await activateTab(win, key);
            const m = await metrics(win, key);
            if (m.activeTab !== key) {
                throw new Error('Capture mismatch: expected ' + key + ', active tab was ' + m.activeTab);
            }
            const file = path.join(OUT, `${key}_${vp.name}_${STATE}_${LABEL}.png`);
            let png;
            let hash;
            for (let attempt = 0; attempt < 8; attempt++) {
                await win.webContents.capturePage();
                await sleep(150);
                png = await win.webContents.capturePage();
                hash = crypto.createHash('sha256').update(png.toPNG()).digest('hex');
                if (hash !== lastHash) break;
                await sleep(300);
            }
            if (hash === lastHash) console.log('STALE FRAME ' + vp.name + '/' + key);
            lastHash = hash;
            fs.writeFileSync(file, png.toPNG());
            results.push({ tab: key, viewport: vp.name, state: STATE, label: LABEL, file, metrics: m });
        }
    }
    fs.writeFileSync(path.join(OUT, `${LABEL}-${STATE}-metrics.json`), JSON.stringify(results, null, 2));
    console.log('QA VISUAL ' + LABEL + '/' + STATE + ' shots=' + results.length + ' out=' + OUT);
    const overflow = results.filter(r => r.metrics.bodyScrollWidth > r.metrics.bodyClientWidth + 2)
        .map(r => r.tab + '@' + r.viewport + ':' + r.metrics.bodyScrollWidth + '/' + r.metrics.bodyClientWidth);
    if (overflow.length) console.log('OVERFLOW ' + JSON.stringify(overflow));
    const visibleLegacyTabs = TABS.length - 1; // Overview/home is intentionally hidden from the strip.
    const tabProblems = results.filter(r => {
        if (r.tab === 'home') return false; // the home view intentionally hides the legacy strip
        return r.metrics.tabCount !== visibleLegacyTabs ||
            (r.metrics.viewport === 1440 && r.metrics.tabStripScrollable === true);
    }).map(r => r.tab + '@' + r.viewport + ':tabs=' + r.metrics.tabCount + ',scrollable=' + r.metrics.tabStripScrollable);
    if (tabProblems.length) console.log('TABS ' + JSON.stringify(tabProblems));
    const clipped = results.filter(r => r.metrics.clippedButtons && r.metrics.clippedButtons.length)
        .map(r => r.tab + '@' + r.viewport + ':' + r.metrics.clippedButtons.join(' | '));
    if (clipped.length) console.log('CLIPPED ' + JSON.stringify(clipped));
}

app.whenReady().then(async () => {
    try { await main(); }
    catch (e) { console.error('VISUAL QA ERROR ' + (e && e.stack ? e.stack : String(e))); app.exit(1); return; }
    windows.forEach(w => { try { if (!w.isDestroyed()) w.destroy(); } catch (_) {} });
    app.exit(0);
}).catch(e => { console.error('APP READY ERROR ' + String(e)); app.exit(1); });
