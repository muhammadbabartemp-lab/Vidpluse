/**
 * VidPulse AI Desktop - Main Electron Process
 * Direct Production Cloud Integration with Local Hardware Acceleration & Native Bridges.
 * Zero Localhost / Zero Local Server - 100% Clean Cloud Experience.
 */

const { app, BrowserWindow, BrowserView, ipcMain, dialog, shell, safeStorage, screen, session, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
// ROUND 55 - actionIds for Analyze stage events are generated here, never hardcoded.
const crypto = require('crypto');

const config = require('./config');
const HardwareDetector = require('./src/utils/hardware');
const LocalPipelineWorker = require('./src/engine/localPipelineWorker');
const apiClient = require('./src/engine/apiClient');
const jobQueue = require('./src/engine/jobQueue');
const videoSettings = require('./src/engine/videoSettings');
// ROUND 29 - Groq key is main-process only; IPC returns status/masked previews only.
const groqKeyStore = require('./src/engine/groqKeyStore');
const groqKeyProbe = require('./src/engine/groqKeyProbe');
const groqCaptionEngine = require('./src/engine/groqCaptionEngine');
// ROUND 40 - YouTube Data API key is main-process only; IPC never returns the key.
const youtubeDataApiKey = require('./src/engine/youtubeDataApiKey');
const youtubeDataApi = require('./src/engine/youtubeDataApi');
// Anti Detect Browser — proxy reachability test. Main-process only; the engine accepts
// { type, host, port } and never handles credentials.
const proxyTestEngine = require('./src/engine/proxyTestEngine');
const AssetManager = require('./src/engine/assetManager');
const AntigravityManager = require('./src/engine/antigravityManager');
// ROUND 49: all Autopilot workspace artifacts are generated in the main
// process, where the saved Antigravity session is available.
const autopilotAiWorkspace = require('./src/engine/autopilotAiWorkspace');
const ProfileCleanup = require('./src/engine/profileCleanup');
// ROUND 27 — Anti-detect profiles now launch real Google Chrome windows; the engine
// owns the profile registry and all IPC stays here.
const antidetectEngine = require('./src/engine/antidetectEngine');
// Engine methods already return { ok, ... } or { ok:false, code, message }; only unexpected
// throws are wrapped. Never echo cookie values or proxy credentials into logs.
const adCall = async (method, ...args) => {
    try { return await antidetectEngine[method](...args); }
    catch (err) { return { ok: false, code: 'E_INTERNAL', message: (err && err.message) || 'Anti-detect operation failed.' }; }
};
// Local license helpers (activate/check/offline session) — no server, no network.
const MasterKeys = require('./ota/master-keys');
// Shared local-only host blocklist (no literal duplicated here).
const { isLegacySiteUrl } = require('./src/engine/localOnly');

// TikTok & Google Vids voice engines (accounts + TTS). Loaded lazily so a missing
// module never crashes the app: handlers answer { ok:false, code:'engine-missing' } instead.
const lazyEngine = (modulePath, relayChannel) => () => {
    try {
        const M = require(modulePath);
        // The engines emit account changes; main relays them to the window (never double-send)
        if (relayChannel && M && typeof M.on === 'function' && !M.__vpRelayAttached) {
            M.__vpRelayAttached = true;
            M.on(relayChannel, (data) => {
                if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(relayChannel, data);
            });
        }
        return M;
    } catch (err) {
        console.warn('[Vids] Engine unavailable:', modulePath, '-', err.message);
        return null;
    }
};
const getTiktokAccounts = lazyEngine('./src/engine/tiktokAccountManager', 'tiktok:account-updated');
const getTiktokTts = lazyEngine('./src/engine/tiktokTtsEngine');
const getGvidsAccounts = lazyEngine('./src/engine/gvidsAccountManager', 'gvids:account-updated');
const getGvidsTts = lazyEngine('./src/engine/gvidsTtsEngine');

// ROUND 9 engines (autopilot / YouTube publishing / stock media) are loaded on demand.
// A missing or broken module must never stop startup: callers get {ok:false,code:'engine-unavailable'}.
const r9Unavailable = () => ({ ok: false, error: 'engine not available', code: 'engine-unavailable' });
const r9Fail = (err) => ({ ok: false, error: (err && err.message) || String(err), ...(err && err.code ? { code: err.code } : {}) });
const lazyRound9 = (modulePath) => () => {
    try {
        return require(modulePath);
    } catch (err) {
        console.warn('[Round9] Engine unavailable:', modulePath, '-', err.message);
        return null;
    }
};
const getAutopilotEngine = lazyRound9('./src/engine/autopilotEngine');
const getAutopilotStore = lazyRound9('./src/engine/autopilotStore');
const getAutopilotScheduler = lazyRound9('./src/engine/autopilotScheduler');
const getYoutubePublish = lazyRound9('./src/engine/youtubePublishEngine');
const getYoutubeChannels = lazyRound9('./src/engine/youtubeChannelManager');
const getYoutubeClips = lazyRound9('./src/engine/youtubeClipEngine');
const getStockMedia = lazyRound9('./src/engine/stockMediaEngine');
// Optional YouTube scheduler module: stay quiet when a build does not ship it.
const getYoutubeScheduler = () => {
    if (!fs.existsSync(path.join(__dirname, 'src', 'engine', 'youtubeScheduler.js'))) return null;
    return lazyRound9('./src/engine/youtubeScheduler')();
};
const r9Call = async (getter, method, ...args) => {
    const M = getter();
    if (!M || typeof M[method] !== 'function') return r9Unavailable();
    try { return await M[method](...args); } catch (err) { return r9Fail(err); }
};
// Wrap a plain engine result in the contract's { ok:true, ... } shape; keep engine failures intact.
const r9Ok = (value, key, fallback) => {
    if (value && typeof value === 'object' && value.ok === false) return value;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        if (!key || Object.prototype.hasOwnProperty.call(value, key)) return { ok: true, ...value };
        return { ok: true, ...value, [key]: fallback };
    }
    return { ok: true, [key || 'result']: value };
};
// ROUND 40 - hand the real job queue to the lazily loaded Autopilot engine once,
// before any run-start/dispatch action. Builder-pipeline adds engine.setJobQueue.
let autopilotQueueAttached = false;
function ensureAutopilotJobQueue() {
    if (autopilotQueueAttached) return;
    try {
        const ap = getAutopilotEngine();
        if (ap && typeof ap.setJobQueue === 'function') {
            ap.setJobQueue(jobQueue);
            autopilotQueueAttached = true;
        }
    } catch (err) {
        console.warn('[Round9] Autopilot job queue injection failed:', err.message);
    }
}

// ROUND 62: hand the real Google Flow renderer to the Autopilot engine as a
// plain function. No new IPC channel: secrets and Electron stay in main.js.
// A disconnected Flow account is reported as a typed result, never a throw.
function installAutopilotThumbnailGenerator() {
    try {
        const ap = getAutopilotEngine();
        if (!ap || typeof ap.setThumbnailImageGenerator !== 'function') return;
        let FlowAccountManager;
        let FlowImageEngine;
        try {
            FlowAccountManager = require('./src/engine/flowAccountManager');
            FlowImageEngine = require('./src/engine/flowImageEngine');
        } catch (err) {
            console.warn('[Round9] Flow thumbnail engine unavailable:', err.message);
            ap.setThumbnailImageGenerator(async () => ({
                ok: false, code: 'flow-unavailable', message: 'Google Flow is not connected.', items: [],
            }));
            return;
        }
        ap.setThumbnailImageGenerator(async (request) => {
            try {
                const account = typeof FlowAccountManager.getActiveAccount === 'function'
                    ? FlowAccountManager.getActiveAccount() : null;
                if (!account || account.disabled === true) {
                    return { ok: false, code: 'flow-not-connected', message: 'Google Flow is not connected.', items: [] };
                }
                const safe = (value, fallback) => String(value || fallback)
                    .replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80) || fallback;
                const channelId = safe(request && request.channelId, 'channel');
                const taskId = safe(request && request.taskId, 'task');
                const dir = path.join(app.getPath('userData'), 'autopilot-thumbnails', channelId, taskId);
                fs.mkdirSync(dir, { recursive: true });
                const source = Array.isArray(request && request.items) ? request.items.slice(0, 6) : [];
                const flowItems = source.map((item, index) => ({
                    key: String((item && item.id) || (index + 1)),
                    prompt: String((item && item.prompt) || '').slice(0, 12000),
                    outPath: path.join(dir, 'variant_' + (index + 1)),
                }));
                const result = await FlowImageEngine.generate(flowItems, {
                    aspectRatio: '16:9', style: '', onProgress: () => {},
                });
                return {
                    ok: true,
                    source: 'flow',
                    items: flowItems.map((item, index) => {
                        const row = (result && result[item.key]) || {};
                        const rawPath = row.path ? String(row.path) : '';
                        const exists = !!rawPath && fs.existsSync(rawPath);
                        return {
                            id: String((source[index] && source[index].id) || item.key),
                            path: exists ? rawPath : null,
                            error: row.error ? String(row.error).slice(0, 300)
                                : (rawPath && !exists ? 'Google Flow returned a missing image file.' : null),
                        };
                    }),
                };
            } catch (err) {
                return {
                    ok: false, code: 'flow-failed',
                    message: String((err && err.message) || 'Google Flow image generation failed.').slice(0, 300),
                    items: [],
                };
            }
        });
    } catch (err) {
        console.warn('[Round9] Autopilot Flow thumbnail injection failed:', err.message);
    }
}

// Set Windows App User Model ID so Taskbar groups and displays the custom brand icon properly
app.setAppUserModelId('com.vidpulse.studio');

let mainWindow = null;

// ---------------------------------------------------------------------------
// Anti-detect chrome shell. The engine owns the profile session, proxy,
// fingerprint and tab state; main.js owns the native window chrome and the
// registry behind the two deliberately non-antidetect chrome channels.
// ---------------------------------------------------------------------------
const AD_CHROME_BAR_HEIGHT = 84;
const adChromeWindows = new Map();   // windowId -> { windowId, win, profileId }
let adChromeDispatch = null;         // installed by antidetectEngine.init()
// Extension manager: a separate small window per profile. Registry keys are the
// owner chrome windowId that requested it (also passed to the preload), so the
// single non-antidetect IPC channel can validate every command before dispatch.

// BrowserView has no isDestroyed() in some Electron builds; webContents does.
const viewIsDestroyed = (view) => {
    const wc = view && view.webContents;
    return !wc || (typeof wc.isDestroyed === 'function' && wc.isDestroyed());
};

function createAntidetectChromeWindow(spec) {
    const s = spec || {};
    const icon = s.icon;
    const win = new BrowserWindow({
        width: 1280,
        height: 820,
        show: true,
        skipTaskbar: false,
        autoHideMenuBar: true,
        backgroundColor: '#f8f9fa',
        title: s.title || 'Anti-detect browser',
        ...(icon ? { icon } : {}),
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            webSecurity: true,
            preload: path.join(__dirname, 'src', 'engine', 'antidetectChromePreload.js'),
            additionalArguments: Array.isArray(s.additionalArguments) ? s.additionalArguments : [],
            session: session.defaultSession
        }
    });
    try { if (icon) win.setIcon(icon); } catch (_) {}
    try { win.setMenuBarVisibility(false); } catch (_) {}
    try { win.setSkipTaskbar(false); } catch (_) {}
    // Windows groups windows by AppUserModelID. A per-profile id gives each
    // profile its own taskbar button instead of merging with the studio.
    try {
        if (process.platform === 'win32' && typeof win.setAppDetails === 'function') {
            win.setAppDetails({
                appId: 'com.vidpulse.antidetect.profile.' + String(s.safeId || 'default'),
                appIconPath: icon || '',
                appIconIndex: 0
            });
        }
    } catch (_) { /* taskbar grouping is best-effort */ }
    const view = new BrowserView({ webPreferences: s.viewWebPreferences });
    win.addBrowserView(view);
    const layout = () => {
        try {
            if (win.isDestroyed() || viewIsDestroyed(view)) return;
            const b = win.getBounds();
            view.setBounds({
                x: 0, y: AD_CHROME_BAR_HEIGHT,
                width: b.width, height: Math.max(100, b.height - AD_CHROME_BAR_HEIGHT)
            });
        } catch (_) { /* resize is best-effort */ }
    };
    layout();
    win.on('resize', layout);
    const shellFile = path.join(__dirname, 'src', 'app', 'assets', 'antidetect-browser.html');
    const loaded = win.loadFile(shellFile);
    if (loaded && typeof loaded.catch === 'function') loaded.catch(() => {});
    return { win, view };
}

const adChromeHooks = {
    setChromeDispatcher(fn) { adChromeDispatch = fn; },
    createChromeWindow(spec) { return createAntidetectChromeWindow(spec); },
    registerChromeWindow(record) { adChromeWindows.set(record.windowId, record); },
    unregisterChromeWindow(windowId) { adChromeWindows.delete(Number(windowId)); },
    pushChromeState(windowId, payload) {
        const record = adChromeWindows.get(Number(windowId));
        if (!record || !record.win || record.win.isDestroyed()) return;
        try { record.win.webContents.send('ad-chrome-state', payload); } catch (_) {}
    }
};

// Errors nobody caught: log them (to the console and userData/logs/main-errors.log) instead of
// showing Electron's crash dialog. The app keeps running; a broken start is still rolled back by
// the quick-update loader because markGood() is never reached.
function logMainError(kind, err) {
    try {
        const text = `[${new Date().toISOString()}] ${kind}: ${(err && err.stack) || err}\n`;
        console.error(`[Main] ${kind}:`, err);
        const dir = path.join(app.getPath('userData'), 'logs');
        fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, 'main-errors.log');
        try { if (fs.statSync(file).size > 2 * 1024 * 1024) fs.rmSync(file, { force: true }); } catch (_) {}
        fs.appendFileSync(file, text);
    } catch (_) { /* logging must never throw */ }
}
process.on('uncaughtException', (err) => logMainError('Uncaught exception', err));
process.on('unhandledRejection', (reason) => logMainError('Unhandled promise rejection', reason));

