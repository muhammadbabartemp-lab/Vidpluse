'use strict';
/**
 * ROUND 67 real-Electron gate:
 *  1. First run defaults to AI Images.
 *  2. Source + voice choices persist across a full page reload.
 *  3. Create Video step 3 and the editor both say templates render on Render Video.
 *
 * Run:
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-create-video-defaults-r67.js
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'screenshots', 'after', 'r67-create-video-defaults');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r67-defaults-'));
const SETTINGS = path.join(TMP, 'settings');
const USERDATA = path.join(TMP, 'userdata');
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(SETTINGS, { recursive: true });
fs.mkdirSync(USERDATA, { recursive: true });

process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setName('vidpulse-ai-studio');
app.setPath('userData', USERDATA);
const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const config = require(path.join(ROOT, 'config'));
config.paths.temp = path.join(TMP, 'temp');
config.paths.output = path.join(TMP, 'output');

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const consoleErrors = [];
const evidence = { at: new Date().toISOString(), checks: [], screenshots: [] };
function check(name, ok, detail) {
    evidence.checks.push({ name, ok: !!ok, detail: detail || '' });
    if (ok) pass++; else fail++;
    console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
}
async function js(win, code) { return win.webContents.executeJavaScript(code, true); }
async function waitFor(win, expr, tries = 160, interval = 250) {
    for (let i = 0; i < tries; i++) {
        try { if (await js(win, expr)) return true; } catch (_) {}
        await sleep(interval);
    }
    return false;
}
async function shot(win, name, selector) {
    if (selector) await js(win, `(function(){var e=document.querySelector(${JSON.stringify(selector)});if(e)e.scrollIntoView({block:'center'});return true;})()`);
    await sleep(250);
    let png = null;
    for (let i = 0; i < 5; i++) {
        try {
            const image = await win.webContents.capturePage();
            const candidate = image.toPNG();
            if (candidate && candidate.length > 2000) { png = candidate; break; }
        } catch (_) {}
        await sleep(200);
    }
    if (!png) throw new Error('empty screenshot ' + name);
    const file = path.join(OUT, name + '.png');
    fs.writeFileSync(file, png);
    evidence.screenshots.push({ name, file, bytes: png.length });
    console.log('SHOT ' + file + ' bytes=' + png.length);
}

const stubs = {
    'get-license': async () => null,
    'save-license': async () => ({ ok: true }),
    'clear-license': async () => ({ ok: true }),
    'get-device-id': async () => 'qa-r67-defaults',
    'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}),
    'local-offline-session': async () => mk.offlineSession('qa-r67-defaults'),
    'ota-status': async () => ({}),
    'ota-check': async () => ({}),
    'ota-restart': async () => ({}),
    'get-install-info': async () => ({}),
    'get-app-version': async () => '1.1.54',
    'get-config': async () => ({}),
    'set-config': async () => ({}),
    'get-system-info': async () => ({}),
    'get-auth': async () => ({ token: 'qa-local-token', user: { id: 'qa-local', email: 'qa-local@vidpulse.test', name: 'QA Local' } }),
    'video-settings-get': async () => ({ ok: true, settings: {}, defaults: {} }),
    'video-settings-save': async () => ({ ok: true }),
    'yt-data-key-status': async () => ({ ok: true, configured: false, masked: '' }),
    'save-auth': async () => true,
    'clear-auth': async () => true,
    'avatars-list': async () => ({ ok: true, avatars: [] }),
    'stock-media-keys-get': async () => ({ ok: true, pexels: false, pixabay: false }),
    'stock-media-keys-save': async () => ({ ok: true }),
    'character-lock-image-get': async () => ({ ok: true, path: '' }),
    'character-lock-image-save': async () => ({ ok: true, path: '' }),
    'character-lock-image-clear': async () => ({ ok: true }),
    'visual-provider-prefs-get': async () => ({
        ok: true, bing: true, google: true,
        web: { bing: true, google: true },
        stock_images: { gvids: false, commons: false, nasa: false },
        stock_videos: { gvids: false, commons: false, archive: false }
    }),
    'visual-provider-prefs-save': async (event, prefs) => Object.assign({ ok: true }, prefs || {}),
    'groq-key-status': async () => ({ ok: true, configured: false, masked: '' }),
    'groq-key-save': async () => ({ ok: true, configured: false, masked: '' }),
    'groq-key-test': async () => ({ ok: true, status: 'missing' }),
    'edge-voices': async () => ([
        { voice_id: 'en-US-CoraNeural', name: 'Cora', gender: 'Female', locale: 'en-US', provider: 'edge' },
        { voice_id: 'en-US-GuyNeural', name: 'Guy', gender: 'Male', locale: 'en-US', provider: 'edge' }
    ]),
    'tiktok-voices': async () => ({ voices: [] }),
    'gvids-voices': async () => ({ voices: [] }),
    'image-presets-list': async () => ({ ok: true, presets: [] }),
    'caption-style-previews': async () => [],
    'caption-style': async () => null,
    'niches-list': async () => [],
    'media-search': async () => ({ results: [] }),
    'youtube-status': async () => ({ ok: true, destinations: [], enabled: false }),
    'youtube-queue': async () => ({ ok: true, items: [] }),
    'ytc-accounts-get': async () => ({ ok: true, accounts: [] }),
    'autopilot-state': async () => ({ ok: true, state: { channels: [], variety: [] } }),
    'autopilot-action': async () => ({ ok: true }),
    'open-external': async () => true,
    'flow-accounts-list': async () => ({ ok: true, accounts: [] }),
    'flow-accounts-set-active': async () => ({ ok: true }),
    'flow-accounts-remove': async () => ({ ok: true }),
    'flow-login-window': async () => ({ ok: true }),
    'flow-status': async () => ({ connected: false }),
    'antigravity-status': async () => ({ online: false, accounts: [] }),
    'antigravity-accounts': async () => ({ ok: true, accounts: [] }),
    'tiktok-accounts-list': async () => ({ ok: true, accounts: [] }),
    'gvids-accounts-list': async () => ({ ok: true, accounts: [] }),
    'jobs-list': async () => [],
    'jobs-enqueue': async () => ({ ok: true, id: 'qa-r67' }),
    'get-videos': async () => ({ ok: true, videos: [] })
};
Object.entries(stubs).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

app.whenReady().then(async () => {
    let win = null;
    try {
        win = new BrowserWindow({
            width: 1440, height: 1100, show: true,
            webPreferences: {
                preload: path.join(ROOT, 'preload.js'),
                contextIsolation: true, nodeIntegration: false, sandbox: false
            }
        });
        win.webContents.on('console-message', (event, level, message) => {
            if (level === 2) consoleErrors.push(String(message || '').slice(0, 500));
        });
        await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'generate' });
        check('app-loaded', await waitFor(win, '!!window.Dashboard && !!document.getElementById("generate-btn")', 240));
        await js(win, `(function(){
            var s=document.createElement('style');
            s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;opacity:1!important;visibility:visible!important;scroll-behavior:auto!important}';
            document.head.appendChild(s);
            try { localStorage.removeItem('vp-create-video-defaults-v1'); } catch(e) {}
            window.showView('generate');
            return true;
        })()`);
        await sleep(500);
        check('default-ai-images-active', await waitFor(win, `!!document.querySelector('#visual-source-cards .visual-source-btn[data-source="ai_images"].active')`));
        check('default-source-value-ai-images', await js(win, `document.getElementById('image-source-select').value === 'ai_images'`));
        await shot(win, '01-first-run-ai-images', '#visual-source-cards');

        await js(win, `(function(){
            var stock=document.querySelector('#visual-source-cards .visual-source-btn[data-source="stock_images"]');
            var ai=document.querySelector('#visual-source-cards .visual-source-btn[data-source="ai_images"]');
            if(stock) stock.click();
            if(ai) ai.click();
            var v=document.getElementById('voice-select');
            if(v){ v.value='en-US-GuyNeural'; v.dispatchEvent(new Event('change',{bubbles:true})); }
            return true;
        })()`);
        await sleep(400);
        check('source-selection-saved', await js(win, `(JSON.parse(localStorage.getItem('vp-create-video-defaults-v1')||'{}').imageSource||'') === 'stock_images'`));
        check('voice-selection-saved', await js(win, `(JSON.parse(localStorage.getItem('vp-create-video-defaults-v1')||'{}').voiceId||'') === 'en-US-GuyNeural'`));

        await win.reload();
        check('app-reloaded', await waitFor(win, '!!window.Dashboard && !!document.getElementById("generate-btn")', 240));
        await js(win, `(function(){
            var s=document.createElement('style');
            s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;opacity:1!important;visibility:visible!important;scroll-behavior:auto!important}';
            document.head.appendChild(s);
            window.showView('generate');
            return true;
        })()`);
        await sleep(500);
        check('source-restored-after-reload', await waitFor(win, `document.getElementById('image-source-select').value === 'stock_images'`));
        check('voice-restored-after-reload', await waitFor(win, `document.getElementById('voice-select').value === 'en-US-GuyNeural'`));
        check('voice-card-restored-after-reload', await waitFor(win, `!!document.querySelector('.vs-card.is-selected[data-id="en-US-GuyNeural"]')`));
        await shot(win, '02-after-reload-persisted', '#visual-source-cards');

        await js(win, `(function(){
            var s=document.getElementById('script-input');
            if(s){ s.value='What if I told you Elon Musk once sold a video game he created as a kid?'; s.dispatchEvent(new Event('input',{bubbles:true})); }
            var tab=document.querySelector('.wizard-step-item[data-step-target="3"]');
            if(tab) tab.click();
            return true;
        })()`);
        await sleep(500);
        check('step3-render-note-visible', await js(win, `(function(){var e=document.getElementById('template-render-note');return !!e && e.offsetParent !== null && /rendered/i.test(e.textContent||'');})()`));
        await shot(win, '03-step3-render-note', '#template-render-note');

        // Editor stage notice: call the real product method with a template-enabled project.
        await win.loadFile(path.join(ROOT, 'src', 'app', 'editor.html'));
        check('editor-loaded', await waitFor(win, 'typeof Editor !== "undefined" && !!document.getElementById("template-render-note")', 240));
        await js(win, `(function(){
            Editor.project = Editor.project || {};
            Editor.project.shotTemplatesEnabled = true;
            Editor.project.retentionTemplatesEnabled = true;
            Editor.project.templateOverlaysEnabled = true;
            Editor.updateTemplateRenderNote();
            return true;
        })()`);
        check('editor-render-note-visible', await js(win, `(function(){var e=document.getElementById('template-render-note');return !!e && e.style.display !== 'none' && /Render Video/.test(e.textContent||'');})()`));
        await shot(win, '04-editor-render-note', '#template-render-note');

        const productErrors = consoleErrors.filter(m => !/Electron Security Warning|Content-Security-Policy/i.test(m));
        check('console-clean', productErrors.length === 0, productErrors.slice(0, 3).join(' | ') || 'no product errors');
        evidence.consoleErrors = productErrors;
        evidence.checks.push({ name: 'TOTAL', ok: fail === 0, detail: `PASS ${pass} / FAIL ${fail}` });
        fs.writeFileSync(path.join(OUT, 'evidence.json'), JSON.stringify(evidence, null, 2));
        console.log(`TOTAL PASS ${pass} / FAIL ${fail}`);
        app.exit(fail === 0 ? 0 : 1);
    } catch (err) {
        console.error('HARNESS ERROR', err && err.stack || err);
        try { fs.writeFileSync(path.join(OUT, 'evidence.json'), JSON.stringify({ ...evidence, error: String(err && err.stack || err) }, null, 2)); } catch (_) {}
        app.exit(2);
    }
});
