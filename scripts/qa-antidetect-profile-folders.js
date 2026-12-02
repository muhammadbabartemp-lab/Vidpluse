'use strict';
/**
 * Real-Electron harness for ROUND 27C profile storage behavior.
 *
 * Proves:
 *  - Run sends no URL and the engine opens only https://browserleaks.com/ip;
 *  - a fresh install adopts an existing storage folder and shows its profiles;
 *  - changing location copies (never moves) cookies/history/bookmarks/extensions;
 *  - an existing saved profile in the chosen folder is not overwritten;
 *  - one specific profile can be imported without moving the source.
 *
 * Run:
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-antidetect-profile-folders.js
 */
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-ad-folders-'));
process.env.VIDPULSE_ANTIDETECT_DIR = TMP;
app.setPath('userData', path.join(TMP, 'electron-userdata'));

const ROOT = path.resolve(__dirname, '..');
let launchedSpec = null;
const launcherPath = require.resolve(path.join(ROOT, 'src', 'engine', 'chromeLauncher.js'));
require.cache[launcherPath] = {
    id: launcherPath,
    filename: launcherPath,
    loaded: true,
    exports: {
        findChromeExecutable: () => 'C:/qa/chrome.exe',
        launchProfile: async (spec) => {
            launchedSpec = spec;
            return {
                pid: 424242,
                debugPort: 53333,
                child: { once() {} },
                cdp: { call: async () => ({ result: {} }) },
                forwarder: null,
                exited: false,
                userDataDir: spec.userDataDir
            };
        },
        setWindowAppUserModelId: async () => true,
        getWindowAppUserModelId: async () => 'VidPulse.ChromeProfile.QA',
        focusProfile: async () => true,
        closeProfile: async () => ({ ok: true, closed: true }),
        openExtensionPage: async () => ({ ok: true }),
        connectCdp: async () => ({ call: async () => ({}) }),
        reservePort: async () => 53333,
        createProxyForwarder: async () => null,
        navigate: async () => ({ ok: true })
    }
};

const engine = require(path.join(ROOT, 'src', 'engine', 'antidetectEngine.js'));
const electron = require('electron');
let pickerPath = '';
electron.dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [pickerPath] });

