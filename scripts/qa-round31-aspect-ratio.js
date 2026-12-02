'use strict';
/**
 * ROUND 31 — real Electron proof that the chosen output frame travels from
 * both entry points into the generated job payload.
 *
 * Run with ELECTRON_RUN_AS_NODE unset:
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-round31-aspect-ratio.js
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r31-aspect-'));
const SETTINGS = path.join(TMP, 'settings');
const OUT = path.join(ROOT, 'screenshots', 'after', 'round31-aspect-ratio');
fs.mkdirSync(SETTINGS, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setPath('userData', path.join(TMP, 'userdata'));

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);
const engine = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'));
engine.setEmitter(() => {});

let enqueued = [];
const stubs = {
    'get-license': async () => null, 'get-auth': async () => null,
    'save-auth': async () => true, 'clear-auth': async () => true,
    'save-license': async () => true, 'clear-license': async () => true,
    'get-device-id': async () => 'qa-r31-device',
    'local-license-activate': async () => ({}), 'local-license-check': async () => ({}),
    'local-offline-session': async () => mk.offlineSession('qa-r31-device'),
    'ota-status': async () => ({}), 'ota-check': async () => ({}), 'ota-restart': async () => ({}),
    'get-install-info': async () => ({}), 'get-app-version': async () => '1.1.54',
    'get-config': async () => ({}), 'set-config': async () => ({}), 'get-system-info': async () => ({}),
    'avatars-list': async () => ({ ok: true, avatars: [] }),
    'avatar-local': async () => ({ ok: false, message: 'No avatar fixture in QA' }),
    'avatar-probe': async () => ({ error: 'No avatar fixture in QA' }),
    'character-lock-image-get': async () => ({ ok: true, path: '' }),
    'character-lock-image-save': async () => ({ ok: true, path: '' }),
    'character-lock-image-clear': async () => ({ ok: true }),
    'video-settings-get': async () => ({ ok: true, settings: { resolution: '1080p', fps: '30', kbps: 6000 } }),
    'video-settings-save': async () => ({ ok: true }),
    'visual-provider-prefs-get': async () => ({ ok: true,
        bing: true, google: true, web: { bing: true, google: true },
        stock_images: { gvids: true, commons: true, nasa: true },
        stock_videos: { gvids: true, commons: true, archive: true } }),
    'visual-provider-prefs-save': async (event, prefs) => Object.assign({ ok: true }, prefs || {}),
    'edge-voices': async () => ({}), 'tiktok-voices': async () => ({}), 'gvids-voices': async () => ({}),
    'image-presets-list': async () => ({ ok: true, presets: [] }),
    'caption-style': async () => null, 'caption-style-previews': async () => [],
    'niches-list': async () => [],
    'media-search': async () => ({ success: true, items: [], providers: [] }),
    'stock-media-search': async () => ({ success: true, items: [], providers: [] }),
    'jobs-list': async () => [],
    'jobs-enqueue': async (event, payload) => {
        enqueued.push(payload);
        return { ok: true, id: 'qa-aspect-job-' + enqueued.length, status: 'queued' };
    },
    'autopilot-state': async () => ({ ok: true, state: engine.getState() }),
    'autopilot-action': async (event, action, payload) => engine.dispatch(action, payload || {}),
    'flow-status': async () => ({ connected: false }), 'flow-accounts-list': async () => ({ accounts: [] }),
    'antigravity-status': async () => ({ online: false, accounts: [], models: [] }),
    'antigravity-accounts': async () => ({ accounts: [] }),
    'youtube-status': async () => ({ ok: true, destinations: [] }),
    'youtube-queue': async () => ({ ok: true, items: [] }),
    'open-external': async () => true
};
Object.entries(stubs).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0;
let fail = 0;
const consoleErrors = [];
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name); }
    else { fail++; console.log('FAIL ' + name + (detail !== undefined ? ' — ' + JSON.stringify(detail) : '')); }
}
async function js(win, code) { return win.webContents.executeJavaScript(code, true); }
async function click(win, selector) {
    return js(win, `(function(){var e=document.querySelector(${JSON.stringify(selector)});if(!e)return false;e.click();return true;})()`);
}
async function shot(win, name, width, height) {
    await win.setContentSize(width, height);
    await sleep(200);
    await js(win, `(function(){var s=document.createElement('style');s.textContent='*,*::before,*::after{animation:none!important;transition:none!important}';document.head.appendChild(s);return true;})()`);
    const image = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, name), image.toPNG());
}

app.whenReady().then(async () => {
    const added = await engine.dispatch('variety-add', {
        source: 'https://www.youtube.com/@AspectStudio', testMode: true, visualMode: 'web'
    });
    const channel = added && Array.isArray(added.channels) ? added.channels[0] : engine.getState().channels[0];
    if (!channel) throw new Error('fixture channel was not created');
    await engine.dispatch('channels-update', { id: channel.id, patch: { aspectRatio: '9:16', visualMode: 'web,ai_images' } });

    const win = new BrowserWindow({ width: 1440, height: 1000, show: true, webPreferences: {
        preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true
    }});
    win.webContents.on('console-message', (e, level, msg) => {
        if (level === 3) consoleErrors.push(String(msg).slice(0, 240));
    });
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'autopilot' });
    for (let i = 0; i < 60; i++) {
        const ready = await js(win, `!!(window.AutopilotUI2 && window.AP2 && window.AP2.home && document.getElementById('ap2-body-home').children.length)`);
        if (ready) break;
        await sleep(150);
    }
    await js(win, `(function(){window.showView('autopilot');var t=document.querySelector('[data-ap2-tab="home"]');if(t)t.click();return true;})()`);
    await sleep(250);
    await click(win, '[data-ap2-action="home-tab"][data-key="saved"]');
    await sleep(150);
    await click(win, '[data-ap2-action="home-view"]');
    await sleep(250);

    check('autopilot-detail-opened', await js(win, `!!document.querySelector('.ah-detail')`));
    check('autopilot-format-buttons', await js(win,
        `document.querySelectorAll('[data-ap2-action="home-aspect"]').length === 3`));
    check('autopilot-saved-9-16-active', await js(win,
        `document.querySelector('[data-ap2-action="home-aspect"][data-ratio="9:16"]').getAttribute('aria-pressed') === 'true'`));
    check('autopilot-inspector-shows-ratio', await js(win,
        `document.querySelector('.ah-detail').textContent.indexOf('9:16 Vertical') >= 0`));
    await shot(win, 'autopilot-format-1440.png', 1440, 1000);

    // Saving a format must be a real channel mutation, not only a UI highlight.
    await click(win, '[data-ap2-action="home-aspect"][data-ratio="16:9"]');
    await sleep(250);
    const saved = engine.getState().channels.filter((c) => !c.deletedAt)[0];
    check('autopilot-format-persisted', saved && saved.aspectRatio === '16:9', saved && saved.aspectRatio);

    await click(win, '[data-ap2-action="home-create"]');
    await sleep(300);
    const handoff = await js(win, `({
        active: document.querySelector('.aspect-ratio-selector .ratio-btn.active')?.dataset?.ratio || '',
        hidden: document.getElementById('selected-aspect-ratio-input')?.value || '',
        dashboard: window.Dashboard?.selectedRatio || ''
    })`);
    check('autopilot-to-create-ratio-handoff',
        handoff.active === '16:9' && handoff.hidden === '16:9' && handoff.dashboard === '16:9', handoff);
    check('create-video-opened', await js(win, `document.getElementById('view-generate').style.display === 'block'`));
    check('autopilot-to-create-ai-panel-visible', await js(win, `(function(){
        var s=document.getElementById('image-source-select'), p=document.getElementById('ai-image-panel');
        return !!s && s.value.indexOf('ai_images') >= 0 && !!p && p.style.display !== 'none';
    })()`), await js(win, `document.getElementById('image-source-select').value + '/' + document.getElementById('ai-image-panel').style.display`));
    await shot(win, 'create-video-handoff-16x9-1440.png', 1440, 1000);

    // A manual Create Video choice must win and reach the actual job payload.
    await click(win, '.aspect-ratio-selector .ratio-btn[data-ratio="9:16"]');
    await sleep(120);
    check('create-video-manual-9-16', await js(win,
        `document.querySelector('.aspect-ratio-selector .ratio-btn.active')?.dataset?.ratio === '9:16' && document.getElementById('selected-aspect-ratio-input').value === '9:16'`));
    await js(win, `(function(){
        window.vidpulseLocalSession = true;
        window.Dashboard.validateBeforeGenerate = function(){ return true; };
        if (window.AiImages) window.AiImages.readyToGenerate = async function(){ return true; };
        return true;
    })()`);
    await js(win, `DesktopAdapter.startLocalVideoGeneration()`);
    await sleep(400);
    const last = enqueued[enqueued.length - 1];
    check('create-video-payload-carries-9-16', !!last && last.aspect_ratio === '9:16', last && last.aspect_ratio);
    await shot(win, 'create-video-payload-9x16-375.png', 375, 812);

    check('no-renderer-console-errors', consoleErrors.length === 0, consoleErrors);
    console.log('---\nPASS ' + pass + ' / FAIL ' + fail);
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    app.exit(fail ? 1 : 0);
}).catch((e) => {
    console.error('QA ERROR ' + (e && e.stack || e));
    app.exit(1);
});