// One copy of the app at a time: a second launch focuses the open window and quits.
// After "Restart to update" the old copy may still be closing, so a relaunched copy retries briefly.
const RELAUNCH_FLAG = '--vp-relaunch';
// (Installed app only: a development copy run with `electron .` may sit next to the installed one.)
let gotSingleLock = true;
try {
    if (app.isPackaged || process.env.VIDPULSE_SINGLE_INSTANCE === '1') gotSingleLock = app.requestSingleInstanceLock();
    if (!gotSingleLock && process.argv.includes(RELAUNCH_FLAG)) {
        const waitCell = new Int32Array(new SharedArrayBuffer(4));
        for (let i = 0; i < 40 && !gotSingleLock; i++) {
            Atomics.wait(waitCell, 0, 0, 250);
            gotSingleLock = app.requestSingleInstanceLock();
        }
    }
} catch (err) {
    console.warn('[Main] Single-instance lock unavailable:', err.message);
    gotSingleLock = true;
}
if (!gotSingleLock) {
    // The quick-update loader counted this launch as a boot attempt before we got here. The copy
    // that holds the lock is running this same code fine, so undo that count; otherwise a few extra
    // double-clicks would make the loader roll a good update back.
    try {
        const ota = global.VIDPULSE_OTA;
        if (ota && typeof ota.markGood === 'function') ota.markGood();
    } catch (_) {}
    app.quit();
    return;   // CommonJS module: stop here, the running copy takes over
}
app.on('second-instance', () => {
    try {
        if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.focus();
        }
    } catch (_) {}
});

/** Restart into the same app (marked so the new copy waits for this one to release the lock) */
function relaunchApp() {
    try {
        const args = process.argv.slice(1).filter(a => a !== RELAUNCH_FLAG).concat([RELAUNCH_FLAG]);
        app.relaunch({ args });
    } catch (_) {
        app.relaunch();
    }
    app.exit(0);
}

// Quick updates (set by bootstrap.js; missing when main.js is started directly during development)
const OTA = global.VIDPULSE_OTA || null;
const codeVersion = () => (OTA ? OTA.codeVersion : app.getVersion());

const isWebUrl = (url) => /^https?:\/\//i.test(String(url || ''));
// isLegacySiteUrl comes from src/engine/localOnly: the legacy host (including
// subdomains) is never opened, redirected to, or requested. Other services
// (Google/TikTok/Speechma/CDN/Edge) are unaffected.

// Enable Hardware GPU Acceleration for 60FPS WebGPU & Canvas Rendering
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-features', 'VaapiVideoDecoder,CanvasOopif');
app.commandLine.appendSwitch('disable-pinch');

// Opt-in, local-only CDP for Playwright. Normal launches expose no debugging port.
// Parsing mirrors antidetectEngine.cdpPortFromEnv() so state().automation agrees.
const adDebugPortRaw = process.env.VIDPULSE_ANTIDETECT_DEBUG_PORT;
if (adDebugPortRaw !== undefined && adDebugPortRaw !== null && /^\d+$/.test(String(adDebugPortRaw))) {
    const adDebugPort = Number(adDebugPortRaw);
    if (Number.isInteger(adDebugPort) && adDebugPort >= 1024 && adDebugPort <= 65535) {
        app.commandLine.appendSwitch('remote-debugging-port', String(adDebugPort));
        app.commandLine.appendSwitch('remote-debugging-address', '127.0.0.1');
    }
}

/**
 * Create Main Desktop Window loading Live Production Cloud directly
 */
function createWindow() {
    const iconPath = path.join(__dirname, 'build', 'icon.png');
    const fallbackPng = path.join(__dirname, 'src', 'app', 'assets', 'img', 'icon-512.png');
    const chosenIcon = fs.existsSync(iconPath) ? iconPath : (fs.existsSync(fallbackPng) ? fallbackPng : undefined);

    // Fit the screen the app opens on: small laptops (1366x768, or 1080p at 125-150% scaling) get a window
    // that fits, large screens the usual size
    const work = screen.getPrimaryDisplay().workAreaSize;
    const smallScreen = work.width < 1500 || work.height < 900;
    mainWindow = new BrowserWindow({
        width: Math.min(1440, Math.round(work.width * 0.94)),
        height: Math.min(920, Math.round(work.height * 0.94)),
        minWidth: Math.min(960, work.width),
        minHeight: Math.min(600, work.height),
        show: false,
        backgroundColor: '#060608',
        icon: chosenIcon,
        frame: true,
        title: 'VidPulse AI Studio',
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
            // preload.js only uses contextBridge + ipcRenderer, which work in the sandbox
            sandbox: true,
            webSecurity: true
        }
    });

    if (chosenIcon) {
        mainWindow.setIcon(chosenIcon);
    }

    mainWindow.setMenuBarVisibility(false);

    // ROUND 17: engine pushes 'antidetect-profile-event' through this window reference.
    antidetectEngine.init(mainWindow, adChromeHooks);

    /**
     * Rock-solid fixed 1.0 (100% native scale).
     * We avoid calling setVisualZoomLevelLimits, setLayoutZoomLevelLimits, or hooking into
     * native window resize/unmaximize/maximize events, which triggers Chromium's DPI multiplier bug.
     * Chromium naturally and cleanly manages window resizing without changing page scale.
     */
    mainWindow.once('ready-to-show', () => {
        if (smallScreen) mainWindow.maximize();
        try {
            mainWindow.webContents.setZoomFactor(1.0);
        } catch (_) {}
        mainWindow.show();
    });

    // Prevent accidental gesture/wheel zoom events from changing webContents scale
    mainWindow.webContents.on('zoom-changed', (event) => {
        event.preventDefault();
    });

    // Optional manual adjustments: Ctrl+ / Ctrl- to zoom, Ctrl+0 to reset to standard 1.0
    mainWindow.webContents.on('before-input-event', (event, input) => {
        if (input.control || input.meta) {
            if (input.key === '=' || input.key === '+') {
                event.preventDefault();
                const cur = mainWindow.webContents.getZoomFactor();
                mainWindow.webContents.setZoomFactor(Math.min(1.3, Math.round((cur + 0.05) * 100) / 100));
            } else if (input.key === '-' || input.key === '_') {
                event.preventDefault();
                const cur = mainWindow.webContents.getZoomFactor();
                mainWindow.webContents.setZoomFactor(Math.max(0.7, Math.round((cur - 0.05) * 100) / 100));
            } else if (input.key === '0') {
                event.preventDefault();
                try {
                    mainWindow.webContents.setZoomFactor(1.0);
                } catch (_) {}
            }
        }
    });

    // The app's own pages (dashboard, editor) are local files and navigate in-app;
    // unrelated web links open in the OS browser; legacy site links are refused
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
        if (isWebUrl(url) && !isLegacySiteUrl(url)) shell.openExternal(url);
        return { action: 'deny' };
    });

    mainWindow.webContents.on('will-navigate', (event, url) => {
        if (url.startsWith('file:') && (url.includes('index.html') || url.includes('editor.html'))) return;
        event.preventDefault();
        if (isWebUrl(url) && !isLegacySiteUrl(url)) shell.openExternal(url);
    });

    // Load 100% Local Application Dashboard (Runs on local hardware, ZERO VPS dispatching)
    const localDashboard = path.join(__dirname, 'src', 'app', 'index.html');
    console.log(`[Main] Loading 100% Local Standalone App: ${localDashboard}`);
    mainWindow.loadFile(localDashboard);
    // The app opened fine on this code: a quick update that got this far is kept
    if (OTA) mainWindow.webContents.once('did-finish-load', () => setTimeout(() => OTA.markGood(), 15000));

    if (process.env.CAPTURE_SCREENSHOTS === '1' || process.argv.includes('--capture-screenshots')) {
        try {
            require('../tools/screenshot_runner')(mainWindow, app);
        } catch (e) {
            console.error('[Main] Failed to load screenshot runner:', e);
        }
    }

    // Fallback error page if internet is offline
    mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription) => {
        console.warn('[Main] Failed to load URL:', errorDescription);
        if (errorCode === -105 || errorCode === -106 || errorCode === -102) {
            mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`
                <!DOCTYPE html>
                <html>
                <head>
                    <title>Local-only build - VidPulse AI</title>
                    <style>
                        body { background: #060608; color: #E2E8F0; font-family: sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; text-align: center; }
                        .box { max-width: 420px; padding: 2rem; background: #0F172A; border: 1px solid rgba(190,255,0,0.3); border-radius: 20px; box-shadow: 0 0 40px rgba(0,0,0,0.8); }
                        h2 { color: #BEFF00; margin: 0 0 10px 0; }
                        p { color: #94A3B8; font-size: 0.9rem; margin: 0 0 20px 0; line-height: 1.5; }
                        button { background: #BEFF00; color: #000; border: none; font-weight: 800; padding: 10px 24px; border-radius: 999px; cursor: pointer; }
                    </style>
                </head>
                <body>
                    <div class="box">
                        <h2>Local app file failed to load</h2>
                        <p>This build does not need an internet connection. Restart VidPulse AI Studio to reload its local files.</p>
                        <button onclick="location.reload()">Reload local app</button>
                    </div>
                </body>
                </html>
            `)}`);
        }
    });

    mainWindow.on('closed', () => {
        mainWindow = null;
    });
}

// App Lifecycle
app.whenReady().then(async () => {
    // Caption styles and AI picture styles: the wizard asks for both the moment the page loads,
    // so the redirect to the local lists must be in place before the window opens
    // (see src/engine/presetRedirect.js). Never blocks the window.
    try {
        require('./src/engine/presetRedirect').installPresetRedirect(require('electron').session.defaultSession)
            .catch((err) => console.warn('[Presets] Local preset lists unavailable:', err.message));
    } catch (err) {
        console.warn('[Presets] Redirect setup failed:', err.message);
    }

    // BUG-023: managed browsers are spawned detached and survive app restarts. Kill stale
    // ones bound to our profile roots before opening the window, so a fresh session never
    // fights an old process over profile/cache files. Non-blocking on failure (5s max).
    try {
        const cleanup = await ProfileCleanup.killStaleProfileBrowsers();
        console.log(`[ProfileCleanup] ${cleanup.ok ? 'ok' : 'failed'}: killed ${cleanup.killed || 0} stale browser process(es)${cleanup.error ? ' - ' + cleanup.error : ''}`);
    } catch (err) {
        console.warn('[ProfileCleanup] Unexpected error:', err && err.message ? err.message : err);
    }

    createWindow();

    // Test the GPU video encoders in the background, so the first render does not wait for it
    setTimeout(() => HardwareDetector.ensureEncoders().catch(() => {}), 4000);

    // Auto-boot local Antigravity AI proxy daemon immediately on software start
    AntigravityManager.ensureProxyRunning().catch((err) => console.warn('[Antigravity] Auto-start proxy error:', err.message));

    // Quick updates are disabled in this local-only build: no scheduled check,
    // no download, no "ready" event. ota-ready is intentionally never sent.
    console.log(`[Main] VidPulse ${codeVersion()} (local-only, updates disabled)`);
});

// ROUND 9: attach emitters and start both schedulers only after the window exists, off the
// startup path. Each step is guarded so a broken engine cannot delay or crash the app.
function sendRound9Event(channel, data) {
    try {
        const focused = BrowserWindow.getFocusedWindow();
        const targets = (focused && !focused.isDestroyed()) ? [focused] : BrowserWindow.getAllWindows();
        // Upload progress belongs to the main window even while an anti-detect
        // Chrome window has focus; otherwise the publishing table goes stale.
        if (channel === 'youtube-progress' && mainWindow && !mainWindow.isDestroyed() && !targets.includes(mainWindow)) {
            targets.push(mainWindow);
        }
        for (const win of targets) {
            try { if (!win.isDestroyed()) win.webContents.send(channel, data); } catch (_) {}
        }
    } catch (_) {}
}
function initRound9() {
    try {
        const ap = getAutopilotEngine();
        ensureAutopilotJobQueue();
        installAutopilotThumbnailGenerator();
        if (ap && typeof ap.setEmitter === 'function') {
            ap.setEmitter((type, payload) => {
                // ROUND 55: stage events already carry the complete flat shape.
                // Forward them as-is so the renderer tracker can read evt.stage
                // directly; legacy events keep the original wrapped shape.
                if (type === 'stage' && payload && payload.type === 'stage') {
                    sendRound9Event('autopilot-event', payload);
                    return;
                }
                sendRound9Event('autopilot-event', { type, payload });
            });
        }
    } catch (err) { console.warn('[Round9] Autopilot emitter setup failed:', err.message); }
    try {
        const yt = getYoutubePublish();
        if (yt && typeof yt.setEmitter === 'function') {
            yt.setEmitter((type, payload) => sendRound9Event('youtube-progress', payload === undefined ? { type } : payload));
        }
        if (yt && typeof yt.startScheduler === 'function') yt.startScheduler();
    } catch (err) { console.warn('[Round9] YouTube emitter setup failed:', err.message); }
    try {
        const yc = getYoutubeChannels();
        if (yc && typeof yc.setEmitter === 'function') {
            yc.setEmitter((type, payload) => sendRound9Event('ytc-event', { type, payload }));
        }
    } catch (err) { console.warn('[Round9] YouTube Channels emitter setup failed:', err.message); }
    try {
        const sched = getAutopilotScheduler();
        if (sched && typeof sched.start === 'function') sched.start();
    } catch (err) { console.warn('[Round9] Autopilot scheduler start failed:', err.message); }
    try {
        const ytSched = getYoutubeScheduler();
        if (ytSched && typeof ytSched.start === 'function') ytSched.start();
    } catch (err) { console.warn('[Round9] YouTube scheduler start failed:', err.message); }
    // Touch the state file once so a missing/corrupt file becomes safe defaults (never fatal).
    try {
        const store = getAutopilotStore();
        if (store && typeof store.load === 'function') Promise.resolve(store.load()).catch((err) => console.warn('[Round9] Autopilot state load failed:', err.message));
    } catch (err) { console.warn('[Round9] Autopilot state load failed:', err.message); }
}
app.whenReady().then(() => setTimeout(initRound9, 0));

ipcMain.handle('ota-status', async () => ({
    base: app.getVersion(), running: app.getVersion(), pending: null, ready: null, bad: [], localOnly: true
}));
ipcMain.handle('ota-check', async () => ({ status: 'local-only' }));
// Videos being made right now (queue job, or a storyboard prepared directly through 'prepare-storyboard')
let directPrepares = 0;
function busyWithVideo() {
    try {
        if (directPrepares > 0) return true;
        const r = jobQueue && jobQueue.running;
        return !!(r && r.status !== 'paused');
    } catch (_) {
        return false;
    }
}
ipcMain.handle('ota-restart', async (event, force) => {
    if (!force && busyWithVideo()) {
        return { ok: false, reason: 'busy', message: 'A video is being made right now. Finish or pause the running video first, then restart to update.' };
    }
    stopChildProcesses();
    relaunchApp();
    return { ok: true };
});

// Stop the processes this app started (Antigravity proxy + sign-in helper) so a reinstall never
// meets locked files. Only our own children by PID, plus a best-effort sweep of cli-proxy-api.exe
// copies running from this installation's resources\bin folder.
let childrenStopped = false;
function stopChildProcesses() {
    if (childrenStopped) return;
    childrenStopped = true;
    let pids = [];
    try {
        if (typeof AntigravityManager.getChildPids === 'function') pids = AntigravityManager.getChildPids() || [];
        if (typeof AntigravityManager.shutdown === 'function') AntigravityManager.shutdown();
    } catch (err) {
        console.warn('[Main] Could not stop the AI engine:', err.message);
    }
    if (process.platform !== 'win32') return;
    try {
        const { spawn } = require('child_process');
        for (const pid of pids) {
            if (!Number.isInteger(pid) || pid <= 0) continue;
            const k = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', detached: true });
            k.on('error', () => {});
            k.unref();
        }
        if (app.isPackaged && process.resourcesPath) {
            const binDir = path.join(process.resourcesPath, 'bin');
            const ps = `Get-Process -Name 'cli-proxy-api' -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith('${binDir.replace(/'/g, "''")}', [System.StringComparison]::OrdinalIgnoreCase) } | Stop-Process -Force -ErrorAction SilentlyContinue`;
            const k = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, stdio: 'ignore', detached: true });
            k.on('error', () => {});
            k.unref();
        }
    } catch (err) {
        console.warn('[Main] Could not stop helper processes:', err.message);
    }
}
app.on('before-quit', () => stopChildProcesses());
app.on('will-quit', () => stopChildProcesses());
app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
    }
});

