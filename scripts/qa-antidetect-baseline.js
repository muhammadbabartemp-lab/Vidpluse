'use strict';
/* Real-Electron baseline harness: current sidebar before Anti-detect browser is added. */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-antidetect-baseline-'));
const SETTINGS = path.join(TMP, 'settings');
const OUT = path.join(ROOT, 'screenshots');
const BEFORE = path.join(OUT, 'before');
const AFTER = path.join(OUT, 'after');
fs.mkdirSync(SETTINGS, { recursive: true });
fs.mkdirSync(BEFORE, { recursive: true });
fs.mkdirSync(AFTER, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setPath('userData', path.join(TMP, 'userdata'));

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const STATE = 'populated';
const DIR = BEFORE;

const stubs = {
    'get-license': async () => null,
    'get-auth': async () => null,
    'save-auth': async () => true,
    'clear-auth': async () => true,
    'save-license': async () => true,
    'clear-license': async () => true,
    'get-device-id': async () => 'qa-device',
    'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}),
    'local-offline-session': async () => mk.offlineSession('qa-device'),
    'ota-status': async () => ({}),
    'ota-check': async () => ({}),
    'ota-restart': async () => ({}),
    'get-install-info': async () => ({}),
    'get-app-version': async () => '1.1.54',
    'get-config': async () => ({}),
    'set-config': async () => ({}),
    'get-system-info': async () => ({}),
    'avatars-list': async () => [],
    'stock-media-keys-get': async () => ({ ok: true, pexels: STATE === 'populated', pixabay: STATE === 'populated' }),
    'stock-media-keys-save': async () => ({ ok: true }),
    'video-settings-get': async () => ({ ok: true, settings: { resolution: '1080p', fps: '30', kbps: 6000 } }),
    'video-settings-save': async () => ({ ok: true }),
    'edge-voices': async () => ({}),
    'tiktok-voices': async () => ({}),
    'gvids-voices': async () => ({}),
    'image-presets-list': async () => ({ ok: true, presets: [] }),
    'caption-style-previews': async () => [],
    'niches-list': async () => [],
    'media-search': async () => ({ results: [] }),
    'jobs-list': async () => [],
    'youtube-status': async () => ({ ok: true, destinations: [] }),
    'youtube-queue': async () => ({ ok: true, items: [] }),
    'autopilot-state': async () => ({ ok: true, state: { channels: [], jobs: [], history: [], daily: [] } }),
    'autopilot-action': async () => ({ ok: true }),
    'flow-status': async () => ({ connected: STATE === 'populated' }),
    'flow-accounts-list': async () => ({ accounts: STATE === 'populated'
        ? [{ id: 'flow-1', email: 'studio@gmail.com', active: true }] : [] }),
    'antigravity-status': async () => ({
        online: STATE === 'populated',
        port: 8765,
        reason: STATE === 'populated' ? '' : 'Local engine executable was not found.',
        settings: {
            enabled: STATE === 'populated',
            primaryModel: 'gemini-3-flash',
            imagePromptModel: 'claude-sonnet-4-6',
            fallbackModel: 'gemini-3.5-flash-lite'
        },
        models: STATE === 'populated'
            ? ['gemini-3-flash', 'claude-sonnet-4-6', 'gemini-3.5-flash-lite', 'claude-3.5-sonnet']
            : [],
        accounts: STATE === 'populated'
            ? [{ file: 'ag-1.json', email: 'studio@gmail.com', type: 'antigravity', active: true }]
            : []
    }),
    'antigravity-accounts': async () => ({ accounts: [] }),
    'tiktok-accounts-list': async () => ({ accounts: STATE === 'populated'
        ? [{ id: 'tt-1', name: 'TikTok Studio', file: 'tt-1.json', active: true }] : [] }),
    'gvids-accounts-list': async () => ({ accounts: STATE === 'populated'
        ? [{ id: 'gv-1', name: 'Google Vids', file: 'gv-1.json', active: true }] : [] }),
    'ytc-accounts-get': async () => ({ ok: true, accounts: STATE === 'populated'
        ? [{ id: 'gmail-1', email: 'creator@gmail.com', connected: true, channelCount: 2, sessionConnected: true }] : [] })
};
Object.entries(stubs).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function js(win, code) { return win.webContents.executeJavaScript(code, true); }
async function waitFor(win, expr, tries = 50) {
    for (let i = 0; i < tries; i++) {
        try { if (await js(win, expr)) return true; } catch (_) {}
        await sleep(120);
    }
    return false;
}
async function shot(win, name) {
    await sleep(450);
    const height = Math.min(4200, Math.max(900, Number(await js(win, 'document.documentElement.scrollHeight')) || 900));
    const width = Math.max(320, Number(await js(win, 'document.documentElement.clientWidth')) || 1440);
    const file = path.join(DIR, `${name}_before.png`);
    const png = await win.webContents.capturePage({ x: 0, y: 0, width, height });
    fs.writeFileSync(file, png.toPNG());
    console.log('SHOT ' + file);
}

async function loadShell(win, mobile) {
    await js(win, `window.showView('generate'); true`);
    await waitFor(win, `!!document.getElementById('sidebar') && !!document.getElementById('view-generate')`);
    if (mobile) await js(win, `!!window.Dashboard && window.Dashboard.toggleMobileSidebar(true); true`);
    await js(win, `document.documentElement.scrollTop = 0; window.scrollTo(0,0); true`);
}

app.whenReady().then(async () => {
    const win = new BrowserWindow({
        width: 1440, height: 1000, show: true,
        webPreferences: { preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true }
    });
    win.webContents.on('console-message', (e, level, msg) => {
        if (level === 3) console.log('CONSOLE_ERROR ' + String(msg).slice(0, 240));
    });
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'settings' });
    await waitFor(win, `!!window.VideoSettingsUI && !!window.AntigravityUI`);
    await js(win, `(function(){var s=document.createElement('style');s.id='vp-qa-static';s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;opacity:1!important;visibility:visible!important}';document.head.appendChild(s);window.confirm=function(){return true};return true;})()`);

    const viewports = [
        ['desktop', 1440, 1000],
        ['tablet', 768, 1024],
        ['mobile', 375, 812]
    ];
    for (const [label, width, height] of viewports) {
        win.setContentSize(width, height);
        await sleep(300);
        await loadShell(win, label !== 'desktop');
        await sleep(350);
        await shot(win, `antidetect-shell_${label}`);
    }
    console.log('QA BASELINE out=' + DIR);
    app.exit(0);
}).catch((e) => {
    console.error(e && e.stack ? e.stack : String(e));
    app.exit(1);
});
