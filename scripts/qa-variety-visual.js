'use strict';
/**
 * Visual QA harness for the removed Add Variety tab.
 *
 * The Add Variety tab/panel was retired in favour of Analyze channel. This
 * harness now boots the REAL Electron UI to capture and assert the ABSENCE of
 * that route on desktop/mobile. Only unrelated startup IPC is stubbed; demo
 * channels are still seeded via the real engine so the new home route renders.
 *
 * Launch (ELECTRON_RUN_AS_NODE must be unset):
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-variety-visual.js
 * Optional: VARIETY_QA_LABEL=after VARIETY_QA_DIR=D:/path/to/qa
 */
const { app, BrowserWindow, ipcMain } = require('electron');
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
const consoleErrors = [];
let passCount = 0;
let failCount = 0;
function check(name, ok, detail) {
    if (ok) { passCount++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { failCount++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

const ANIMATION_OFF = `(function(){
  var s = document.createElement('style');
  s.id = 'qa-no-animation';
  s.textContent = '*,*::before,*::after{animation:none!important;transition:none!important;opacity:1!important;visibility:visible!important;scroll-behavior:auto!important}';
  document.head.appendChild(s);
  return true;
})()`;

async function boot(width, height) {
    const win = new BrowserWindow({
        width, height, show: true, skipTaskbar: true,
        webPreferences: {
            preload: path.join(ROOT, 'preload.js'),
            nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true
        }
    });
    windows.push(win);
    win.webContents.on('console-message', (e, level, msg) => {
        if (level === 3) consoleErrors.push(String(msg).slice(0, 240));
    });
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'));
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

async function metrics(win) {
    return win.webContents.executeJavaScript(`(() => {
      const body = document.getElementById('ap2-body-variety');
      const panel = body && body.querySelector('.ap-variety-panel');
      const grid = panel && panel.querySelector('.av-grid');
      const table = panel && panel.querySelector('.ap-variety-table');
      const card = panel && panel.querySelector('.av-card, .ap2-card');
      const cs = el => el ? getComputedStyle(el) : null;
      return {
        viewport: window.innerWidth,
        varietyTabPresent: !!document.querySelector('[data-ap2-tab="variety"]'),
        varietyPanelPresent: !!document.getElementById('ap2-body-variety'),
        addVarietyLabelPresent: /Add Variety/i.test(document.body.textContent || ''),
        channelRows: panel ? panel.querySelectorAll('.ap-variety-table tbody tr').length : 0,
        cards: panel ? panel.querySelectorAll('.av-card, .ap2-card').length : 0,
        gridDisplay: grid ? cs(grid).display : null,
        gridColumns: grid ? cs(grid).gridTemplateColumns : null,
        cardBackground: card ? cs(card).backgroundColor : null,
        cardBorder: card ? cs(card).borderTopWidth : null,
        tableMinWidth: table ? cs(table).minWidth : null,
        tableWrapScrollWidth: panel && panel.querySelector('.av-table-wrap') ? panel.querySelector('.av-table-wrap').scrollWidth : null,
        tableWrapClientWidth: panel && panel.querySelector('.av-table-wrap') ? panel.querySelector('.av-table-wrap').clientWidth : null,
        bodyScrollWidth: document.body.scrollWidth,
        bodyClientWidth: document.body.clientWidth,
        hash: location.hash,
        visibleViews: [...document.querySelectorAll('[id^="view-"]')]
          .filter(v => getComputedStyle(v).display !== 'none').map(v => v.id),
        ap2Display: document.getElementById('view-autopilot') ? getComputedStyle(document.getElementById('view-autopilot')).display : null,
        titleText: panel && panel.querySelector('.av-title') ? panel.querySelector('.av-title').textContent.trim() : null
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

async function main() {
    engine.setEmitter(() => {}); // state is delivered by autopilotState on load
    const desktop = await boot(1440, 920);
    const desktopMetrics = await metrics(desktop);
    await shot(desktop, LABEL + '-desktop');
    const mobile = await boot(375, 850);
    const mobileMetrics = await metrics(mobile);
    await shot(mobile, LABEL + '-mobile');
    const result = { label: LABEL, desktop: desktopMetrics, mobile: mobileMetrics,
        consoleErrors, passCount: 0, failCount: 0, out: OUT };
    for (const [name, m] of [['desktop', desktopMetrics], ['mobile', mobileMetrics]]) {
        check(name + '-variety-tab-retired', m.varietyTabPresent === false, JSON.stringify(m.varietyTabPresent));
        check(name + '-variety-panel-retired', m.varietyPanelPresent === false, JSON.stringify(m.varietyPanelPresent));
        check(name + '-add-variety-label-retired', m.addVarietyLabelPresent === false, JSON.stringify(m.addVarietyLabelPresent));
        check(name + '-home-visible', m.visibleViews.indexOf('view-autopilot') >= 0, JSON.stringify(m.visibleViews));
    }
    check('no-console-errors', consoleErrors.length === 0, JSON.stringify(consoleErrors.slice(0, 4)));
    result.passCount = passCount;
    result.failCount = failCount;
    fs.writeFileSync(path.join(OUT, LABEL + '-metrics.json'), JSON.stringify(result, null, 2));
    console.log('METRICS ' + JSON.stringify(result));
    console.log('PASS ' + passCount + ' / FAIL ' + failCount);
}

app.whenReady().then(async () => {
    try { await main(); }
    catch (e) { console.error('VISUAL QA ERROR ' + (e && e.stack ? e.stack : String(e))); app.exit(1); return; }
    windows.forEach(w => { try { if (!w.isDestroyed()) w.destroy(); } catch (_) {} });
    app.exit(failCount ? 1 : 0);
}).catch(e => { console.error('APP READY ERROR ' + String(e)); app.exit(1); });