// ==========================================
// IPC HANDLERS & LOCAL RENDERING ENGINE
// ==========================================

// 1. Hardware & System Info
ipcMain.handle('get-system-info', async () => {
    // The renderer asks once at startup; make that answer authoritative by
    // completing the cached encoder probe first instead of caching libx264 only.
    await HardwareDetector.ensureEncoders().catch(() => {});
    return HardwareDetector.getSystemInfo();
});

// 2. Configuration
ipcMain.handle('get-config', async () => {
    return config;
});

// Installed version (package.json), compared with the newest update published from Admin
ipcMain.handle('get-app-version', async () => app.getVersion());

// A random id for this installed copy, made on first run, so Admin > Software Stats can count
// installs and daily users. No hardware or personal details are part of it.
ipcMain.handle('get-install-info', async () => {
    const os = require('os');
    const file = path.join(app.getPath('userData'), 'install-id.txt');
    let id = '';
    try { id = fs.readFileSync(file, 'utf8').trim(); } catch (e) { /* first run */ }
    if (!/^[0-9a-f-]{36}$/.test(id)) {
        id = require('crypto').randomUUID();
        try { fs.writeFileSync(file, id); } catch (e) { /* stats only */ }
    }
    const build = Number((os.release().split('.')[2]) || 0);
    const name = process.platform === 'win32' ? (build >= 22000 ? 'Windows 11' : 'Windows 10') : os.type();
    return { id, version: codeVersion(), base: app.getVersion(), os: `${name} (${os.release()})`, arch: process.arch };
});

// 3. Phase 1: Local Storyboard Preparation (Prepares scenes, visual assets, subtitles without auto-rendering)
ipcMain.handle('prepare-storyboard', async (event, payload) => {
    directPrepares++;
    try {
        const result = await LocalPipelineWorker.prepareStoryboard(payload, (telemetry) => {
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('render-progress', telemetry);
            }
        });
        return { success: true, ...result };
    } catch (error) {
        console.error('[Main] Local storyboard preparation error:', error);
        return { success: false, error: error.message };
    } finally {
        directPrepares = Math.max(0, directPrepares - 1);
    }
});

// 4. Phase 2: Local Video Rendering from Timeline Editor (60FPS Multi-Thread GPU/CPU)
ipcMain.handle('render-storyboard', async (event, payload) => {
    try {
        // Through the queue: shows in My Jobs, one render at a time, logs kept
        const result = await jobQueue.render(payload, (telemetry) => {
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('render-progress', telemetry);
            }
        });
        return { success: true, ...result };
    } catch (error) {
        console.error('[Main] Local storyboard render error:', error);
        return { success: false, error: error.message };
    }
});

// 5. Legacy one-click entry point: now queues a background job (prepare; user renders after editing)
ipcMain.handle('render-video', async (event, payload) => {
    try {
        return { success: true, job: jobQueue.enqueue(payload || {}) };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

// 6. Auth Session Bridge (token encrypted at rest with Windows DPAPI via safeStorage)
const authFile = () => path.join(app.getPath('userData'), 'auth.dat');
const licenseFile = () => path.join(app.getPath('userData'), 'license.json');

// Licenses are bound to this id: once made it is kept in ~/.vidpulse-studio/.device-id (plus a backup
// copy in userData) and never recalculated while either copy exists.
const DEVICE_ID_RE = /^VP-DEV-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/;
let deviceIdMemo = null;
function getHardwareDeviceId() {
    if (deviceIdMemo) return deviceIdMemo;
    const crypto = require('crypto');
    const { execFileSync } = require('child_process');
    const os = require('os');

    const cachePath = path.join(os.homedir(), '.vidpulse-studio', '.device-id');
    let backupPath = null;
    try { backupPath = path.join(app.getPath('userData'), 'device-id.txt'); } catch (e) {}
    const readId = (file) => {
        try {
            if (file && fs.existsSync(file)) {
                const v = fs.readFileSync(file, 'utf8').trim();
                if (DEVICE_ID_RE.test(v)) return v;
            }
        } catch (e) {}
        return null;
    };
    const saveId = (id) => {
        for (const file of [cachePath, backupPath]) {
            if (!file) continue;
            try {
                if (readId(file) === id) continue;
                fs.mkdirSync(path.dirname(file), { recursive: true });
                fs.writeFileSync(file, id, 'utf8');
            } catch (e) {}
        }
    };

    const cached = readId(cachePath) || readId(backupPath);
    if (cached) {
        saveId(cached);   // restore whichever copy was missing
        deviceIdMemo = cached;
        return cached;
    }

    let machineGuid = '';
    if (process.platform === 'win32') {
        try {
            const reg = execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 4000 });
            const m = reg.match(/MachineGuid\s+REG_SZ\s+([a-f0-9\-]+)/i);
            if (m) machineGuid = m[1].trim();
        } catch (e) {}
    }

    let raw = '';
    // A PC that was already licensed (license.json present) but lost its cached id: rebuild it the
    // old way (MachineGuid + board UUID) so the existing license still matches
    let hadLicense = false;
    try { hadLicense = fs.existsSync(licenseFile()); } catch (e) {}
    if (hadLicense && machineGuid && process.platform === 'win32') {
        raw = machineGuid;
        try {
            const ps = execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_ComputerSystemProduct).UUID'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 8000 });
            if (ps && ps.trim()) raw += '_' + ps.trim();
        } catch (e) {}
    } else if (machineGuid) {
        // New installs: the Windows MachineGuid alone (stable; no PowerShell)
        raw = machineGuid;
    }
    if (!raw) {
        raw = os.hostname() + '_' + (os.userInfo ? (os.userInfo().username || '') : '') + '_' + os.arch() + '_' + (os.cpus ? os.cpus().length : '1');
    }

    const hash = crypto.createHash('sha256').update(raw).digest('hex').toUpperCase();
    const devId = 'VP-DEV-' + hash.substring(0, 4) + '-' + hash.substring(4, 8) + '-' + hash.substring(8, 12) + '-' + hash.substring(12, 16);

    saveId(devId);
    deviceIdMemo = devId;
    return devId;
}

function readSavedAuth() {
    try {
        if (!fs.existsSync(authFile())) return null;
        const raw = fs.readFileSync(authFile());
        const json = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8');
        return JSON.parse(json);
    } catch (err) {
        console.warn('[Main] Saved session unreadable, ignoring:', err.message);
        return null;
    }
}

function writeSavedAuth(session) {
    const json = JSON.stringify(session);
    const data = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(json) : Buffer.from(json, 'utf8');
    fs.mkdirSync(path.dirname(authFile()), { recursive: true });
    fs.writeFileSync(authFile(), data);
}

function applySession(session) {
    apiClient.setToken(session ? session.token : null);
    apiClient.setUser(session ? session.user : null);
}

app.whenReady().then(() => {
    applySession(readSavedAuth());
    // After the session is restored: interrupted jobs are reported to the server on load
    jobQueue.init(app.getPath('userData'));
    // Finished renders, storyboards and voice retries: a Windows notification (click opens the app)
    jobQueue.notifier = (title, body) => {
        const { Notification } = require('electron');
        if (!Notification.isSupported()) return;
        const n = new Notification({ title, body: String(body || '').slice(0, 180), icon: path.join(__dirname, 'src', 'app', 'assets', 'img', 'icon-512.png'), silent: false });
        n.on('click', () => { if (mainWindow && !mainWindow.isDestroyed()) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.show(); mainWindow.focus(); } });
        n.show();
        if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isFocused()) mainWindow.flashFrame(true);
    };
    jobQueue.onChange((jobs) => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('jobs-update', jobs);
    });
    // A minute after start, quietly remove old leftover work folders (never finished videos)
    setTimeout(() => { cleanOldWorkDirs().catch((err) => console.warn('[Cleanup] Skipped:', err.message)); }, 60000);
});

/**
 * Delete job work folders in ~/.vidpulse-studio/temp that NO job in jobs.json mentions AND that
 * nothing touched for 7 days. Finished videos live in the output folder and are never touched.
 * Any doubt (no/unreadable jobs.json, odd names, links) means the folder is kept.
 */
async function cleanOldWorkDirs() {
    const fsp = fs.promises;
    const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
    const tempRoot = path.resolve(config.paths.temp);
    const outRoot = path.resolve(config.paths.output);
    if (!fs.existsSync(tempRoot)) return;
    const lowTemp = tempRoot.toLowerCase(), lowOut = outRoot.toLowerCase();
    if (lowTemp === lowOut || lowOut.startsWith(lowTemp + path.sep) || lowTemp.startsWith(lowOut + path.sep)) return;

    const jobsFile = path.join(app.getPath('userData'), 'jobs.json');
    let jobsText;
    try {
        jobsText = await fsp.readFile(jobsFile, 'utf8');
        JSON.parse(jobsText);   // unreadable list: we can't tell what is in use, so keep everything
    } catch (e) {
        return;
    }
    // The running job (and anything queued) also counts as in use
    try { jobsText += JSON.stringify(jobQueue.list ? jobQueue.list() : []); } catch (e) {}

    const entries = await fsp.readdir(tempRoot, { withFileTypes: true });
    const now = Date.now();
    let removed = 0;
    for (const entry of entries) {
        try {
            if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
            const name = entry.name;
            if (!/^[A-Za-z0-9_.-]{6,}$/.test(name) || name.startsWith('.')) continue;
            if (jobsText.includes(name)) continue;
            const dir = path.join(tempRoot, name);
            const lst = await fsp.lstat(dir);
            if (lst.isSymbolicLink()) continue;
            let newest = lst.mtimeMs;
            const kids = await fsp.readdir(dir).catch(() => []);
            for (const kid of kids.slice(0, 500)) {
                const st = await fsp.lstat(path.join(dir, kid)).catch(() => null);
                if (st && st.mtimeMs > newest) newest = st.mtimeMs;
            }
            if (now - newest < MAX_AGE_MS) continue;
            await fsp.rm(dir, { recursive: true, force: true });
            removed++;
            await new Promise(r => setTimeout(r, 50));   // low priority: let the app breathe
        } catch (e) { /* keep this folder */ }
    }
    if (removed) console.log(`[Cleanup] Removed ${removed} old work folder(s) from ${tempRoot}`);
}

