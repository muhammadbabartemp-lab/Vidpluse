'use strict';
/* Real-Electron harness for the extension-manager import/export feature.
 *
 * Uses the user's REAL extension fixtures:
 *   E:/MAIN/Extensions/cookie-importer        (MV3 unpacked folder)
 *   E:/MAIN/Extensions/genie-extension.zip    (MV3 ZIP)
 *   E:/MAIN/Extensions/Account Warmup Engine (second MV3 unpacked folder)
 *
 * Proves, end to end through the engine's CDP-backed extension dispatcher:
 *  - list on an empty profile;
 *  - add/import-zip/export/remove with real fixtures and explicit paths;
 *  - idempotent re-add, malicious paths, zip-slip, copy failure rollback,
 *    failed-load rollback, and a source inside the profile extensions dir;
 *  - safe error propagation to direct callers;
 *  - the legacy custom extension-manager window is gone;
 *  - no plaintext credential sentinels and the frozen thirteen channels stay
 *    unchanged.
 *
 * Run with:
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-antidetect-extension-import-export.js
 */

const { app, BrowserWindow, session, dialog } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-ad-ext-import-export-'));
process.env.VIDPULSE_ANTIDETECT_DIR = TMP;
app.setPath('userData', path.join(TMP, 'electron-userdata'));

const ROOT = path.resolve(__dirname, '..');
const engine = require(path.join(ROOT, 'src', 'engine', 'antidetectEngine.js'));

// Closing the last test window must not terminate the process before the
// assertions run.
app.on('window-all-closed', (event) => { event.preventDefault(); });

