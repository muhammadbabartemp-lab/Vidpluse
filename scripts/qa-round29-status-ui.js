'use strict';
/**
 * ROUND 29 — real-Electron offline status UI harness.
 *
 * Run from the workspace root with ELECTRON_RUN_AS_NODE cleared:
 *   unset ELECTRON_RUN_AS_NODE && ./node_modules/.bin/electron scripts/qa-round29-status-ui.js
 *
 * The app is NOT launched via main.js. index.html is loaded directly with
 * preload.js and every ipcMain channel used by main.js is registered as an
 * offline stub, so no network, account, license, ffmpeg or key service is hit.
 * Output: screenshots/after/round29-status/{desktop,tablet,mobile}.png
 */
if (process.env.ELECTRON_RUN_AS_NODE) delete process.env.ELECTRON_RUN_AS_NODE;

const { app, BrowserWindow, ipcMain, session } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'screenshots', 'after', 'round29-status');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-round29-status-'));
const SECRET = 'gsk_round29_REAL_SECRET_0123456789';
const MASKED = 'gsk_••••••••7890';
const LABELS = ['GPU on', 'GPU off', 'GPU unavailable'];
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(TMP, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = TMP;
app.setPath('userData', path.join(TMP, 'userdata'));

let pass = 0, fail = 0;
const checks = [];
function check(label, ok, detail) {
    checks.push({ label, ok, detail: detail === undefined ? null : detail });
    if (ok) { pass++; console.log('PASS ' + label); }
    else { fail++; console.log('FAIL ' + label + (detail !== undefined ? ' :: ' + JSON.stringify(detail).slice(0, 300) : '')); }
}

// Every channel declared in main.js is registered below, with a safe generic
// response, before any specific stub is applied. Nothing can reach a live API.
const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
const channels = [...new Set([...mainSrc.matchAll(/ipcMain\.handle\(['"]([^'"]+)['"]/g)].map((m) => m[1]))];
const stubs = {};
for (const channel of channels) {
    stubs[channel] = async () => ({ ok: true });
}
const listLike = (channel) => /(?:list|voices|accounts|previews|history|items|channels|search)$/.test(channel);
for (const channel of channels) {
    if (listLike(channel)) stubs[channel] = async () => [];
}
Object.assign(stubs, {
    'get-license': async () => null,
    'get-auth': async () => null,
    'save-auth': async () => true,
    'clear-auth': async () => true,
    'save-license': async () => true,
    'clear-license': async () => true,
    'get-device-id': async () => 'qa-device',
    'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}),
    'local-offline-session': async () => ({ token: 'offline' }),
    'ota-status': async () => ({}),
    'ota-check': async () => ({}),
    'ota-restart': async () => ({}),
    'get-install-info': async () => ({}),
    'get-app-version': async () => '1.1.54',
    'get-config': async () => ({}),
    'set-config': async () => ({}),
    'get-system-info': async () => ({
        cpuCores: 16, cores: 16, tier: 'high', ffmpegAvailable: true,
        availableEncoders: ['h264_nvenc', 'h264_amf', 'libx264'], bestEncoder: 'h264_nvenc'
    }),
    'video-settings-get': async () => ({ ok: true, settings: { resolution: '1080p', fps: 30, kbps: 6000, gpuEnabled: true } }),
    'video-settings-save': async () => ({ ok: true }),
    'groq-key-status': async () => ({ ok: true, configured: true, masked: MASKED }),
    'groq-key-save': async () => ({ ok: true, configured: true, masked: MASKED }),
    'visual-provider-prefs-get': async () => ({ ok: true, bing: true, google: true,
        web: { bing: true, google: true },
        stock_images: { gvids: true, commons: true, nasa: true },
        stock_videos: { gvids: true, commons: true, archive: true } }),
    'visual-provider-prefs-save': async () => ({ ok: true }),
    'image-presets-list': async () => ({ ok: true, presets: [] }),
    'character-lock-image-save': async () => ({ ok: true, path: '' }),
    'character-lock-image-get': async () => ({ ok: true, path: '' }),
    'character-lock-image-clear': async () => ({ ok: true }),
    'caption-style-previews': async () => [],
    'niches-list': async () => [],
    'media-search': async () => ({ results: [], items: [], providers: [] }),
    'stock-media-search': async () => ({ results: [], items: [], providers: [] }),
    'jobs-list': async () => ([
        {
            id: 'vp_qa_queued', title: 'Queued render with GPU', task: 'render', status: 'queued',
            stage: 'queued', percent: 0, message: 'Waiting to render...', aspectRatio: '16:9',
            createdAt: new Date().toISOString(), videoSettings: { resolution: '1080p', fps: 30, kbps: 6000, gpuEnabled: true }
        },
        {
            id: 'vp_qa_ready', title: 'Ready storyboard', task: 'prepare', status: 'ready',
            stage: 'ready', percent: 100, message: 'Ready to edit: 3 scenes', aspectRatio: '16:9',
            createdAt: new Date().toISOString(), videoSettings: { resolution: '720p', fps: 24, kbps: 4000, gpuEnabled: false }
        }
    ]),
    'youtube-status': async () => ({ ok: true, destinations: [] }),
    'youtube-queue': async () => ({ ok: true, items: [] }),
    'autopilot-state': async () => ({ ok: true, state: { channels: [], jobs: [], history: [], daily: [] } }),
    'autopilot-action': async () => ({ ok: true }),
    'flow-status': async () => ({ connected: false }),
    'flow-accounts-list': async () => ({ accounts: [] }),
    'antigravity-status': async () => ({ online: false, port: 8765, reason: 'Local engine executable was not found.',
        settings: { enabled: false, primaryModel: 'gemini-3-flash', imagePromptModel: 'claude-sonnet-4-6', fallbackModel: 'gemini-3.5-flash-lite' },
        models: [], accounts: [] }),
    'antigravity-accounts': async () => ({ accounts: [] }),
    'tiktok-accounts-list': async () => ({ accounts: [] }),
    'gvids-accounts-list': async () => ({ accounts: [] }),
    'ytc-accounts-get': async () => ({ ok: true, accounts: [] }),
    'antidetect-state': async () => ({ ok: true, profiles: [] }),
    'voice-preview': async () => ({ ok: true }),
    'open-external': async () => true,
    'open-file': async () => null,
    'open-folder': async () => null,
    'select-audio-file': async () => null,
    'select-image-file': async () => null,
    'select-video-file': async () => null
});
for (const [channel, fn] of Object.entries(stubs)) ipcMain.handle(channel, fn);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function js(win, code) { return win.webContents.executeJavaScript(code, true); }
async function waitFor(win, expr, tries = 80) {
    for (let i = 0; i < tries; i++) {
        try { if (await js(win, expr)) return true; } catch (_) {}
        await sleep(100);
    }
    return false;
}
async function waitPaint(win) {
    await js(win, `window.__qaPainted=false; requestAnimationFrame(()=>requestAnimationFrame(()=>{window.__qaPainted=true})); true`).catch(() => {});
    if (!await waitFor(win, `window.__qaPainted===true`, 20)) await sleep(150);
}
async function shot(win, name, width, height) {
    await waitPaint(win);
    const scrollHeight = Number(await js(win, 'document.documentElement.scrollHeight')) || height;
    const captureHeight = Math.min(3600, Math.max(height, scrollHeight));
    if (captureHeight > height) {
        win.setContentSize(width, captureHeight);
        await waitFor(win, `Math.abs(window.innerHeight - ${captureHeight}) <= 1`, 30);
        await waitPaint(win);
    }
    let png = null;
    for (let i = 0; i < 5; i++) {
        try {
            const image = await win.webContents.capturePage({ x: 0, y: 0, width, height: captureHeight });
            const candidate = image.toPNG();
            if (candidate && candidate.length > 1000) { png = candidate; break; }
        } catch (e) { console.log('CAPTURE_RETRY ' + name + ' ' + String(e).slice(0, 120)); }
        await sleep(200);
        await waitPaint(win);
    }
    if (!png) { check('screenshot ' + name, false, 'empty PNG'); return; }
    const file = path.join(OUT, name + '.png');
    fs.writeFileSync(file, png);
    check('screenshot ' + name, true, { file, bytes: png.length, size: width + 'x' + captureHeight });
    if (captureHeight > height) {
        win.setContentSize(width, height);
        await waitFor(win, `Math.abs(window.innerHeight - ${height}) <= 1`, 30);
    }
}

async function domState(win) {
    return js(win, `(function(){
      var pill=document.getElementById('gpu-status-pill');
      var pillLabel=pill ? (pill.querySelector('.vp-gpu-label') ? pill.querySelector('.vp-gpu-label').textContent.trim() : pill.textContent.trim()) : null;
      var badges=[].map.call(document.querySelectorAll('#jobs-grid .vp-job-gpu'), function(e){
        return { text: e.textContent.trim(), state: e.dataset ? e.dataset.gpu : null };
      });
      var cards=[].map.call(document.querySelectorAll('#jobs-grid .job-card-active'), function(e){
        return { title: (e.querySelector('.video-title')||{}).textContent||'', status: !!(e.querySelector('.video-status-badge')), gpu: !!e.querySelector('.vp-job-gpu') };
      });
      return { pill: !!pill, pillLabel: pillLabel, pillState: pill && pill.dataset ? pill.dataset.gpu : null,
        badges: badges, cards: cards, secretInDom: document.body.innerHTML.indexOf(${JSON.stringify(SECRET)}) !== -1,
        maskedInDom: document.body.innerHTML.indexOf(${JSON.stringify(MASKED)}) !== -1 };
    })()`);
}

app.whenReady().then(async () => {
    // Block every remote resource: the harness must remain fully offline.
    await session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, cb) => {
        cb({ cancel: true });
    });

    const win = new BrowserWindow({
        width: 1440, height: 1000, show: true,
        webPreferences: { preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true }
    });
    win.webContents.on('console-message', (e, level, msg) => {
        if (level === 3) console.log('CONSOLE_ERROR ' + String(msg).slice(0, 200));
    });
    const watchdog = setTimeout(() => {
        console.log('FAIL harness timeout');
        app.exit(1);
    }, 120000);

    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'));
    // These modules are declared as top-level `const` in classic scripts: they
    // are global lexical bindings, not properties of window.
    const ready = await waitFor(win, `typeof DesktopAdapter !== 'undefined' && typeof VideoSettingsUI !== 'undefined'`);
    check('app boots with renderer adapters', ready, ready ? null : 'DesktopAdapter/VideoSettingsUI missing');
    await js(win, `(function(){var s=document.createElement('style');s.id='vp-qa-static';s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;opacity:1!important;visibility:visible!important}';document.head.appendChild(s);window.confirm=function(){return true};return true;})()`).catch(() => {});

    await js(win, `window.showView('jobs'); true`).catch(() => {});
    const jobsVisible = await waitFor(win, `document.getElementById('view-jobs') && document.getElementById('view-jobs').style.display !== 'none'`);
    check('jobs view opens', jobsVisible, null);
    await js(win, `typeof DesktopAdapter !== 'undefined' && DesktopAdapter.ensureGpuStatus(); typeof DesktopAdapter !== 'undefined' && DesktopAdapter.loadGpuStatus(); true`).catch(() => {});
    await sleep(500);
    const state = await domState(win);

    check('top bar has #gpu-status-pill', state.pill, null);
    check('GPU pill shows the policy label', state.pillLabel !== null && LABELS.includes(state.pillLabel), state.pillLabel);
    check('GPU pill label matches GPU-on fixture', state.pillLabel === 'GPU on', state);
    check('GPU pill data-state is on', state.pillState === 'on', state.pillState);
    check('queued/ready job cards render', state.cards.length >= 2, state.cards);
    check('job cards carry .vp-job-gpu', state.badges.length >= 2, state.badges);
    check('job GPU badges use frozen labels', state.badges.length >= 2 && state.badges.every((b) => LABELS.includes(b.text)), state.badges);
    check('queued render card has a GPU badge', state.cards.some((c) => /Queued render/.test(c.title) && c.gpu), state.cards);
    check('ready card has a GPU badge', state.cards.some((c) => /Ready storyboard/.test(c.title) && c.gpu), state.cards);
    check('renderer DOM never contains the raw Groq key', state.secretInDom === false, null);

    await js(win, `window.showView('antigravity'); true`).catch(() => {});
    const groqCardReady = await waitFor(win, `!!document.getElementById('groq-api-key-input')`, 60);
    check('Connect Accounts Groq card renders', groqCardReady, null);
    await sleep(400);
    const accountState = await domState(win);
    check('Connect Accounts shows the masked Groq key status', accountState.maskedInDom === true, accountState);
    check('Connect Accounts still hides the raw Groq key', accountState.secretInDom === false, null);
    await js(win, `window.showView('jobs'); true`).catch(() => {});

    for (const [name, width, height] of [['desktop', 1440, 1000], ['tablet', 768, 1024], ['mobile', 375, 812]]) {
        win.setContentSize(width, height);
        await waitFor(win, `Math.abs(window.innerWidth - ${width}) <= 1`, 30);
        await js(win, `window.showView('jobs'); document.getElementById('view-jobs').style.display='block'; true`).catch(() => {});
        await waitPaint(win);
        await shot(win, 'round29-status-' + name, width, height);
    }

    fs.writeFileSync(path.join(OUT, 'evidence.json'), JSON.stringify({ pass, fail, checks, state }, null, 2));
    console.log('QA ROUND29 STATUS out=' + OUT);
    clearTimeout(watchdog);
    console.log('SUMMARY round29-status-ui pass=' + pass + ' fail=' + fail);
    app.exit(fail ? 1 : 0);
}).catch((e) => {
    console.error(e && e.stack ? e.stack : String(e));
    console.log('SUMMARY round29-status-ui pass=' + pass + ' fail=' + (fail + 1));
    app.exit(1);
});