// Background job queue (My Jobs / My Videos)
const settingsFail = (err) => ({
    ok: false,
    error: (err && err.message) || String(err),
    ...(err && err.code ? { code: err.code } : {})
});
ipcMain.handle('video-settings-get', async () => ({ ok: true, settings: videoSettings.load(), defaults: videoSettings.defaults() }));
ipcMain.handle('video-settings-save', async (event, settings) => {
    try { return { ok: true, settings: videoSettings.save(settings) }; }
    catch (err) { return settingsFail(err); }
});
ipcMain.handle('jobs-enqueue', async (event, payload) => jobQueue.enqueue(videoSettings.withDefaults(payload || {}, videoSettings.load())));
ipcMain.handle('jobs-list', async () => jobQueue.list());
ipcMain.handle('jobs-remove', async (event, id) => jobQueue.remove(id));
ipcMain.handle('jobs-remove-completed', async () => jobQueue.removeCompleted());
ipcMain.handle('jobs-update', async (event, id, changes) => {
    try {
        const payload = (changes && typeof changes === 'object') ? changes : {};
        return jobQueue.update(id, 'videoSettings' in payload
            ? { ...payload, videoSettings: videoSettings.normalize(payload.videoSettings) }
            : payload);
    } catch (err) { return settingsFail(err); }
});
ipcMain.handle('jobs-apply-settings', async (event, id, settings) => {
    let normalized;
    try { normalized = videoSettings.normalize(settings); }
    catch (err) { return settingsFail(err); }

    // jobQueue.applySettings() owns the project write and the re-render decision:
    // one write, one guarded read, and no async rejection escaping to the UI.
    const result = jobQueue.applySettings(id, normalized);
    if (!result) return { ok: false, error: 'Job not found.', code: 'invalid-id' };
    return result;
});

// ROUND 29 - Groq captions: the key is entered once through this dedicated local
// IPC, encrypted at rest, and never returned to the renderer in the clear.
// Status reads return only { configured, masked }.
ipcMain.handle('groq-key-status', async () => {
    try {
        const { configured, masked } = groqKeyStore.status();
        return { ok: true, configured, masked };
    } catch (err) {
        return { ok: false, configured: false, masked: null, error: (err && err.message) || 'Unable to read Groq key status.' };
    }
});
ipcMain.handle('groq-key-save', async (event, payload) => {
    const input = (payload && typeof payload === 'object' && !Array.isArray(payload)) ? payload : {};
    const clear = input.clear === true;
    let value = null;
    if (!clear) {
        if (typeof input.apiKey !== 'string' || !input.apiKey.trim() || input.apiKey.length > 300) {
            return { ok: false, configured: false, masked: null, error: 'Enter a Groq API key of 300 characters or fewer.' };
        }
        value = input.apiKey.trim();
    }
    try {
        const { configured, masked } = groqKeyStore.saveKey(value);
        // A new or cleared key invalidates any auth block / 429 cooldown from the old key.
        if (typeof groqCaptionEngine.clearGroqState === 'function') groqCaptionEngine.clearGroqState();
        return { ok: true, configured, masked };
    } catch (err) {
        return { ok: false, configured: false, masked: null, error: (err && err.message) || 'Unable to save the Groq API key.' };
    }
});

// Live key check: a minimal authenticated Groq request. Result never contains the key.
ipcMain.handle('groq-key-test', async () => {
    try {
        const key = groqKeyStore.getKey();
        const result = await groqKeyProbe.testKey(key);
        if (result && result.ok && typeof groqCaptionEngine.clearGroqState === 'function') groqCaptionEngine.clearGroqState();
        return result;
    } catch (err) {
        return { ok: false, status: 'error', error: (err && err.message) || 'Unable to test the Groq API key.' };
    }
});

// ROUND 40 - YouTube Data API key. The raw key never crosses this boundary:
// status/save answer with { configured, masked } only.
ipcMain.handle('yt-data-key-status', async () => {
    try {
        const { configured, masked } = youtubeDataApiKey.status();
        return { ok: true, configured, masked };
    } catch (err) {
        return { ok: false, configured: false, masked: null, error: (err && err.message) || 'Unable to read YouTube Data API key status.' };
    }
});
ipcMain.handle('yt-data-key-save', async (event, payload) => {
    const input = (payload && typeof payload === 'object' && !Array.isArray(payload)) ? payload : {};
    const clear = input.clear === true;
    let value = null;
    if (!clear) {
        if (typeof input.apiKey !== 'string' || !input.apiKey.trim() || input.apiKey.length > 300) {
            return { ok: false, configured: false, masked: null, code: 'invalid-key', error: 'Enter a YouTube Data API key of 300 characters or fewer.' };
        }
        value = input.apiKey.trim();
    }
    try {
        const { configured, masked } = youtubeDataApiKey.saveKey(value);
        return { ok: true, configured, masked };
    } catch (err) {
        return { ok: false, configured: false, masked: null, code: (err && err.code) || undefined, error: (err && err.message) || 'Unable to save the YouTube Data API key.' };
    }
});
// Live key check against a stable public channel. Result never contains the key.
ipcMain.handle('yt-data-key-test', async () => {
    try {
        return await youtubeDataApi.testKey(youtubeDataApiKey.getKey());
    } catch (err) {
        return { ok: false, status: 'error', error: 'Unable to test the YouTube Data API key.' };
    }
});
// Public channel analysis by @handle / youtube.com/@handle / UC id.
ipcMain.handle('yt-data-channel-lookup', async (event, payload) => {
    const input = (payload && typeof payload === 'object' && !Array.isArray(payload)) ? payload : {};
    if (typeof input.source !== 'string' || !input.source.trim() || input.source.length > 300) {
        return { ok: false, code: 'invalid-source', error: 'Enter a @handle, a youtube.com/@handle URL, or a UC channel id.' };
    }
    try {
        const key = youtubeDataApiKey.getKey();
        if (!key) return { ok: false, code: 'missing', error: 'No YouTube Data API key is saved.' };
        return await youtubeDataApi.lookupChannel(input.source, key);
    } catch (err) {
        return { ok: false, code: (err && err.code) || 'error', error: 'Unable to look up that channel.' };
    }
});

// Google Flow (AI images): connect with cookies, check, disconnect
const FlowImageEngine = require('./src/engine/flowImageEngine');
const FlowAccountManager = require('./src/engine/flowAccountManager');
ipcMain.handle('flow-status', async (event, force) => FlowImageEngine.status(force).catch((err) => ({ connected: false, message: err.message })));
ipcMain.handle('flow-connect', async (event, cookies) => FlowImageEngine.connect(cookies).catch((err) => ({ ok: false, message: err.message })));
ipcMain.handle('flow-disconnect', async () => FlowImageEngine.disconnect().catch((err) => ({ ok: false, message: err.message })));
ipcMain.handle('flow-accounts-list', async () => ({ ok: true, accounts: FlowAccountManager.listAccounts() }));
ipcMain.handle('flow-accounts-set-active', async (event, id) => FlowAccountManager.setActive(id));
ipcMain.handle('flow-accounts-remove', async (event, id) => FlowAccountManager.removeAccount(id));
ipcMain.handle('flow-login-window', async (event, id) => FlowAccountManager.openLoginWindow(id));
ipcMain.handle('flow-open-browser', async (event, id) => FlowAccountManager.openLiveBrowser(id));
ipcMain.handle('flow-import-cookies', async (event, cookies, email) => FlowAccountManager.importCookiesFallback(cookies, email));
ipcMain.handle('jobs-project', async (event, id) => jobQueue.readProject(id));

// TikTok & Google Vids voices: accounts, studio, voice list, synthesis (see CONTRACT.md)
const vidsFail = (err) => ({ ok: false, error: (err && err.message) || String(err), ...(err && err.code ? { code: err.code } : {}) });
const vidsOutputPath = (prefix, voiceId) => {
    const dir = path.join(config.paths.output, 'Voiceovers');
    fs.mkdirSync(dir, { recursive: true });
    const safe = String(voiceId || '').replace(/[^A-Za-z0-9-]/g, '');
    return path.join(dir, `${prefix}_${safe || 'voice'}_${Date.now()}.mp3`);
};

ipcMain.handle('tiktok-accounts-list', async () => {
    const M = getTiktokAccounts();
    if (!M) return { ok: false, error: 'engine not available', code: 'engine-missing' };
    try { return { ok: true, ...(await M.list()) }; } catch (err) { return vidsFail(err); }
});
ipcMain.handle('tiktok-accounts-add', async () => {
    const M = getTiktokAccounts();
    if (!M) return { ok: false, error: 'engine not available', code: 'engine-missing' };
    try { return { ok: true, ...(await M.addAccount()) }; } catch (err) { return vidsFail(err); }
});
ipcMain.handle('tiktok-accounts-remove', async (event, id) => {
    const M = getTiktokAccounts();
    if (!M) return { ok: false, error: 'engine not available', code: 'engine-missing' };
    try { return { ok: true, ...(await M.remove(id)) }; } catch (err) { return vidsFail(err); }
});
ipcMain.handle('tiktok-accounts-set-active', async (event, id) => {
    const M = getTiktokAccounts();
    if (!M) return { ok: false, error: 'engine not available', code: 'engine-missing' };
    try { return { ok: true, ...(await M.setActive(id)) }; } catch (err) { return vidsFail(err); }
});
ipcMain.handle('tiktok-open-studio', async () => {
    const M = getTiktokAccounts();
    if (!M) return { ok: false, error: 'engine not available', code: 'engine-missing' };
    try { return { ok: true, ...(await M.openStudio()) }; } catch (err) { return vidsFail(err); }
});
ipcMain.handle('tiktok-voices', async () => {
    const E = getTiktokTts();
    if (!E) return { ok: false, error: 'engine not available', code: 'engine-missing' };
    try { return { ok: true, ...(await E.listVoices()) }; } catch (err) { return vidsFail(err); }
});
ipcMain.handle('tiktok-generate', async (event, args = {}) => {
    const E = getTiktokTts();
    if (!E) return { ok: false, error: 'engine not available', code: 'engine-missing' };
    try {
        const { voiceId, text, speed } = args || {};
        const outputPath = (args && args.outputPath) || vidsOutputPath('tiktok', voiceId);
        return { ok: true, ...(await E.synthesize({ voiceId, text, outputPath, speed })) };
    } catch (err) { return vidsFail(err); }
});
ipcMain.handle('tiktok-preview', async (event, args = {}) => {
    const E = getTiktokTts();
    if (!E) return { ok: false, error: 'engine not available', code: 'engine-missing' };
    try { return { ok: true, ...(await E.preview(args || {})) }; } catch (err) { return vidsFail(err); }
});

ipcMain.handle('gvids-accounts-list', async () => {
    const M = getGvidsAccounts();
    if (!M) return { ok: false, error: 'engine not available', code: 'engine-missing' };
    try { return { ok: true, ...(await M.list()) }; } catch (err) { return vidsFail(err); }
});
ipcMain.handle('gvids-accounts-add', async () => {
    const M = getGvidsAccounts();
    if (!M) return { ok: false, error: 'engine not available', code: 'engine-missing' };
    try { return { ok: true, ...(await M.addAccount()) }; } catch (err) { return vidsFail(err); }
});
ipcMain.handle('gvids-accounts-remove', async (event, id) => {
    const M = getGvidsAccounts();
    if (!M) return { ok: false, error: 'engine not available', code: 'engine-missing' };
    try { return { ok: true, ...(await M.remove(id)) }; } catch (err) { return vidsFail(err); }
});
ipcMain.handle('gvids-accounts-set-active', async (event, id) => {
    const M = getGvidsAccounts();
    if (!M) return { ok: false, error: 'engine not available', code: 'engine-missing' };
    try { return { ok: true, ...(await M.setActive(id)) }; } catch (err) { return vidsFail(err); }
});
ipcMain.handle('gvids-open-studio', async () => {
    const M = getGvidsAccounts();
    if (!M) return { ok: false, error: 'engine not available', code: 'engine-missing' };
    try { return { ok: true, ...(await M.openStudio()) }; } catch (err) { return vidsFail(err); }
});
ipcMain.handle('gvids-voices', async () => {
    const E = getGvidsTts();
    if (!E) return { ok: false, error: 'engine not available', code: 'engine-missing' };
    try { return { ok: true, ...(await E.listVoices()) }; } catch (err) { return vidsFail(err); }
});
ipcMain.handle('gvids-generate', async (event, args = {}) => {
    const E = getGvidsTts();
    if (!E) return { ok: false, error: 'engine not available', code: 'engine-missing' };
    try {
        const { voiceId, text, language } = args || {};
        const outputPath = (args && args.outputPath) || vidsOutputPath('gvids', voiceId);
        return { ok: true, ...(await E.synthesize({ voiceId, text, outputPath, language })) };
    } catch (err) { return vidsFail(err); }
});
ipcMain.handle('gvids-preview', async (event, args = {}) => {
    const E = getGvidsTts();
    if (!E) return { ok: false, error: 'engine not available', code: 'engine-missing' };
    try { return { ok: true, ...(await E.preview(args || {})) }; } catch (err) { return vidsFail(err); }
});

// ==========================================
// ROUND 9 — Autopilot control room, YouTube publishing, stock media
// ==========================================
// ROUND 55 - canonical Analyze tracker stages (CONTRACT.md ROUND 55). The
// bridge owns `research`, `transcripts` (ROUND 56) plus four AI artifacts. The
// engine owns `channel_creation`, `saved`, and the engine-side completion
// of every AI artifact; this file never emits a second `running` or `complete`.
const AUTOPILOT_STAGES = [
    { key: 'research', label: 'Researching channel' },
    { key: 'transcripts', label: 'Preparing transcripts' },
    { key: 'script_template', label: 'Generating script template' },
    { key: 'video_ideas', label: 'Generating video ideas' },
    { key: 'metadata', label: 'Generating metadata' },
    { key: 'thumbnail_template', label: 'Building thumbnail template' },
    { key: 'channel_creation', label: 'Preparing channel draft' },
    { key: 'saved', label: 'Saving workspace' }
];
const AUTOPILOT_STAGE_LABELS = Object.create(null);
const AUTOPILOT_STAGE_TOTAL = AUTOPILOT_STAGES.length;
AUTOPILOT_STAGES.forEach((s) => { AUTOPILOT_STAGE_LABELS[s.key] = s.label; });
const AUTOPILOT_AI_STAGE_KEYS = [
    'script_template', 'video_ideas', 'metadata', 'thumbnail_template'
];
const AUTOPILOT_RESEARCH_ACTIONS = ['research-start', 'channel-research-start', 'channels-research'];