let pass = 0;
let fail = 0;
function check(name, condition, detail) {
    if (condition) { pass++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}
function ok(result, name) {
    const good = !!result && result.ok !== false;
    check(name, good, good ? '' : ((result && result.code) || '') + ':' + ((result && result.message) || ''));
    return good ? result : null;
}
function writeJson(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8');
}
let seedCounter = 1000;
function makeSavedProfile(root, name, opts = {}) {
    const seed = opts.seed || (seedCounter++);
    const id = opts.id || ('adp_' + Date.now() + '_' + seed.toString(16).padStart(8, '0'));
    const dir = path.join(root, 'profiles', id);
    for (const sub of ['browser-data', 'extensions', 'cookies', 'logs']) {
        fs.mkdirSync(path.join(dir, sub), { recursive: true });
    }
    fs.mkdirSync(path.join(dir, 'browser-data', 'Default'), { recursive: true });
    const fp = engine.generateFingerprint({ template: 'windows11', locale: 'en-US', timezone: 'UTC', seed });
    writeJson(path.join(dir, 'profile.json'), {
        schemaVersion: 1, id, name, note: '', tags: [],
        createdAt: new Date().toISOString(), lastUsedAt: null, status: 'closed',
        template: 'windows11', locale: 'en-US', timezone: 'UTC',
        identitySeed: fp.seed, country: 'US', city: 'New York',
        languageMode: 'auto', timezoneMode: 'auto'
    });
    writeJson(path.join(dir, 'fingerprint.json'), fp);
    writeJson(path.join(dir, 'proxy.json'), { schemaVersion: 1, enabled: false, type: 'http', host: '', port: 0, check: null });
    const marker = opts.marker || ('data-' + name);
    fs.writeFileSync(path.join(dir, 'browser-data', 'Default', 'History'), 'HISTORY ' + marker, 'utf8');
    fs.writeFileSync(path.join(dir, 'browser-data', 'Default', 'Cookies'), 'COOKIES ' + marker, 'utf8');
    fs.writeFileSync(path.join(dir, 'browser-data', 'Default', 'Bookmarks'), 'BOOKMARKS ' + marker, 'utf8');
    writeJson(path.join(dir, 'extensions', 'ext_' + seed, 'manifest.json'), {
        manifest_version: 3, name: name + ' extension', version: '1.0.0'
    });
    return { id, dir, seed };
}
function dataMarker(dir) {
    return fs.readFileSync(path.join(dir, 'browser-data', 'Default', 'Bookmarks'), 'utf8');
}
function hasFullData(dir) {
    try {
        return /^HISTORY /.test(fs.readFileSync(path.join(dir, 'browser-data', 'Default', 'History'), 'utf8')) &&
            /^COOKIES /.test(fs.readFileSync(path.join(dir, 'browser-data', 'Default', 'Cookies'), 'utf8')) &&
            /^BOOKMARKS /.test(fs.readFileSync(path.join(dir, 'browser-data', 'Default', 'Bookmarks'), 'utf8')) &&
            fs.existsSync(path.join(dir, 'extensions'));
    } catch (err) { return false; }
}
function profileIds(root) {
    return engine.state().profiles.map((p) => p.id);
}

app.on('window-all-closed', (event) => { event.preventDefault(); });
const safety = setTimeout(() => { console.error('FAIL harness-timeout'); app.exit(1); }, 120000);

app.whenReady().then(async () => {
    let chromeDispatcher = null;
    let extensionDispatcher = null;
    engine.init(null, {
        setChromeDispatcher: (fn) => { chromeDispatcher = fn; },
        setExtensionDispatcher: (fn) => { extensionDispatcher = fn; }
    });
    check('dispatchers-installed', typeof chromeDispatcher === 'function' && typeof extensionDispatcher === 'function');

    // 1. Fresh install adopts an existing storage folder.
    const savedRoot = path.join(TMP, 'saved-root');
    const saved = [
        makeSavedProfile(savedRoot, 'Saved One'),
        makeSavedProfile(savedRoot, 'Saved Two'),
        makeSavedProfile(savedRoot, 'Saved Three')
    ];
    const before = ok(engine.state(), 'state-before-adopt');
    check('fresh-root-has-no-profiles', !!before && before.profiles.length === 0,
        before ? String(before.profiles.length) : 'missing');
    pickerPath = savedRoot;
    const adopted = ok(await engine.pickStorage({ mode: 'root' }), 'fresh-install-adopts-saved-folder');
    check('adopt-detected-three', !!adopted && adopted.detected === 3, adopted ? String(adopted.detected) : 'missing');
    const afterAdopt = ok(engine.state(), 'state-after-adopt');
    check('adopt-root-selected', !!afterAdopt && afterAdopt.root === savedRoot, afterAdopt && afterAdopt.root);
    check('adopt-shows-saved-profiles', !!afterAdopt && afterAdopt.profiles.length === 3,
        afterAdopt ? String(afterAdopt.profiles.length) : 'missing');
    check('adopt-preserved-all-data', saved.every((p) => hasFullData(p.dir)));

    // 2. Change location copies data and leaves the old folder intact.
    const newRoot = path.join(TMP, 'new-root');
    pickerPath = newRoot;
    const copied = ok(await engine.pickStorage({ mode: 'root' }), 'change-location-copies');
    check('copy-reports-no-prior-data-in-new-folder', !!copied && copied.detected === 0,
        copied ? String(copied.detected) : 'missing');
    check('copy-reports-files', !!copied && copied.copied > 0, copied ? String(copied.copied) : 'missing');
    check('copy-state-shows-three-profiles', engine.state().profiles.length === 3,
        String(engine.state().profiles.length));
    for (const p of saved) {
        const target = path.join(newRoot, 'profiles', path.basename(p.dir));
        check('copied-full-data-' + path.basename(p.dir), hasFullData(target));
        check('old-data-still-exists-' + path.basename(p.dir), hasFullData(p.dir));
        check('copy-not-move-' + path.basename(p.dir), dataMarker(target) === dataMarker(p.dir));
    }

    // 3. Choosing a folder that already holds a restored profile must not overwrite it.
    const restoreRoot = path.join(TMP, 'restore-root');
    const restored = makeSavedProfile(restoreRoot, 'Restored Profile', {
        id: saved[0].id,
        seed: saved[0].seed,
        marker: 'RESTORE_SENTINEL'
    });
    pickerPath = restoreRoot;
    const merged = ok(await engine.pickStorage({ mode: 'root' }), 'change-location-merges-existing');
    check('merge-detects-existing', !!merged && merged.detected === 1, merged ? String(merged.detected) : 'missing');
    check('merge-shows-three-profiles', engine.state().profiles.length === 3,
        String(engine.state().profiles.length));
    check('restored-data-not-overwritten', dataMarker(restored.dir) === 'BOOKMARKS RESTORE_SENTINEL',
        dataMarker(restored.dir));
    for (const p of saved.slice(1)) {
        check('merge-added-' + p.id, hasFullData(path.join(restoreRoot, 'profiles', p.id)));
    }

    // 4. Import one specific profile without moving its source.
    const importSource = makeSavedProfile(path.join(TMP, 'import-source-root'), 'Specific Import', {
        marker: 'IMPORT_SOURCE'
    });
    const beforeImportIds = profileIds(restoreRoot);
    pickerPath = importSource.dir;
    const imported = ok(await engine.pickStorage({ mode: 'import-profile' }), 'import-specific-profile');
    check('import-count-one', !!imported && imported.importedCount === 1,
        imported ? String(imported.importedCount) : 'missing');
    const afterImportIds = profileIds(restoreRoot);
    check('import-added-one-profile', afterImportIds.length === beforeImportIds.length + 1,
        beforeImportIds.length + ' -> ' + afterImportIds.length);
    const importedId = imported && imported.imported && imported.imported[0] && imported.imported[0].id;
    check('import-kept-source-intact', dataMarker(importSource.dir) === 'BOOKMARKS IMPORT_SOURCE');
    check('imported-profile-has-full-data', !!importedId && hasFullData(path.join(restoreRoot, 'profiles', importedId)));

    // 4b. Export a closed profile to a ZIP, then import that ZIP back.
    const exportDir = path.join(TMP, 'export-dir');
    fs.mkdirSync(exportDir, { recursive: true });
    pickerPath = exportDir;
    const exported = ok(await engine.pickStorage({ mode: 'export-profile', id: importedId }), 'export-profile-zip');
    const zipPath = exported && exported.exportedPath;
    check('export-zip-exists', !!zipPath && fs.existsSync(zipPath), zipPath || 'missing');
    if (zipPath) {
        const bytes = fs.readFileSync(zipPath);
        check('export-zip-is-zip', bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b);
        check('export-zip-contains-profile', bytes.toString('latin1').indexOf('profile.json') >= 0);
    }
    const beforeZipImport = profileIds(restoreRoot).length;
    pickerPath = zipPath;
    const zipImported = ok(await engine.pickStorage({ mode: 'import-profile' }), 'import-profile-zip');
    check('zip-import-count-one', !!zipImported && zipImported.importedCount === 1,
        zipImported ? String(zipImported.importedCount) : 'missing');
    check('zip-import-added-profile', profileIds(restoreRoot).length === beforeZipImport + 1,
        beforeZipImport + ' -> ' + profileIds(restoreRoot).length);
    const zipProfileId = zipImported && zipImported.imported && zipImported.imported[0] && zipImported.imported[0].id;
    check('zip-imported-profile-has-full-data', !!zipProfileId &&
        hasFullData(path.join(restoreRoot, 'profiles', zipProfileId)));

    // 5. Run sends no URL; the engine supplies the default diagnostic pages.
    launchedSpec = null;
    const runProfile = ok(engine.createProfile({ name: 'Run Default Profile' }), 'run-profile-created');
    const opened = ok(await engine.openProfile({ id: runProfile.profile.id }), 'run-profile-opened');
    check('run-has-single-default-url', !!opened && Array.isArray(opened.urls) && opened.urls.length === 1,
        opened && opened.urls ? opened.urls.join(' | ') : 'missing');
    check('run-default-url-is-browserleaks', !!opened && opened.urls[0] === 'https://browserleaks.com/ip',
        opened && opened.urls ? opened.urls[0] : 'missing');
    check('run-passed-single-url-to-chrome', !!launchedSpec && Array.isArray(launchedSpec.urls) &&
        launchedSpec.urls.length === 1 && launchedSpec.urls[0] === 'https://browserleaks.com/ip');
    check('run-did-not-require-explicit-url', !!launchedSpec && launchedSpec.url === 'https://browserleaks.com/ip' &&
        launchedSpec.urls.length === 1);
    ok(await engine.openProfile({ id: runProfile.profile.id, action: 'close' }), 'run-profile-closed');

    const mainSource = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
    const antiChannels = Array.from(mainSource.matchAll(/ipcMain\.handle\('(antidetect-[^']+)'/g))
        .map((m) => m[1]).sort();
    check('frozen-thirteen-channels-unchanged', antiChannels.length === 13, antiChannels.join(','));
}).catch((err) => {
    fail++;
    console.log('FAIL harness-exception ' + (err && err.stack ? err.stack : err));
}).finally(() => {
    clearTimeout(safety);
    console.log('---');
    console.log('PASS ' + pass + ' / FAIL ' + fail);
    setTimeout(() => app.exit(fail ? 1 : 0), 150);
});
