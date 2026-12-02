'use strict';
/**
 * Real-Electron QA harness for the ROUND 13 Autopilot Control Room.
 *
 * Launch (ELECTRON_RUN_AS_NODE must be unset):
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/test-autopilot-flow.js
 *
 * Uses the REAL index.html, REAL preload.js, REAL master-keys hook and REAL
 * autopilot engine/state store. Only app startup IPC is stubbed; the autopilot
 * IPC channels are backed by the real engine. State is isolated with
 * VIDPULSE_SETTINGS_DIR in a temp directory. No build, no installer, no network.
 */
const { app, BrowserWindow, ipcMain, session } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-autopilot-flow-'));
const SETTINGS = path.join(TMP, 'settings');
fs.mkdirSync(SETTINGS, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setPath('userData', path.join(TMP, 'userdata'));

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);
const engine = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'));

let win = null;
const actions = [];
const errors = [];
const notices = [];
const counts = { localOfflineSession: 0 };

function pass(name, detail) {
    console.log('PASS ' + name + (detail ? ' — ' + detail : ''));
}
function fail(name, detail) {
    errors.push(name + (detail ? ': ' + detail : ''));
    console.log('FAIL ' + name + (detail ? ': ' + detail : ''));
}
function check(name, ok, detail) {
    if (ok) pass(name, detail); else fail(name, detail);
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

const stubs = {
    'get-license': async () => null,
    'get-auth': async () => null,
    'save-auth': async () => true,
    'clear-auth': async () => true,
    'save-license': async () => true,
    'clear-license': async () => true,
    'get-device-id': async () => 'qa-device-id',
    'local-license-activate': async () => ({ success: false, message: 'qa harness' }),
    'local-license-check': async () => ({ success: false, valid: false, message: 'qa harness' }),
    'local-offline-session': async () => {
        counts.localOfflineSession++;
        return mk.offlineSession('qa-device-id');
    },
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
    'character-lock-image-get': async () => ({ ok: true, path: '' }),
    'character-lock-image-save': async () => ({ ok: true, path: '' }),
    'character-lock-image-clear': async () => ({ ok: true }),
    'video-settings-get': async () => ({ ok: true, settings: {} }),
    'visual-provider-prefs-get': async () => ({ ok: true, schemaVersion: 2, web: { bing: true, google: true }, stock_images: { gvids: true, commons: true, nasa: true }, stock_videos: { gvids: true, commons: true, archive: true } }),
    'flow-status': async () => ({ connected: false, message: 'qa harness' }),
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
    'autopilot-action': async (event, action, payload) => {
        actions.push({ action, payload });
        return engine.dispatch(action, payload || {});
    },
};
for (const [channel, fn] of Object.entries(stubs)) ipcMain.handle(channel, fn);

async function evaluate(script) {
    return win.webContents.executeJavaScript(script, true);
}

async function waitFor(expr, label, attempts = 40) {
    for (let i = 0; i < attempts; i++) {
        try {
            if (await evaluate('!!(' + expr + ')')) return true;
        } catch (e) { /* renderer may be mid-load */ }
        await sleep(150);
    }
    fail('wait-' + label, 'condition not met: ' + expr);
    return false;
}

async function flowOpen() {
    await evaluate('window.showView("autopilot"); true');
    if (!await waitFor('window.AutopilotUI2 && document.querySelector("#ap2-body-home .ah-root .ah-tabs")', 'home route')) return;
    const state = await evaluate(`(() => {
        const root = document.getElementById('ap2-root');
        const tabs = [...root.querySelectorAll('[data-ap2-tab]')];
        const panels = [...root.querySelectorAll('[data-ap2-panel]')];
        const visible = panels.filter(p => getComputedStyle(p).display !== 'none');
        return {
            tabBarFirst: (() => {
                const bar = root.querySelector('#ap2-tabs');
                const firstPanel = root.querySelector('[data-ap2-panel]');
                return !!bar && (!firstPanel || (bar.compareDocumentPosition(firstPanel) & 4) !== 0);
            })(),
            tabCount: tabs.length,
            firstTab: tabs[0] && tabs[0].getAttribute('data-ap2-tab'),
            firstLabel: tabs[0] && tabs[0].textContent.trim(),
            panelCount: panels.length,
            visiblePanels: visible.map(p => p.getAttribute('data-ap2-panel')),
            panelRoles: panels.filter(p => p.getAttribute('role') === 'tabpanel').length,
            ariaSelected: tabs.filter(t => t.getAttribute('aria-selected') !== null).length,
            deadChrome: root.querySelectorAll('.ap2-header,.ap2-status-strip,#ap2-banner').length,
            homeRoute: !!document.querySelector('#ap2-body-home .ah-root .ah-tabs'),
            varietyTab: tabs.some(t => t.getAttribute('data-ap2-tab') === 'variety'),
            varietyPanel: !!document.getElementById('ap2-panel-variety') || !!document.getElementById('ap2-body-variety'),
            addVarietyLabel: /Add Variety/i.test(root.textContent || '')
        };
    })()`, true);
    check('open-tab-bar-before-panels', state.tabBarFirst, JSON.stringify(state.tabBarFirst));
    check('open-14-tabs', state.tabCount === 14 && state.panelCount === 14,
        'tabs=' + state.tabCount + ' panels=' + state.panelCount);
    check('open-home-first', state.firstTab === 'home' && state.firstLabel === 'Overview', state.firstLabel);
    check('open-default-panel', state.visiblePanels.length === 1 && state.visiblePanels[0] === 'research',
        JSON.stringify(state.visiblePanels));
    check('open-dead-chrome-removed', state.deadChrome === 0, 'matches=' + state.deadChrome);
    check('open-aria-complete', state.panelRoles === 14 && state.ariaSelected === 14,
        'panels=' + state.panelRoles + ' tabs=' + state.ariaSelected);
    check('open-home-route', state.homeRoute, JSON.stringify({ homeRoute: state.homeRoute }));
    check('open-variety-retired', !state.varietyTab && !state.varietyPanel && !state.addVarietyLabel,
        JSON.stringify({ tab: state.varietyTab, panel: state.varietyPanel, label: state.addVarietyLabel }));
}

async function flowTabs() {
    // Round 13 parks the legacy workspaces behind a "More tools" route. Reveal
    // them here so this harness still proves every installed workspace opens.
    await evaluate(`document.getElementById('ap2-root').classList.add('show-legacy'); true`, true);
    const result = await evaluate(`(async () => {
        const tabs = [...document.querySelectorAll('#ap2-tabs [data-ap2-tab]')]
            .filter(t => !t.hidden && getComputedStyle(t).display !== 'none');
        const out = [];
        for (const tab of tabs) {
            const key = tab.getAttribute('data-ap2-tab');
            tab.click();
            await new Promise(r => setTimeout(r, 20));
            const panels = [...document.querySelectorAll('#ap2-panel-' + key.replace(/[^a-z0-9_-]/gi, '') + ', [data-ap2-panel="' + key + '"]')];
            const visiblePanel = panels.find(p => getComputedStyle(p).display !== 'none');
            out.push({
                key,
                active: tab.classList.contains('active'),
                panelVisible: !!visiblePanel,
                noMissing: visiblePanel ?
                    (visiblePanel.textContent || '').indexOf('This section is not available') < 0 : false
            });
        }
        return out;
    })()`, true);
    check('tabs-all-activate', result.length === 13 && result.every(r => r.active && r.panelVisible && r.noMissing),
        result.filter(r => !(r.active && r.panelVisible && r.noMissing)).map(r => r.key).join(',') || result.length + '/' + result.length);
}

// The Add Variety UI is retired. Channel storage/workflow stays behind the
// Analyze channel route, so seed one channel through the real engine instead.
async function flowFocusedWorkspace() {
    await evaluate(`(async () => {
        await window.electronAPI.autopilotAction('variety-add', {
            source: 'https://www.youtube.com/@QAFlowChannel', testMode: true
        });
        return true;
    })()`, true);
    await evaluate('window.AutopilotUI2.load(); true', true);
    await sleep(350);

    const goDetail = async () => {
        await evaluate(`(function(){
          var r=document.getElementById('ap2-root'); if(r) r.classList.remove('show-legacy');
          var back=document.getElementById('ap2-back-home'); if(back) back.click();
          var t=document.querySelector('[data-ap2-action="home-tab"][data-key="saved"]'); if(t) t.click();
          var v=document.querySelector('[data-ap2-action="home-view"]'); if(v) v.click();
          return true;
        })()`, true);
        await sleep(300);
        return evaluate('!!document.querySelector(".ah-detail")', true);
    };
    check('detail-opens', await goDetail(), 'channel detail rendered');

    const detail = await evaluate(`(() => ({
        visualSources: document.querySelectorAll('[data-ap2-action="home-visual"]').length,
        workspaceButtons: document.querySelectorAll('[data-ap2-action="home-open-legacy"]').length,
        duplicateTabs: document.querySelectorAll('.ah-detail .ah-tabs').length,
        backSticky: (function(){
          var b=document.querySelector('.ah-detail-back');
          return !!b && getComputedStyle(b).position === 'sticky';
        })(),
        contextChip: (function(){
          var b=document.querySelector('.ah-detail-back');
          if(!b) return false;
          var c=getComputedStyle(b, '::after').content || '';
          return /Channel workspace/i.test(c);
        })()
    }))()`, true);
    check('detail-visual-sources-removed', detail.visualSources === 0, 'buttons=' + detail.visualSources);
    check('detail-workspace-buttons', detail.workspaceButtons >= 8, 'buttons=' + detail.workspaceButtons);
    check('detail-no-duplicate-tabs', detail.duplicateTabs === 0, 'tabs=' + detail.duplicateTabs);
    check('detail-back-sticky', detail.backSticky, JSON.stringify(detail.backSticky));
    check('detail-context-chip', detail.contextChip, JSON.stringify(detail.contextChip));

    for (const key of ['research', 'ideas']) {
        await goDetail();
        await evaluate(`(function(){
          var t=document.querySelector('.ah-detail [data-ap2-action="home-open-legacy"][data-key="${key}"]');
          if(t) t.click(); return true;
        })()`, true);
        await sleep(400);
        const r = await evaluate(`(() => {
          const root=document.getElementById('ap2-root');
          const visible=[...root.querySelectorAll('.ap2-panel')]
            .filter(p => getComputedStyle(p).display !== 'none' && p.getBoundingClientRect().height > 0)
            .map(p => p.getAttribute('data-ap2-panel'));
          const hiddenAncestors=[...root.querySelectorAll('.ap2-panel')]
            .filter(p => !p.hidden && p.classList.contains('hidden')).map(p => p.getAttribute('data-ap2-panel'));
          return {
            showLegacy: root.classList.contains('show-legacy'),
            visible, hiddenAncestors,
            addVariety: /Add Variety/i.test(root.textContent || '')
          };
        })()`, true);
        check('workspace-' + key + '-show-legacy', r.showLegacy, JSON.stringify(r.showLegacy));
        check('workspace-' + key + '-one-panel', r.visible.length === 1 && r.visible[0] === key, JSON.stringify(r.visible));
        check('workspace-' + key + '-no-hidden-ancestors', r.hiddenAncestors.length === 0, JSON.stringify(r.hiddenAncestors));
        check('workspace-' + key + '-no-add-variety', !r.addVariety, JSON.stringify(r.addVariety));

        await evaluate('document.getElementById("ap2-back-home").click(); true', true);
        await sleep(300);
        const home = await evaluate(`(() => {
          const root=document.getElementById('ap2-root');
          const home=root.querySelector('.ap2-panel[data-ap2-panel="home"]');
          return { showLegacy: root.classList.contains('show-legacy'),
                   homeDisplay: home ? getComputedStyle(home).display : null };
        })()`, true);
        check('workspace-' + key + '-back-home', !home.showLegacy && home.homeDisplay !== 'none', JSON.stringify(home));
    }
}

async function flowMobile() {
    // A hidden Electron window keeps its original layout width. Verify the
    // real stylesheet in a 375px BrowserWindow using a minimal fixture that
    // mirrors the live tab-bar markup and tab labels.
    const html = path.join(TMP, 'mobile-tabs.html');
    const cssPath = path.join(ROOT, 'src', 'app', 'assets', 'css', 'autopilot-v2.css').replace(/\\/g, '/');
    const labels = ['1. Research', '2. Transcripts', '3. Niche choice', '4. Script template',
        '5. Video ideas', '6. Metadata', '7. Thumbnail Template', '8. Channel creation', '9. Jobs',
        '10. Publishing', '11. Run history', '12. Daily history', '13. Settings'];
    fs.writeFileSync(html, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<link rel="stylesheet" href="file:///' + cssPath + '"></head><body style="margin:0">' +
        '<div id="ap2-root" class="ap2-shell"><div class="ap2-tab-bar" id="ap2-tabs" role="tablist">' +
        labels.map((s, i) => '<button type="button" class="ap2-tab' + (i === 0 ? ' active' : '') +
            '" data-ap2-tab="t' + i + '">' + s + '</button>').join('') +
        '</div></div></body></html>');
    const mw = new BrowserWindow({ width: 375, height: 850, show: false, webPreferences: { contextIsolation: true, sandbox: true } });
    try {
        await mw.loadFile(html);
        await sleep(200);
        const m = await mw.webContents.executeJavaScript(`(() => {
            const bar = document.getElementById('ap2-tabs');
            const cs = getComputedStyle(bar);
            const tabs = [...bar.querySelectorAll('[data-ap2-tab]')];
            const br = bar.getBoundingClientRect();
            return {
                viewport: window.innerWidth,
                flexWrap: cs.flexWrap,
                overflowX: cs.overflowX,
                scrollWidth: bar.scrollWidth,
                clientWidth: bar.clientWidth,
                tabCount: tabs.length,
                allInside: tabs.every(t => { const r = t.getBoundingClientRect(); return r.left >= br.left - 1 && r.right <= br.right + 1; })
            };
        })()`, true);
        check('mobile-tabs-wrap', m.viewport <= 900 && m.flexWrap === 'wrap', JSON.stringify(m));
        check('mobile-tabs-visible', m.tabCount === 13 && m.scrollWidth <= m.clientWidth + 2 && m.allInside, JSON.stringify(m));
    } finally {
        mw.destroy();
    }
}

async function main() {
    if (!await waitFor('window.AutopilotUI2', 'autopilot UI', 60)) return;
    await evaluate(`(function(){var s=document.createElement('style');s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;opacity:1!important;visibility:visible!important}';document.head.appendChild(s);window.__vpAlerts=[];window.alert=function(m){window.__vpAlerts.push(String(m));};window.confirm=function(){return true;};return true;})()`, true);
    await flowOpen();
    await flowTabs();
    await flowFocusedWorkspace();
    await flowMobile();
    const alertCount = await evaluate('(window.__vpAlerts||[]).length', true);
    check('no-blocked-dialogs', alertCount === 0, 'alerts=' + alertCount);
}

app.whenReady().then(async () => {
    win = new BrowserWindow({
        width: 1440, height: 920, show: false,
        webPreferences: {
            preload: path.join(ROOT, 'preload.js'),
            nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true
        }
    });
    engine.setEmitter((type, payload) => {
        try { if (!win.isDestroyed()) win.webContents.send('autopilot-event', { type, payload }); } catch (e) {}
    });
    win.webContents.on('console-message', (e, level, message, line, source) => {
        if (level >= 2) notices.push('[' + level + '] ' + String(message).slice(0, 300) + ' (' + path.basename(String(source || '')) + ':' + line + ')');
    });
    win.webContents.on('page-error', (e, message) => errors.push('page-error: ' + message));
    try {
        await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'));
        console.log('BOOT localOfflineSession=' + counts.localOfflineSession);
        await main();
    } catch (e) {
        fail('harness-exception', e && e.stack ? e.stack : String(e));
    }
    console.log('---');
    console.log('QA PASS ' + (errors.length ? 'WITH FAILURES' : 'ALL PASSED') + '; console notices=' + notices.length + '; IPC actions=' + actions.length);
    if (notices.length) console.log('CONSOLE NOTICES: ' + JSON.stringify(notices.slice(0, 12)));
    const report = path.join(TMP, 'qa-report.json');
    fs.writeFileSync(report, JSON.stringify({ errors, notices, actions, counts }, null, 2));
    console.log('REPORT ' + report);
    app.exit(errors.length ? 1 : 0);
}).catch(e => {
    fail('app-ready-error', e && e.stack ? e.stack : String(e));
    app.exit(1);
});
