'use strict';
/* Real-Electron interaction test for the redesigned Autopilot home/detail views. */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-home-int-'));
const SETTINGS = path.join(TMP, 'settings');
fs.mkdirSync(SETTINGS, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setPath('userData', path.join(TMP, 'userdata'));
const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);
const engine = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'));
engine.dispatch('variety-add', {
    source: 'https://www.youtube.com/@NorthstarStudio',
    transcriptLimit: 4, videosToStudy: 30, voiceMode: 'automatic',
    voiceGender: 'woman', visualMode: 'flow_vids_yt', testMode: true, avatar: false
});
const stubs = {
    'get-license': async () => null, 'get-auth': async () => null, 'save-auth': async () => true,
    'clear-auth': async () => true, 'save-license': async () => true, 'clear-license': async () => true,
    'get-device-id': async () => 'qa', 'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}), 'local-offline-session': async () => mk.offlineSession('qa'),
    'ota-status': async () => ({}), 'ota-check': async () => ({}), 'ota-restart': async () => ({}),
    'get-install-info': async () => ({}), 'get-app-version': async () => '1.1.54',
    'get-config': async () => ({}), 'set-config': async () => ({}), 'get-system-info': async () => ({}),
    'avatars-list': async () => [], 'character-lock-image-get': async () => ({ ok: false }),
    'visual-provider-prefs-get': async () => ({
        ok: true, schemaVersion: 2,
        bing: true, google: true,
        web: { bing: true, google: true },
        stock_images: { gvids: true, commons: true, nasa: true },
        stock_videos: { gvids: true, commons: true, archive: true }
    }),
    'visual-provider-prefs-save': async (event, prefs) => ({
        ok: true, schemaVersion: 2,
        bing: true, google: true,
        web: { bing: true, google: true },
        stock_images: { gvids: true, commons: true, nasa: true },
        stock_videos: { gvids: true, commons: true, archive: true },
        ...(prefs && typeof prefs === 'object' ? prefs : {})
    }),
    'edge-voices': async () => ({}), 'tiktok-voices': async () => ({}), 'gvids-voices': async () => ({}),
    'flow-status': async () => ({ connected: false }), 'flow-accounts-list': async () => [],
    'antigravity-status': async () => ({ accounts: [] }), 'antigravity-accounts': async () => [],
    'image-presets-list': async () => ({ ok: true, presets: [] }), 'caption-style-previews': async () => [],
    'niches-list': async () => [], 'media-search': async () => ({ results: [] }),
    'jobs-list': async () => [], 'youtube-status': async () => ({}), 'youtube-queue': async () => ({ ok: true, items: [] }),
    'autopilot-state': async () => ({ ok: true, state: engine.getState() }),
    'autopilot-action': async (e, a, p) => engine.dispatch(a, p || {})
};
Object.entries(stubs).forEach(([k, v]) => ipcMain.handle(k, v));

const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}
async function js(win, code) { return win.webContents.executeJavaScript(code, true); }
async function click(win, selector) {
    return js(win, `(function(){ var e=document.querySelector(${JSON.stringify(selector)}); if(!e) return false; e.click(); return true; })()`);
}

