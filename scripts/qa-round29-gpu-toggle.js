'use strict';
/**
 * ROUND 29 — real-Electron GPU toggle verification (offline, fully stubbed).
 * Verifies Settings switch -> saved payload -> top-bar pill -> Active Jobs badge
 * for enabled, disabled and encoder-unavailable states.
 *
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-round29-gpu-toggle.js
 */
if (process.env.ELECTRON_RUN_AS_NODE) delete process.env.ELECTRON_RUN_AS_NODE;
const { app, BrowserWindow, ipcMain, session } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-gpu-toggle-'));
process.env.VIDPULSE_SETTINGS_DIR = TMP;
app.setPath('userData', path.join(TMP, 'userdata'));

let pass = 0, fail = 0;
function check(label, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + label); }
    else { fail++; console.log('FAIL ' + label + (detail !== undefined ? ' :: ' + JSON.stringify(detail).slice(0, 300) : '')); }
}

let settings = { resolution: '1080p', fps: 30, kbps: 6000, gpuEnabled: true };
let lastSaved = null;
let encoders = ['h264_nvenc', 'libx264'];
const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
const channels = [...new Set([...mainSrc.matchAll(/ipcMain\.handle\(['"]([^'"]+)['"]/g)].map((m) => m[1]))];
const stubs = {};
for (const channel of channels) stubs[channel] = async () => ({ ok: true });
for (const channel of channels) {
    if (/(?:list|voices|accounts|previews|history|items|channels|search)$/.test(channel)) stubs[channel] = async () => [];
}
Object.assign(stubs, {
    'get-license': async () => null,
    'get-auth': async () => null,
    'get-device-id': async () => 'qa-gpu-device',
    'local-offline-session': async () => ({ token: 'offline' }),
    'get-app-version': async () => '1.1.54',
    'get-config': async () => ({}),
    'get-system-info': async () => ({ cpuCores: 12, cores: 12, tier: 'high', availableEncoders: encoders,
        bestEncoder: encoders.includes('h264_nvenc') ? 'h264_nvenc' : 'libx264' }),
    'video-settings-get': async () => ({ ok: true, settings }),
    'video-settings-save': async (event, payload) => {
        lastSaved = (payload && payload.videoSettings) ? payload.videoSettings : payload;
        settings = { ...settings, ...lastSaved };
        return { ok: true };
    },
    'groq-key-status': async () => ({ ok: true, configured: false, masked: null }),
    'groq-key-save': async () => ({ ok: true, configured: false, masked: null }),
    'groq-key-test': async () => ({ ok: false, status: 'missing' }),
    'jobs-list': async () => ([{
        id: 'vp_gpu_toggle_job', title: 'GPU toggle job', task: 'render', status: 'queued',
        stage: 'queued', percent: 0, message: 'Waiting', aspectRatio: '16:9', createdAt: new Date().toISOString()
    }]),
    'visual-provider-prefs-get': async () => ({ ok: true, bing: true, google: true,
        web: { bing: true, google: true }, stock_images: {}, stock_videos: {} }),
    'image-presets-list': async () => ({ ok: true, presets: [] }),
    'media-search': async () => ({ results: [] }),
    'stock-media-search': async () => ({ results: [] }),
    'autopilot-state': async () => ({ ok: true, state: { channels: [], jobs: [], history: [], daily: [] } }),
    'flow-status': async () => ({ connected: false }),
    'antigravity-status': async () => ({ online: false, port: 8765, accounts: [] })
});
for (const [channel, fn] of Object.entries(stubs)) ipcMain.handle(channel, fn);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function js(win, code) { return win.webContents.executeJavaScript(code, true); }
async function waitFor(win, expr, tries = 60) {
    for (let i = 0; i < tries; i++) {
        try { if (await js(win, expr)) return true; } catch (_) {}
        await sleep(100);
    }
    return false;
}
async function state(win) {
    return js(win, `(function(){
      var p=document.getElementById('gpu-status-pill');
      var b=document.querySelector('#jobs-grid .vp-job-gpu');
      var s=document.getElementById('video-gpu-enabled');
      return { pill:p?(p.querySelector('.vp-gpu-label')||p).textContent.trim():null,
        pillState:p&&p.dataset?p.dataset.gpu:null,
        badge:b?b.textContent.trim():null,
        badgeState:b&&b.dataset?b.dataset.gpu:null,
        checked:s?s.checked:null };
    })()`);
}

app.whenReady().then(async () => {
    const consoleErrors = [];
    await session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (d, cb) => cb({ cancel: true }));
    const win = new BrowserWindow({
        width: 1440, height: 1000, show: true,
        webPreferences: { preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true }
    });
    win.webContents.on('console-message', (e, level, msg) => {
        if (level === 3) consoleErrors.push(String(msg).slice(0, 200));
    });
    const watchdog = setTimeout(() => { console.log('FAIL harness timeout'); app.exit(1); }, 90000);
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'settings' });
    const ready = await waitFor(win, `typeof VideoSettingsUI !== 'undefined' && typeof DesktopAdapter !== 'undefined'`);
    check('app boots with video settings and desktop adapters', ready, null);
    await js(win, `window.VideoSettingsUI.load(); DesktopAdapter.loadGpuStatus(); true`).catch(() => {});
    const initial = await waitFor(win, `document.getElementById('gpu-status-pill') && /GPU on/.test((document.getElementById('gpu-status-pill').querySelector('.vp-gpu-label')||document.getElementById('gpu-status-pill')).textContent)`);
    check('GPU-on default is visible in top bar', initial, await state(win));
    check('GPU switch starts checked', (await state(win)).checked === true, await state(win));

    // Disable and save through the public save path.
    await js(win, `document.getElementById('video-gpu-enabled').click(); window.VideoSettingsUI.save(); true`).catch(() => {});
    await sleep(600);
    const offState = await state(win);
    check('GPU-off is persisted in videoSettingsSave payload', lastSaved && lastSaved.gpuEnabled === false, lastSaved);
    check('GPU-off updates the top-bar pill', offState.pill === 'GPU off' && offState.pillState === 'off', offState);
    await js(win, `window.showView('jobs'); true`).catch(() => {});
    await sleep(400);
    const offJobs = await state(win);
    check('GPU-off updates the Active Jobs badge', offJobs.badge === 'GPU off' && offJobs.badgeState === 'off', offJobs);

    // Enable and save again.
    await js(win, `window.showView('settings'); document.getElementById('video-gpu-enabled').click(); window.VideoSettingsUI.save(); true`).catch(() => {});
    await sleep(600);
    const onState = await state(win);
    check('GPU-on is persisted in videoSettingsSave payload', lastSaved && lastSaved.gpuEnabled === true, lastSaved);
    check('GPU-on updates the top-bar pill', onState.pill === 'GPU on' && onState.pillState === 'on', onState);
    await js(win, `window.showView('jobs'); true`).catch(() => {});
    await sleep(400);
    const onJobs = await state(win);
    check('GPU-on updates the Active Jobs badge', onJobs.badge === 'GPU on' && onJobs.badgeState === 'on', onJobs);

    // No working hardware encoder while the switch stays on.
    encoders = ['libx264'];
    await js(win, `DesktopAdapter._gpuStatusRequested=false; DesktopAdapter._gpuEncoders=null; DesktopAdapter.loadGpuStatus(); true`).catch(() => {});
    await sleep(500);
    const unavailable = await state(win);
    check('GPU-on without a hardware encoder shows GPU unavailable',
        unavailable.pill === 'GPU unavailable' && unavailable.pillState === 'unavailable', unavailable);
    check('no console errors during GPU toggle', consoleErrors.length === 0, consoleErrors);
    clearTimeout(watchdog);
    console.log('SUMMARY round29-gpu-toggle pass=' + pass + ' fail=' + fail);
    app.exit(fail ? 1 : 0);
});