/** Bounded, control-character-free text for renderer-visible progress events. */
function apSafeText(value, max) {
    return String(value == null ? '' : value)
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max || 120);
}

/** Integer clamp with a fallback for empty/invalid input (ROUND 56 UI limits). */
function clampInt(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
}

/** Canonical source identity used only to find a saved metadata brief; mirrors the engine handle rule. */
function metadataSourceKey(value) {
    const raw = String(value == null ? '' : value).trim();
    if (!raw) return '';
    const handle = raw.match(/@([A-Za-z0-9._-]+)/);
    const lower = raw.toLowerCase();
    let core = raw;
    if (lower.indexOf('https://') === 0) core = raw.slice(8);
    else if (lower.indexOf('http://') === 0) core = raw.slice(7);
    if (handle) core = '@' + handle[1];
    else core = core.replace(/^www\./i, '').replace(/\/+$/, '');
    return core.toLowerCase().replace(/\s+/g, ' ');
}
/** One stable, random id per Analyze action; used on every event and in the payload. */
function newAutopilotActionId(action) {
    const slug = apSafeText(action, 24).replace(/[^a-zA-Z0-9_-]/g, '') || 'autopilot';
    return 'ap-' + slug + '-' + crypto.randomBytes(12).toString('hex');
}

/** Emit the exact flat ROUND 55 stage shape on the existing autopilot-event bridge. */
function emitAutopilotStage(actionId, channelId, stage, status, detail, error) {
    const key = String(stage || '');
    const state = status === 'complete' ? 'complete' : (status === 'failed' ? 'failed' : 'running');
    // Error text is deliberately generic: no key, proxy, cookie or token material
    // ever enters a progress event. Only a short typed code is forwarded.
    const safeError = state !== 'failed' ? null : {
        code: apSafeText(error && (error.code || error.type), 60) || 'stage-failed',
        // Only curated/typed messages reach this boundary; still bounded here.
        message: apSafeText(error && error.message, 160) || 'Stage failed.',
        retryable: !!(error && error.retryable === true)
    };
    const event = {
        type: 'stage',
        actionId: actionId ? String(actionId) : null,
        channelId: apSafeText(channelId, 80),
        stage: key,
        status: state,
        label: AUTOPILOT_STAGE_LABELS[key] || apSafeText(key, 60) || 'Stage',
        detail: apSafeText(detail || AUTOPILOT_STAGE_LABELS[key] || 'Working', 160),
        completed: state === 'complete' ? AUTOPILOT_STAGE_TOTAL : 0,
        total: AUTOPILOT_STAGE_TOTAL,
        at: new Date().toISOString(),
        error: safeError
    };
    sendRound9Event('autopilot-event', event);
    return event;
}

/** onStage adapter passed to the AI workspace; forwards only the four bridge-owned AI stages. */
function makeWorkspaceStageEmitter(actionId, channelId) {
    const completedOnce = Object.create(null);
    return function onWorkspaceStage(event, statusArg) {
        let stage;
        let status;
        if (event && typeof event === 'object') {
            stage = event.stage || event.key || '';
            status = event.status || '';
        } else {
            stage = String(event || '');
            status = String(statusArg || '');
        }
        stage = String(stage || '');
        if (AUTOPILOT_AI_STAGE_KEYS.indexOf(stage) < 0) return;
        status = String(status || '').toLowerCase();
        if (status === 'start' || status === 'begin' || status === 'running') status = 'running';
        else if (status === 'done' || status === 'success' || status === 'ok') status = 'complete';
        else if (status !== 'complete' && status !== 'failed') return;
        // The bridge owns research, transcripts and the four AI stages
        // end-to-end; emit at most one terminal event per stage. The engine
        // owns channel_creation and saved and never re-emits these.
        if (status === 'complete' || status === 'failed') {
            if (completedOnce[stage]) return;
            completedOnce[stage] = true;
        }
        const detail = (event && typeof event === 'object' && event.detail)
            ? event.detail
            : (status === 'complete' ? 'Artifact ready' : undefined);
        emitAutopilotStage(actionId, channelId, stage, status, detail,
            event && typeof event === 'object' ? event.error : null);
    };
}

/**
 * ROUND 48: the engine runs in main process and has no IPC access, so the
 * saved YouTube Data API key is consumed here, before any research stage runs.
 * Only sanitized channel identity and video titles cross into the engine.
 */
async function autopilotEnrichResearch(action, payload, actionId) {
    if (AUTOPILOT_RESEARCH_ACTIONS.indexOf(action) < 0) return null;
    const sourcePayload = payload || {};
    const channelId = apSafeText(sourcePayload.channelId || sourcePayload.id, 80);
    let source = String((sourcePayload.source || sourcePayload.url) || '').trim();
    let found = null;
    if (!source && (action === 'research-start' || action === 'channels-research')) {
        const stateResult = await r9Call(getAutopilotEngine, 'getState');
        const stateObject = stateResult && stateResult.state ? stateResult.state : stateResult;
        const rows = (stateObject && stateObject.channels) || [];
        const targetId = sourcePayload.id;
        for (const row of rows) {
            if (String(row.id) === String(targetId)) { found = row; break; }
            const child = (row.children || []).find((c) => String(c.id) === String(targetId));
            if (child) { found = child; break; }
        }
        source = found ? String(found.source || found.url || found.name || '').trim() : '';
        // A cached research result must remain readable when the key is
        // unavailable; only a forced refresh needs a live API lookup.
        if (found && sourcePayload.force !== true && (found.research || []).length) return null;
    }
    if (!source) {
        return { ok: false, lookupFailure: { code: 'invalid-source', error: 'Add a YouTube channel URL before analyzing.' } };
    }
    // ROUND 49: the saved YouTube Data API key drives channel/video research
    // and public-caption extraction. Real transcripts then become evidence for
    // the Antigravity generation stages below.
    // ROUND 56: research (Data API) and transcripts (yt-dlp captions) are two
    // visible bridge steps in tracker order, each owning its running/terminal
    // events; the UI's video and caption limits are honoured (clamped).
    const apiKey = youtubeDataApiKey.getKey();
    const videoLimit = clampInt(sourcePayload.videosToStudy, 1, 15, 9);
    emitAutopilotStage(actionId, channelId, 'research', 'running',
        'Reading channel and recent uploads');
    let context;
    try {
        context = await youtubeDataApi.fetchResearchContext(source, apiKey, videoLimit);
    } catch (err) {
        emitAutopilotStage(actionId, channelId, 'research', 'failed', undefined,
            { code: 'lookup-failed', retryable: false });
        throw err;
    }
    if (!context.ok) {
        // Keep raw lookup errors (which could mention the key) out of events.
        emitAutopilotStage(actionId, channelId, 'research', 'failed', undefined,
            { code: context.code || 'lookup-failed', retryable: context.retryable === true });
        return { ok: false, lookupFailure: { code: context.code || 'lookup-failed',
            error: context.error || 'YouTube channel research failed.' } };
    }
    const recentVideos = Array.isArray(context.recentVideos) ? context.recentVideos : [];
    const channelTitle = apSafeText(context.channelIdentity && context.channelIdentity.title, 80)
        || apSafeText(source, 80);
    emitAutopilotStage(actionId, channelId, 'research', 'complete',
        `${recentVideos.length} recent uploads from ${channelTitle}`);
    const transcriptLimit = clampInt(sourcePayload.transcriptLimit, 1, 5, 3);
    emitAutopilotStage(actionId, channelId, 'transcripts', 'running',
        'Reading public captions with yt-dlp');
    let captions;
    try {
        captions = await youtubeDataApi.fetchTranscriptsWithYtDlp(apiKey, recentVideos, transcriptLimit);
    } catch (err) {
        // yt-dlp never sees the key; still keep any raw error text out of the
        // renderer and fail this stage with the typed code only.
        captions = { ok: false, code: 'transcripts-unavailable',
            error: 'Public captions could not be read for the researched videos.' };
    }
    if (!captions.ok) {
        // Captions are a separate fail-closed stage: the tracker shows the
        // transcripts row failed while research stays complete.
        const captionError = apSafeText(captions.error, 300)
            || 'Public captions could not be read for the researched videos.';
        emitAutopilotStage(actionId, channelId, 'transcripts', 'failed', undefined,
            { code: 'transcripts-unavailable', message: captionError, retryable: false });
        return { ok: false, lookupFailure: { code: 'transcripts-unavailable', stage: 'transcripts',
            error: captionError } };
    }
    context.transcripts = captions.transcripts;
    context.transcriptTool = 'yt-dlp-vtt';
    context.transcriptsSkipped = captions.skipped || [];
    emitAutopilotStage(actionId, channelId, 'transcripts', 'complete',
        `${context.transcripts.length} real captions`);
    // Research-panel Refresh/Retry stays research-only: it uses the saved
    // YouTube key for fresh videos/captions but makes no AI calls.
    const wantsAi = action !== 'channels-research' || sourcePayload.full === true;
    if (!wantsAi) return { ok: true, context };
    // ROUND 59 METADATA: carry the saved Metadata Command Center brief into
    // the AI workspace. This is metadata-only; research lookup/captions above
    // are untouched and no raw channel record is sent to the model.
    try {
        let briefChannel = found || null;
        if (!briefChannel) {
            const stateResult = await r9Call(getAutopilotEngine, 'getState');
            const stateObject = stateResult && stateResult.state ? stateResult.state : stateResult;
            const rows = (stateObject && stateObject.channels) || [];
            const rowId = channelId || sourcePayload.id;
            const identityId = apSafeText(context.channelIdentity && context.channelIdentity.id, 120);
            const identityHandle = apSafeText(context.channelIdentity && context.channelIdentity.handle, 120)
                .replace(/^@/, '').toLowerCase();
            const sourceHandle = apSafeText(source, 500).match(/@([A-Za-z0-9._-]+)/);
            const sourceKey = metadataSourceKey(source);
            const candidates = [];
            rows.forEach((row) => {
                candidates.push(row);
                if (Array.isArray(row && row.children)) row.children.forEach((child) => candidates.push(child));
            });
            for (const row of candidates) {
                if (!row || typeof row !== 'object') continue;
                if (rowId && String(row.id) === String(rowId)) { briefChannel = row; break; }
                const savedResearch = Array.isArray(row.research) ? row.research[0] : null;
                const savedIdentity = (savedResearch && savedResearch.channelIdentity) || {};
                if (identityId && String(savedIdentity.id) === identityId) { briefChannel = row; break; }
                const savedHandle = apSafeText(savedIdentity.handle || row.handle, 120)
                    .replace(/^@/, '').toLowerCase();
                if (identityHandle && savedHandle && identityHandle === savedHandle) { briefChannel = row; break; }
                if (sourceHandle && savedHandle && sourceHandle[1].toLowerCase() === savedHandle) { briefChannel = row; break; }
                const savedSource = metadataSourceKey(row.source || row.url || row.name);
                if (sourceKey && savedSource && sourceKey === savedSource) { briefChannel = row; break; }
            }
        }
        const savedMeta = briefChannel && typeof briefChannel.metadata === 'object'
            ? briefChannel.metadata : null;
        if (savedMeta) {
            const oneOff = savedMeta.oneOff && typeof savedMeta.oneOff === 'object'
                ? savedMeta.oneOff : null;
            context.metadataBrief = {
                promptInstructions: String(savedMeta.promptInstructions || '').slice(0, 4000),
                descriptionTemplate: String(savedMeta.descriptionTemplate || '').slice(0, 8000),
                tags: Array.isArray(savedMeta.tags)
                    ? savedMeta.tags.slice(0, 30).map((t) => String(t).slice(0, 60))
                    : String(savedMeta.tags || '').slice(0, 1000),
                formattingRules: String(savedMeta.formattingRules || '').slice(0, 4000),
                oneOff: oneOff ? {
                    title: String(oneOff.title || '').slice(0, 300),
                    summary: String(oneOff.summary || '').slice(0, 12000)
                } : null
            };
        }
    } catch (_) { /* a missing brief must never block the existing chain */ }
    const generated = await autopilotAiWorkspace.generateAiWorkspace(context, {
        onStage: makeWorkspaceStageEmitter(actionId, channelId)
    });
    if (!generated.ok) {
        // No deterministic fallback: a failed AI stage must fail the chain.
        // Carry the canonical stage so the engine does not mis-attribute the
        // failure to research after research already completed.
        const failedStage = AUTOPILOT_STAGES.some((s) => s.key === String(generated.stage || ''))
            ? String(generated.stage) : null;
        // AI stages already emitted their own failed event through onStage;
        // channel_creation is emitted by the engine catch. Research and
        // transcripts are bridge-owned, so emit those failures once here.
        if (failedStage === 'research') {
            emitAutopilotStage(actionId, channelId, failedStage, 'failed', generated.error,
                { code: generated.code || 'ai-generation-failed',
                    retryable: generated.retryable === true });
        }
        if (failedStage === 'transcripts') {
            // Not reachable while the bridge above guarantees real captions;
            // kept so a transcripts-stage AI failure is never silent now that
            // the engine no longer emits for this stage.
            emitAutopilotStage(actionId, channelId, failedStage, 'failed', generated.error,
                { code: generated.code || 'ai-generation-failed',
                    retryable: generated.retryable === true });
        }
        return { ok: false, lookupFailure: {
            code: generated.code || 'ai-generation-failed',
            error: generated.error || 'AI workspace generation failed.',
            stage: failedStage,
            retryable: generated.retryable === true
        } };
    }
    return { ok: true, context, aiWorkspace: generated.workspace };
}

