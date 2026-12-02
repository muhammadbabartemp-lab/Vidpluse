'use strict';
/* Real-Electron screenshot harness for Settings + Connect Accounts & AI Models. */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-settings-accounts-'));
const SETTINGS = path.join(TMP, 'settings');
const OUT = path.join(ROOT, 'screenshots');
const BEFORE = path.join(OUT, 'before');
const AFTER = path.join(OUT, 'after');
const PHASE = process.env.VP_UI_PHASE === 'after' ? 'after' : 'before';
// The genuine before PNGs are the baseline. Only an explicit reconstruction
// opt-in may write into screenshots/before/; after-phase captures are normal.
const BASELINE_OPT_IN = process.env.VP_BASELINE_SETTINGS_ACCOUNTS_BROKEN === '1';
if (PHASE === 'before' && !BASELINE_OPT_IN) {
    console.error('REFUSING_BEFORE_PHASE_WITHOUT_OPT_IN: set VP_BASELINE_SETTINGS_ACCOUNTS_BROKEN=1 before any before-phase capture.');
    process.exit(2);
}
fs.mkdirSync(SETTINGS, { recursive: true });
fs.mkdirSync(BEFORE, { recursive: true });
fs.mkdirSync(AFTER, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setPath('userData', path.join(TMP, 'userdata'));

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const STATE = process.env.VP_UI_STATE === 'empty' ? 'empty' : 'populated';
const DIR = PHASE === 'after' ? AFTER : BEFORE;
const suffix = PHASE + '_' + STATE;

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
    'get-system-info': async () => ({ availableEncoders: ['libx264'], cpuCores: 8 }),
    'groq-key-status': async () => ({ ok: true, configured: false, masked: null }),
    'groq-key-save': async () => ({ ok: true, configured: false, masked: null }),
    'avatars-list': async () => [],
    'visual-provider-prefs-get': async () => ({ ok: true, bing: true, google: STATE === 'populated',
        web: { bing: true, google: STATE === 'populated' },
        stock_images: { gvids: true, commons: true, nasa: true },
        stock_videos: { gvids: true, commons: true, archive: true } }),
    'visual-provider-prefs-save': async (event, payload) => Object.assign({ ok: true }, payload || {}),
    'video-settings-get': async () => ({ ok: true, settings: { resolution: '1080p', fps: '30', kbps: 6000, gpuEnabled: true } }),
    'video-settings-save': async () => ({ ok: true }),
    'edge-voices': async () => ({}),
    'tiktok-voices': async () => ({}),
    'gvids-voices': async () => ({}),
    'image-presets-list': async () => ({ ok: true, presets: [] }),
    'character-lock-image-save': async () => ({ ok: true, path: 'qa-portrait.png' }),
    'character-lock-image-get': async () => ({ ok: true, path: '' }),
    'character-lock-image-clear': async () => ({ ok: true }),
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
// Electron 33's second executeJavaScript arg is `userGesture`, NOT `awaitPromise`.
// Async work is therefore driven by explicit completion flags polled via waitFor().
async function js(win, code) { return win.webContents.executeJavaScript(code, true); }

async function waitFor(win, expr, tries = 60) {
    for (let i = 0; i < tries; i++) {
        try { if (await js(win, expr)) return true; } catch (_) {}
        await sleep(100);
    }
    return false;
}

// Wait until the renderer has committed a fresh frame after DOM mutations.
async function waitPaint(win) {
    try {
        await js(win, `window.__qaPainted=false; requestAnimationFrame(()=>requestAnimationFrame(()=>{window.__qaPainted=true})); true`);
        if (await waitFor(win, `window.__qaPainted===true`, 20)) return;
    } catch (_) {}
    // rAF can stall briefly for a backgrounded window; capturePage still forces a paint.
    await sleep(150);
}

// Run async UI loads and wait for their promises to settle deterministically.
async function runLoad(win, expression) {
    await js(win, `window.__qaLoadDone=false; Promise.all(${expression}).then(function(){window.__qaLoadDone=true;}).catch(function(){window.__qaLoadDone=true;}); true`);
    if (!await waitFor(win, `window.__qaLoadDone===true`, 80)) console.log('LOAD_WAIT_FAILED');
}

async function shot(win, name, viewportWidth, viewportHeight) {
    await waitPaint(win);
    // capturePage only returns a viewport-sized region, so temporarily grow the
    // window to include the full view (mobile state-specific content is below the fold).
    const scrollHeight = Number(await js(win, 'document.documentElement.scrollHeight')) || viewportHeight;
    const captureHeight = Math.min(4200, Math.max(viewportHeight, scrollHeight));
    const grew = captureHeight > viewportHeight;
    if (grew) {
        win.setContentSize(viewportWidth, captureHeight);
        if (!await waitFor(win, `Math.abs(window.innerHeight - ${captureHeight}) <= 1`, 30)) console.log('CAPTURE_RESIZE_FAILED ' + name);
        await waitPaint(win);
    }
    const file = path.join(DIR, `${name}_${suffix}.png`);
    let png = null;
    for (let i = 0; i < 5; i++) {
        try {
            const image = await win.webContents.capturePage({ x: 0, y: 0, width: viewportWidth, height: captureHeight });
            const candidate = image.toPNG();
            if (candidate && candidate.length > 1000) { png = candidate; break; }
        } catch (e) { console.log('CAPTURE_RETRY ' + name + ' ' + String(e).slice(0, 120)); }
        await sleep(200);
        await waitPaint(win);
    }
    if (!png) throw new Error('capturePage produced an empty PNG for ' + name);
    fs.writeFileSync(file, png);
    console.log('SHOT ' + file + ' bytes=' + png.length + ' ' + viewportWidth + 'x' + captureHeight);
    if (grew) {
        win.setContentSize(viewportWidth, viewportHeight);
        await waitFor(win, `Math.abs(window.innerHeight - ${viewportHeight}) <= 1`, 30);
    }
}

async function loadView(win, view, readyExpr) {
    const other = view === 'settings' ? 'antigravity' : 'settings';
    await js(win, `window.showView(${JSON.stringify(view)}); true`);
    const ok = await waitFor(win, readyExpr);
    if (!ok) console.log('WAIT_FAILED ' + view);
    // Pin the intended view so a late async re-render cannot switch it back.
    await js(win, `document.getElementById('view-${view}').style.display='block'; document.getElementById('view-${other}').style.display='none'; document.documentElement.scrollTop = 0; window.scrollTo(0,0); true`);
    // Poll the computed display instead of sampling it once: the view's
    // controller (and, for antigravity, its lazy script) may still be settling.
    const visible = await waitFor(win, `getComputedStyle(document.getElementById('view-${view}')).display !== 'none' && getComputedStyle(document.getElementById('view-${other}')).display === 'none'`, 30);
    if (!visible) console.log('WRONG_VIEW ' + view);
}

// State-specific content must be present before any capture.
async function waitState(win, view) {
    const expr = view === 'settings'
        ? `!!document.getElementById('video-gpu-enabled') && !!document.getElementById('video-settings-resolution')`
        : (STATE === 'populated'
            ? `document.getElementById('antigravity-panel-container').textContent.indexOf('studio@gmail.com') !== -1`
            : `document.getElementById('antigravity-panel-container').textContent.indexOf('Local engine executable was not found') !== -1`);
    if (!await waitFor(win, expr, 60)) console.log('STATE_WAIT_FAILED ' + view + '/' + STATE);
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
        if (!await waitFor(win, `Math.abs(window.innerWidth - ${width}) <= 1`, 30)) console.log('RESIZE_WAIT_FAILED ' + label);

        await loadView(win, 'settings', `document.getElementById('view-settings').style.display === 'block' && !!document.getElementById('video-settings-resolution')`);
        await runLoad(win, `[window.VideoSettingsUI.load()]`);
        await waitState(win, 'settings');
        await shot(win, `settings_${label}`, width, height);

        await loadView(win, 'antigravity', `document.getElementById('view-antigravity').style.display === 'block' &&
          !!document.getElementById('antigravity-panel-container') &&
          !!window.AntigravityUI && typeof window.AntigravityUI.refresh === 'function'`);
        await runLoad(win, `[window.AntigravityUI.refresh()]`);
        await waitState(win, 'antigravity');
        await shot(win, `connect-accounts-ai-models_${label}`, width, height);
    }
    console.log('QA VISUAL ' + PHASE + '/' + STATE + ' out=' + DIR);
    app.exit(0);
}).catch((e) => {
    console.error(e && e.stack ? e.stack : String(e));
    app.exit(1);
});
