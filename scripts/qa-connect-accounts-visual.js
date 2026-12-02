'use strict';
/**
 * Real-Electron visual harness for Connect Accounts & AI Models only.
 *
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-connect-accounts-visual.js
 *   VP_UI_PHASE=after env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron ...
 *
 * Captures the real view at 1440 / 768 / 375 in five states:
 * populated, empty, error, advanced (settings open), loading (skeleton).
 * No live API, credential, or network call is made.
 */
if (process.env.ELECTRON_RUN_AS_NODE) delete process.env.ELECTRON_RUN_AS_NODE;

const { app, BrowserWindow, ipcMain, session } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PHASE = process.env.VP_UI_PHASE === 'after' ? 'after' : 'before';
// The genuine before PNGs are the baseline; never overwrite them by accident.
if (PHASE === 'before' && process.env.VP_BASELINE_CONNECT_ACCOUNTS !== '1') {
    console.error('REFUSING_BEFORE_PHASE_WITHOUT_OPT_IN: set VP_BASELINE_CONNECT_ACCOUNTS=1 to recapture the baseline.');
    process.exit(2);
}
const DIR = path.join(ROOT, 'screenshots', PHASE);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-connect-accounts-'));
fs.mkdirSync(DIR, { recursive: true });
app.setPath('userData', path.join(TMP, 'userdata'));

let state = 'populated';
const consoleErrors = [];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function fixture() {
    const populated = state !== 'empty';
    const error = state === 'error';
    return {
        online: populated && !error,
        port: 8765,
        reason: error ? 'Local engine executable was not found. Start the engine, then refresh.' : (populated ? '' : 'Local engine executable was not found.'),
        settings: {
            enabled: populated,
            quotaAutoSwitch: true,
            primaryModel: 'gemini-3-flash',
            imagePromptModel: 'claude-sonnet-4-6',
            fallbackModel: 'gemini-3.5-flash-lite'
        },
        models: populated ? ['gemini-3-flash', 'claude-sonnet-4-6', 'gemini-3.5-flash-lite', 'claude-3.5-sonnet'] : [],
        accounts: populated ? [
            { file: 'ag-1.json', email: 'studio@gmail.com', type: 'antigravity', active: true },
            { file: 'ag-2.json', email: 'backup@gmail.com', type: 'antigravity', active: false }
        ] : []
    };
}