ipcMain.handle('autopilot-state', async () => {
    ensureAutopilotJobQueue();
    const r = await r9Call(getAutopilotEngine, 'getState');
    if (r && r.ok === false) return r;
    return { ok: true, state: (r && r.state !== undefined) ? r.state : r };
});
ipcMain.handle('autopilot-action', async (event, action, payload) => {
    ensureAutopilotJobQueue();
    const name = String(action || '');
    // ROUND 55: one stable id per Analyze action, shared by all stage events,
    // the engine payload and the final response.
    const actionId = AUTOPILOT_RESEARCH_ACTIONS.indexOf(name) >= 0
        ? newAutopilotActionId(name) : null;
    // ROUND 59 METADATA: the one-off card writes metadata for ONE video. It is
    // a real AI call plus one additive metadata-save; no full Analyze chain,
    // no local placeholder text and no new IPC channel.
    if (name === 'metadata-oneoff') {
        const src = payload && payload.brief && typeof payload.brief === 'object'
            ? payload.brief : {};
        const title = String(src.title == null ? '' : src.title)
            .replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
        if (!title) return { ok: false, code: 'invalid-brief', error: 'Enter a video topic first.' };
        const summary = String(src.summary == null ? '' : src.summary)
            .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').slice(0, 12000);
        let generated;
        try {
            generated = await autopilotAiWorkspace.generateCustomMetadata({ title, summary }, {});
        } catch (err) {
            return { ok: false, code: 'ai-generation-failed', stage: 'metadata',
                error: 'Metadata generation is unavailable right now.' };
        }
        if (!generated || generated.ok === false) {
            return generated || { ok: false, code: 'ai-generation-failed', stage: 'metadata',
                error: 'Metadata generation failed.' };
        }
        const custom = {
            briefTitle: title,
            briefSummary: summary,
            result: {
                title: String(generated.title || '').slice(0, 300),
                description: String(generated.description || '').slice(0, 12000),
                tags: Array.isArray(generated.tags) ? generated.tags.slice(0, 30).map((t) => String(t).slice(0, 120)) : []
            },
            generatedAt: new Date().toISOString(),
            model: String(generated.model || '').slice(0, 120)
        };
        const saved = await r9Call(getAutopilotEngine, 'dispatch', 'metadata-save', {
            id: String((payload && payload.id) || '').slice(0, 80),
            patch: { custom }
        });
        if (saved && saved.ok === false) return saved;
        return Object.assign({ ok: true, custom }, saved && saved.state ? { state: saved.state } : {});
    }
    // ROUND 63: approve one packaging variant with the reference approval
    // prompt. The deterministic template in the renderer stays the fallback, so
    // a model outage never blocks approval. No new IPC channel.
    if (name === 'thumbnail-variant-approve') {
        const channelId = String((payload && payload.id) || '').slice(0, 80);
        const variantId = String((payload && payload.vid) || '').slice(0, 120);
        if (!channelId || !variantId) {
            return { ok: false, code: 'invalid-approval', error: 'Open a saved channel and pick a variant.' };
        }
        const stateResult = await r9Call(getAutopilotEngine, 'getState');
        if (stateResult && stateResult.ok === false) {
            return { ok: false, code: 'engine-unavailable',
                error: 'The Autopilot engine is unavailable right now.' };
        }
        const stateObject = stateResult && stateResult.state ? stateResult.state : stateResult;
        const channels = Array.isArray(stateObject && stateObject.channels) ? stateObject.channels : [];
        const channel = channels.find((row) => String(row && row.id) === channelId);
        if (!channel) return { ok: false, code: 'channel-not-found', error: 'That channel is no longer saved.' };
        const shelf = (channel.packagingShelf && typeof channel.packagingShelf === 'object')
            ? channel.packagingShelf : {};
        const variants = Array.isArray(shelf.variants) ? shelf.variants : [];
        const variant = variants.find((row) => String(row && row.id) === variantId);
        if (!variant) return { ok: false, code: 'variant-not-found', error: 'That variant is no longer on the shelf.' };
        const insights = (channel.research && channel.research.insights) || {};
        const channelBrief = [String(insights.brief || ''), String(channel.notes || '')]
            .filter(Boolean).join('\n').slice(0, 800);
        const historyEntry = Array.isArray(variant.history) ? variant.history[0] : null;
        const converted = await autopilotAiWorkspace.convertVariantToTemplate(variant, { historyEntry, channelBrief });
        if (converted && converted.ok) return Object.assign({}, converted, { ok: true, converted: true });
        // A model outage is not a failed approval: report success with
        // converted:false so the shell shows no error toast and the renderer
        // keeps its deterministic template.
        return { ok: true, converted: false,
            code: (converted && converted.code) || 'ai-unavailable',
            reason: (converted && converted.error) || 'Template conversion is unavailable.' };
    }
    let enriched = null;
    try {
        enriched = await autopilotEnrichResearch(name, payload || {}, actionId);
    } catch (err) {
        // Never leak a raw transport error (or key material) to the renderer.
        enriched = { ok: false, lookupFailure: { code: 'research-enrichment-failed',
            error: 'Unable to read YouTube channel research.' } };
    }
    let finalPayload = payload || {};
    if (actionId) finalPayload = Object.assign({}, finalPayload, { actionId });
    if (enriched && enriched.ok === false && enriched.lookupFailure) {
        finalPayload = Object.assign({}, finalPayload, { lookupFailure: enriched.lookupFailure });
    } else if (enriched && enriched.ok && enriched.context) {
        finalPayload = Object.assign({}, finalPayload, enriched.context);
        if (enriched.aiWorkspace) finalPayload.aiWorkspace = enriched.aiWorkspace;
    }
    const result = await r9Call(getAutopilotEngine, 'dispatch', action, finalPayload);
    // Additive only; existing response fields and shapes are untouched.
    if (actionId && result && typeof result === 'object' && !Array.isArray(result)
        && result.actionId === undefined) {
        return Object.assign({}, result, { actionId });
    }
    return result;
});

ipcMain.handle('youtube-status', async () => r9Ok(await r9Call(getYoutubePublish, 'getStatus')));
ipcMain.handle('youtube-save-client', async (event, payload) => r9Ok(await r9Call(getYoutubePublish, 'saveOAuthClient', payload || {})));
ipcMain.handle('youtube-oauth-start', async (event, payload) => r9Ok(await r9Call(getYoutubePublish, 'startOAuth', payload || {})));
ipcMain.handle('youtube-oauth-complete', async (event, payload) => r9Ok(await r9Call(getYoutubePublish, 'completeOAuth', payload || {})));
ipcMain.handle('youtube-save-destination', async (event, payload) => r9Ok(await r9Call(getYoutubePublish, 'saveDestination', payload || {})));
ipcMain.handle('youtube-disconnect', async (event, payload) => r9Ok(await r9Call(getYoutubePublish, 'disconnect', payload || {})));
ipcMain.handle('youtube-test-upload', async (event, payload) => r9Ok(await r9Call(getYoutubePublish, 'testUpload', payload || {})));
ipcMain.handle('youtube-publish', async (event, payload) => r9Ok(await r9Call(getYoutubePublish, 'publish', payload || {})));
ipcMain.handle('youtube-queue-action', async (event, payload) => r9Ok(await r9Call(getYoutubePublish, 'queueAction', payload || {})));
ipcMain.handle('youtube-queue', async () => r9Ok(await r9Call(getYoutubePublish, 'getQueue'), 'items', []));

// Multi-Gmail YouTube Channels: OAuth for info/uploads, session only for creation.
ipcMain.handle('ytc-accounts-get', async () => r9Ok(await r9Call(getYoutubeChannels, 'listAccounts'), 'accounts', []));
ipcMain.handle('ytc-network-connect', async () => r9Ok(await r9Call(getYoutubeChannels, 'connectNetworkAccount', {})));
ipcMain.handle('ytc-network-open-gmail', async (event, payload) => r9Ok(await r9Call(getYoutubeChannels, 'openNetworkGmail', payload || {})));
ipcMain.handle('ytc-network-open-youtube', async (event, payload) => r9Ok(await r9Call(getYoutubeChannels, 'openNetworkYouTube', payload || {})));
ipcMain.handle('ytc-network-open-channel', async (event, payload) => r9Ok(await r9Call(getYoutubeChannels, 'openNetworkChannel', payload || {})));
ipcMain.handle('ytc-network-recover', async () => r9Ok(await r9Call(getYoutubeChannels, 'recoverNetworkAccount', {})));
ipcMain.handle('ytc-rename-account', async (event, payload) => r9Ok(await r9Call(getYoutubeChannels, 'renameNetworkAccount', payload || {})));
ipcMain.handle('ytc-network-disconnect', async (event, payload) => r9Ok(await r9Call(getYoutubeChannels, 'disconnectNetworkAccount', payload || {})));
ipcMain.handle('ytc-identity-refresh', async (event, payload) => r9Ok(await r9Call(getYoutubePublish, 'refreshIdentity', payload || {})));
ipcMain.handle('ytc-info-get', async (event, payload) => r9Ok(await r9Call(getYoutubeChannels, 'getInfo', payload || {})));
ipcMain.handle('ytc-channels-get', async (event, payload) => r9Ok(await r9Call(getYoutubeChannels, 'getChannels', payload || {}), 'channels', []));
ipcMain.handle('ytc-uploads-get', async (event, payload) => r9Ok(await r9Call(getYoutubeChannels, 'getUploads', payload || {}), 'uploads', []));
ipcMain.handle('ytc-upload', async (event, payload) => r9Ok(await r9Call(getYoutubeChannels, 'queueUpload', payload || {})));
ipcMain.handle('ytc-channel-forget', async (event, payload) => r9Ok(await r9Call(getYoutubeChannels, 'forgetChannel', payload || {})));
ipcMain.handle('ytc-session-status', async (event, payload) => r9Ok(await r9Call(getYoutubeChannels, 'sessionStatus', payload || {})));
ipcMain.handle('ytc-session-connect', async (event, payload) => r9Ok(await r9Call(getYoutubeChannels, 'connectSession', payload || {})));
ipcMain.handle('ytc-session-disconnect', async (event, payload) => r9Ok(await r9Call(getYoutubeChannels, 'disconnectSession', payload || {})));
ipcMain.handle('ytc-creation-form', async (event, payload) => r9Ok(await r9Call(getYoutubeChannels, 'getCreationForm', payload || {})));
ipcMain.handle('ytc-handle-validate', async (event, payload) => r9Ok(await r9Call(getYoutubeChannels, 'validateHandle', payload || {})));
ipcMain.handle('ytc-channel-create', async (event, payload) => r9Ok(await r9Call(getYoutubeChannels, 'createChannel', payload || {})));
ipcMain.handle('ytc-network-create-channels', async (event, payload) => r9Ok(await r9Call(getYoutubeChannels, 'createNetworkChannels', payload || {})));
ipcMain.handle('ytc-network-upload', async (event, payload) => r9Ok(await r9Call(getYoutubeChannels, 'networkUploadVideo', payload || {})));

// ROUND 66 — YouTube channel source clips (global source, on-demand metadata).
ipcMain.handle('ytc-clips-state', async () => r9Ok(await r9Call(getYoutubeClips, 'state')));
ipcMain.handle('ytc-clips-source-save', async (event, payload) => r9Ok(await r9Call(getYoutubeClips, 'sourceSave', payload || {})));
ipcMain.handle('ytc-clips-pick', async () => r9Ok(await r9Call(getYoutubeClips, 'pickClip')));
ipcMain.handle('ytc-clips-prefs-save', async (event, payload) => r9Ok(await r9Call(getYoutubeClips, 'savePrivacy', payload || {})));

// ROUND 24: media is keyless network-only. The old key IPC channels are gone;
// only the provider switches (Bing / Google Images) are persisted.
ipcMain.handle('visual-provider-prefs-get', async () => r9Ok(await r9Call(getStockMedia, 'getProviderPrefs')));
ipcMain.handle('visual-provider-prefs-save', async (event, payload) => r9Ok(await r9Call(getStockMedia, 'saveProviderPrefs', payload || {})));
ipcMain.handle('stock-media-search', async (event, payload) => r9Ok(await r9Call(getStockMedia, 'search', payload || {}), 'items', []));
ipcMain.handle('stock-media-fetch-scenes', async (event, payload) => r9Ok(await r9Call(getStockMedia, 'fetchSceneAssets', payload || {}), 'assets', []));
ipcMain.handle('stock-media-download', async (event, payload) => {
    const r = await r9Call(getStockMedia, 'download', payload || {});
    if (r && r.ok === false) return r;
    return { ok: true, path: (r && r.path) || (typeof r === 'string' ? r : undefined) };
});

// Antigravity & LLM Proxy Bridges
ipcMain.handle('antigravity-status', async () => AntigravityManager.checkProxyStatus());
ipcMain.handle('antigravity-accounts', async () => ({ ok: true, accounts: AntigravityManager.listAccounts() }));
ipcMain.handle('antigravity-settings-get', async () => AntigravityManager.getSettings());
ipcMain.handle('antigravity-settings-save', async (event, settings) => AntigravityManager.saveSettings(settings));
ipcMain.handle('antigravity-remove-account', async (event, file) => AntigravityManager.removeAccount(file));
ipcMain.handle('antigravity-login-start', async (event, provider) => AntigravityManager.startLogin(provider));
ipcMain.handle('antigravity-login-cancel', async () => AntigravityManager.cancelLogin());
// ROUND 5: reload auth in the running proxy after a new account file appears
ipcMain.handle('antigravity-proxy-restart', async () => {
    try { return await AntigravityManager.restartProxy(); }
    catch (err) { return { ok: false, error: err.message }; }
});
// ROUND 50: live one-line inference test for one saved Antigravity account.
ipcMain.handle('antigravity-test-account', async (event, payload) => AntigravityManager.testAccount(payload));
// ROUND 57: quota-aware multi-account routing.
ipcMain.handle('antigravity-quota', async (event, payload) => {
    try {
        return { ok: true, quota: await AntigravityManager.getQuotaOverview({ force: !!(payload && payload.force), model: payload && payload.model }) };
    } catch (err) {
        return { ok: false, error: (err && err.message) || 'Quota read failed' };
    }
});
ipcMain.handle('antigravity-quota-route', async (event, model) => {
    try { return { ok: true, routing: await AntigravityManager.prepareQuotaRouting(model) }; }
    catch (err) { return { ok: false, error: (err && err.message) || 'Routing failed' }; }
});
ipcMain.handle('antigravity-login-status', async () => {
    try {
        if (typeof AntigravityManager.getLoginStatus === 'function') return AntigravityManager.getLoginStatus();
    } catch (err) {
        return { active: false, url: null, exited: true, error: err.message };
    }
    return { active: false, url: null, exited: false };
});