let pass = 0;
let fail = 0;
function check(name, condition, detail) {
    if (condition) { pass++; console.log('PASS ' + name + (detail ? ' ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' ' + detail : '')); }
}
function ok(result, name) {
    check(name, !!result && result.ok !== false,
        result && result.ok === false ? (result.code || 'no-code') + ':' + (result.error || result.message || '') : '');
    return result && result.ok !== false ? result : null;
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const FROZEN_CHANNELS = [
    'antidetect-state', 'antidetect-storage-pick', 'antidetect-storage-reveal',
    'antidetect-profile-create', 'antidetect-profile-detail', 'antidetect-profile-update',
    'antidetect-profile-clone', 'antidetect-profile-remove', 'antidetect-profile-open',
    'antidetect-profile-extensions', 'antidetect-cookies-export', 'antidetect-cookies-import',
    'antidetect-proxy-file-pick'
];
const FIXTURES = {
    unpacked: 'E:/MAIN/Extensions/cookie-importer',
    zip: 'E:/MAIN/Extensions/genie-extension.zip',
    second: 'E:/MAIN/Extensions/Account Warmup Engine'
};
const SENTINELS = ['qaSecretValue_9f2c', 'placeholderPassValue_7b41'];

function collectFiles(dir, out) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
    catch (_) { return out; }
    for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) collectFiles(full, out);
        else if (entry.isFile()) out.push(full);
    }
    return out;
}
function extensionDirs(root, profileId) {
    const dir = path.join(root, 'profiles', profileId, 'extensions');
    try {
        return fs.readdirSync(dir, { withFileTypes: true })
            .filter((e) => e.isDirectory())
            .map((e) => path.join(dir, e.name));
    } catch (_) { return []; }
}

const CRC_TABLE = (() => {
    const table = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        table[n] = c;
    }
    return table;
})();
function crc32(buf) {
    let c = -1;
    for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
}
/** Minimal stored-entry ZIP writer, used only to synthesize a zip-slip fixture. */
function makeZip(entries) {
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const entry of entries) {
        const name = Buffer.from(entry.name, 'utf8');
        const data = Buffer.from(entry.data, 'utf8');
        const crc = crc32(data);
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(0x0800, 6);
        local.writeUInt16LE(0, 8);
        local.writeUInt16LE(0, 10);
        local.writeUInt16LE(0, 12);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(data.length, 18);
        local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(name.length, 26);
        local.writeUInt16LE(0, 28);
        locals.push(local, name, data);
        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014b50, 0);
        central.writeUInt16LE(20, 4);
        central.writeUInt16LE(20, 6);
        central.writeUInt16LE(0x0800, 8);
        central.writeUInt16LE(0, 10);
        central.writeUInt16LE(0, 12);
        central.writeUInt16LE(0, 14);
        central.writeUInt32LE(crc, 16);
        central.writeUInt32LE(data.length, 20);
        central.writeUInt32LE(data.length, 24);
        central.writeUInt16LE(name.length, 28);
        central.writeUInt16LE(0, 30);
        central.writeUInt16LE(0, 32);
        central.writeUInt16LE(0, 34);
        central.writeUInt16LE(0, 36);
        central.writeUInt32LE(0, 38);
        central.writeUInt32LE(offset, 42);
        centrals.push(Buffer.concat([central, name]));
        offset += local.length + name.length + data.length;
    }
    const centralDir = Buffer.concat(centrals);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(centralDir.length, 12);
    eocd.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, centralDir, eocd]);
}
/** Read local file entries via the central directory (no network, no deps). */
function readZip(buffer) {
    const out = [];
    let eocd = -1;
    for (let i = buffer.length - 22; i >= 0 && i >= buffer.length - 65558; i--) {
        if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return out;
    const count = buffer.readUInt16LE(eocd + 10);
    let p = buffer.readUInt32LE(eocd + 16);
    for (let n = 0; n < count; n++) {
        if (p + 46 > buffer.length || buffer.readUInt32LE(p) !== 0x02014b50) break;
        const method = buffer.readUInt16LE(p + 10);
        const compSize = buffer.readUInt32LE(p + 20);
        const nameLen = buffer.readUInt16LE(p + 28);
        const extraLen = buffer.readUInt16LE(p + 30);
        const commentLen = buffer.readUInt16LE(p + 32);
        const localOff = buffer.readUInt32LE(p + 42);
        const name = buffer.slice(p + 46, p + 46 + nameLen).toString('utf8');
        if (localOff + 30 <= buffer.length && buffer.readUInt32LE(localOff) === 0x04034b50) {
            const ln = buffer.readUInt16LE(localOff + 26);
            const lx = buffer.readUInt16LE(localOff + 28);
            const start = localOff + 30 + ln + lx;
            const raw = buffer.slice(start, start + compSize);
            let data = raw;
            try { if (method === 8) data = zlib.inflateRawSync(raw); }
            catch (_) { data = Buffer.alloc(0); }
            out.push({ name, data });
        }
        p += 46 + nameLen + extraLen + commentLen;
    }
    return out;
}
function zipManifest(file) {
    try {
        const entries = readZip(fs.readFileSync(file));
        const manifest = entries.find((e) =>
            e.name === 'manifest.json' || /(^|\/)manifest\.json$/.test(e.name));
        if (!manifest) return null;
        return JSON.parse(manifest.data.toString('utf8'));
    } catch (_) { return null; }
}

const safety = setTimeout(() => {
    console.error('FAIL harness-timeout — aborting after 150s');
    app.exit(1);
}, 150000);

app.whenReady().then(async () => {
    // Stand-ins for main.js factories plus a faithful ad-extension-command IPC
    // stand-in that pushes ad-extension-state on every completion.
    const chromeRegistry = [];
    const chromeStates = [];
    const managerSpecs = [];
    let chromeDispatcher = null;
    let extensionDispatcher = null;
    let lastKnownExtensions = [];
    let lastKnownRoot = '';
    const hooks = {
        createChromeWindow: (spec) => {
            const s = spec || {};
            const win = new BrowserWindow({
                width: 1180, height: 800, show: true, skipTaskbar: false,
                autoHideMenuBar: true, backgroundColor: '#f8f9fa',
                title: s.title || 'Anti-detect browser',
                webPreferences: {
                    nodeIntegration: false, contextIsolation: true, sandbox: true,
                    webSecurity: true,
                    preload: path.join(ROOT, 'src', 'engine', 'antidetectChromePreload.js'),
                    additionalArguments: Array.isArray(s.additionalArguments) ? s.additionalArguments : [],
                    session: session.defaultSession
                }
            });
            const view = new BrowserViewSafe(s.viewWebPreferences);
            win.addBrowserView(view);
            const layout = () => {
                try {
                    if (win.isDestroyed() || view.webContents.isDestroyed()) return;
                    const b = win.getBounds();
                    view.setBounds({ x: 0, y: 84, width: b.width, height: Math.max(100, b.height - 84) });
                } catch (_) { /* best effort */ }
            };
            layout();
            win.on('resize', layout);
            const loaded = win.loadFile(path.join(ROOT, 'src', 'app', 'assets', 'antidetect-browser.html'));
            if (loaded && typeof loaded.catch === 'function') loaded.catch(() => {});
            return { win, view };
        },
        registerChromeWindow: (rec) => chromeRegistry.push(rec),
        unregisterChromeWindow: () => {},
        pushChromeState: (windowId, state) => chromeStates.push({ windowId, state }),
        setChromeDispatcher: (fn) => { chromeDispatcher = fn; },
        setExtensionDispatcher: (fn) => { extensionDispatcher = fn; },
        openExtensionManager: (spec) => { managerSpecs.push(spec); return { ok: true }; }
    };
    function BrowserViewSafe(prefs) {
        const { BrowserView } = require('electron');
        return new BrowserView({ webPreferences: prefs });
    }
    engine.init(null, hooks);
    check('dispatcher-installed', typeof extensionDispatcher === 'function' && typeof chromeDispatcher === 'function');

    const state0 = ok(engine.state(), 'engine-state');
    check('temporary-root-under-test-folder', !!state0 && !!state0.root &&
        path.resolve(state0.root).toLowerCase().startsWith(path.resolve(TMP).toLowerCase()),
        state0 ? state0.root : '');
    const root = state0 && state0.root;

    const fixturesOk = Object.keys(FIXTURES).every((k) => fs.existsSync(FIXTURES[k]));
    check('real-fixtures-present', fixturesOk,
        Object.keys(FIXTURES).map((k) => k + '=' + fs.existsSync(FIXTURES[k])).join(' '));
    if (!fixturesOk) {
        check('fixture-dependent-extension-checks', false, 'real fixtures missing — not skipped silently');
        clearTimeout(safety);
        console.log('---');
        console.log('PASS ' + pass + ' / FAIL ' + fail);
        app.exit(fail ? 1 : 0);
        return;
    }
    const sourceManifest = JSON.parse(fs.readFileSync(path.join(FIXTURES.unpacked, 'manifest.json'), 'utf8'));
    const zipExpected = zipManifest(FIXTURES.zip);
    check('real-zip-manifest-readable', !!zipExpected && zipExpected.manifest_version === 3,
        zipExpected ? zipExpected.name + '@' + zipExpected.version : 'unreadable');

    const profile = ok(engine.createProfile({
        name: 'QA Import Export Profile', template: 'windows11',
        locale: 'en-US', timezone: 'UTC'
    }), 'create-profile');
    if (!profile || !profile.profile) throw new Error('profile creation failed');
    const opened = ok(await engine.openProfile({ id: profile.profile.id, url: 'about:blank' }), 'open-profile');
    check('profile-opened-with-window-id', !!opened && Number.isInteger(opened.windowId));
    const ownerId = opened && opened.windowId;
    await sleep(250);
    const managed = ok(await chromeDispatcher(ownerId, 'manage-extensions', {}), 'manage-extensions');
    check('native-extension-manager-opened', !!managed && managed.native === true);

    const ext = (action, payload) => extensionDispatcher(ownerId, action, payload || {});

    // No custom extension-manager IPC/window: Chrome owns chrome://extensions.
    // Direct dispatcher calls below exercise the real CDP-backed backend.

    const OUTSIDE = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-ad-outside-'));
    const extDir = path.join(root, 'profiles', profile.profile.id, 'extensions');
    const listDirs = () => extensionDirs(root, profile.profile.id);

    // -------------------------------------------------------- list (empty) ---
    const list0 = ok(await ext('list'), 'list-empty-profile');
    const arr0 = (list0 && Array.isArray(list0.extensions)) ? list0.extensions : [];
    check('list-empty', arr0.length === 0, arr0.length + ' extension(s)');
    check('list-root-inside-profile', !!list0 && typeof list0.root === 'string' &&
        path.resolve(list0.root).toLowerCase().startsWith(path.resolve(root).toLowerCase()),
        list0 ? list0.root : '');

    // -------------------------------------- add real unpacked MV3 folder ----
    const added = ok(await ext('add', { path: FIXTURES.unpacked }), 'add-real-unpacked-extension');
    const installedId = added && (added.id || (Array.isArray(added.extensions) && added.extensions[0] && added.extensions[0].id));
    check('add-real-extension-id', typeof installedId === 'string' && installedId.length > 0,
        String(installedId || ''));
    const list1 = ok(await ext('list'), 'list-after-add');
    const arr1 = (list1 && Array.isArray(list1.extensions)) ? list1.extensions : [];
    const cookieEntry = arr1.find((e) => e && e.name === sourceManifest.name);
    check('real-extension-name-and-version-listed', !!cookieEntry &&
        cookieEntry.version === sourceManifest.version,
        cookieEntry ? cookieEntry.name + '@' + cookieEntry.version : 'not listed');
    check('real-extension-reported-loaded', !!cookieEntry && cookieEntry.loaded === true);
    const copied = listDirs().filter((d) => fs.existsSync(path.join(d, 'manifest.json')));
    check('real-extension-folder-copied-under-profile', copied.length === 1,
        copied.map((d) => path.basename(d)).join(','));
    if (copied.length) {
        let copiedManifest = null;
        try { copiedManifest = JSON.parse(fs.readFileSync(path.join(copied[0], 'manifest.json'), 'utf8')); }
        catch (_) {}
        check('copied-manifest-matches-source', !!copiedManifest &&
            copiedManifest.name === sourceManifest.name &&
            copiedManifest.version === sourceManifest.version);
    }
    check('copy-target-inside-profile-root', copied.every((d) =>
        path.resolve(d).toLowerCase().startsWith(path.resolve(extDir).toLowerCase() + path.sep)));

    // ------------------------------------------- idempotent re-add ----------
    const addedAgain = ok(await ext('add', { path: FIXTURES.unpacked }), 'add-same-source-again');
    const list1b = ok(await ext('list'), 'list-after-second-add');
    const arr1b = (list1b && Array.isArray(list1b.extensions)) ? list1b.extensions : [];
    check('second-add-no-duplicate-folder', listDirs().length === 1, listDirs().length + ' folder(s)');
    check('second-add-no-duplicate-entry', arr1b.length === 1, arr1b.length + ' entry/entries');
    check('second-add-same-id', !!addedAgain && String(addedAgain.id || installedId) === String(installedId));

    // ---------------------- second real unpacked extension ------------------
    const secondManifest = JSON.parse(fs.readFileSync(path.join(FIXTURES.second, 'manifest.json'), 'utf8'));
    const addedSecond = ok(await ext('add', { path: FIXTURES.second }), 'add-second-real-extension');
    const listSecond = ok(await ext('list'), 'list-after-second-real-extension');
    const arrSecond = (listSecond && Array.isArray(listSecond.extensions)) ? listSecond.extensions : [];
    const secondEntry = arrSecond.find((e) => e && e.name === secondManifest.name);
    check('second-real-extension-name-and-version', !!secondEntry &&
        secondEntry.version === secondManifest.version,
        secondEntry ? secondEntry.name + '@' + secondEntry.version : 'not listed');
    check('second-real-extension-folder-copied', !!addedSecond &&
        listDirs().filter((d) => fs.existsSync(path.join(d, 'manifest.json'))).length === 2,
        listDirs().length + ' folder(s)');

    // ------------------------------------- import real MV3 ZIP --------------
    const beforeZip = listDirs().length;
    const imported = ok(await ext('import-zip', { path: FIXTURES.zip }), 'import-real-zip');
    const list2 = ok(await ext('list'), 'list-after-import-zip');
    const arr2 = (list2 && Array.isArray(list2.extensions)) ? list2.extensions : [];
    const zipEntry = arr2.find((e) => e && e.name === zipExpected.name);
    check('zip-name-and-version-listed', !!zipEntry && zipEntry.version === zipExpected.version,
        zipEntry ? zipEntry.name + '@' + zipEntry.version : 'not listed');
    check('zip-entry-reported-loaded', !!zipEntry && zipEntry.loaded === true);
    check('zip-files-landed-under-profile', listDirs().length === beforeZip + 1,
        listDirs().length + ' extension folder(s)');
    check('no-extraction-residue-outside-extension-folder',
        !fs.existsSync(path.join(extDir, 'content.js')) &&
        !fs.existsSync(path.join(extDir, 'manifest.json')),
        'no bare ZIP entries directly in extensions/');
    const zipEntryDir = zipEntry ? path.resolve(String(zipEntry.path || '')) : '';
    check('imported-folder-inside-profile', !!zipEntryDir &&
        zipEntryDir.toLowerCase().startsWith(path.resolve(extDir).toLowerCase() + path.sep),
        zipEntryDir);

    // ----------------------------------- export installed extension --------
    const exportId = (zipEntry && zipEntry.id) || installedId;
    const exportDest = path.join(OUTSIDE, 'exports');
    fs.mkdirSync(exportDest, { recursive: true });
    const exported = ok(await ext('export', { id: exportId, path: exportDest }), 'export-extension');
    const exportFile = (exported && typeof exported.exportedPath === 'string' && exported.exportedPath)
        || (() => {
            const zips = fs.existsSync(exportDest)
                ? fs.readdirSync(exportDest).filter((f) => /\.zip$/i.test(f)).map((f) => path.join(exportDest, f))
                : [];
            return zips.length ? zips[0] : path.join(exportDest, '__missing__.zip');
        })();
    check('export-produces-zip-file', fs.existsSync(exportFile) &&
        fs.statSync(exportFile).size > 100,
        fs.existsSync(exportFile) ? fs.statSync(exportFile).size + ' bytes' : 'no file');
    const exportedManifest = fs.existsSync(exportFile) ? zipManifest(exportFile) : null;
    const expectedExport = arr2.find((e) => e && e.id === exportId) || cookieEntry;
    check('exported-zip-has-matching-manifest', !!exportedManifest && !!expectedExport &&
        exportedManifest.name === expectedExport.name &&
        String(exportedManifest.version) === String(expectedExport.version),
        exportedManifest ? exportedManifest.name + '@' + exportedManifest.version : 'unreadable');
    if (exported && typeof exported === 'object') {
        check('export-result-carries-error-field-on-failure',
            exported.ok !== false || typeof exported.error === 'string' || typeof exported.message === 'string');
    }

    // ------------------------------- malicious path rejections --------------
    const outsideDecoy = path.join(OUTSIDE, 'outside-ext');
    fs.mkdirSync(outsideDecoy, { recursive: true });
    fs.writeFileSync(path.join(outsideDecoy, 'manifest.json'), JSON.stringify(sourceManifest));
    const badRemove = await ext('remove', { path: outsideDecoy });
    check('remove-outside-root-rejected', !!badRemove && badRemove.ok === false,
        badRemove ? (badRemove.code || 'no-code') + ':' + (badRemove.error || badRemove.message || '') : 'no result');
    check('remove-outside-root-safe-error', !!badRemove &&
        typeof badRemove.code === 'string' && /^E_/.test(badRemove.code) &&
        String(badRemove.error || badRemove.message || '').indexOf(OUTSIDE) < 0);
    check('remove-outside-root-deletes-nothing',
        fs.existsSync(path.join(outsideDecoy, 'manifest.json')));

    // Export accepts a real destination directory; a traversal that resolves
    // outside the chosen destination must be rejected without writing a ZIP.
    const badExportPath = path.join(OUTSIDE, 'missing-parent', '..', 'out-of-bounds-' + Date.now());
    const badExport = await ext('export', { id: exportId, path: badExportPath });
    check('export-outside-allowed-bounds-rejected', !!badExport && badExport.ok === false,
        badExport ? (badExport.code || 'no-code') + ':' + (badExport.error || badExport.message || '') : 'no result');
    check('export-outside-allowed-bounds-writes-nothing',
        !fs.existsSync(path.resolve(badExportPath)) &&
        collectFiles(OUTSIDE, []).filter((f) => path.basename(path.dirname(f)).indexOf('out-of-bounds-') >= 0).length === 0);
    check('export-outside-allowed-bounds-safe-error', !!badExport &&
        typeof badExport.code === 'string' && /^E_/.test(badExport.code) &&
        String(badExport.error || badExport.message || '').indexOf(OUTSIDE) < 0);

    // --------------------------------------------------- zip-slip -----------
    const slipManifest = { manifest_version: 3, name: 'QA Zip Slip Extension', version: '1.0.0' };
    const slipZip = path.join(OUTSIDE, 'zip-slip.zip');
    fs.writeFileSync(slipZip, makeZip([
        { name: 'manifest.json', data: JSON.stringify(slipManifest) },
        { name: '../evil.txt', data: 'QA ZIP SLIP SENTINEL\n' }
    ]));
    const dirsBeforeSlip = listDirs().length;
    const slip = await ext('import-zip', { path: slipZip });
    check('zip-slip-import-rejected', !!slip && slip.ok === false,
        slip ? (slip.code || 'no-code') + ':' + (slip.error || slip.message || '') : 'no result');
    check('zip-slip-no-write-outside-extension-folder',
        !fs.existsSync(path.join(extDir, 'evil.txt')) &&
        collectFiles(root, []).filter((f) => path.basename(f) === 'evil.txt').length === 0 &&
        listDirs().length === dirsBeforeSlip);

    // ------------------------------- error propagation ----------------------
    const noManifest = path.join(OUTSIDE, 'no-manifest-ext');
    fs.mkdirSync(noManifest, { recursive: true });
    fs.writeFileSync(path.join(noManifest, 'readme.txt'), 'not an extension');
    const badAdd = await ext('add', { path: noManifest });
    check('invalid-folder-add-rejected', !!badAdd && badAdd.ok === false,
        badAdd ? (badAdd.code || 'no-code') + ':' + (badAdd.error || badAdd.message || '') : 'no result');
    check('invalid-folder-error-is-human-readable', !!badAdd &&
        typeof badAdd.error === 'string' && badAdd.error.length > 5 &&
        badAdd.error.indexOf(noManifest) < 0);

    // ----------------------- edge case (a): copy failure rollback ----------
    const copyFailSource = path.join(OUTSIDE, 'qa-copy-fail-ext');
    fs.mkdirSync(copyFailSource, { recursive: true });
    fs.writeFileSync(path.join(copyFailSource, 'manifest.json'),
        JSON.stringify({ manifest_version: 3, name: 'QA Copy Fail Extension', version: '1.0.0' }));
    const dirsBeforeCopyFail = listDirs().length;
    const origCpSync = fs.cpSync;
    let copyFailResult = null;
    fs.cpSync = () => { throw new Error('QA simulated copy failure'); };
    try { copyFailResult = await ext('add', { path: copyFailSource }); }
    finally { fs.cpSync = origCpSync; }
    check('copy-failure-returns-safe-error', !!copyFailResult && copyFailResult.ok === false &&
        typeof (copyFailResult.error || copyFailResult.message) === 'string',
        copyFailResult ? (copyFailResult.code || 'no-code') + ':' + (copyFailResult.error || copyFailResult.message || '') : 'no result');
    check('copy-failure-leaves-no-partial-destination', listDirs().length === dirsBeforeCopyFail,
        listDirs().length + ' folder(s) before=' + dirsBeforeCopyFail);

    // ----------------------- edge case (b): failed re-load rollback --------
    // A manifest that is valid JSON but invalid for Chrome must be rejected by
    // CDP loadUnpacked, and the previously working installed copy must survive.
    const brokenSource = fs.mkdtempSync(path.join(TMP, 'broken-extension-'));
    fs.writeFileSync(path.join(brokenSource, 'manifest.json'),
        JSON.stringify({ name: 'QA Broken Extension', version: '1.0.0' }));
    const beforeReload = listDirs().slice();
    const originalManifestBefore = beforeReload.map((d) => fs.readFileSync(path.join(d, 'manifest.json'), 'utf8'));
    const reloadResult = await ext('add', { path: brokenSource });
    const afterReload = listDirs();
    check('failed-reload-returns-error', !!reloadResult && reloadResult.ok === false,
        reloadResult ? (reloadResult.code || 'no-code') + ':' + (reloadResult.error || reloadResult.message || '') : 'no result');
    check('failed-reload-keeps-previous-folder', beforeReload.length > 0 &&
        beforeReload.every((d) => fs.existsSync(path.join(d, 'manifest.json'))) &&
        afterReload.length === beforeReload.length,
        afterReload.length + ' folder(s)');
    check('failed-reload-does-not-corrupt-manifest',
        beforeReload.every((d, i) => {
            try { return fs.readFileSync(path.join(d, 'manifest.json'), 'utf8') === originalManifestBefore[i]; }
            catch (err) { return false; }
        }));
    const listAfterReload = ok(await ext('list'), 'list-after-failed-reload');
    const arrAfterReload = (listAfterReload && Array.isArray(listAfterReload.extensions))
        ? listAfterReload.extensions : [];
    check('failed-reload-still-lists-loaded-extension',
        arrAfterReload.some((e) => e && e.name === sourceManifest.name && e.loaded === true));

    // ----------------------- edge case (c): source inside profile ----------
    const insideSource = path.join(extDir, 'qa-inside-source');
    fs.mkdirSync(insideSource, { recursive: true });
    fs.writeFileSync(path.join(insideSource, 'manifest.json'),
        JSON.stringify({ manifest_version: 3, name: 'QA Inside Source', version: '1.0.0' }));
    const dirsBeforeInside = listDirs().filter((d) =>
        fs.existsSync(path.join(d, 'manifest.json'))).length;
    const insideResult = await ext('add', { path: insideSource });
    check('add-source-inside-profile-rejected', !!insideResult && insideResult.ok === false,
        insideResult ? (insideResult.code || 'no-code') + ':' + (insideResult.error || insideResult.message || '') : 'no result');
    check('add-source-inside-profile-safe-error', !!insideResult &&
        typeof insideResult.code === 'string' && /^E_/.test(insideResult.code) &&
        String(insideResult.error || insideResult.message || '').indexOf(root) < 0);
    check('add-source-inside-profile-no-nested-duplicate',
        listDirs().filter((d) => fs.existsSync(path.join(d, 'manifest.json'))).length === dirsBeforeInside &&
        !fs.existsSync(path.join(insideSource, 'qa-inside-source')));

    // ----------------------------------- remove imported extension --------
    const dirsBeforeRemove = listDirs().length;
    const listBeforeRemove = await ext('list');
    const countBeforeRemove = (listBeforeRemove && Array.isArray(listBeforeRemove.extensions))
        ? listBeforeRemove.extensions.length : -1;
    const removed = ok(await ext('remove', { id: exportId }), 'remove-imported-extension');
    check('remove-shrinks-list', !!removed && Array.isArray(removed.extensions) &&
        removed.extensions.length === countBeforeRemove - 1,
        removed && Array.isArray(removed.extensions)
            ? removed.extensions.length + ' entry/entries (before=' + countBeforeRemove + ')' : 'no list');
    check('remove-deletes-folder', listDirs().length === dirsBeforeRemove - 1,
        listDirs().length + ' folder(s)');

    // ------------------------------- credential / channel invariants -------
    const files = collectFiles(root, []);
    let fileLeaks = 0;
    for (const file of files) {
        let raw;
        try { raw = fs.readFileSync(file, 'utf8'); }
        catch (_) { continue; }
        if (SENTINELS.some((s) => raw.indexOf(s) >= 0)) fileLeaks++;
        if (path.basename(file) === 'proxy.json') {
            let doc;
            try { doc = JSON.parse(raw); } catch (_) { doc = null; }
            if (doc && ((typeof doc.username === 'string' && doc.username.length > 0) ||
                (typeof doc.password === 'string' && doc.password.length > 0))) fileLeaks++;
        }
    }
    check('no-plaintext-credentials-under-profile-root', fileLeaks === 0, fileLeaks + ' leak(s)');

    const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
    const preloadSrc = fs.readFileSync(path.join(ROOT, 'preload.js'), 'utf8');
    const handled = Array.from(new Set(
        (mainSrc.match(/ipcMain\.handle\(\s*['"]antidetect-[a-z-]+['"]/g) || [])
            .map((s) => (s.match(/['"]([^'"]+)['"]/) || ['', ''])[1])
    )).sort();
    const extraChannels = handled.filter((ch) => FROZEN_CHANNELS.indexOf(ch) < 0);
    check('frozen-thirteen-unchanged',
        handled.length === FROZEN_CHANNELS.length && extraChannels.length === 0,
        handled.length + ' channel(s)' + (extraChannels.length ? ' extra=' + extraChannels.join(',') : ''));
    check('legacy-extension-manager-ipc-removed',
        !/ad-extension-command|ad-extension-state|antidetect-extensions\.html/.test(mainSrc));
    check('dialog-object-untouched-by-harness', typeof dialog === 'object' && !!dialog);

    clearTimeout(safety);
    console.log('---');
    console.log('PASS ' + pass + ' / FAIL ' + fail);
    app.exit(fail ? 1 : 0);
}).catch((e) => {
    clearTimeout(safety);
    console.error(e && e.stack ? e.stack : String(e));
    console.log('---');
    console.log('PASS ' + pass + ' / FAIL ' + fail);
    app.exit(1);
});