// Every main-process channel gets a safe generic handler; only the screen's
// channels are overridden below. Nothing can reach the legacy site.
const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
const channels = [...new Set([...mainSrc.matchAll(/ipcMain\.handle\(['"]([^'"]+)['"]/g)].map(m => m[1]))];
const stubs = {};
for (const channel of channels) stubs[channel] = async () => ({ ok: true });
for (const channel of channels) {
    if (/(?:list|voices|accounts|previews|history|items|channels|search)$/.test(channel)) stubs[channel] = async () => [];
}
Object.assign(stubs, {
    'get-license': async () => null,
    'get-auth': async () => null,
    'save-auth': async () => true,
    'clear-auth': async () => true,
    'save-license': async () => true,
    'clear-license': async () => true,
    'get-device-id': async () => 'qa-ca-device',
    'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}),
    'local-offline-session': async () => ({ token: 'offline' }),
    'get-app-version': async () => '1.1.54',
    'get-config': async () => ({}),
    'set-config': async () => ({}),
    'get-system-info': async () => ({ cpuCores: 8, cores: 8, availableEncoders: ['libx264'] }),
    'video-settings-get': async () => ({ ok: true, settings: { resolution: '1080p', fps: 30, kbps: 6000, gpuEnabled: true } }),
    'video-settings-save': async () => ({ ok: true }),
    'groq-key-status': async () => state !== 'empty'
        ? { ok: true, configured: true, masked: 'gsk_••••••••7890' }
        : { ok: true, configured: false, masked: null },
    'groq-key-save': async () => ({ ok: true, configured: true, masked: 'gsk_••••••••7890' }),
    'groq-key-test': async () => ({ ok: true, message: 'Key works.' }),
    'yt-data-key-status': async () => state !== 'empty'
        ? { ok: true, configured: true, masked: 'AIza••••••••••••••••x7Q' }
        : { ok: true, configured: false, masked: null },
    'yt-data-key-save': async () => ({ ok: true, configured: true }),
    'yt-data-key-test': async () => ({ ok: true, message: 'Key works.' }),
    'antigravity-status': async () => fixture(),
    'antigravity-quota': async () => state === 'error'
        ? { ok: false, error: 'Quota service is unavailable. Cached readings may be stale.' }
        : {
            ok: true,
            quota: {
                fetchedAt: Date.now(),
                accounts: state === 'empty' ? [] : [
                    { email: 'studio@gmail.com', ok: true, overallPercent: 62, models: [{ name: 'gemini-3-flash', remaining: 62, cooling: false }] },
                    { email: 'backup@gmail.com', ok: true, overallPercent: 81, models: [{ name: 'claude-sonnet-4-6', remaining: 81, cooling: false }] }
                ],
                models: [{ name: 'Gemini Models', best: 81 }],
                blocked: null
            }
        },
    'flow-status': async () => ({ connected: state !== 'empty' }),
    'flow-accounts-list': async () => ({ accounts: state !== 'empty' ? [{ id: 'flow-1', email: 'studio@gmail.com', active: true }] : [] }),
    'tiktok-accounts-list': async () => ({ accounts: state !== 'empty' ? [{ id: 'tt-1', label: 'TikTok Studio', active: true }] : [] }),
    'gvids-accounts-list': async () => ({ accounts: state !== 'empty' ? [{ id: 'gv-1', label: 'Google Vids', active: true }] : [] }),
    'ytc-accounts-get': async () => ({ ok: true, accounts: state !== 'empty'
        ? [{ id: 'gmail-1', email: 'creator@gmail.com', name: 'creator@gmail.com', connected: true, channelCount: 2, authMode: 'network', sessionConnected: true }]
        : [] }),
    'visual-provider-prefs-get': async () => ({ ok: true, bing: true, google: true, web: { bing: true, google: true }, stock_images: {}, stock_videos: {} }),
    'autopilot-state': async () => ({ ok: true, state: { channels: [], jobs: [], history: [], daily: [] } })
});
for (const [channel, fn] of Object.entries(stubs)) ipcMain.handle(channel, fn);

async function js(win, code) { return win.webContents.executeJavaScript(code, true); }
async function waitFor(win, expr, tries = 80) {
    for (let i = 0; i < tries; i++) {
        try { if (await js(win, expr)) return true; } catch (_) {}
        await sleep(100);
    }
    return false;
}
async function waitPaint(win) {
    try {
        await js(win, `window.__qaPainted=false; requestAnimationFrame(()=>requestAnimationFrame(()=>{window.__qaPainted=true})); true`);
        if (await waitFor(win, `window.__qaPainted===true`, 20)) return;
    } catch (_) {}
    await sleep(150);
}
async function refresh(win) {
    await js(win, `window.__qaLoadDone=false; window.AntigravityUI.refresh().then(function(){window.__qaLoadDone=true;}).catch(function(){window.__qaLoadDone=true;}); true`);
    await waitFor(win, `window.__qaLoadDone===true`, 100);
}
async function shot(win, name, width, height) {
    await waitPaint(win);
    const scrollHeight = Number(await js(win, 'document.documentElement.scrollHeight')) || height;
    // The advanced mobile state is taller than the old 4600px cap; capture the
    // full document so no state is silently truncated.
    const captureHeight = Math.min(7000, Math.max(height, scrollHeight));
    if (captureHeight > height) {
        win.setContentSize(width, captureHeight);
        await waitFor(win, `Math.abs(window.innerWidth - ${width}) <= 1 && Math.abs(window.innerHeight - ${captureHeight}) <= 1`, 40);
        await sleep(250);
        await waitPaint(win);
    }
    const file = path.join(DIR, `${name}_${PHASE}.png`);
    let png = null;
    for (let i = 0; i < 5; i++) {
        try {
            const img = await win.webContents.capturePage({ x: 0, y: 0, width, height: captureHeight });
            const buf = img.toPNG();
            if (buf && buf.length > 1000) { png = buf; break; }
        } catch (_) {}
        await sleep(200);
        await waitPaint(win);
    }
    if (!png) throw new Error('empty screenshot: ' + name);
    fs.writeFileSync(file, png);
    console.log('SHOT ' + file + ' ' + width + 'x' + captureHeight);
    if (captureHeight > height) {
        win.setContentSize(width, height);
        await waitFor(win, `Math.abs(window.innerHeight - ${height}) <= 1`, 30);
    }
}

app.whenReady().then(async () => {
    // The app's only permitted remote asset is the Lucide icon bundle; allow it
    // so screenshots show the same icon set the real app uses. Everything else
    // stays blocked.
    await session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (d, cb) => {
        const url = String(d.url || '');
        cb({ cancel: !/(unpkg\.com|cdn\.jsdelivr\.net)\/.*lucide/.test(url) });
    });
    const win = new BrowserWindow({
        width: 1440, height: 1000, show: true,
        webPreferences: { preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true }
    });
    win.webContents.on('console-message', (e, level, msg) => {
        if (level === 3) {
            const text = String(msg).slice(0, 240);
            consoleErrors.push(text);
            console.log('CONSOLE_ERROR ' + text);
        }
    });
    const watchdog = setTimeout(() => { console.log('FAIL harness timeout'); app.exit(1); }, 300000);
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'antigravity' });
    await waitFor(win, `!!window.AntigravityUI && !!document.getElementById('antigravity-panel-container')`);
    // Wait for the one allowed remote asset; if it fails the harness still runs.
    await waitFor(win, `!!window.lucide && typeof window.lucide.createIcons === 'function'`, 100);
    await js(win, `(function(){var s=document.createElement('style');s.id='vp-qa-static';s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;opacity:1!important;visibility:visible!important}';document.head.appendChild(s);window.confirm=function(){return true};return true;})()`);

    const viewports = [['desktop', 1440, 1000], ['tablet', 768, 1024], ['mobile', 375, 812]];
    const states = ['populated', 'empty', 'error', 'advanced', 'loading'];
    for (const st of states) {
        state = st;
        for (const [label, width, height] of viewports) {
            win.setContentSize(width, height);
            await waitFor(win, `Math.abs(window.innerWidth - ${width}) <= 1 && Math.abs(window.innerHeight - ${height}) <= 1`, 40);
            await sleep(200);
            // Show the view directly: showView('antigravity') schedules an async
            // AntigravityUI.load() that would overwrite a deliberately captured
            // loading skeleton with fresh content.
            await js(win, `document.querySelectorAll('[id^="view-"]').forEach(function(v){ if (v.id !== 'view-antigravity') v.style.display='none'; }); document.getElementById('view-antigravity').style.display='block'; true`);
            if (st === 'loading') {
                await js(win, `window.AntigravityUI.renderSkeleton(document.getElementById('antigravity-panel-container')); true`);
            } else {
                await refresh(win);
                if (st === 'advanced') {
                    await js(win, `(function(){var d=document.querySelector('#view-antigravity details.ca-advanced');if(d)d.open=true;return true;})()`);
                }
            }
            await waitPaint(win);
            await shot(win, `connect_accounts_${st}_${label}`, width, height);
        }
    }
    clearTimeout(watchdog);
    console.log('QA CONNECT ACCOUNTS ' + PHASE + ' -> ' + DIR + ' consoleErrors=' + consoleErrors.length);
    // A green screenshot is worthless if the renderer logged errors; fail loudly.
    app.exit(consoleErrors.length ? 1 : 0);
}).catch((e) => {
    console.error(e && e.stack ? e.stack : String(e));
    app.exit(1);
});