// Presenter avatars: the admin's clips (downloaded once when picked) and the user's own videos
const AvatarStore = require('./src/engine/avatarStore');
ipcMain.handle('avatars-list', async () => AvatarStore.list().then((avatars) => ({ ok: true, avatars })).catch((err) => ({ ok: false, message: err.message, avatars: [] })));
ipcMain.handle('avatar-local', async (event, avatar) => AvatarStore.ensureLocal(avatar).then((path) => ({ ok: true, path })).catch((err) => ({ ok: false, message: err.message })));
ipcMain.handle('avatar-probe', async (event, file) => AvatarStore.probe(file).catch((err) => ({ error: err.message })));

// ROUND 26 — Character lock reference portrait. The renderer only sends a
// base64 data URL; the original file path never leaves this process.
const CHARACTER_LOCK_DIR = path.join(config.paths.userData, 'character-lock');
const CHARACTER_LOCK_FILES = ['portrait.png', 'portrait.jpg', 'portrait.webp']
    .map((name) => path.join(CHARACTER_LOCK_DIR, name));
ipcMain.handle('character-lock-image-save', async (event, payload) => {
    try {
        const raw = String((payload && payload.dataUrl) || '');
        const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(raw);
        if (!match) return { ok: false, error: 'Choose a PNG, JPEG or WebP portrait.' };
        const buffer = Buffer.from(match[2], 'base64');
        if (!buffer.length || buffer.length > 8 * 1024 * 1024) return { ok: false, error: 'Portrait must be under 8 MB.' };
        fs.mkdirSync(CHARACTER_LOCK_DIR, { recursive: true });
        // Keep the real extension so Gemini's upload control accepts the file.
        const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
        const dest = path.join(CHARACTER_LOCK_DIR, 'portrait.' + ext);
        const tmp = dest + '.tmp-' + process.pid;
        fs.writeFileSync(tmp, buffer);
        fs.renameSync(tmp, dest);
        CHARACTER_LOCK_FILES.filter((f) => f !== dest).forEach((f) => {
            try { if (fs.existsSync(f)) fs.rmSync(f, { force: true }); } catch (e) { /* best effort */ }
        });
        return { ok: true, path: dest };
    } catch (err) {
        return { ok: false, error: err.message };
    }
});
ipcMain.handle('character-lock-image-get', async () => {
    try {
        const existing = CHARACTER_LOCK_FILES.find((f) => fs.existsSync(f));
        return { ok: true, path: existing || '' };
    } catch (err) { return { ok: false, error: err.message }; }
});
ipcMain.handle('character-lock-image-clear', async () => {
    try {
        CHARACTER_LOCK_FILES.forEach((f) => { if (fs.existsSync(f)) fs.rmSync(f, { force: true }); });
        return { ok: true };
    } catch (err) { return { ok: false, error: err.message }; }
});
// ROUND 23: copy a channel's presenter clip into app storage so it survives source-file moves.
ipcMain.handle('avatar-save-channel', async (event, payload = {}) => {
    try {
        const id = String(payload.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
        const source = String(payload.path || '');
        if (!id) return { ok: false, message: 'Choose a channel first.' };
        if (!source || !fs.existsSync(source)) return { ok: false, message: 'The avatar video could not be found.' };
        const dir = path.join(config.paths.userData, 'avatars');
        fs.mkdirSync(dir, { recursive: true });
        const ext = (path.extname(source) || '.mp4').toLowerCase();
        const dest = path.join(dir, `channel_${id}_${Date.now()}${ext}`);
        await fs.promises.copyFile(source, dest);
        return { ok: true, path: dest };
    } catch (err) {
        return { ok: false, message: err.message };
    }
});
ipcMain.handle('select-video-file', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
        title: 'Select a video to upload',
        filters: [{ name: 'Videos', extensions: ['mp4', 'mov', 'webm', 'mkv', 'm4v'] }],
        properties: ['openFile']
    });
    return res.canceled ? null : res.filePaths[0];
});

// Caption styling for the editor preview: the exact style the renderer will use
ipcMain.handle('caption-style', async (event, { template, preset, aspectRatio, overrides } = {}) => {
    const { resolveCaptionStyle, fontFaceCss, builtinStyleList, CAPTION_FONTS } = require('./src/engine/captionStyle');
    return {
        style: resolveCaptionStyle({ template, preset, aspectRatio, overrides }),
        fontCss: fontFaceCss('assets/fonts/'),
        builtins: builtinStyleList(),
        fonts: CAPTION_FONTS
    };
});
// AI picture for one scene from the editor's Replace window (Google Flow, with a style preset)
// AI picture style presets: merged live-server + local built-in list (see src/engine/imagePresets.js)
ipcMain.handle('image-presets-list', async () => {
    try {
        const ImagePresets = require('./src/engine/imagePresets');
        const { presets } = await ImagePresets.getPresets();
        const list = presets.filter(p => !/search quer/i.test(p.prompt_instruction || ''));
        return { ok: true, presets: list.map(p => ({
            id: p.id, name: p.name, instruction: p.prompt_instruction,
            own: !!p.is_own, thumbnail_path: p.thumbnail_path || ''
        })) };
    } catch (err) {
        return { ok: false, presets: [], message: err.message };
    }
});
ipcMain.handle('ai-image-generate', async (event, { prompt, style, aspectRatio, workDir, sceneNumber } = {}) => {
    try {
        if (!prompt || !String(prompt).trim()) throw new Error('Write what the picture should show.');
        const dir = workDir && fs.existsSync(workDir) ? workDir : app.getPath('temp');
        const outPath = path.join(dir, `scene_${Number(sceneNumber) || 0}_ai_${Date.now()}`);
        const res = await FlowImageEngine.generate([{ key: 1, prompt: String(prompt).trim().slice(0, 1200), outPath }], { aspectRatio: aspectRatio || '16:9', style: style || '' });
        const r = res[1] || {};
        if (!r.path) throw new Error(r.error || 'Google Flow did not draw the picture. Try again.');
        return { ok: true, path: r.path };
    } catch (err) {
        return { ok: false, code: err.code, message: err.message };
    }
});
// ROUND 22 — batch image generation for the Tools Hub Image Generator (additive; frozen before build)
ipcMain.handle('ai-image-generate-batch', async (event, args = {}) => {
    try {
        const raw = Array.isArray(args && args.prompts) ? args.prompts : [];
        if (!raw.length || !raw.every(p => typeof p === 'string' && p.trim())) {
            return { ok: false, code: 'empty_prompts', message: 'Add at least one visual prompt.' };
        }
        const prompts = raw.map(p => String(p).trim().slice(0, 1200));
        const outputDir = path.join(config.paths.output, 'Images');
        fs.mkdirSync(outputDir, { recursive: true });
        const batchId = Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
        const items = prompts.map((p, i) => ({ key: i, prompt: p, outPath: path.join(outputDir, 'image_' + batchId + '_' + (i + 1)) }));
        const send = (payload) => { if (!event.sender.isDestroyed()) event.sender.send('ai-image-batch-progress', payload); };
        const aspectRatio = ['16:9', '9:16', '1:1'].includes(args.aspectRatio) ? args.aspectRatio : '16:9';
        const style = (typeof args.style === 'string' ? args.style : '').trim().slice(0, 400);
        const res = await FlowImageEngine.generate(items, {
            aspectRatio,
            style,
            onProgress: (done, total, message) => send({ done, total, message }),
            onImageReady: (key, filePath) => send({ index: Number(key), path: filePath })
        });
        return {
            ok: true,
            outputDir,
            items: prompts.map((p, i) => {
                const r = res[i] || {};
                return r.path ? { index: i, prompt: p, path: r.path } : { index: i, prompt: p, error: r.error || 'Image generation did not complete.' };
            })
        };
    } catch (err) {
        return { ok: false, code: err.code, message: err.message };
    }
});

