'use strict';
/* Visual evidence harness for ROUND 27 real Chrome profiles.
 *
 * Opens one profile in real Google Chrome, imports a demo unpacked extension
 * through the CDP-backed engine dispatcher, then opens Chrome's own
 * chrome://extensions page and holds for a desktop capture. No custom browser
 * shell or custom extension manager window is created.
 *
 * Run: env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-antidetect-features-visual.js
 * Stop marker: screenshots/after/antidetect-features-visual.stop
 */
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'screenshots', 'after');
const READY = path.join(OUT, 'antidetect-features-visual-ready.json');
const STOP = path.join(OUT, 'antidetect-features-visual.stop');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-ad-features-visual-'));
process.env.VIDPULSE_ANTIDETECT_DIR = TMP;
app.setPath('userData', path.join(TMP, 'electron-userdata'));
const engine = require(path.join(ROOT, 'src', 'engine', 'antidetectEngine.js'));
app.on('window-all-closed', (event) => { event.preventDefault(); });
try { fs.mkdirSync(OUT, { recursive: true }); } catch (_) {}
try { fs.rmSync(STOP, { force: true }); } catch (_) {}
try { fs.rmSync(READY, { force: true }); } catch (_) {}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let chromeDispatcher = null;
let extensionDispatcher = null;
const hooks = {
    setChromeDispatcher: (fn) => { chromeDispatcher = fn; },
    setExtensionDispatcher: (fn) => { extensionDispatcher = fn; }
};
const safety = setTimeout(() => { console.error('visual harness timed out'); app.exit(1); }, 180000);

app.whenReady().then(async () => {
    engine.init(null, hooks);
    const created = engine.createProfile({
        name: 'Visual Chrome Profile', country: 'US', city: 'New York',
        locale: 'en-US', timezone: 'America/New_York'
    });
    if (!created || created.ok === false) throw new Error('create failed');
    const opened = await engine.openProfile({ id: created.profile.id, url: 'about:blank' });
    if (!opened || opened.ok === false) throw new Error('open failed');
    const windowId = opened.windowId;
    await sleep(500);

    // Demo unpacked MV3 extension for the native Chrome extensions page.
    const fixture = path.join(TMP, 'demo-extension');
    fs.mkdirSync(fixture, { recursive: true });
    fs.writeFileSync(path.join(fixture, 'manifest.json'), JSON.stringify({
        manifest_version: 3, name: 'Demo Chrome Profile Extension', version: '2.1.0',
        description: 'Visual evidence extension'
    }, null, 2));

    // Register the internal spec exactly as the legacy toolbar command did,
    // then import the demo extension and open Chrome's native manager page.
    await chromeDispatcher(windowId, 'manage-extensions', {});
    const added = await extensionDispatcher(windowId, 'add', { path: fixture });
    const listed = await extensionDispatcher(windowId, 'list', {});
    const native = await engine.openExtensions({ id: created.profile.id });
    await sleep(1600);

    fs.writeFileSync(READY, JSON.stringify({
        profileId: created.profile.id, windowId, pid: opened.pid,
        addOk: !!added && added.ok !== false,
        nativeManager: !!native && native.native === true,
        extensions: listed && listed.extensions ? listed.extensions.length : 0
    }, null, 2));
    console.log('READY ' + JSON.stringify({ addOk: !!added && added.ok !== false, native: !!native && native.native === true }));

    const deadline = Date.now() + 150000;
    while (Date.now() < deadline && !fs.existsSync(STOP)) await sleep(400);
    await engine.openProfile({ id: created.profile.id, action: 'close' }).catch(() => {});
    clearTimeout(safety);
    console.log('DONE');
    app.exit(0);
}).catch((err) => { console.error(err && err.stack || err); app.exit(1); });
