'use strict';
/* Visual evidence harness for the Chromium-style anti-detect chrome shell.
 *
 * Opens three profiles at once from a throwaway storage root, writes a ready
 * marker, and holds the windows on screen so a full-desktop screenshot can
 * prove: (1) the chrome toolbar/address bar/tabs render, and (2) Windows shows
 * a separate taskbar button for each profile window.
 *
 * Run with: env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-antidetect-chrome-visual.js
 * Stop marker: screenshots/after/antidetect-chrome-visual.stop
 */
const { app, BrowserWindow, BrowserView, session } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'screenshots', 'after');
const READY = path.join(OUT, 'antidetect-chrome-visual-ready.json');
const STOP = path.join(OUT, 'antidetect-chrome-visual.stop');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-ad-chrome-visual-'));
process.env.VIDPULSE_ANTIDETECT_DIR = TMP;
app.setPath('userData', path.join(TMP, 'electron-userdata'));
const engine = require(path.join(ROOT, 'src', 'engine', 'antidetectEngine.js'));
app.on('window-all-closed', (event) => { event.preventDefault(); });
try { fs.mkdirSync(OUT, { recursive: true }); } catch (_) {}
try { fs.rmSync(STOP, { force: true }); } catch (_) {}
try { fs.rmSync(READY, { force: true }); } catch (_) {}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const aumids = [];
const chromeRegistry = [];
let dispatcher = null;
const hooks = {
    setChromeDispatcher: (fn) => { dispatcher = fn; },
    createChromeWindow: (spec) => {
        const s = spec || {};
        const iconCandidates = [
            path.join(ROOT, 'build', 'icon.png'),
            path.join(ROOT, 'src', 'app', 'assets', 'img', 'icon-512.png')
        ];
        const icon = iconCandidates.find((c) => fs.existsSync(c));
        const win = new BrowserWindow({
            width: 1180, height: 760, x: 60 + chromeRegistry.length * 34, y: 48 + chromeRegistry.length * 30,
            show: true, skipTaskbar: false, autoHideMenuBar: true, backgroundColor: '#f8f9fa',
            title: s.title || 'Anti-detect browser', ...(icon ? { icon } : {}),
            webPreferences: {
                nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true,
                preload: path.join(ROOT, 'src', 'engine', 'antidetectChromePreload.js'),
                additionalArguments: Array.isArray(s.additionalArguments) ? s.additionalArguments : [],
                session: session.defaultSession
            }
        });
        try { if (icon) win.setIcon(icon); } catch (_) {}
        try { win.setMenuBarVisibility(false); } catch (_) {}
        try { win.setSkipTaskbar(false); } catch (_) {}
        try {
            if (process.platform === 'win32' && typeof win.setAppDetails === 'function') {
                win.setAppDetails({
                    appId: 'com.vidpulse.antidetect.profile.' + String(s.safeId || 'default'),
                    appIconPath: icon || '', appIconIndex: 0
                });
                aumids.push('com.vidpulse.antidetect.profile.' + String(s.safeId || 'default'));
            }
        } catch (_) {}
        const view = new BrowserView({ webPreferences: s.viewWebPreferences });
        win.addBrowserView(view);
        const layout = () => {
            try {
                if (win.isDestroyed() || view.webContents.isDestroyed()) return;
                const b = win.getBounds();
                view.setBounds({ x: 0, y: 84, width: b.width, height: Math.max(100, b.height - 84) });
            } catch (_) {}
        };
        layout();
        win.on('resize', layout);
        win.loadFile(path.join(ROOT, 'src', 'app', 'assets', 'antidetect-browser.html')).catch(() => {});
        return { win, view };
    },
    registerChromeWindow: (rec) => chromeRegistry.push(rec),
    unregisterChromeWindow: (windowId) => {
        const i = chromeRegistry.findIndex((r) => r.windowId === windowId);
        if (i >= 0) chromeRegistry.splice(i, 1);
    },
    pushChromeState: () => {}
};
const safety = setTimeout(() => { console.error('visual harness timed out'); app.exit(1); }, 180000);

app.whenReady().then(async () => {
    engine.init(null, hooks);
    const opened = [];
    const places = [
        { name: 'Visual profile 1', country: 'US', city: 'New York', locale: 'en-US', timezone: 'America/New_York' },
        { name: 'Visual profile 2', country: 'GB', city: 'London', locale: 'en-GB', timezone: 'Europe/London' },
        { name: 'Visual profile 3', country: 'DE', city: 'Berlin', locale: 'de-DE', timezone: 'Europe/Berlin' }
    ];
    for (let i = 0; i < places.length; i++) {
        const created = engine.createProfile(places[i]);
        if (!created || created.ok === false) throw new Error('create failed: ' + (created && created.message));
        const res = await engine.openProfile({ id: created.profile.id, url: 'https://ipinfo.io/json' });
        if (!res || res.ok === false) throw new Error('open failed: ' + (res && res.message));
        opened.push({ id: created.profile.id, name: created.profile.name, windowId: res.windowId });
        await sleep(700);
    }
    // Bring the newest chrome window to the front for the screenshot.
    const last = BrowserWindow.getAllWindows().slice(-1)[0];
    if (last) { last.show(); last.focus(); }
    fs.writeFileSync(READY, JSON.stringify({ opened, aumids, root: TMP }, null, 2));
    console.log('READY ' + JSON.stringify({ opened: opened.length, aumids: aumids.length }));

    const deadline = Date.now() + 150000;
    while (Date.now() < deadline && !fs.existsSync(STOP)) await sleep(400);
    for (const rec of opened) {
        try { await engine.openProfile({ id: rec.id, action: 'close' }); } catch (_) {}
    }
    clearTimeout(safety);
    console.log('DONE');
    app.exit(0);
}).catch((err) => {
    console.error('visual harness error: ' + (err && err.stack || err));
    app.exit(1);
});