// Every caption style's look, for the editor's preview cards
ipcMain.handle('caption-style-previews', async (event, { presets = [], aspectRatio = '16:9' } = {}) => {
    const { resolveCaptionStyle, builtinStyleList } = require('./src/engine/captionStyle');
    const look = (template, preset, label, own) => {
        try {
            const st = resolveCaptionStyle({ template, preset, aspectRatio, overrides: {} });
            return { value: template, label, own, css: st.css, uppercase: !!st.uppercase, wordPop: !!st.wordPop, stroke: st.box ? 0 : Math.min(3, st.outlineWidth || 0) };
        } catch (e) {
            return null;
        }
    };
    const list = builtinStyleList().map(b => look(b.value, null, b.label, false));
    (Array.isArray(presets) ? presets : []).forEach(p => list.push(look(p.name, p, p.name, true)));
    return list.filter(Boolean);
});
ipcMain.handle('jobs-logs', async (event, id) => jobQueue.logs(id));
ipcMain.handle('jobs-retry', async (event, id) => jobQueue.retry(id));
ipcMain.handle('jobs-pause', async (event, id) => jobQueue.pause(id));
ipcMain.handle('jobs-resume', async (event, id) => jobQueue.resume(id));
ipcMain.handle('jobs-cancel', async (event, id) => jobQueue.cancel(id));
// Retry voice: only the scenes without a voice, with the video's own voice
ipcMain.handle('voice-retry', async (event, { id, project } = {}) => {
    const progress = (done, total) => { if (!event.sender.isDestroyed()) event.sender.send('voice-retry-progress', { done, total }); };
    try {
        const res = id && !project
            ? await jobQueue.retryVoice(id, progress)
            : await (async () => {
                // From the editor: its latest edits are saved first, then voiced
                if (project && project.workDir) fs.writeFileSync(path.join(project.workDir, 'project.json'), JSON.stringify(project, null, 2), 'utf8');
                return project && project.projectId && jobQueue.get(project.projectId)
                    ? jobQueue.retryVoice(project.projectId, progress)
                    : LocalPipelineWorker.retryVoice(project, progress);
            })();
        return { ok: true, project: res.project, fixed: res.fixed, failed: res.failed, error: res.error };
    } catch (err) {
        return { ok: false, message: err.message };
    }
});
// Multi-language dubbing: translated + re-voiced copy of a ready video, rendered as a new job
ipcMain.handle('jobs-dub', async (event, { id, lang } = {}) => {
    try { return { ok: true, job: jobQueue.dub(id, lang) }; }
    catch (err) { return { ok: false, message: err.message }; }
});
ipcMain.handle('voice-studio-generate', async (event, args = {}) => {
    const progress = (percent, message) => { if (!event.sender.isDestroyed()) event.sender.send('voice-studio-progress', { percent, message }); };
    try { return { ok: true, ...(await require('./src/engine/voiceStudio').generate(args, progress)) }; }
    catch (err) { return { ok: false, message: err.message }; }
});
ipcMain.handle('youtube-info', async (event, url) => {
    try { return { ok: true, ...(await require('./src/engine/videoDubber').info(url)) }; }
    catch (err) { return { ok: false, message: err.message }; }
});
// Niche Copier: analyse a YouTube video's format, keep saved niches, write new scripts in that style
ipcMain.handle('niche-analyze', async (event, url, opts = {}) => {
    const send = (percent, message, step) => { try { if (!event.sender.isDestroyed()) event.sender.send('niche-progress', { percent, message, step }); } catch (_) {} };
    try { return { ok: true, ...(await require('./src/engine/nicheCopier').analyze(url, send, opts || {})) }; }
    catch (err) { return { ok: false, message: err.message }; }
});
ipcMain.handle('niches-list', async () => require('./src/engine/nicheCopier').list());
ipcMain.handle('niche-save', async (event, data = {}) => {
    try { return { ok: true, niche: require('./src/engine/nicheCopier').save(data) }; }
    catch (err) { return { ok: false, message: err.message }; }
});
ipcMain.handle('niche-delete', async (event, id) => {
    try { return { ok: require('./src/engine/nicheCopier').remove(id) }; }
    catch (err) { return { ok: false, message: err.message }; }
});
ipcMain.handle('niche-script', async (event, { nicheId, topic, title, lengthSecs } = {}) => {
    try { return { ok: true, ...(await require('./src/engine/nicheCopier').writeScript(nicheId, { topic, title, lengthSecs })) }; }
    catch (err) { return { ok: false, message: err.message }; }
});
ipcMain.handle('jobs-dub-external', async (event, args = {}) => {
    try { return { ok: true, job: jobQueue.dubExternal(args) }; }
    catch (err) { return { ok: false, message: err.message }; }
});
ipcMain.handle('jobs-render', async (event, id) => {
    try {
        return { success: true, ...(await jobQueue.renderById(id)) };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

// Editor media search (web images / stock images / stock videos) and download into the project
// Built-in Microsoft neural voices (Edge TTS), listed in the dashboard's voice picker
ipcMain.handle('edge-voices', async (event, locale = 'all') => {
    const VoiceEngine = require('./src/engine/voiceEngine');
    const voices = await VoiceEngine.edgeVoices();
    return voices
        .filter(v => locale === 'all' || v.Locale === locale)
        .map(v => {
            const speaker = String(v.ShortName).replace(/^[a-z]{2,3}-[A-Za-z0-9]+-/, '').replace(/Neural$/, '');
            return {
                voice_id: v.ShortName,
                name: speaker.replace(/([a-z])([A-Z])/g, '$1 $2'),
                gender: v.Gender,
                locale: v.Locale,
                provider: 'edge',
                sample_url: `edge:${v.ShortName}`
            };
        });
});
ipcMain.handle('voice-preview', async (event, voiceId, name = '') => {
    const VoiceEngine = require('./src/engine/voiceEngine');
    if (!VoiceEngine.isEdgeVoice(voiceId)) return null;
    const dir = path.join(app.getPath('temp'), 'vidpulse-voice-previews');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${voiceId.replace(/[^A-Za-z0-9-]/g, '')}.mp3`);
    if (!fs.existsSync(file) || fs.statSync(file).size < 1000) {
        const speaker = String(name || '').split(' ')[0].replace(/[^\p{L}\p{N}-]/gu, '');
        await VoiceEngine.synthesizeEdge(`Hi${speaker ? `, I'm ${speaker}` : ''}! This is how your next VidPulse AI video will sound.`, voiceId, file);
    }
    return 'file:///' + file.replace(/\\/g, '/');
});

ipcMain.handle('media-search', async (event, { videoId, query, source, aspectRatio, page } = {}) => {
    try {
        // Only the three Create Video frames are valid production contracts.
        const ratio = ['16:9', '9:16', '1:1'].includes(aspectRatio) ? aspectRatio : '16:9';
        if (source === 'web' || source === 'web_images') {
            // ROUND 24: Bing / Google Images are user switches, both keyless.
            const Keyless = require('./src/engine/keylessMediaEngine');
            const prefs = await Keyless.getProviderPrefs();
            const result = await Keyless.searchWeb({ query, aspectRatio: ratio, page, limit: 35, prefs });
            return {
                success: result.ok !== false,
                items: Array.isArray(result.items) ? result.items : [],
                warning: result.error || (Array.isArray(result.warnings) ? result.warnings.join('; ') : undefined),
                providers: result.providers || []
            };
        }
        // ROUND 26: stock photos/videos use the keyless provider set chosen in Create Video.
        if (source === 'stock_images' || source === 'videos' || source === 'stock_videos') {
            const Keyless = require('./src/engine/keylessMediaEngine');
            const prefs = Keyless.getProviderPrefs();
            const res = await Keyless.searchStock({
                query, kind: source === 'videos' || source === 'stock_videos' ? 'video' : 'photo',
                aspectRatio: ratio, source, prefs
            });
            return {
                success: res.ok !== false,
                items: Array.isArray(res.items) ? res.items : [],
                warning: res.error || (Array.isArray(res.warnings) ? res.warnings.join('; ') : undefined),
                providers: res.providers || []
            };
        }
        return { success: true, items: await apiClient.searchMedia(videoId, query, source, aspectRatio, page || 1) };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

ipcMain.handle('media-download', async (event, { workDir, url, type } = {}) => {
    try {
        if (!workDir || !/^https?:\/\//i.test(String(url || ''))) throw new Error('Invalid media request');
        // Downloads only go into the app's own project / temp folders
        const workRoots = [config.paths.temp, config.paths.userData];
        try { workRoots.push(app.getPath('temp')); } catch (e) {}
        if (!isInsideRoots(workDir, workRoots.filter(Boolean).map(r => path.resolve(r)))) throw new Error('Invalid project folder');
        const ext = type === 'video' ? '.mp4' : '.jpg';
        const dest = path.join(workDir, `media_${Date.now()}${ext}`);
        await AssetManager.downloadFile(url, dest, type === 'video' ? 120000 : 30000);
        if (!fs.existsSync(dest) || fs.statSync(dest).size < 1024) throw new Error('The download was empty');
        return { success: true, path: dest };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

ipcMain.handle('save-auth', async (event, { token, user } = {}) => {
    if (!token) return false;
    const session = { token, user: user || null };
    writeSavedAuth(session);
    applySession(session);
    return true;
});

ipcMain.handle('get-auth', async () => readSavedAuth());

ipcMain.handle('clear-auth', async () => {
    try { fs.rmSync(authFile(), { force: true }); } catch (e) {}
    applySession(null);
    return true;
});

ipcMain.handle('auth-login', async (event, { email, password } = {}) => {
    try {
        const res = await apiClient.login(email, password);
        writeSavedAuth({ token: res.token, user: res.user });
        return { success: true, token: res.token, user: res.user };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

ipcMain.handle('auth-register', async (event, { name, email, password } = {}) => {
    try {
        const res = await apiClient.register(name, email, password);
        if (res.token) writeSavedAuth({ token: res.token, user: res.user });
        return { success: true, token: res.token, user: res.user };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

// Hardware Device Identity & License Keys
ipcMain.handle('get-device-id', async () => getHardwareDeviceId());

ipcMain.handle('save-license', async (event, lease) => {
    try {
        if (!lease) {
            try { if (fs.existsSync(licenseFile())) fs.unlinkSync(licenseFile()); } catch (e) {}
            return { success: true };
        }
        fs.mkdirSync(path.dirname(licenseFile()), { recursive: true });
        fs.writeFileSync(licenseFile(), JSON.stringify(lease, null, 2), 'utf8');
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

ipcMain.handle('get-license', async () => {
    try {
        if (fs.existsSync(licenseFile())) {
            return JSON.parse(fs.readFileSync(licenseFile(), 'utf8'));
        }
    } catch (e) {}
    return null;
});

ipcMain.handle('clear-license', async () => {
    try {
        if (fs.existsSync(licenseFile())) fs.unlinkSync(licenseFile());
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

// LOCAL-ONLY license helpers: no server, no network, no lease file required.
ipcMain.handle('local-license-activate', async (event, keyCode, deviceId) =>
    MasterKeys.localActivate(keyCode, deviceId || getHardwareDeviceId()));
ipcMain.handle('local-license-check', async (event, lease, deviceId) =>
    MasterKeys.localCheck(lease, deviceId || getHardwareDeviceId()));
ipcMain.handle('local-offline-session', async (event, deviceId) =>
    MasterKeys.offlineSession(deviceId || getHardwareDeviceId()));

ipcMain.handle('set-config', async (event, overrides = {}) => {
    // Local-only: no server to switch to, in packaged or development mode.
    if (overrides && Object.prototype.hasOwnProperty.call(overrides, 'apiBaseUrl')) {
        console.warn('[Main] set-config: apiBaseUrl overrides are disabled in local-only mode');
    }
    return config;
});

// 7. Window Controls
ipcMain.on('window-minimize', () => { if (mainWindow) mainWindow.minimize(); });
ipcMain.on('window-maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
});
ipcMain.on('window-close', () => { if (mainWindow) mainWindow.close(); });

// 8. Native Dialogs
ipcMain.handle('select-audio-file', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
        title: 'Select Voiceover Audio File',
        filters: [{ name: 'Audio Files', extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg'] }],
        properties: ['openFile']
    });
    return res.canceled ? null : res.filePaths[0];
});

ipcMain.handle('select-image-file', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
        title: 'Select Image / Video Asset',
        filters: [{ name: 'Media Files', extensions: ['jpg', 'jpeg', 'png', 'webp', 'mp4'] }],
        properties: ['openFile']
    });
    return res.canceled ? null : res.filePaths[0];
});

// 5. Open Explorer Folder / File / External URL
// Only the app's own folders (videos, work files, temp) may be opened from the page, and never programs
const BLOCKED_OPEN_EXT = new Set(['.exe', '.bat', '.cmd', '.com', '.ps1', '.psm1', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.wsh', '.lnk', '.msi', '.msp', '.scr', '.pif', '.hta', '.cpl', '.reg', '.jar', '.url', '.dll', '.sys', '.application', '.appref-ms', '.settingcontent-ms']);
function appOwnedRoots() {
    const roots = [config.paths.output, config.paths.temp, config.paths.userData];
    for (const name of ['temp', 'userData', 'videos']) {
        try { roots.push(path.join(app.getPath(name), name === 'videos' ? 'VidPulse' : '')); } catch (e) {}
    }
    return roots.filter(Boolean).map(r => path.resolve(r));
}
function isInsideRoots(target, roots) {
    try {
        const resolved = path.resolve(String(target));
        let real = resolved;
        try { real = fs.realpathSync(resolved); } catch (e) {}
        const all = [];
        for (const root of roots) {
            all.push(root);
            try { all.push(fs.realpathSync(root)); } catch (e) {}
        }
        const norm = all.map(r => r.toLowerCase().replace(/[\\/]+$/, ''));
        const inside = (p) => {
            const q = p.toLowerCase();
            return norm.some(r => q === r || q.startsWith(r + path.sep));
        };
        return inside(resolved) && inside(real);
    } catch (e) {
        return false;
    }
}

ipcMain.handle('open-folder', async (event, folderPath) => {
    try {
        const target = folderPath || config.paths.output;
        if (!fs.existsSync(target)) return false;
        // Only folders open here (a file path could be a program)
        if (!fs.statSync(target).isDirectory()) {
            shell.showItemInFolder(path.resolve(target));
            return true;
        }
        shell.openPath(target);
        return true;
    } catch (err) {
        console.warn('[Main] open-folder failed:', err.message);
        return false;
    }
});

ipcMain.handle('open-file', async (event, filePath) => {
    try {
        if (!filePath || !fs.existsSync(filePath)) return false;
        const resolved = path.resolve(String(filePath));
        if (BLOCKED_OPEN_EXT.has(path.extname(resolved).toLowerCase())) {
            console.warn('[Main] open-file refused (program file):', resolved);
            return false;
        }
        if (!isInsideRoots(resolved, appOwnedRoots())) {
            // Outside the app's folders: only show it in Explorer, never run it
            console.warn('[Main] open-file outside app folders, revealing instead:', resolved);
            shell.showItemInFolder(resolved);
            return false;
        }
        shell.openPath(resolved);
        return true;
    } catch (err) {
        console.warn('[Main] open-file failed:', err.message);
        return false;
    }
});

ipcMain.handle('open-external', async (event, url) => {
    if (!isWebUrl(url)) return false;
    if (isLegacySiteUrl(url)) {
        console.warn('[Main] open-external refused (legacy site, local-only):', url);
        return false;
    }
    shell.openExternal(url);
    return true;
});

// ROUND 17 — Anti-detect browser IPC. Thirteen canonical channels only; each delegates to the
// engine by its exact exported method name and passes the { ok, ... } result through unchanged.
ipcMain.handle('antidetect-state', async () => adCall('state'));
ipcMain.handle('antidetect-storage-pick', async (event, payload) => adCall('pickStorage', payload || { copyExisting: true }));
ipcMain.handle('antidetect-storage-reveal', async () => adCall('revealStorage'));
ipcMain.handle('antidetect-profile-create', async (event, payload) => adCall('createProfile', payload));
ipcMain.handle('antidetect-profile-remove', async (event, payload) => adCall('removeProfile', payload));
ipcMain.handle('antidetect-profile-open', async (event, payload) => {
    // Same channel owns open, focus and close: the engine dispatches by action.
    const req = (payload && typeof payload === 'object' && !Array.isArray(payload)) ? payload : { id: payload };
    const action = ['focus', 'close'].indexOf(req.action) >= 0 ? req.action : undefined;
    return adCall('openProfile', action ? { ...req, action } : req);
});
ipcMain.handle('antidetect-profile-extensions', async (event, payload) => adCall('openExtensions', payload));
ipcMain.handle('antidetect-cookies-export', async (event, payload) => adCall('exportCookies', payload));
ipcMain.handle('antidetect-cookies-import', async (event, payload) => adCall('importCookies', payload));
ipcMain.handle('antidetect-profile-detail', async (event, payload) => adCall('profileDetail', payload));
ipcMain.handle('antidetect-profile-update', async (event, payload) => adCall('updateProfile', payload));
ipcMain.handle('antidetect-profile-clone', async (event, payload) => adCall('cloneProfile', payload));
ipcMain.handle('antidetect-proxy-file-pick', async () => adCall('pickProxyFile'));

// Generic channel for the New-profile "Test proxy" button — deliberately NOT
// antidetect-*, so the thirteen frozen channels above stay unchanged. The payload
// is projected to the five proxy fields only; credentials are validated by the
// engine and travel to curl on stdin, never in argv, disk, logs or the response.
ipcMain.handle('proxy-test', async (event, payload) => {
    const input = (payload && typeof payload === 'object' && !Array.isArray(payload)) ? payload : {};
    const cleaned = { type: input.type, host: input.host, port: input.port };
    ['username', 'password', 'user', 'pass'].forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(input, key)) cleaned[key] = input[key];
    });
    try {
        return await proxyTestEngine.testProxy(cleaned);
    } catch (err) {
        return { ok: false, code: 'E_PROXY_FAILED', message: 'Proxy did not return a usable response.' };
    }
});

// Generic clipboard read for the New-profile Paste proxy button. Clipboard text
// is returned to the renderer only; it is never logged or persisted by main.
ipcMain.handle('clipboard-read-text', async () => {
    try { return clipboard.readText(); }
    catch (err) { return ''; }
});

// Chrome UI bridge — deliberately not antidetect-*, so the frozen thirteen
// channels above stay unchanged. Every command is checked against the window
// registry; state goes back to the shell via 'ad-chrome-state' webContents.send.
ipcMain.handle('ad-chrome-command', async (event, msg) => {
    try {
        const m = (msg && typeof msg === 'object' && !Array.isArray(msg)) ? msg : {};
        const windowId = Number(m.windowId);
        if (!adChromeWindows.has(windowId)) {
            return { ok: false, code: 'E_NOT_OPEN', message: 'Browser window is not open.' };
        }
        const action = String(m.action || '');
        const payload = (m.payload && typeof m.payload === 'object' && !Array.isArray(m.payload)) ? m.payload : {};
        if (typeof adChromeDispatch !== 'function') {
            return { ok: false, code: 'E_INTERNAL', message: 'The browser is not ready.' };
        }
        return await adChromeDispatch(windowId, action, payload);
    } catch (err) {
        return { ok: false, code: 'E_INTERNAL', message: 'The browser command failed.' };
    }
});