app.whenReady().then(async () => {
    const win = new BrowserWindow({ width: 1440, height: 1000, show: true, webPreferences: {
        preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true
    }});
    win.webContents.on('console-message', (e, lvl, msg) => {
        if (msg.indexOf('AP_HOME') === 0) console.log(msg.slice(0, 300));
        if (lvl === 3) console.log('CONSOLE_ERROR ' + msg.slice(0, 200));
    });
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'autopilot' });
    for (let i = 0; i < 40; i++) {
        const ready = await js(win, `!!(window.AutopilotUI2 && window.AP2 && window.AP2.home && document.getElementById('ap2-body-home').children.length)`);
        if (ready) break;
        await sleep(150);
    }
    await sleep(400);
    await js(win, `(function(){window.showView('autopilot');var t=document.querySelector('[data-ap2-tab="home"]');if(t)t.click();return true;})()`);
    await sleep(250);

    check('home-module-rendered', await js(win, `!!document.querySelector('.ah-root .ah-tabs')`));
    check('control-room-tabs-visible', await js(win, `getComputedStyle(document.querySelector('#ap2-tabs')).display !== 'none' && document.querySelectorAll('[data-ap2-tab]').length === 14`));
    check('catalog-loaded', await js(win, `!!(window.SHOT_TEMPLATES && window.SHOT_TEMPLATES.templates.length > 1000)`));

    await click(win, '[data-ap2-action="home-tab"][data-key="saved"]');
    await sleep(200);
    check('saved-view-cards', await js(win, `document.querySelectorAll('.ah-channel-card').length >= 1`));
    check('saved-view-actions', await js(win, `!!document.querySelector('[data-ap2-action="home-view"]') && !!document.querySelector('[data-ap2-action="home-create"]') && !!document.querySelector('[data-ap2-action="home-delete"]')`));

    await click(win, '[data-ap2-action="home-view"]');
    await sleep(250);
    check('detail-view-opened', await js(win, `!!document.querySelector('.ah-detail')`));
    check('detail-workspace-buttons', await js(win, `document.querySelectorAll('[data-ap2-action="home-open-legacy"]').length >= 8`));
    check('detail-visual-sources-removed', await js(win, `document.querySelectorAll('[data-ap2-action="home-visual"]').length === 0`));
    check('detail-gallery', await js(win, `document.querySelectorAll('.ah-template-card').length > 0`));

    // ROUND 23 contract: the gallery is preview-only and picks are automatic
    // per scene. Verify every category renders a preview, then enable the
    // automatic switch so the handoff carries all eight category labels.
    check('gallery-is-preview-only', await js(win,
        `document.querySelectorAll('.ah-template-card [data-ap2-action="home-template-pick"]').length === 0 && document.querySelectorAll('.ah-template-card [data-stg-action="preview"]').length > 0`));
    const categoryIds = await js(win, `(window.SHOT_TEMPLATES && window.SHOT_TEMPLATES.categories || []).map(c => c.id)`, true);
    let categoriesRendered = 0;
    for (const cat of categoryIds) {
        const okCat = await click(win, `[data-ap2-action="home-template-category"][data-category="${cat}"]`);
        await sleep(80);
        if (okCat && await js(win, `document.querySelectorAll('#ap2-home-template-grid .ah-template-card').length > 0`)) categoriesRendered++;
    }
    check('gallery-all-eight-categories', categoryIds.length === 8 && categoriesRendered === 8,
        `categories=${categoryIds.length} rendered=${categoriesRendered}`);
    await click(win, '[data-ap2-action="home-template-toggle"]');
    await sleep(250);
    const stateAfterTemplate = engine.getState();
    const enabledTemplates = stateAfterTemplate.channels[0] && stateAfterTemplate.channels[0].template
        && stateAfterTemplate.channels[0].template.shotTemplatesEnabled;
    check('template-auto-enabled-on-channel', enabledTemplates === true, JSON.stringify(enabledTemplates));

    await click(win, '[data-ap2-action="home-create"]');
    await sleep(300);
    console.log('CREATE_PROBE ' + JSON.stringify(await js(win, `({
      title: document.getElementById('video-title-input') ? document.getElementById('video-title-input').value : 'missing',
      scriptLen: document.getElementById('script-input') ? document.getElementById('script-input').value.length : -1,
      shot: document.getElementById('shot-direction-input') ? document.getElementById('shot-direction-input').value : 'missing',
      channels: window.electronAPI ? 'api' : 'no-api'
    })`)));
    check('create-video-opened', await js(win, `document.getElementById('view-generate').style.display === 'block'`));
    check('title-prefilled', await js(win, `!!(document.getElementById('video-title-input') && document.getElementById('video-title-input').value.length > 3)`));
    check('script-prefilled', await js(win, `!!(document.getElementById('script-input') && document.getElementById('script-input').value.length > 20)`));
    check('shot-direction-prefilled', await js(win, `!!(document.getElementById('shot-direction-input') && document.getElementById('shot-direction-input').value.length > 0)`));
    const directionLabels = await js(win, `window.SHOT_TEMPLATES.categories.map(c => c.label)`, true);
    const directionText = await js(win, `document.getElementById('shot-direction-input').value`, true);
    const scriptText = await js(win, `document.getElementById('script-input').value`, true);
    const missingDirection = directionLabels.filter(l => directionText.indexOf(l) < 0);
    check('shot-direction-all-categories', missingDirection.length === 0, missingDirection.join(','));
    const missingScriptDirection = directionLabels.filter(l => scriptText.indexOf(l) < 0);
    check('script-direction-all-categories', missingScriptDirection.length === 0, missingScriptDirection.join(','));

    await js(win, `(function(){window.showView('autopilot');var t=document.querySelector('[data-ap2-tab="home"]');if(t)t.click();return true;})()`);
    await sleep(200);
    await click(win, '[data-ap2-action="home-tab"][data-key="saved"]');
    await sleep(150);
    await click(win, '[data-ap2-action="home-delete"]');
    await sleep(120);
    await click(win, '[data-ap2-action="home-delete-confirm"]');
    await sleep(250);
    check('delete-removes-channel', engine.getState().channels.length === 0, 'channels=' + engine.getState().channels.length);

    // The delete flow leaves the UI on Saved channels (empty state uses home-tab).
    await click(win, '[data-ap2-action="home-tab"][data-key="analyze"]');
    await sleep(150);
    await js(win, `(function(){var s=document.getElementById('ap2-home-source');if(s){s.value='https://www.youtube.com/@FreshChannel';s.dispatchEvent(new Event('input',{bubbles:true}));s.dispatchEvent(new Event('change',{bubbles:true}));}return true;})()`);
    await sleep(120);
    await click(win, '[data-ap2-action="home-analyze"]');
    for (let i = 0; i < 80; i++) {
        const detail = await js(win, `!!document.querySelector('.ah-detail')`);
        if (detail) break;
        await sleep(150);
    }
    const fresh = engine.getState().channels[0];
    check('one-click-analyze-adds-channel', !!fresh, 'no channel');
    check('one-click-analyze-research', !!(fresh && fresh.research && fresh.research.length));
    check('one-click-analyze-ideas', !!(fresh && fresh.ideas && fresh.ideas.length));
    check('one-click-analyze-template', !!(fresh && fresh.template && fresh.template.prompt));
    check('one-click-analyze-detail', await js(win, `!!document.querySelector('.ah-detail')`));

    console.log('---\nPASS ' + pass + ' / FAIL ' + fail);
    app.exit(fail ? 1 : 0);
}).catch(e => { console.error('QA ERROR ' + (e && e.stack || e)); app.exit(1); });
